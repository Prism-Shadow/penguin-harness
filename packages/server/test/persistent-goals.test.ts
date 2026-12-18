/**
 * Persistent goals (PRFC-0016) with a real core Session, the shipped plugins/goal package and a
 * scripted model. The model's edits to the goal file's `status` are made by the test at the
 * moment the model's request arrives, the way the model's own tool call would make them; the
 * work it waits for is a real background command that finishes when the test releases it.
 *
 * - Given a goal that rests on a background evaluation, the run ends, the goal reads `resting`
 *   with what it waits for, and no model request is made until the evaluation reports; the
 *   report starts the next round, which restates the user's updates.
 * - Given a resting goal, a user message is answered by one Task, the goal rests again, the
 *   round does not move, and the message is restated in the round the report starts.
 * - Given a resting goal the user stops, it ends as `cancelled` without a model request, and the
 *   evaluation finishing later starts nothing.
 * - Given a resting goal whose evaluation did not survive a restart, the user's next message
 *   ends it as `aborted` and runs as an ordinary Task, and the message after that does not
 *   revive it.
 * - Given a persistent goal whose budget runs out, one wrap-up round runs and the goal ends as
 *   `budget_limited`.
 * - Given a Session that asks before every tool call, a persistent goal's tool call waits for
 *   the person like any other, and a denied one does not run.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import {
  createAgent,
  installPlugin,
  libraryPlugin,
  saveProjectConfig,
  sessionScratchpadDir,
  userText,
} from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import {
  SessionManager,
  createCoreSessionLoader,
} from "@prismshadow/penguin-library-platform/session-manager";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { makeTempRoot, waitFor } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

/** The texts of a request's last user message. */
function lastUserTexts(request: { messages?: unknown[] }): string[] {
  const last = request.messages?.at(-1) as { content?: Array<{ text?: string }> } | undefined;
  return (last?.content ?? []).map((c) => c.text ?? "");
}

const PROJECT = "p1";
const AGENT = "goal_agent";

/** A background evaluation: waits for the test to create `release`, then prints its result. */
const EVAL_SCRIPT = `
const fs = require("node:fs");
const timer = setInterval(() => {
  if (!fs.existsSync("release")) return;
  clearInterval(timer);
  console.log("candidate A: accuracy 85%, tokens 1200");
}, 20);
`;

