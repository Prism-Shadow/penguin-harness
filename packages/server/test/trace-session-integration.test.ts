/**
 * Assembled-server integration checks for Session + Trace boundaries:
 * - An unmanaged child Trace returns `404 session_not_found` from the assembled Session trace route.
 * - An admin without access to a Session receives `403 session_forbidden` on `GET /api/sessions/:id`
 *   so a hub can distinguish refusal from deletion.
 * - Importing a Trace registers a Session visible in the normal Agent Session listing (`?counts=1`)
 *   with `hasTrace: true` and matching active / workspace counts.
 * - The files a Session's Tasks edited are read from its Trace, per Task and together; another
 *   user finds no such Session.
 */
import { describe, expect, it } from "vitest";
import {
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import type {
  ProjectCreateResponse,
  SessionChangesResponse,
  SessionsResponse,
  SessionTaskChangesResponse,
} from "../src/api/types.js";
import { sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, writeTraceFile } from "./helpers.js";

function toJsonl(records: AmspRecord[]): string {
  return `${records.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

describe("assembled Session + Trace integration", () => {
  it("returns 404 session_not_found for an unmanaged Trace on the Session-level trace endpoint", async () => {
    const t = await createTestApp();
    try {
      const owner = apiClient(t.app, (await provisionUser(t.app, "owner_ut")).cookie);
      const created = (await (
        await owner.post("/api/projects", { projectId: "owner_ut-trace", name: "Project" })
      ).json()) as ProjectCreateResponse;
      const unmanaged = "session-2026-07-06-09-00-00-cafe0001";
      const meta: SessionMetaPayload = {
        session_id: unmanaged,
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        provider: "custom",
        model_id: "m",
        workspace: "/tmp/w",
        source: "user",
      };
      await writeTraceFile(
        t.root,
        created.project.projectId,
        "default_agent",
        "2026-07-06",
        unmanaged,
        1,
        [
          sessionMeta(meta),
          userText("child session input"),
          requestBegin(),
          requestEnd("completed"),
        ],
      );

      const res = await owner.get(`/api/sessions/${unmanaged}/traces/1`);
      expect(res.status).toBe(404);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("session_not_found");
    } finally {
      await t.cleanup();
    }
  });

  it("refuses an admin without access with 403 session_forbidden on GET /api/sessions/:id", async () => {
    const t = await createTestApp();
    try {
      const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const owner = apiClient(t.app, (await provisionUser(t.app, "keeper_si")).cookie);
      const created = (await (
        await owner.post("/api/projects", { projectId: "keeper_si-hist", name: "keeper_si-hist" })
      ).json()) as ProjectCreateResponse;
      const sid = uniqueSessionId();
      t.deps.sessionsRepo.insert(
        sessionRow(sid, { projectId: created.project.projectId, agentId: "default_agent" }),
      );

      const res = await admin.get(`/api/sessions/${sid}`);
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("session_forbidden");
    } finally {
      await t.cleanup();
    }
  });

  it("lists an imported Trace in the Agent Session listing with hasTrace and counts", async () => {
    const t = await createTestApp();
    try {
      const owner = apiClient(t.app, (await provisionUser(t.app, "owner_imp")).cookie);
      const created = (await (
        await owner.post("/api/projects", { projectId: "owner_imp-tr", name: "owner_imp-tr" })
      ).json()) as ProjectCreateResponse;
      const projectId = created.project.projectId;
      const sid = "session-2026-07-05-10-00-00-abcd1234";
      const trace = toJsonl([
        sessionMeta({
          session_id: sid,
          model_context_window: 1000,
          system_prompt: "",
          agent_state: "/tmp/a",
          provider: "custom",
          model_id: "m",
          workspace: "/tmp/w",
          source: "user",
        }),
        userText("hello"),
        requestBegin(),
        requestEnd("completed"),
      ]);

      const imported = await owner.post(
        `/api/projects/${projectId}/agents/default_agent/traces/import`,
        {
          dataBase64: Buffer.from(trace, "utf8").toString("base64"),
        },
      );
      expect(imported.status).toBe(200);

      const listed = (await (
        await owner.get(`/api/projects/${projectId}/agents/default_agent/sessions?counts=1`)
      ).json()) as SessionsResponse;
      expect(listed.sessions.map((s) => s.sessionId)).toEqual([sid]);
      expect(listed.counts?.active).toBe(1);
      expect(listed.workspaceCounts?.["/tmp/w"]?.active).toBe(1);
      const row = listed.sessions[0]!;
      expect(row.provider).toBe("custom");
      expect(row.modelId).toBe("m");
      expect(row.workspace).toBe("/tmp/w");
      expect(row.hasTrace).toBe(true);
    } finally {
      await t.cleanup();
    }
  });

  it("reads the files a Session's Tasks edited from its Trace", async () => {
    const t = await createTestApp();
    try {
      const owner = apiClient(t.app, (await provisionUser(t.app, "owner_ch")).cookie);
      const other = apiClient(t.app, (await provisionUser(t.app, "other_ch")).cookie);
      await owner.post("/api/projects", { projectId: "owner_ch-tr", name: "owner_ch-tr" });
      const sid = "session-2026-07-05-10-00-00-abcd5678";
      const edit = (id: string, before: string, after: string) => [
        taskBegin(),
        userText(`Make it ${after}`),
        toolCall({ name: "edit_file", arguments: '{"file_path":"a.txt"}', toolCallId: id }),
        toolCallOutput({
          output: `Replaced 1 occurrence in "a.txt".\n@@ -1,1 +1,1 @@\n-${before}\n+${after}`,
          toolCallId: id,
          status: "completed",
        }),
        taskEnd(),
      ];
      const records = [
        sessionMeta({
          session_id: sid,
          model_context_window: 1000,
          system_prompt: "",
          agent_state: "/tmp/a",
          provider: "custom",
          model_id: "m",
          workspace: "/tmp/w",
          source: "user",
        }),
        ...edit("c1", "one", "two"),
        ...edit("c2", "two", "three"),
      ].map((record, i) => ({
        ...record,
        timestamp: new Date(Date.UTC(2026, 6, 5, 10, 0, i)).toISOString(),
      }));
      await owner.post("/api/projects/owner_ch-tr/agents/default_agent/traces/import", {
        dataBase64: Buffer.from(toJsonl(records), "utf8").toString("base64"),
      });

      const base = `/api/sessions/${sid}`;
      const { tasks } = (await (
        await owner.get(`${base}/task-changes`)
      ).json()) as SessionTaskChangesResponse;
      expect(tasks.map((task) => task.prompt)).toEqual(["Make it two", "Make it three"]);
      const patches = async (query: string) =>
        (
          (await (await owner.get(`${base}/changes${query}`)).json()) as SessionChangesResponse
        ).files.map((file) => file.patch);
      expect(await patches(`?task=${encodeURIComponent(tasks[1]!.id)}`)).toEqual([
        "@@ -1,1 +1,1 @@\n-two\n+three\n",
      ]);
      expect(await patches("")).toEqual(["@@ -1,1 +1,1 @@\n-one\n+three\n"]);

      // The Workspace is no git repository.
      expect(await (await owner.get(`${base}/uncommitted-changes`)).json()).toEqual({
        files: null,
      });

      for (const path of ["task-changes", "changes", "uncommitted-changes"]) {
        expect((await other.get(`${base}/${path}`)).status).toBe(404);
      }
    } finally {
      await t.cleanup();
    }
  });
});
