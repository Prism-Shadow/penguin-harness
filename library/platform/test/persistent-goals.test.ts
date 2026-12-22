/**
 * Persistent goals (PRFC-0032) in the server's session manager, on a fake Session that answers
 * the way core and the goal plugin would: its runs yield a Task's records, its host-triggered
 * hook writes the goal's record. What the plugin decides is tested where it lives (core's
 * persistent-goal-hooks.test.ts), and the whole chain on a real Session in the server package
 * (persistent-goals.test.ts). These scenarios hold the host's timing, on a clock they move.
 *
 * At rest:
 * - Given a run that ends with the goal at rest, the commands it waits for are asked to report,
 *   and the channel last said what GET /goal answers.
 * - Given nobody writes before the deadline, the wrap-up round starts by itself at it, and the
 *   end of the goal silences the work it waited for.
 * - Given a report, the plugin decides while the report is still queued; the Task starts with the
 *   report and the goal's message behind it.
 * - Given the awaited work ends without a report, the goal wakes and the plugin is told so, also
 *   when the user's message is quicker than that wake.
 * - Given the plugin cannot be asked at the deadline, the goal ends as `time_limited` all the
 *   same, without a wrap-up.
 * - Given a change of the Project's models during the rest, the user's message is answered on the
 *   runtime the awaited work runs on; the Session moves to a new one once the goal has ended.
 * - Given a hot update in the middle of a round, the rest that follows is the new generation's to
 *   end: it wakes the goal at the deadline, once.
 *
 * While a Task runs:
 * - Given a limit reached with another request to come, the Task is told once, before that
 *   request; a Task that ends there by itself is told nothing.
 * - Given a Task that goes on regardless, it is cut off after ten more requests, and the plugin
 *   learns first that it was the limit.
 * - Given a deadline that passes while a call waits for an approval, the call is denied and later
 *   ones are not asked about.
 * - Given a compaction inside a Task, the Task is told the goal again, also when a refused
 *   request caused it; one at the Task's end tells nothing.
 * - Given a message that arrives between two Tasks, the next Task gets it as steering; when the
 *   run ends instead, it starts a Task of its own.
 *
 * Ending:
 * - Given the user's stop between two Tasks, the goal ends as `cancelled`; a run that breaks off
 *   there ends it as `aborted`.
 * - Given a report queued just as the user stops the rest, it starts no Task; neither does one
 *   that the goal's last round left unread.
 * - Given a plugin that cannot be asked, the user's stop still ends the goal.
 * - Given a record that is deleted during a rest, the goal ends as `blocked` and the work it
 *   waited for starts nothing.
 * - Given a resting goal, starting another goal stops it first.
 * - Given a round whose run is gone (the server crashed), the next message ends the goal as
 *   `aborted` and runs as an ordinary Task.
 * - Given an ordinary Task and no goal, the goal stop leaves the Task alone.
 * - Given an Agent whose goal package predates persistent goals, starting one is a 409
 *   `goal_plugin_outdated`, and an ordinary goal still starts.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import {
  compactionBegin,
  compactionEnd,
  emptyTokenCounts,
  hookEvent,
  hooksDir,
  requestBegin,
  requestEnd,
  sessionScratchpadDir,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, ApproveFn } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { AgentStateStore } from "@prismshadow/penguin-library-session/runtime/agent-state";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import type { GoalStateView } from "@prismshadow/penguin-library-session/contract";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionManager } from "../src/session-manager.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { makeTempRoot, removeTempRoot } from "./helpers.js";

const HOUR = 3_600_000;
const EVAL = { kind: "command" as const, id: "proc-a", label: "python eval.py A" };

const textOf = (msg: AmspRecord): string => (msg.payload as { text?: string }).text ?? "";
const report = (): AmspRecord =>
  userText("[background_task_done]\nkind: command\nid: proc-a\n[/background_task_done]", "harness");

/** One request of the model: what it called, what it cost, what its calls returned. */
function* request(calls = 0, tokens = 10): Generator<AmspRecord> {
  const counts = { ...emptyTokenCounts(), total: tokens };
  yield requestBegin();
  const ids = Array.from({ length: calls }, (_, i) => `call-${i}`);
  for (const id of ids) yield toolCall({ toolCallId: id, name: "exec_command", arguments: "{}" });
  yield tokenUsage(counts, counts);
  yield requestEnd("completed");
  for (const id of ids) yield toolCallOutput({ toolCallId: id, output: "", status: "completed" });
}

