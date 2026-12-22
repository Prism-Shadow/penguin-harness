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
 *   function's name), both questions stay open; an answer says which one it means, and one that
 *   does not is refused (409).
 * - Given a subagent in the background, stopping its parent's run leaves its question open.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ProjectCreateResponse,
  ServerEvent,
  SessionCreateResponse,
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
  if (last.includes("run it"))
    return {
      toolUse: {
        id: "toolu_same",
        name: "exec_command",
        input: { description: "d", cmd: "echo it-ran" },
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
  const answer = (callId: string, decision: "allow" | "deny", id = parent, origin?: string[]) =>
    api.post(`/api/sessions/${id}/approvals/${callId}`, { decision, origin });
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

  beforeEach(async () => {
    parent = await open();
    events = [];
    const heard = events;
    t.deps.channels.get(parent).subscribe((evt) => {
      if (evt.event === "server_event") heard.push(JSON.parse(evt.data) as ServerEvent);
    });
  });

  /** The question stands as it was asked, and an answer to it is the answer. */
  const staysOpenAndRuns = async (child: string) => {
    expect(ofChild()).toHaveLength(1);
    expect(asked()).toHaveLength(1);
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
    expect((await answer("toolu_same", "allow", parent, ["session-ghost"])).status).toBe(404);
    expect(pending()).toHaveLength(2);

    expect((await answer("toolu_same", "allow", parent, [second])).status).toBe(204);
    await idle(second);
    expect(await recordOf(second)).toContain("it-ran\\n");
    expect(ofChild().map((p) => p.origin)).toEqual([[first]]);
    // From the subagent's own page its call is the Session's own.
    expect((await answer("toolu_same", "deny", first)).status).toBe(204);
    await idle(first);
    expect(await recordOf(first)).toContain("denied by user");
    expect(pending()).toEqual([]);
    await idle(parent);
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
