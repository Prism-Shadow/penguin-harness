/**
 * Deleting what holds files the server may not remove (issue #2196): a subagent's scratchpad
 * with a folder another user wrote, here a folder made read-only (`chmod 0555`) — the server's
 * user can no longer unlink what is in it.
 *
 * - Given a Session whose subagent child's scratchpad holds such a folder, deleting the parent
 *   succeeds: both Sessions' rows and Trace files are gone, every other scratchpad file is gone,
 *   and the answer (200, not a 500) names each file that stayed with its code. One error is
 *   recorded for it, classified `permission_denied`, never `internal`.
 * - Given the same through the archive page's batch delete, the Session is deleted and counted,
 *   and the batch's answer names what stayed.
 * - Given a Session that left nothing behind, the answer is still a bare 204.
 * - Given a Project whose folder holds such a folder, deleting the Project succeeds and names
 *   what stayed.
 *
 * The refusal is the OS's: these run where permissions are enforced (not on Windows, not as root).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scratchpadDir, sessionMeta, subagentEvent, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type {
  ArchivedSessionsBatchResponse,
  ProjectDeleteResponse,
  ProjectsResponse,
  SessionDeleteResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const enforced = process.platform !== "win32" && process.getuid?.() !== 0;
const AGENT = "default_agent";
const DAY = "2026-11-13";

async function exists(p: string): Promise<boolean> {
  return fs.lstat(p).then(
    () => true,
    () => false,
  );
}

describe.skipIf(!enforced)("deleting what holds files the server may not remove", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  let seq = 0;
  const locked: string[] = [];

  beforeEach(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "lo_owner")).cookie);
    projectId = "lo_owner-default_project";
  });
  afterEach(async () => {
    for (const dir of locked.splice(0)) await fs.chmod(dir, 0o755).catch(() => undefined);
    await t.cleanup();
  });

  /** A Session's row and Trace, as an earlier run left them; `extra` records follow its prompt. */
  async function seed(opts: { source?: "user" | "subagent"; extra?: AmspRecord[] } = {}) {
    seq += 1;
    const sessionId = `session-${DAY}-23-35-45-1949${String(seq).padStart(4, "0")}`;
    const stamp = new Date(Date.UTC(2026, 10, 13, 15, 35, 45) + seq * 1000).toISOString();
    t.deps.sessionsRepo.insert({
      sessionId,
      projectId,
      agentId: AGENT,
      provider: "custom",
      modelId: "m-x",
      workspace: "/tmp/lo-ws",
      approvalMode: "allow-all",
      title: null,
      client: "web",
      hasTrace: true,
      createdAt: stamp,
      lastActiveAt: stamp,
    });
    const meta = {
      session_id: sessionId,
      model_id: "m-x",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: "/tmp/lo-ws",
      source: opts.source ?? "user",
    };
    const trace = await writeTraceFile(t.root, projectId, AGENT, DAY, sessionId, 1, [
      sessionMeta(meta as Parameters<typeof sessionMeta>[0]),
      userText("work"),
      ...(opts.extra ?? []).map((message) => ({ ...message, timestamp: stamp })),
    ]);
    return { sessionId, trace };
  }

  /** A folder under `dir` holding two files, made unwritable to the server: the files that stay. */
  async function lockedFolder(dir: string): Promise<string[]> {
    const out = path.join(dir, "ab", "out1");
    await fs.mkdir(out, { recursive: true });
    const files = [path.join(out, "KV12.pdf"), path.join(out, "KV13.pdf")];
    for (const file of files) await fs.writeFile(file, "x");
    await fs.chmod(out, 0o555);
    locked.push(out);
    return files;
  }

  /** A parent whose subagent child's scratchpad holds a locked folder beside a file of its own. */
  async function parentWithLockedChild() {
    const child = await seed({ source: "subagent" });
    const parent = await seed({ extra: [subagentEvent(child.sessionId)] });
    const childPad = path.join(scratchpadDir(t.root, projectId, AGENT), child.sessionId);
    const stays = await lockedFolder(childPad);
    await fs.writeFile(path.join(childPad, "upload.png"), "x");
    return { parent, child, childPad, stays };
  }

  const pathsOf = (answer: { skipped: { path: string }[] }) =>
    answer.skipped.map((s) => s.path).sort();

  it("deletes the Session and its child, and names the files that stayed instead of failing", async () => {
    const { parent, child, childPad, stays } = await parentWithLockedChild();

    const res = await owner.delete(`/api/sessions/${parent.sessionId}`);

    expect(res.status).toBe(200);
    const answer = (await res.json()) as SessionDeleteResponse;
    expect(pathsOf(answer)).toEqual(stays);
    expect(answer.skipped.every((s) => s.code === "EACCES")).toBe(true);
    expect(answer.skippedTotal).toBe(2);
    for (const s of [parent, child]) {
      expect(t.deps.sessionsRepo.findById(s.sessionId), s.sessionId).toBeNull();
      expect(await exists(s.trace), s.trace).toBe(false);
    }
    expect(await exists(path.join(childPad, "upload.png"))).toBe(false);
    expect((await owner.get(`/api/sessions/${parent.sessionId}`)).status).toBe(404);
    const recorded = t.deps.errorsRepo.recent(projectId).map((r) => [r.source, r.code, r.kind]);
    expect(recorded).toContainEqual(["session", "permission_denied", "unexpected"]);
    expect(recorded.map(([, code]) => code)).not.toContain("internal");
  });

  it("names what stayed in the archive page's batch delete, counting the Session as deleted", async () => {
    const { parent, stays } = await parentWithLockedChild();

    const res = await owner.post("/api/me/archived-sessions/delete", {
      sessionIds: [parent.sessionId],
    });

    expect(res.status).toBe(200);
    const answer = (await res.json()) as ArchivedSessionsBatchResponse;
    expect(answer.done).toBe(1);
    expect(answer.skipped!.map((s) => s.path).sort()).toEqual(stays);
    expect(answer.skippedTotal).toBe(2);
    expect(t.deps.sessionsRepo.findById(parent.sessionId)).toBeNull();
  });

  it("answers a bare 204 for a Session that left nothing behind", async () => {
    const { sessionId } = await seed();
    const pad = path.join(scratchpadDir(t.root, projectId, AGENT), sessionId);
    await fs.mkdir(pad, { recursive: true });
    await fs.writeFile(path.join(pad, "upload.png"), "x");

    const res = await owner.delete(`/api/sessions/${sessionId}`);

    expect(res.status).toBe(204);
    expect(await exists(pad)).toBe(false);
  });

  it("deletes a Project whose folder holds files it may not remove, naming them", async () => {
    const created = await owner.post("/api/projects", { projectId: "lo_owner-second" });
    expect(created.status).toBe(201);
    const dir = path.join(t.root, "projects", "lo_owner-second");
    const stays = await lockedFolder(path.join(dir, "agents", AGENT, "scratchpad", "s-1"));

    const res = await owner.delete("/api/projects/lo_owner-second");

    expect(res.status).toBe(200);
    const answer = (await res.json()) as ProjectDeleteResponse;
    expect(pathsOf(answer)).toEqual(stays);
    const listed = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(listed.projects.map((p) => p.projectId)).not.toContain("lo_owner-second");
    // Only the way down to the locked folder is left of the Project's files.
    expect(await fs.readdir(dir)).toEqual(["agents"]);
    expect(await fs.readdir(path.join(dir, "agents", AGENT))).toEqual(["scratchpad"]);
  });
});
