/**
 * Opening a conversation while the database takes no writes, as on a full disk.
 *
 * - Given a long conversation nobody has read yet, everything its page asks for is answered, and
 *   its history is whole.
 * - Given a subagent's Session from before rows named the parent, it opens and shows that it asks.
 *   Once there is room, it goes by its parent's mode.
 * - Given the same Session, nothing runs in it before its parent is written down.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  sessionMeta,
  subagentEvent,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { SessionResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const AGENT = "default_agent";
const DAY = "2026-10-11";
const PARENT = `session-${DAY}-09-00-00-aabb0001`;
const CHILD = `session-${DAY}-09-10-00-aabb0002`;

describe("opening a conversation on a full disk", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let project: string;

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "full")).cookie);
    project = "full-default_project";
    // Twenty rounds of 30 KB: more than one stretch between marks.
    const rounds = Array.from({ length: 20 }, (_, n) => [
      taskBegin(),
      userText(`ask ${n}`),
      assistantText("a".repeat(30_000)),
      taskEnd(),
    ]).flat();
    await seed(PARENT, "read-only", [...rounds, subagentEvent(CHILD)]);
    await seed(CHILD, "allow-all", [userText("Work."), assistantText("Done.")]);
  });
  afterEach(async () => {
    full(false);
    vi.restoreAllMocks();
    await t.cleanup();
  });

  const full = (on: boolean) => t.deps.db.exec(`PRAGMA query_only = ${on ? "ON" : "OFF"}`);

  async function seed(
    sessionId: string,
    approvalMode: "read-only" | "allow-all",
    said: AmspRecord[],
  ) {
    const at = `${DAY}T09:${sessionId === PARENT ? "00" : "10"}:00.000Z`;
    t.deps.sessionsRepo.insert({
      sessionId,
      projectId: project,
      agentId: AGENT,
      provider: "custom",
      modelId: "m-x",
      workspace: "/tmp/full",
      approvalMode,
      title: null,
      client: "web",
      hasTrace: true,
      createdAt: at,
      lastActiveAt: `${DAY}T10:00:00.000Z`,
    });
    const meta = {
      session_id: sessionId,
      model_id: "m-x",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: "/tmp/full",
      source: sessionId === CHILD ? "subagent" : "user",
    };
    await writeTraceFile(t.root, project, AGENT, DAY, sessionId, 1, [
      sessionMeta(meta as Parameters<typeof sessionMeta>[0]),
      ...said.map((record) => ({ ...record, timestamp: `${DAY}T09:20:00.000Z` })),
    ]);
  }

  it("answers everything the page of a long conversation asks for", async () => {
    full(true);
    const status: Record<string, number> = {};
    for (const path of [
      `/projects/${project}/agents/${AGENT}/sessions?order=activity`,
      ...[
        "",
        "/messages?tailLimit=3",
        "/messages",
        "/subagents",
        "/context",
        "/traces",
        "/traces/1",
      ].map((part) => `/sessions/${PARENT}${part}`),
      `/sessions/${CHILD}/messages?tailLimit=3`,
    ]) {
      status[path] = (await api.get(`/api${path}`)).status;
    }
    expect(Object.entries(status).filter(([, code]) => code !== 200)).toEqual([]);
    const page = (await (await api.get(`/api/sessions/${PARENT}/messages?tailLimit=3`)).json()) as {
      messages: unknown[];
    };
    expect(JSON.stringify(page)).toContain("ask 19");
  });

  const mode = async () => {
    const answer = await api.get(`/api/sessions/${CHILD}`);
    expect(answer.status).toBe(200);
    return ((await answer.json()) as SessionResponse).session.approvalMode;
  };

  it("opens a subagent's whose parent nobody has written down, as one that asks", async () => {
    full(true);
    expect(await mode()).toBe("always-ask");
    full(false);
    expect(await mode()).toBe("read-only");
  });

  it("runs nothing in it before its parent is written down", async () => {
    full(true);
    const task = () =>
      api.post(`/api/sessions/${CHILD}/tasks`, { input: [{ type: "text", text: "more" }] });
    expect((await task()).status).toBeGreaterThanOrEqual(500);
    expect(t.deps.manager.statusOf(CHILD)).toBe("idle");
  });
});
