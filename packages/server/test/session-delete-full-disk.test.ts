/**
 * Deleting a Session whose files are gone and whose rows a full disk keeps: another program took
 * the room the files left.
 *
 * - Given a database that can delete nothing for want of room, the deletion succeeds and its files
 *   are gone. The Session takes no new Task, and its rows go by themselves once there is room.
 * - Deleting it again meanwhile succeeds too, and does not open it to a Task.
 * - Given any other error of the database, the deletion fails, and the Session is not kept closed.
 */
import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionMeta, userText } from "@prismshadow/penguin-core";
import { apiClient, createTestApp, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const AGENT = "default_agent";
const SID = "session-2026-11-13-23-35-45-19490001";

describe("deleting a Session whose rows the database keeps", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let trace: string;
  /** What the database answers when the Session's rows are to go; null: they go. */
  let refusal: Error | null = null;

  beforeEach(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "fd_owner")).cookie);
    const projectId = "fd_owner-default_project";
    const stamp = "2026-11-13T15:35:45.000Z";
    t.deps.sessionsRepo.insert({
      sessionId: SID,
      projectId,
      agentId: AGENT,
      provider: "custom",
      modelId: "m-x",
      workspace: "/tmp/fd-ws",
      approvalMode: "allow-all",
      title: null,
      client: "web",
      hasTrace: true,
      createdAt: stamp,
      lastActiveAt: stamp,
    });
    trace = await writeTraceFile(t.root, projectId, AGENT, "2026-11-13", SID, 1, [
      sessionMeta({
        session_id: SID,
        model_id: "m-x",
        provider: "custom",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        workspace: "/tmp/fd-ws",
        source: "user",
      } as Parameters<typeof sessionMeta>[0]),
      userText("work"),
    ]);
    // Read once, so that the index has its rows too.
    expect((await owner.get(`/api/sessions/${SID}/messages`)).status).toBe(200);
    const { sessionsRepo, traceIndex } = t.deps;
    const removeRow = sessionsRepo.deleteById.bind(sessionsRepo);
    vi.spyOn(sessionsRepo, "deleteById").mockImplementation((id) => {
      if (refusal !== null) throw refusal;
      return removeRow(id);
    });
    const removeIndexed = traceIndex.repo.deleteBySession.bind(traceIndex.repo);
    vi.spyOn(traceIndex.repo, "deleteBySession").mockImplementation((id) => {
      if (refusal !== null) throw refusal;
      return removeIndexed(id);
    });
  });
  afterEach(async () => {
    refusal = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await t.cleanup();
  });

  const say = () =>
    owner.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "more" }] });
  const gone = (file: string) =>
    fs.access(file).then(
      () => false,
      () => true,
    );

  it("deletes it on a full disk, and its rows as soon as there is room", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    refusal = Object.assign(new Error("database or disk is full"), { errcode: 13 });

    expect((await owner.delete(`/api/sessions/${SID}`)).status).toBe(204);
    expect(await gone(trace)).toBe(true);
    const refused = await say();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "session_deleting" } });

    expect((await owner.delete(`/api/sessions/${SID}`)).status).toBe(204);
    expect((await say()).status).toBe(409);

    vi.advanceTimersByTime(3000);
    expect(t.deps.sessionsRepo.findById(SID)).not.toBeNull();
    refusal = null;
    vi.advanceTimersByTime(3000);
    expect(t.deps.sessionsRepo.findById(SID)).toBeNull();
    expect((await say()).status).toBe(404);
  });

  it("fails on any other error, and does not keep the Session closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    refusal = Object.assign(new Error("attempt to write a readonly database"), { errcode: 8 });

    expect((await owner.delete(`/api/sessions/${SID}`)).status).toBe(500);
    refusal = null;
    expect((await owner.delete(`/api/sessions/${SID}`)).status).toBe(204);
    expect(t.deps.sessionsRepo.findById(SID)).toBeNull();
  });
});
