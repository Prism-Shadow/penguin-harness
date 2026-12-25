/**
 * What becomes of a subagent's open question when the call it was asked in ends: the user sends
 * the subagent to the background, its parent stops waiting for it, or the run is stopped.
 *
 * Real core Sessions on the loopback model (live-session.ts), driven over HTTP.
 *
 * - Given a subagent that waits for a person, when it is sent to the background, the question
 *   stays open under the same call, is not asked a second time, and nothing is recorded as
 *   decided; allowed then, the command runs.
 * - The same when the parent's call has waited its time and hands the turn back.
 * - Given two subagents whose calls have the same id (a provider without ids is given the
 *   function's name), both questions stay open; an answer names the one it means by the question's
 *   own id, and one that does not is refused (409), also once only one of them is left: its giver
 *   saw the other.
 * - Given the Session's own call and its subagent's under one id, the own call answered twice (two
 *   pages, or a page and a terminal) never answers the subagent's.
 * - Whatever the order of the answers, each of them given twice at once and one without a name
 *   between them, the command that was allowed runs once and the refused one never. An answer
 *   without a name, as a page or a terminal from before the id sends it, says what to do.
 * - Given a run that is stopped while its subagent waits, the question is gone from the list, the
 *   count and every page (`approval_closed`), an answer to it finds nothing (404), and the
 *   subagent's record says it was stopped, not that a person refused.
 * - The same when only the subagent's own run is stopped.
 * - Given a subagent stopped at its question and sent a new message, its next question has an id of
 *   its own though the provider repeats the first: a late answer to the first runs nothing.
 * - Given a run stopped with its subagent, the parent's page is sent the subagent's last records:
 *   without its `abort`, the page goes on showing it at work.
 * - Given a subagent in the background, stopping its parent's run leaves its question open.
 * - Given a question asked under always-ask and the Session set to allow-all or deny-all since, the
 *   subagent's move to the background answers nothing: the open question waits for its person.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ProjectCreateResponse,
  ServerEvent,
  SessionCreateResponse,
  SessionResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const PROJECT = "asker-questions";

/**
 * "spawn" starts a subagent and waits for it, "spawn briefly" waits 1 s, "spawn aside" starts it
 * in the background, "spawn two" starts two; the subagent runs a command that leaves a line.
 */
function script(request: { messages?: unknown[] } | undefined, n: number) {
  const last = JSON.stringify(request?.messages?.at(-1) ?? "");
  // A tool's result, or the report of a subagent in the background, which quotes its prompt.
  if (last.includes("tool_result") || last.includes("background_task_done")) return "Done.";
  const spawn = (over: object = {}) => ({
    toolUse: {
      id: `toolu_${n}`,
      name: "run_subagent",
      input: { description: "d", prompt: "run it", ...over },
    },
  });
  if (last.includes("spawn briefly")) return spawn({ yield_time_ms: 1000 });
  if (last.includes("spawn aside")) return spawn({ run_in_background: true });
  if (last.includes("spawn")) return spawn();
  // The Session's own call under the id its subagent uses.
  if (last.includes("run own"))
    return {
      toolUse: {
        id: "toolu_same",
        name: "exec_command",
        input: { description: "d", cmd: "echo own | tee -a ran.log" },
      },
    };
  if (last.includes("run it"))
    return {
      toolUse: {
        id: "toolu_same",
        name: "exec_command",
        input: { description: "d", cmd: "echo it-ran | tee -a ran.log" },
      },
    };
  return "Done.";
}

