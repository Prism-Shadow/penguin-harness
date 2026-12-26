/**
 * The approval mode of a subagent's Session. While its parent runs it, its calls ask on the parent;
 * but it is a Session of its own too: a person or `penguin session input` can send it a Task, a
 * `penguin run` inside it starts a Session on its mode, and it can be copied. None of those may run
 * looser than the Session that spawned it.
 *
 * Real core Sessions on the loopback model (live-session.ts), a database file, and a server restart
 * where the point is what the disk remembers.
 *
 * - Given an always-ask Session that spawned a subagent, the subagent's Session reads always-ask, a
 *   Task sent to it waits for a person, and a copy of it is an always-ask Session.
 * - Given the person changes the parent's mode, before or after a restart, the subagent's Session is
 *   on the new one.
 * - Given a subagent's Session, a stricter mode of its own is kept whatever its parent's becomes,
 *   and decides its calls while the parent runs it; a looser one than its parent's is refused 409
 *   `approval_follows_parent` and nothing is stored.
 * - Given a subagent that spawned one itself, the last one follows both above it.
 * - Given a row written before rows named the parent (`allow-all`, no parent), the Session reads the
 *   mode of the parent whose Trace names it, and the stored mode stays as it was.
 * - Given such a row whose parent is gone, the Session asks, until a person gives it a mode.
 * - Given a row that names a parent which is no longer there, or parents that lead back to it, or
 *   more of them than any real chain has, the Session asks, whatever its own row says.
 * - Given a Session a person opened, a parent is never looked for: it stays on its own mode.
 * - Given an allow-all Session that sends another Session's subagent a Task, the subagent asks on
 *   its own Session, which no list shows: the sender is told so at once, and where, and so again
 *   when it looks at the subagent later.
 * - Given such a Task that outlives the sender's own, the sender is told how it ended, once: with
 *   the subagent's answer when a person allowed the call, and that it was stopped when a person
 *   stopped it. It is so whether the subagent's Session runs on its own or inside its parent, which
 *   is told nothing. A Task the sender stopped itself is not reported to it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalMode,
  ProjectCreateResponse,
  SessionCreateResponse,
  SessionInfo,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, restartTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const PROJECT = "kin-modes";
const AGENT_URL = `/api/projects/${PROJECT}/agents/default_agent`;

/**
 * "spawn" makes the model start a subagent ("spawn behind" in the background), "continue <id>" send
 * one to look, "poll <id>" see what one said, "stop <id>" stop one, "look" run a command; anything
 * else it answers.
 */
function script(request: { messages?: unknown[] } | undefined, n: number) {
  const last = JSON.stringify(request?.messages?.at(-1) ?? "");
  const call = (name: string, input: Record<string, unknown>) => ({
    toolUse: { id: `toolu_${n}`, name, input },
  });
  if (last.includes("tool_result")) return "Done.";
  if (last.includes("spawn")) {
    const behind = last.includes("spawn behind") ? { run_in_background: true } : {};
    return call("run_subagent", { description: "d", prompt: "Answer.", ...behind });
  }
  const [, child] = /continue (session-[\w-]+)/.exec(last) ?? [];
  if (child) return call("input_subagent", { subagent_id: child, prompt: "look" });
  const [, polled] = /poll (session-[\w-]+)/.exec(last) ?? [];
  if (polled) return call("input_subagent", { subagent_id: polled });
  const [, stopped] = /stop (session-[\w-]+)/.exec(last) ?? [];
  if (stopped) return call("input_subagent", { subagent_id: stopped, abort: true });
  if (last.includes("look")) return call("exec_command", { description: "d", cmd: "true" });
  return "Done.";
}

