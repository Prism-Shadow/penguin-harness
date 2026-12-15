/**
 * Assembled-server integration checks for Session + Trace boundaries:
 * - An unmanaged child Trace returns `404 session_not_found` from the assembled Session trace route.
 * - An admin without access to a Session receives `403 session_forbidden` on `GET /api/sessions/:id`
 *   so a hub can distinguish refusal from deletion.
 * - Importing a Trace registers a Session visible in the normal Agent Session listing (`?counts=1`)
 *   with `hasTrace: true` and matching active / workspace counts.
 */
import { describe, expect, it } from "vitest";
import { requestBegin, requestEnd, sessionMeta, userText } from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import type { ProjectCreateResponse, SessionsResponse } from "../src/api/types.js";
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
});