describe("a subagent's open question", { timeout: 60_000 }, () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let mock: MockLLM;
  let parent: string;
  let events: ServerEvent[];

  beforeAll(async () => {
    mock = await startMockLLM((n) => script(mock.requests[n - 1], n));
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    api = apiClient(t.app, (await provisionUser(t.app, "asker")).cookie);
    const created = (await (
      await api.post("/api/projects", { projectId: PROJECT, name: "questions" })
    ).json()) as ProjectCreateResponse;
    expect(created.project.projectId).toBe(PROJECT);
    const model = { provider: "custom", modelId: MOCK_MODEL_ID };
    const models = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: mock.url, contextWindow: 200_000 }],
    });
    expect(models.status).toBe(200);
  }, 60_000);
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  const open = async () => {
    const res = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {
      approvalMode: "always-ask",
    });
    return ((await res.json()) as SessionCreateResponse).session.sessionId;
  };
  const send = async (id: string, text: string) =>
    expect(
      (await api.post(`/api/sessions/${id}/tasks`, { input: [{ type: "text", text }] })).status,
    ).toBe(202);
  const pending = (id = parent) => t.deps.manager.pendingApprovals(id);
  const ofChild = () => pending().filter((p) => (p.origin?.length ?? 0) > 0);
  const answer = (callId: string, decision: "allow" | "deny", session = parent, id?: string) =>
    api.post(`/api/sessions/${session}/approvals/${callId}`, { decision, id });
  /** The id of the question that this Session's page shows for a subagent's call, or for its own. */
  const questionOf = (child?: string, session = parent): string =>
    pending(session).find((p) => p.origin?.[0] === child)!.id;
  /** Sends `text`, lets the subagent start, and waits until it asks. Its Session's id. */
  const untilItAsks = async (text: string): Promise<string> => {
    const before = ofChild().map((p) => p.origin![0]!);
    const own = () => pending().find((p) => !p.origin?.length);
    await send(parent, text);
    await waitFor(() => own() !== undefined, 20_000);
    expect((await answer(own()!.toolCall.payload.tool_call_id, "allow")).status).toBe(204);
    await waitFor(() => ofChild().length === before.length + 1, 20_000);
    return ofChild()
      .map((p) => p.origin![0]!)
      .find((id) => !before.includes(id))!;
  };
  const spawnCall = () =>
    mock.requests.findLastIndex((r) => JSON.stringify(r.messages?.at(-1)).includes("spawn")) + 1;
  const messagesOf = async (id: string) =>
    (
      (await (await api.get(`/api/sessions/${id}/messages`)).json()) as {
        messages: { type: string; payload: Record<string, unknown> }[];
      }
    ).messages;
  const recordOf = async (id: string) => JSON.stringify(await messagesOf(id));
  const idle = (id: string) => waitFor(() => t.deps.manager.statusOf(id) === "idle", 20_000);
  const asked = () =>
    events.filter((e) => e.type === "approval_request" && (e.origin?.length ?? 0) > 0);
  const closed = () =>
    events.filter((e) => e.type === "approval_closed" && (e.origin?.length ?? 0) > 0);

  /** The server events of one Session's page from now on. */
  const listen = (id: string): ServerEvent[] => {
    const heard: ServerEvent[] = [];
    t.deps.channels.get(id).subscribe((evt) => {
      if (evt.event === "server_event") heard.push(JSON.parse(evt.data) as ServerEvent);
    });
    return heard;
  };

  beforeEach(async () => {
    parent = await open();
    events = listen(parent);
  });

  /** The question stands as it was asked, and an answer to it is the answer. */
  const staysOpenAndRuns = async (child: string) => {
    expect(ofChild()).toHaveLength(1);
    expect(asked()).toHaveLength(1);
    expect(closed()).toEqual([]);
    expect(await recordOf(child)).not.toContain("approval_decision");
    expect((await answer("toolu_same", "allow")).status).toBe(204);
    await idle(child);
    const record = await recordOf(child);
    expect(record).toContain("it-ran\\n");
    expect(record).not.toContain("denied");
    expect(pending()).toEqual([]);
    await idle(parent);
  };

  it("is one of two under the same call id: an answer reaches the one it names", async () => {
    const first = await untilItAsks("spawn aside");
    await idle(parent);
    const second = await untilItAsks("spawn aside");
    await idle(parent);
    expect(ofChild().map((p) => p.origin)).toEqual([[first], [second]]);
    expect(await recordOf(first)).not.toContain("approval_decision");

    const unnamed = await answer("toolu_same", "allow");
    expect(unnamed.status).toBe(409);
    expect(await unnamed.json()).toMatchObject({ error: { code: "approval_ambiguous" } });
    expect((await answer("toolu_same", "allow", parent, "no-such-question")).status).toBe(404);
    expect(pending()).toHaveLength(2);

    expect((await answer("toolu_same", "allow", parent, questionOf(second))).status).toBe(204);
    await idle(second);
    expect(await recordOf(second)).toContain("it-ran\\n");
    expect(ofChild().map((p) => p.origin)).toEqual([[first]]);
    // Whoever answers without a name now may still mean the one that is gone.
    expect((await answer("toolu_same", "allow")).status).toBe(409);
    expect(ofChild().map((p) => p.origin)).toEqual([[first]]);
    // Its own page shows the same question, and it is the only one there.
    expect(questionOf(undefined, first)).toBe(questionOf(first));
    expect((await answer("toolu_same", "deny", first)).status).toBe(204);
    await idle(first);
    expect(await recordOf(first)).toContain("denied by user");
    expect(pending()).toEqual([]);
    await idle(parent);
  });

  /** The commands that ran, in order: each leaves its line in the Workspace, which both share. */
  const ran = async (): Promise<string[]> => {
    const res = await api.get(`/api/sessions/${parent}`);
    const { workspace } = ((await res.json()) as SessionResponse).session;
    const lines = await readFile(path.join(workspace, "ran.log"), "utf8").catch(() => "");
    return lines.split("\n").filter((line) => line !== "");
  };

  /** A subagent in the background and the Session itself ask under the same id. Its Session's id. */
  const bothAsk = async (): Promise<string> => {
    const child = await untilItAsks("spawn aside");
    await idle(parent);
    await send(parent, "run own");
    await waitFor(() => pending().some((p) => !p.origin?.length), 20_000);
    expect(pending().map((p) => p.toolCall.payload.tool_call_id)).toEqual([
      "toolu_same",
      "toolu_same",
    ]);
    return child;
  };

  it("is never answered by a second answer to the Session's own call of the same id", async () => {
    const child = await bothAsk();
    expect((await answer("toolu_same", "allow")).status).toBe(409);
    const own = questionOf();
    expect((await answer("toolu_same", "deny", parent, own)).status).toBe(204);
    expect((await answer("toolu_same", "allow", parent, own)).status).toBe(404);
    expect((await answer("toolu_same", "allow")).status).toBe(409);
    expect(pending().map((p) => p.origin)).toEqual([[child]]);
    expect(await recordOf(child)).not.toContain("approval_decision");
    expect((await answer("toolu_same", "deny", parent, questionOf(child))).status).toBe(204);
    await idle(child);
    await idle(parent);
  });

  it.each([
    { allowed: "own", first: "own" },
    { allowed: "own", first: "subagent" },
    { allowed: "subagent", first: "own" },
    { allowed: "subagent", first: "subagent" },
  ])("runs only what was allowed: $allowed, answered first: $first", async (given) => {
    const child = await bothAsk();
    const ids = { own: questionOf(), subagent: questionOf(child) };
    const twice = async (who: "own" | "subagent") => {
      const decision = given.allowed === who ? "allow" : "deny";
      const both = [0, 1].map(() => answer("toolu_same", decision, parent, ids[who]));
      expect((await Promise.all(both)).map((res) => res.status).sort()).toEqual([204, 404]);
    };
    const unnamed = async (status: number) => {
      const res = await answer("toolu_same", "allow");
      expect(res.status).toBe(status);
      return ((await res.json()) as { error: { message: string } }).error.message;
    };
    expect(await unnamed(409)).toMatch(/question stays open.*Reload the page, or update penguin/);
    expect(pending()).toHaveLength(2);
    await twice(given.first as "own" | "subagent");
    await unnamed(409);
    expect(pending()).toHaveLength(1);
    await twice(given.first === "own" ? "subagent" : "own");
    await unnamed(404);
    await idle(child);
    await idle(parent);
    expect(await ran()).toEqual([given.allowed === "own" ? "own" : "it-ran"]);
  });

  it("stays open when the subagent is sent to the background, and its answer counts", async () => {
    const child = await untilItAsks("spawn");
    const res = await api.post(
      `/api/sessions/${parent}/tool-calls/toolu_${spawnCall()}/background`,
      {},
    );
    expect(res.status).toBe(204);
    await idle(parent);
    await staysOpenAndRuns(child);
  });

  it("stays open when its parent stops waiting for the subagent", async () => {
    const child = await untilItAsks("spawn briefly");
    await idle(parent);
    await staysOpenAndRuns(child);
  });

  /** Nothing is left to answer, anywhere, and nobody is named as the one who refused. */
  const isGone = async (child: string, onChildPage: ServerEvent[], id: string) => {
    await waitFor(() => pending().length === 0, 20_000);
    expect(pending(child)).toEqual([]);
    expect(closed()).toEqual([
      { type: "approval_closed", id, toolCallId: "toolu_same", origin: [child] },
    ]);
    expect(onChildPage.filter((e) => e.type === "approval_closed")).toEqual([
      { type: "approval_closed", id, toolCallId: "toolu_same" },
    ]);
    expect((await answer("toolu_same", "allow")).status).toBe(404);
    await idle(child);
    const record = await recordOf(child);
    expect(record).not.toContain("approval_decision");
    expect(record).not.toContain("denied by user");
    expect(record).not.toContain("it-ran\\n");
    expect((await messagesOf(child)).some((m) => m.payload.type === "abort")).toBe(true);
  };

  it("goes with the run that is stopped", async () => {
    const child = await untilItAsks("spawn");
    const onChildPage = listen(child);
    const id = questionOf(child);
    expect((await api.post(`/api/sessions/${parent}/abort`)).status).toBe(202);
    await idle(parent);
    await isGone(child, onChildPage, id);
  });

  it("goes with the run, and the parent's page hears how the subagent ended", async () => {
    const child = await untilItAsks("spawn");
    const last: string[] = [];
    t.deps.channels.get(parent).subscribe((evt) => {
      if (evt.event !== undefined) return;
      const rec = JSON.parse(evt.data) as { origin?: string[]; payload: { type: string } };
      if (rec.origin?.[0] === child) last.push(rec.payload.type);
    });
    await api.post(`/api/sessions/${parent}/abort`);
    await idle(parent);
    await waitFor(() => last.includes("task_end"), 5_000);
    expect(last.filter((type) => type === "abort" || type === "task_end")).toEqual([
      "abort",
      "task_end",
    ]);
  });

  it("goes with the subagent's own run when only that is stopped", async () => {
    const child = await untilItAsks("spawn aside");
    await idle(parent);
    const onChildPage = listen(child);
    const id = questionOf(child);
    expect((await api.post(`/api/sessions/${child}/abort`)).status).toBe(202);
    await isGone(child, onChildPage, id);
  });

  it.each([
    { mode: "allow-all", move: "is sent to the background", text: "spawn" },
    { mode: "deny-all", move: "is no longer waited for", text: "spawn briefly" },
  ])("waits for its person under $mode since, when the subagent $move", async (given) => {
    const child = await untilItAsks(given.text);
    const res = await api.patch(`/api/sessions/${parent}`, { approvalMode: given.mode });
    expect(res.status).toBe(200);
    if (given.text === "spawn") {
      await api.post(`/api/sessions/${parent}/tool-calls/toolu_${spawnCall()}/background`, {});
    }
    await idle(parent);
    await staysOpenAndRuns(child);
  });

  it("is not the next question of the same subagent, even with one id for both", async () => {
    const child = await untilItAsks("spawn aside");
    await idle(parent);
    const first = questionOf(child);
    expect((await api.post(`/api/sessions/${child}/abort`)).status).toBe(202);
    await idle(child);
    await api.patch(`/api/sessions/${child}`, { approvalMode: "always-ask" });
    await send(child, "run it");
    await waitFor(() => pending(child).length === 1, 20_000);
    // The answer to the first, sent late.
    expect((await answer("toolu_same", "allow", child, first)).status).toBe(404);
    expect((await answer("toolu_same#2", "allow", child, first)).status).toBe(404);
    expect(pending(child)[0]!.toolCall.payload.tool_call_id).toBe("toolu_same#2");
    expect((await api.post(`/api/sessions/${child}/abort`)).status).toBe(202);
    await idle(child);
    expect(await ran()).toEqual([]);
  });

  it("stays with a subagent in the background when its parent's run is stopped", async () => {
    const child = await untilItAsks("spawn aside");
    await idle(parent);
    await send(parent, "spawn");
    await waitFor(() => pending().length === 2, 20_000);
    expect((await api.post(`/api/sessions/${parent}/abort`)).status).toBe(202);
    await idle(parent);
    await staysOpenAndRuns(child);
  });
});