describe("a subagent's Session's approval mode", { timeout: 30_000 }, () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let mock: MockLLM;
  let parent: string;
  let child: string;

  let cookie: string;

  const restart = async () => {
    t = await restartTestApp(t, { titles: { maybeGenerate: () => {} } });
    api = apiClient(t.app, cookie);
  };

  beforeAll(async () => {
    mock = await startMockLLM((n) => script(mock.requests[n - 1], n));
    t = await createTestApp({ titles: { maybeGenerate: () => {} }, durableDatabase: true });
    ({ cookie } = await provisionUser(t.app, "kin"));
    api = apiClient(t.app, cookie);
    const created = (await (
      await api.post("/api/projects", { projectId: PROJECT, name: "modes" })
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

  const info = async (id: string): Promise<SessionInfo> =>
    ((await (await api.get(`/api/sessions/${id}`)).json()) as { session: SessionInfo }).session;
  const mode = async (id: string) => (await info(id)).approvalMode;
  const pick = (id: string, approvalMode: ApprovalMode) =>
    api.patch(`/api/sessions/${id}`, { approvalMode });
  const pending = (id: string) => t.deps.manager.pendingApprovals(id);
  const task = async (id: string, text: string) =>
    expect(
      (await api.post(`/api/sessions/${id}/tasks`, { input: [{ type: "text", text }] })).status,
    ).toBe(202);
  /** Runs a Task to its end, allowing what it asks. */
  const run = async (id: string, text: string) => {
    await task(id, text);
    await waitFor(() => {
      for (const { toolCall } of pending(id))
        t.deps.manager.decideApproval(id, toolCall.payload.tool_call_id, "allow");
      return t.deps.manager.statusOf(id) === "idle";
    }, 20_000);
  };
  const childrenOf = async (id: string) =>
    (
      (await (await api.get(`/api/sessions/${id}/subagents`)).json()) as {
        items: { sessionId: string }[];
      }
    ).items.map((item) => item.sessionId);
  /** The columns as they are on disk. */
  const stored = (id: string) =>
    t.deps.db.prepare("SELECT * FROM sessions WHERE session_id = ?").get(id) as {
      approval_mode: string;
      parent_session_id: string | null;
    };
  /** A row as a server without `parent_session_id` left it. */
  const forgetParent = (id: string) =>
    t.deps.db
      .prepare(
        "UPDATE sessions SET parent_session_id = NULL, approval_mode = 'allow-all' WHERE session_id = ?",
      )
      .run(id);

  beforeEach(async () => {
    const res = await api.post(`${AGENT_URL}/sessions`, { approvalMode: "always-ask" });
    parent = ((await res.json()) as SessionCreateResponse).session.sessionId;
    await run(parent, "spawn");
    [child] = (await childrenOf(parent)) as [string];
  });

  it("is its parent's: a Task sent to it asks, and a copy of it is on the same mode", async () => {
    expect(await mode(child)).toBe("always-ask");
    const { messages } = (await (await api.get(`/api/sessions/${child}/messages`)).json()) as {
      messages: { type: string; payload: { role?: string }; tracePosition?: object }[];
    };
    const position = messages.findLast((m) => m.payload.role === "assistant")!.tracePosition;
    const copy = await api.post(`/api/sessions/${child}/fork`, { position });
    expect(copy.status).toBe(201);
    const { session } = (await copy.json()) as SessionCreateResponse;
    expect(session.approvalMode).toBe("always-ask");
    expect(await mode(session.sessionId)).toBe("always-ask");

    await task(child, "look");
    await waitFor(() => pending(child).length === 1, 20_000);
    await api.post(`/api/sessions/${child}/abort`);
    await waitFor(() => t.deps.manager.statusOf(child) === "idle", 20_000);
  });

  it("follows a later change of its parent's, after a restart too", async () => {
    expect((await pick(parent, "allow-all")).status).toBe(200);
    expect(await mode(child)).toBe("allow-all");
    await run(child, "look");
    await restart();
    expect((await pick(parent, "read-only")).status).toBe(200);
    expect(await mode(child)).toBe("read-only");
    await task(child, "look");
    await waitFor(() => pending(child).length === 1, 20_000);
    await api.post(`/api/sessions/${child}/abort`);
    await waitFor(() => t.deps.manager.statusOf(child) === "idle", 20_000);
  });

  it("may be stricter than its parent's, never looser", async () => {
    const refused = await pick(child, "read-only");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "approval_follows_parent" } });
    expect((await pick(child, "deny-all")).status).toBe(200);
    expect(await mode(child)).toBe("deny-all");
    await pick(parent, "allow-all");
    expect(await mode(child)).toBe("deny-all");
    await run(parent, `continue ${child}`);
    const messages = await (await api.get(`/api/sessions/${child}/messages`)).text();
    expect(messages).toContain("Tool call denied by user.");
    // Its own choice taken back, it follows its parent again.
    expect((await pick(child, "allow-all")).status).toBe(200);
    await pick(parent, "always-ask");
    expect(await mode(child)).toBe("always-ask");
  });

  it("follows every Session above it", async () => {
    await run(child, "spawn");
    const [grandchild] = (await childrenOf(child)) as [string];
    expect(await mode(grandchild)).toBe("always-ask");
    await pick(parent, "allow-all");
    expect(await mode(grandchild)).toBe("allow-all");
    await pick(child, "read-only");
    expect(await mode(grandchild)).toBe("read-only");
    await pick(parent, "deny-all");
    expect(await mode(grandchild)).toBe("deny-all");
  });

  it("is found from the parent's Trace when the row is from before rows named the parent", async () => {
    forgetParent(child);
    await restart();
    // The first thing that reaches it is a Task, not a page that reads it.
    await task(child, "look");
    await waitFor(() => pending(child).length === 1, 20_000);
    await api.post(`/api/sessions/${child}/abort`);
    await waitFor(() => t.deps.manager.statusOf(child) === "idle", 20_000);
    expect(await mode(child)).toBe("always-ask");
    expect(stored(child)).toMatchObject({ approval_mode: "allow-all", parent_session_id: parent });
    await pick(parent, "allow-all");
    expect(await mode(child)).toBe("allow-all");
  });

  it("asks when nobody knows the parent any more, until a person gives it a mode", async () => {
    forgetParent(child);
    // Gone with its files, as a deleted Agent's Sessions are: a Trace left would be adopted again.
    await t.deps.traceService.deleteSessionTraces(PROJECT, "default_agent", parent);
    t.deps.db.prepare("DELETE FROM sessions WHERE session_id = ?").run(parent);
    await restart();
    expect(await mode(child)).toBe("always-ask");
    expect(stored(child).approval_mode).toBe("allow-all");
    expect((await pick(child, "allow-all")).status).toBe(200);
    expect(await mode(child)).toBe("allow-all");
  });

  /** Names a Session's parent in its row, as spawning it does. */
  const setParent = (id: string, above: string) =>
    t.deps.db
      .prepare("UPDATE sessions SET parent_session_id = ? WHERE session_id = ?")
      .run(above, id);

  it("asks when the parent its row names is gone", async () => {
    await pick(parent, "allow-all");
    expect(await mode(child)).toBe("allow-all");
    await t.deps.traceService.deleteSessionTraces(PROJECT, "default_agent", parent);
    t.deps.db.prepare("DELETE FROM sessions WHERE session_id = ?").run(parent);
    expect(stored(child)).toMatchObject({ approval_mode: "allow-all", parent_session_id: parent });
    expect(await mode(child)).toBe("always-ask");
  });

  it("asks when its parents lead back to it, or are too many to be real", async () => {
    await pick(parent, "allow-all");
    setParent(parent, child);
    expect(await mode(child)).toBe("always-ask");
    expect(await mode(parent)).toBe("always-ask");

    const chain: string[] = [];
    for (let i = 0; i < 10; i++) {
      const res = await api.post(`${AGENT_URL}/sessions`, { approvalMode: "allow-all" });
      chain.push(((await res.json()) as SessionCreateResponse).session.sessionId);
      if (i > 0) setParent(chain[i]!, chain[i - 1]!);
    }
    expect(await mode(chain[8]!)).toBe("allow-all");
    expect(await mode(chain[9]!)).toBe("always-ask");
  });

  it("tells another Session that sent it a Task, and then asks, that it waits for a person", async () => {
    const res = await api.post(`${AGENT_URL}/sessions`, { approvalMode: "allow-all" });
    const sender = ((await res.json()) as SessionCreateResponse).session.sessionId;
    // The message goes out without a wait, so its answer comes before the question.
    await run(sender, `continue ${child}`);
    await waitFor(() => pending(child).length === 1);

    await run(sender, `poll ${child}`);
    const told = JSON.stringify(mock.requests.at(-1)?.messages?.at(-1));
    expect(told).toContain(child);
    expect(told).toContain("approve");
    expect(pending(child)).toHaveLength(1);
    expect(pending(sender)).toEqual([]);
    await api.post(`/api/sessions/${child}/abort`);
    await waitFor(() => t.deps.manager.statusOf(child) === "idle", 20_000);
  });

  describe("a Task that outlives the Task of the Session that sent it", () => {
    let sender: string;
    beforeEach(async () => {
      const res = await api.post(`${AGENT_URL}/sessions`, { approvalMode: "allow-all" });
      sender = ((await res.json()) as SessionCreateResponse).session.sessionId;
    });
    /** What each Session was told of a background Task's end, as its model read it. */
    const reports = () =>
      mock.requests.flatMap((request) => {
        const said = JSON.stringify(request.messages?.at(-1) ?? "");
        return said.includes("Background subagent ") && said.includes(child) ? [said] : [];
      });
    const settled = () =>
      waitFor(
        () => [sender, child, parent].every((id) => t.deps.manager.statusOf(id) === "idle"),
        20_000,
      );
    const allow = (id: string) => {
      const [{ toolCall }] = pending(id) as [ReturnType<typeof pending>[number]];
      expect(t.deps.manager.decideApproval(id, toolCall.payload.tool_call_id, "allow")).toBe(true);
    };

    it("is reported to the sender with the answer, once", async () => {
      await run(sender, `continue ${child}`);
      expect(reports()).toEqual([]);
      allow(child);
      await waitFor(() => reports().length > 0, 20_000);
      await settled();
      const [said, ...more] = reports();
      expect(more).toEqual([]);
      expect(said).toContain("Background subagent finished: `look`");
      expect(said).toContain("Done.");
    });

    it("is reported by a subagent that its parent holds, to the sender alone", async () => {
      await run(parent, "spawn behind");
      child = (await childrenOf(parent)).find((id) => id !== child)!;
      await settled();
      const before = reports().length;
      await run(sender, `continue ${child}`);
      allow(parent);
      await waitFor(() => reports().length > before, 20_000);
      await settled();
      expect(reports().slice(before)).toHaveLength(1);
      expect(reports().at(-1)).toContain("Background subagent finished: `look`");
    });

    it("is reported as stopped when a person stops it", async () => {
      await run(sender, `continue ${child}`);
      await api.post(`/api/sessions/${child}/abort`);
      await waitFor(() => reports().length > 0, 20_000);
      await settled();
      expect(reports()).toHaveLength(1);
      expect(reports()[0]).toContain("Background subagent stopped: `look`");
    });

    it("is not reported when the sender stopped it", async () => {
      await run(sender, `continue ${child}`);
      await run(sender, `stop ${child}`);
      await settled();
      expect(pending(child)).toEqual([]);
      expect(reports()).toEqual([]);
    });
  });

  it("leaves a Session a person opened on its own mode", async () => {
    await pick(parent, "allow-all");
    await restart();
    expect(await mode(parent)).toBe("allow-all");
    await run(parent, "look");
    expect(stored(parent)).toMatchObject({ approval_mode: "allow-all", parent_session_id: null });
  });
});