describe("persistent goals on a real Session", { timeout: 30_000 }, () => {
  let root: string;
  let workspace: string;
  let mock: MockLLM;
  let db: DatabaseSync;
  let sessions: SessionsRepo;
  let channels: ChannelHub;
  let manager: SessionManager;
  let row: SessionRow;
  let events: ChannelEvent[];
  /** What the model answers per request, and the goal-file `status` it writes while answering. */
  let script: Array<{ reply: MockReply; status?: string }>;

  const goalFile = () =>
    path.join(sessionScratchpadDir(root, PROJECT, AGENT, row.sessionId), "GOAL.json");
  const readGoal = async () =>
    JSON.parse(await fs.readFile(goalFile(), "utf8")) as Record<string, unknown>;

  function newManager(): SessionManager {
    return new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: createCoreSessionLoader(root),
      recorder: { record: async () => {} },
      log: () => {},
      root,
    });
  }

  beforeEach(async () => {
    root = await makeTempRoot();
    script = [];
    mock = await startMockLLM(
      (n) => script[n - 1]?.reply ?? `reply ${n}`,
      (n) => {
        const status = script[n - 1]?.status;
        if (!status) return undefined;
        return readGoal().then((g) =>
          fs.writeFile(goalFile(), JSON.stringify({ ...g, status }, null, 2)),
        );
      },
    );
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          model_id: MOCK_MODEL_ID,
          context_window: 200_000,
          api_key: "sk-mock",
          base_url: mock.url,
        },
      ],
    });
    const agent = await createAgent({ root, projectId: PROJECT, agentId: AGENT });
    await installPlugin(root, PROJECT, AGENT, libraryPlugin("goal")!);
    workspace = path.join(root, "workspace");
    await fs.mkdir(workspace);
    await fs.writeFile(path.join(workspace, "eval.js"), EVAL_SCRIPT);
    const session = await agent.createSession({ workspaceDir: workspace });
    const now = new Date().toISOString();
    row = {
      sessionId: session.sessionId,
      projectId: PROJECT,
      agentId: AGENT,
      modelId: MOCK_MODEL_ID,
      provider: "custom",
      workspace,
      approvalMode: "allow-all",
      title: null,
      createdAt: now,
      lastActiveAt: now,
    };
    db = openDatabase(":memory:");
    sessions = wire(SessionsRepo, { db: db });
    sessions.insert(row);
    channels = new ChannelHub();
    manager = newManager();
    manager.adopt(row, session);
    events = [];
    channels.get(row.sessionId).subscribe((e) => events.push(e));
  });
  afterEach(async () => {
    await manager.shutdown();
    channels.dispose();
    db.close();
    await mock.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  const idle = () => waitFor(() => manager.statusOf(row.sessionId) === "idle", 20_000);
  const goalEvents = () =>
    events
      .filter((e) => e.event === "server_event")
      .map((e) => JSON.parse(e.data) as { type: string; [k: string]: unknown })
      .filter((e) => e.type.startsWith("goal_"));
  const launchEvaluation: MockReply = {
    toolUse: {
      id: "toolu_eval",
      name: "exec_command",
      input: { cmd: `"${process.execPath}" eval.js`, run_in_background: true },
    },
  };
  const release = () => fs.writeFile(path.join(workspace, "release"), "");

  /** Starts a persistent goal whose round 1 launches the evaluation and rests on it. */
  async function restOnEvaluation(budget = -1): Promise<void> {
    script.push(
      { reply: launchEvaluation },
      { reply: "Waiting for candidate A.", status: "resting" },
    );
    await manager.startGoal(row.sessionId, {
      messages: [userText("Improve validation accuracy in at most two candidate attempts.")],
      objective: "Improve validation accuracy in at most two candidate attempts.",
      budget,
      persistent: { timeLimit: 3600 },
    });
    await idle();
    expect(await readGoal()).toMatchObject({ status: "resting", round: 1 });
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_resting", round: 1 });
  }

  it("rests with no model request until the evaluation reports, and the report starts the next round", async () => {
    await restOnEvaluation();
    expect(mock.requests).toHaveLength(2);
    expect(goalEvents().at(-1)).toMatchObject({ awaiting: [expect.stringContaining("eval.js")] });
    expect(manager.restCanEnd(row.sessionId, (await readGoal()).awaiting as never)).toBe(true);

    script.push({ reply: "Candidate A verified; done.", status: "complete" });
    await release();
    await waitFor(() => mock.requests.length === 3, 20_000);
    await idle();
    // The first request after the rest is the woken round: the report, then the goal's message.
    const woken = requestText(mock.requests[2]!);
    expect(woken).toContain("[background_task_done]");
    expect(woken).toContain("accuracy 85%");
    expect(woken).toContain("has reported");
    expect(await readGoal()).toMatchObject({ status: "complete", round: 2, ended: true });
    expect(goalEvents().map((e) => e.type)).toEqual([
      "goal_started",
      "goal_round",
      "goal_resting",
      "goal_round",
      "goal_finished",
    ]);
    expect(goalEvents().at(-1)).toMatchObject({ outcome: "complete", rounds: 2 });
  });

  it("answers a user message during the rest without moving the round, rests again, and restates it", async () => {
    await restOnEvaluation();
    const constraint =
      "How is it going? Also add a constraint: the candidate must use no more tokens than the baseline.";
    script.push({ reply: "Candidate A is still running; noted the token constraint." });
    await manager.startTask(row.sessionId, [userText(constraint)]);
    await idle();
    expect(mock.requests).toHaveLength(3);
    expect(requestText(mock.requests[2]!)).toContain("Answer the user");
    expect(await readGoal()).toMatchObject({
      status: "resting",
      round: 1,
      updates: [{ text: constraint }],
    });
    expect(
      goalEvents()
        .slice(-2)
        .map((e) => e.type),
    ).toEqual(["goal_answering", "goal_resting"]);

    script.push({ reply: "Rejecting A.", status: "complete" });
    await release();
    await waitFor(() => mock.requests.length === 4, 20_000);
    await idle();
    expect(requestText(mock.requests[3]!)).toContain(`1. ${constraint}`);
    expect(await readGoal()).toMatchObject({ status: "complete", round: 2 });
  });

  it("a stop during the rest cancels without a model request, and the late result starts nothing", async () => {
    await restOnEvaluation();
    await expect(manager.stopGoal(row.sessionId)).resolves.toEqual({ stopped: true });
    expect(await readGoal()).toMatchObject({ status: "cancelled", ended: true });
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_finished", outcome: "cancelled" });

    await release();
    // The evaluation still runs to its end; its report was silenced with the goal.
    const live = () => manager.listProcesses(row.sessionId).filter((p) => p.running).length;
    await waitFor(() => live() === 0, 20_000);
    await idle();
    expect(mock.requests).toHaveLength(2);
    expect(goalEvents().filter((e) => e.type === "goal_finished")).toHaveLength(1);
    await expect(manager.stopGoal(row.sessionId)).resolves.toEqual({ stopped: false });
  });

  it("a rest that lost its evaluation in a restart ends as aborted at the next message, which runs as an ordinary Task", async () => {
    await restOnEvaluation();
    // The server restarts: background processes die with it, and a new manager loads the
    // Session from its Trace with nothing running.
    await manager.shutdown();
    manager = newManager();
    events.length = 0;
    expect(manager.restCanEnd(row.sessionId, (await readGoal()).awaiting as never)).toBe(false);

    script.push({ reply: "Hello." });
    await manager.startTask(row.sessionId, [userText("hello")]);
    await idle();
    expect(await readGoal()).toMatchObject({ status: "aborted", ended: true, round: 1 });
    expect(goalEvents()).toEqual([
      expect.objectContaining({ type: "goal_finished", outcome: "aborted" }),
    ]);
    // The message went out alone: no goal message rode behind it.
    expect(lastUserTexts(mock.requests[2]!)).toEqual(["hello"]);

    script.push({ reply: "Hello again." });
    await manager.startTask(row.sessionId, [userText("are you there?")]);
    await idle();
    expect(mock.requests).toHaveLength(4);
    expect(goalEvents()).toHaveLength(1);
    expect((await readGoal()).status).toBe("aborted");
  });

  it("a persistent goal's tool call waits for approval under always-ask, and a denied one does not run", async () => {
    // The mode is read from the row at every decision.
    sessions.updateApprovalMode(row.sessionId, "always-ask");
    script.push(
      { reply: launchEvaluation },
      { reply: "Not allowed; stopping.", status: "blocked" },
    );
    await manager.startGoal(row.sessionId, {
      messages: [userText("Improve validation accuracy.")],
      objective: "Improve validation accuracy.",
      budget: -1,
      persistent: { timeLimit: null },
    });
    await waitFor(() => manager.pendingApprovals(row.sessionId).length === 1, 20_000);
    expect(manager.listProcesses(row.sessionId)).toEqual([]);
    const [pending] = manager.pendingApprovals(row.sessionId);
    manager.decideApproval(row.sessionId, pending!.toolCall.payload.tool_call_id, "deny");
    await idle();
    expect(manager.listProcesses(row.sessionId)).toEqual([]);
    expect(await readGoal()).toMatchObject({ status: "blocked", ended: true });
  });

  it("runs one wrap-up round when the budget is used up, then ends as budget_limited", async () => {
    script.push({ reply: "Working." }, { reply: "Summary of progress." });
    await manager.startGoal(row.sessionId, {
      messages: [userText("Improve validation accuracy.")],
      objective: "Improve validation accuracy.",
      budget: 1,
      persistent: { timeLimit: null },
    });
    await idle();
    expect(mock.requests).toHaveLength(2);
    expect(requestText(mock.requests[1]!)).toContain("reached its token budget");
    expect(await readGoal()).toMatchObject({ status: "budget_limited", round: 2, deadline: null });
    expect(goalEvents().at(-1)).toMatchObject({ outcome: "budget_limited", rounds: 2 });
  });
});