function* compaction(): Generator<AmspRecord> {
  yield compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 });
  yield* request(0);
  yield compactionEnd({ reason: "context", mode: "summarize", status: "completed" });
}

type Run = (opts: { approve: ApproveFn; signal: AbortSignal }) => AsyncGenerator<AmspRecord>;

describe("persistent goals in the session manager", () => {
  let root: string;
  let db: DatabaseSync;
  let channels: ChannelHub;
  let state: AgentStateStore;
  let manager: SessionManager;
  let newGeneration: () => SessionManager;
  let sessionId: string;
  let recordFile: string;
  let events: ChannelEvent[];
  /** What each run does, in order; a run past the list ends at once. */
  let runs: Run[];
  /** The input of every run that started. */
  let inputs: string[][];
  /** Whether core has a Task to steer, and what it was steered with. */
  let taskOpen: boolean;
  let steered: string[];
  /** Every question the plugin was asked, and the ones whose script fails. */
  let asked: Array<Record<string, unknown>>;
  let failing: Set<string>;
  /** How often a runtime was loaded for the Session. */
  let loads: number;
  /** The plugin takes this long to answer a wake. */
  let deciding: Promise<void> | null;
  let working: boolean;
  let notices: AmspRecord[];
  let onNotice: () => void;
  let onState: () => void;
  let reportsAskedOf: string[];
  let silenced: string[];

  const readRecord = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await fs.readFile(recordFile, "utf8")) as Record<string, unknown>;
  const write = async (patch: Record<string, unknown>): Promise<void> => {
    const record = await readRecord().catch(() => ({}));
    await fs.writeFile(recordFile, JSON.stringify({ ...record, ...patch }));
  };

  /** The plugin in miniature: what each question does to the record, and what it answers. */
  async function plugin(prompt: string, extras: Record<string, unknown>) {
    const { action = "start", cause, limit } = extras;
    asked.push({ action, ...(cause ? { cause } : {}), ...(limit ? { limit } : {}) });
    if (failing.has(String(action))) throw new Error("the script failed");
    const now = Date.now();
    switch (action) {
      case "start":
        await write({
          persistent: extras.persistent === true,
          objective: prompt,
          status: "active",
          budget: extras.budget,
          round: 1,
          tokens_used: 0,
          started_at: new Date(now).toISOString(),
          deadline:
            typeof extras.time_limit === "number"
              ? new Date(now + extras.time_limit * 1000).toISOString()
              : null,
          awaiting: [],
        });
        return { context: "round 1" };
      case "wake":
        await deciding;
        if (cause === "user") return { context: "answer the user" };
        await write(
          cause === "deadline"
            ? { status: "wrapping_up", wrap_up: "time", round: 2, awaiting: [] }
            : { status: "active", round: 2, awaiting: [] },
        );
        return { context: `woken: ${String(cause)}` };
      case "limit":
        await write({ status: "wrapping_up", wrap_up: limit });
        return { context: `limit: ${String(limit)}` };
      case "restate":
        return { context: "the goal again" };
      case "cancel":
      case "abandon":
        await write({
          status: action === "cancel" ? "cancelled" : "aborted",
          ended: true,
          ended_at: new Date(now).toISOString(),
        });
        return {};
      default:
        return {};
    }
  }

  /** The stop hook at the end of a Task: it writes the record, then answers on the stream. */
  async function* decides(
    decision: "continue" | "stop",
    patch: Record<string, unknown>,
  ): AsyncGenerator<AmspRecord> {
    taskOpen = false;
    await write(patch);
    const { status, round, tokens_used, budget } = await readRecord();
    const output = { status, round, tokens_used, budget } as Record<string, string | number>;
    yield hookEvent({ hook: "stop", name: "goal", decision, output });
  }
  const rests = () => decides("stop", { status: "resting", awaiting: [EVAL] });
  const ends = (status: string) =>
    decides("stop", { status, ended: true, ended_at: new Date(Date.now()).toISOString() });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    root = await makeTempRoot();
    sessionId = uniqueSessionId();
    const row = sessionRow(sessionId, { projectId: "p1", agentId: "a1" });
    await installGoalPackage("2026.12.22.1");
    recordFile = path.join(sessionScratchpadDir(root, "p1", "a1", sessionId), "GOAL.record.json");
    await fs.mkdir(path.dirname(recordFile), { recursive: true });
    db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db: db });
    sessions.insert(row);
    channels = new ChannelHub();
    state = new AgentStateStore();
    [runs, inputs, steered, asked, notices, reportsAskedOf, silenced] = [
      [],
      [],
      [],
      [],
      [],
      [],
      [],
    ];
    [taskOpen, working, deciding, failing, loads] = [false, true, null, new Set(), 0];
    const session = fakeSession(sessionId, {
      runUserPromptHook: async (_name, prompt, extras) => plugin(prompt, extras ?? {}),
      async *run(input, opts) {
        const run = runs[inputs.length];
        inputs.push(input.map(textOf));
        taskOpen = true;
        try {
          if (run) yield* run(opts as { approve: ApproveFn; signal: AbortSignal });
        } finally {
          taskOpen = false;
        }
      },
      steer: (input) => {
        if (taskOpen) steered.push(...input.map(textOf));
        return taskOpen;
      },
      listBackgroundWork: () => (working ? [{ ...EVAL, reports: true }] : []),
      hasOutstandingBackgroundWork: () => working || notices.length > 0,
      reportBackgroundWork: (refs) => void reportsAskedOf.push(...refs.map((ref) => ref.id)),
      silenceBackgroundWork: (refs) => void silenced.push(...refs.map((ref) => ref.id)),
      onBackgroundNotice: (listener) => void (onNotice = listener),
      onBackgroundState: (listener) => void (onState = listener),
      takeBackgroundNotices: () => notices.splice(0),
      hasPendingBackgroundNotices: () => notices.length > 0,
    });
    newGeneration = () =>
      new SessionManager({
        sessions,
        channels,
        state,
        sources: new SessionSources(),
        loader: {
          load: async () => {
            loads += 1;
            return session;
          },
        },
        recorder: { record: async () => {} },
        log: () => {},
        root,
      });
    manager = newGeneration();
    manager.adopt(row, session);
    events = [];
    channels.get(sessionId).subscribe((e) => events.push(e));
  });
  afterEach(async () => {
    vi.useRealTimers();
    await manager.shutdown();
    channels.dispose();
    db.close();
    await removeTempRoot(root);
  });

  async function installGoalPackage(version: string): Promise<void> {
    const dir = path.join(hooksDir(root, "p1", "a1"), "goal");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "hooks.json"), JSON.stringify({ name: "goal", version }));
  }

  /** The goal's states as the channel gave them, oldest first. */
  const states = (): GoalStateView[] =>
    events
      .filter((e) => e.event === "server_event")
      .map((e) => JSON.parse(e.data) as { type: string; goal: GoalStateView })
      .filter((e) => e.type === "goal_state")
      .map((e) => e.goal);
  const actions = () => asked.map((question) => question.action);

  /** Lets the manager's promises, the file reads and the clock move until `cond` holds. */
  async function until(cond: () => boolean): Promise<void> {
    const start = performance.now();
    while (!cond() && performance.now() - start < 10_000) {
      await vi.advanceTimersByTimeAsync(5);
      await new Promise((r) => setImmediate(r));
    }
    expect(cond()).toBe(true);
  }
  const idle = () => until(() => manager.statusOf(sessionId) === "idle");
  /** Gives whatever might still start the time to do so. */
  async function quiet(): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(5);
      await new Promise((r) => setImmediate(r));
    }
    await idle();
  }

  const start = (goal: { timeLimit?: number; budget?: number } = {}) =>
    manager.startGoal(sessionId, {
      messages: [userText("improve accuracy")],
      objective: "improve accuracy",
      budget: goal.budget ?? -1,
      persistent: { timeLimit: goal.timeLimit ?? null },
    });
  /** Starts a goal whose first round ends at rest on the evaluation. */
  async function restingGoal(): Promise<void> {
    runs.push(() => rests());
    await start({ timeLimit: 3600 });
    await idle();
  }
  /** A gate a run waits at, for the test to act while it does. */
  function gate(): { opened: Promise<void>; open: () => void; reached: () => boolean } {
    let open: () => void = () => {};
    let waiting = false;
    const promise = new Promise<void>((r) => (open = r));
    return {
      get opened() {
        waiting = true;
        return promise;
      },
      open: () => open(),
      reached: () => waiting,
    };
  }

  describe("at rest", () => {
    it("the commands it waits for are asked to report, and the channel and GET /goal agree", async () => {
      await restingGoal();
      expect(reportsAskedOf).toEqual(["proc-a"]);
      expect(states().map((s) => s.status)).toEqual(["active", "resting"]);
      expect(states().at(-1)).toMatchObject({ rounds: 1, persistent: { awaiting: [EVAL.label] } });
      expect(await manager.persistentGoal(sessionId)).toEqual(states().at(-1));
    });

    it("the deadline starts the wrap-up round by itself, and the end silences the awaited work", async () => {
      await restingGoal();
      runs.push(() => ends("time_limited"));
      await vi.advanceTimersByTimeAsync(HOUR - 60_000);
      expect(inputs).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(60_000);
      await until(() => inputs.length === 2);
      await idle();
      expect(inputs[1]).toEqual(["woken: deadline"]);
      expect(states().slice(-2)).toMatchObject([
        { status: "active", persistent: { wrapUp: "time" } },
        { status: "time_limited", rounds: 2, persistent: { endedAt: expect.any(String) } },
      ]);
      expect(silenced).toEqual(["proc-a"]);
    });

    it("a report wakes it, still queued while the plugin decides", async () => {
      await restingGoal();
      const decision = gate();
      deciding = decision.opened;
      runs.push(() => ends("complete"));
      working = false;
      notices.push(report());
      onNotice();
      await until(() => actions().includes("wake"));
      expect(notices).toHaveLength(1);
      expect(manager.isQuiescent(sessionId)).toBe(false);
      decision.open();
      await until(() => inputs.length === 2);
      expect(inputs[1]).toEqual([
        expect.stringContaining("[background_task_done]"),
        "woken: report",
      ]);
      await idle();
    });

    it("work that ends without a report wakes it, and the plugin is told", async () => {
      await restingGoal();
      runs.push(() => ends("complete"));
      working = false;
      onState();
      await until(() => inputs.length === 2);
      expect(inputs[1]).toEqual(["woken: lost"]);
      await idle();
    });

    it("a message quicker than that wake is answered in the new round", async () => {
      await restingGoal();
      runs.push(() => ends("complete"));
      working = false;
      await manager.startTask(sessionId, [userText("use the other dataset")]);
      await idle();
      expect(inputs[1]).toEqual(["use the other dataset", "woken: lost"]);
    });

    it("a deadline the plugin cannot be asked about still ends the goal, and nothing starts", async () => {
      await restingGoal();
      failing.add("wake");
      await vi.advanceTimersByTimeAsync(HOUR);
      await until(() => states().at(-1)?.status === "time_limited");
      await vi.advanceTimersByTimeAsync(HOUR);
      await quiet();
      expect(inputs).toHaveLength(1);
      expect(silenced).toEqual(["proc-a"]);
      expect(await readRecord()).toMatchObject({ status: "time_limited", ended: true });
    });

    it("a change of the Project's models waits until the goal has ended", async () => {
      await restingGoal();
      manager.invalidateProjectRuntimes("p1");
      runs.push(() => rests());
      await manager.startTask(sessionId, [userText("how is it going?")]);
      await idle();
      expect(inputs[1]).toEqual(["how is it going?", "answer the user"]);
      expect(loads).toBe(0);
      await manager.stopGoal(sessionId);
      await manager.startTask(sessionId, [userText("hello")]);
      await idle();
      expect(loads).toBe(1);
    });

    it("after a hot update in the middle of the round, the new generation ends the rest, once", async () => {
      const round = gate();
      runs.push(async function* () {
        await round.opened;
        yield* rests();
      });
      runs.push(() => ends("time_limited"));
      await start({ timeLimit: 3600 });
      await until(round.reached);
      manager.detach();
      manager = newGeneration();
      round.open();
      await idle();
      expect(await manager.persistentGoal(sessionId)).toMatchObject({ status: "resting" });
      await vi.advanceTimersByTimeAsync(HOUR);
      await until(() => inputs.length === 2);
      await quiet();
      expect(asked.filter((q) => q.action === "wake")).toEqual([
        { action: "wake", cause: "deadline" },
      ]);
    });
  });

  describe("while a Task runs", () => {
    it("a reached budget is told once, before the next request", async () => {
      runs.push(async function* () {
        yield* request(1, 60);
        expect(steered).toEqual([]);
        yield* request(1, 60);
        expect(steered).toEqual(["limit: budget"]);
        yield* request(1, 60);
        yield* ends("budget_limited");
      });
      await start({ budget: 100 });
      await idle();
      expect(steered).toEqual(["limit: budget"]);
      expect(states().map((s) => s.used)).toEqual([0, 60, 120, 120, 180, 0]);
    });

    it("a Task that ends at the limit by itself is told nothing", async () => {
      runs.push(async function* () {
        yield* request(0, 150);
        yield* ends("budget_limited");
      });
      await start({ budget: 100 });
      await idle();
      expect(actions()).toEqual(["start"]);
    });

    it("a Task that goes on is cut off after ten more requests, once the plugin knows why", async () => {
      let made = 0;
      let stoppedAt: unknown[] = [];
      runs.push(async function* ({ signal }) {
        for (; !signal.aborted; made += 1) yield* request(1, 60);
        stoppedAt = actions();
        yield* ends("budget_limited");
      });
      await start({ budget: 100 });
      await idle();
      // Two requests reached the budget; ten more were its allowance.
      expect(made).toBe(12);
      expect(stoppedAt).toEqual(["start", "limit", "cut_off"]);
    });

    it.each([
      ["the Task's own call", []],
      ["a call of a subagent it waits for", ["session-child"]],
    ])(
      "a deadline that passes during an approval denies %s, and nobody is asked again",
      async (_case, origin) => {
        const decisions: string[] = [];
        const call = () =>
          toolCall({ toolCallId: "call-0", name: "exec_command", arguments: "{}" });
        const asks = () => ({ ...call(), ...(origin.length > 0 ? { origin } : {}) });
        db.exec("UPDATE sessions SET approval_mode = 'always-ask'");
        runs.push(async function* ({ approve }) {
          yield requestBegin();
          yield call();
          decisions.push(String(await approve(asks())));
          yield toolCallOutput({ toolCallId: "call-0", output: "denied", status: "completed" });
          decisions.push(String(await approve(asks())));
          yield* ends("time_limited");
        });
        await start({ timeLimit: 60 });
        await until(() => manager.pendingApprovals(sessionId).length === 1);
        await vi.advanceTimersByTimeAsync(60_000);
        await idle();
        expect(decisions).toEqual(["deny", "deny"]);
        expect(steered).toEqual(["limit: time"]);
      },
    );

    it("a compaction inside the Task brings the goal back; one at its end does not", async () => {
      runs.push(async function* () {
        yield* request(1);
        yield* compaction();
        expect(steered).toEqual(["the goal again"]);
        yield* request(0);
        yield* compaction();
        yield* ends("complete");
      });
      await start();
      await idle();
      expect(steered).toEqual(["the goal again"]);
      expect(states().at(-1)).toMatchObject({ status: "complete" });
    });

    it("a compaction that a refused request caused brings the goal back too", async () => {
      runs.push(async function* () {
        yield requestBegin();
        yield requestEnd("retryable", { errorCode: "rejected" });
        yield* compaction();
        yield* request(0);
        yield* ends("complete");
      });
      await start();
      await idle();
      expect(steered).toEqual(["the goal again"]);
    });

    it.each([
      ["the next Task gets it as steering", true],
      ["it starts a Task of its own when the run ends instead", false],
    ])("a message between two Tasks: %s", async (_case, goesOn) => {
      const between = gate();
      runs.push(async function* () {
        yield* request(1);
        taskOpen = false;
        await between.opened;
        if (goesOn) {
          yield* decides("continue", { round: 2 });
          taskOpen = true;
          yield* request(1);
        }
        yield* ends("complete");
      });
      await start();
      await until(between.reached);
      const words = "use fewer tokens";
      manager.steer(sessionId, [userText(words)], { text: words, images: [], files: [] });
      expect(manager.pendingFollowUpCount(sessionId)).toBe(1);
      between.open();
      await until(() => steered.length + inputs.length === 2);
      await quiet();
      expect(steered).toEqual(goesOn ? [words] : []);
      expect(inputs.slice(1)).toEqual(goesOn ? [] : [[words]]);
      expect(manager.pendingFollowUpCount(sessionId)).toBe(0);
    });
  });

  describe("ending", () => {
    it.each([
      ["the user's stop", "cancelled", () => manager.stopGoal(sessionId)],
      ["a run that breaks off", "aborted", async () => {}],
    ])("%s between two Tasks ends it as %s", async (_case, ending, act) => {
      const between = gate();
      runs.push(async function* () {
        yield* decides("continue", { round: 2 });
        await between.opened;
      });
      await start();
      await until(between.reached);
      await act();
      between.open();
      await idle();
      expect(await readRecord()).toMatchObject({ status: ending, ended: true });
      expect(states().at(-1)).toMatchObject({ status: ending, rounds: 2 });
    });

    it("a report queued just as the user stops the rest starts no Task", async () => {
      await restingGoal();
      notices.push(report());
      const stopping = manager.stopGoal(sessionId);
      onNotice();
      expect(await stopping).toEqual({ stopped: true });
      await quiet();
      expect(inputs).toHaveLength(1);
      expect(notices).toEqual([]);
      expect(actions()).toEqual(["start", "cancel"]);
      expect(states().at(-1)).toMatchObject({ status: "cancelled" });
    });

    it("a report the last round left unread starts no Task", async () => {
      runs.push(async function* () {
        notices.push(report());
        yield* ends("complete");
      });
      await start();
      await quiet();
      expect(inputs).toHaveLength(1);
      expect(notices).toEqual([]);
    });

    it("the user's stop holds when the plugin cannot be asked", async () => {
      await restingGoal();
      failing.add("cancel");
      expect(await manager.stopGoal(sessionId)).toEqual({ stopped: true });
      expect(await readRecord()).toMatchObject({ status: "cancelled", ended: true });
      expect(states().at(-1)).toMatchObject({ status: "cancelled" });
      expect(silenced).toEqual(["proc-a"]);
    });

    it.each([
      ["the report", async () => onNotice()],
      ["the user's stop", () => manager.stopGoal(sessionId)],
    ])(
      "a record deleted during the rest ends the goal at %s, and the awaited work starts nothing",
      async (_case, act) => {
        await restingGoal();
        await fs.rm(recordFile);
        notices.push(report());
        await act();
        await until(() => states().at(-1)?.status === "blocked");
        await quiet();
        expect(inputs).toHaveLength(1);
        expect(silenced).toEqual(["proc-a"]);
      },
    );

    it("another goal stops the resting one first", async () => {
      await restingGoal();
      const objective = "write the report";
      await manager.startGoal(sessionId, {
        messages: [userText(objective)],
        objective,
        budget: -1,
      });
      await idle();
      expect(actions()).toEqual(["start", "cancel", "start"]);
      expect(states().at(-1)).toMatchObject({ status: "cancelled" });
      expect(silenced).toEqual(["proc-a"]);
    });

    it("a round whose run is gone ends as aborted at the next message, which runs as an ordinary Task", async () => {
      await plugin("improve accuracy", { persistent: true, budget: -1 });
      expect(await manager.persistentGoal(sessionId)).toMatchObject({ status: "aborted" });
      await manager.startTask(sessionId, [userText("hello")]);
      await idle();
      expect(inputs).toEqual([["hello"]]);
      expect(await readRecord()).toMatchObject({ status: "aborted", ended: true });
      await manager.startTask(sessionId, [userText("and again")]);
      await idle();
      expect(actions()).toEqual(["start", "abandon"]);
    });

    it("the goal stop leaves an ordinary Task alone", async () => {
      const task = gate();
      runs.push(async function* () {
        await task.opened;
      });
      await manager.startTask(sessionId, [userText("hello")]);
      await until(task.reached);
      expect(await manager.stopGoal(sessionId)).toEqual({ stopped: false });
      expect(manager.statusOf(sessionId)).toBe("running");
      task.open();
      await idle();
    });
  });

  it("a goal package older than persistent goals refuses one, and still starts an ordinary goal", async () => {
    await installGoalPackage("2026.11.29.1");
    await expect(start({ timeLimit: 60 })).rejects.toMatchObject({
      status: 409,
      code: "goal_plugin_outdated",
    });
    expect(asked).toEqual([]);
    await manager.startGoal(sessionId, {
      messages: [userText("improve accuracy")],
      objective: "improve accuracy",
      budget: -1,
    });
    await idle();
    expect(actions()).toEqual(["start"]);
  });
});
