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
 * - Given the awaited work ends without a report, or one piece of it while another still runs, the
 *   goal wakes and the plugin is told so, also when the user's message is quicker than that wake.
 *   Work whose report is queued is not lost, whoever comes first.
 * - Given the plugin cannot be asked at the deadline, the goal ends as `time_limited` all the
 *   same, without a wrap-up.
 * - Given the user's message, the plugin is told their own words, without the product's marker
 *   blocks and with a word for an image; a schedule's prompt has none of theirs.
 * - Given a change of the Project's models during the rest, the user's message is answered on the
 *   runtime the awaited work runs on; the Session moves to a new one once the goal has ended.
 * - Given a hot update in the middle of a round, the rest that follows is the new generation's to
 *   end: it wakes the goal at the deadline, once, also when that passed between the two.
 * - Given a computer that sleeps past the deadline, its timers standing still, the goal wraps up
 *   within a minute of waking.
 * - Given a shutdown while the plugin is asked about a message, its Task begins cut off: the Session
 *   takes the message, and the goal rests on.
 * - Given an answer to a message that breaks off without the stop hook, as in a shutdown, the goal
 *   rests on; the user's stop of it ends the goal.
 * - Given a schedule's prompt, its Task is under none of the goal's limits and its Tokens are not
 *   the goal's, until a report the goal waits for or the user's message reaches it.
 *
 * While a Task runs:
 * - Given a limit reached with another request to come, the Task is told once, before that
 *   request; a Task that ends there by itself is told nothing.
 * - Given a Task that goes on regardless, it is cut off after ten more requests, and the plugin
 *   learns first that it was the limit; when it cannot be told, the goal ends by the limit anyway.
 * - Given a deadline that passes while the Task's call waits for an approval, the call is denied and
 *   later ones are not asked about. A subagent's question stays, and later ones are asked.
 * - Given a limit reached in a Task, told to it yet or not, or a wrap-up round, a call that may
 *   start work is refused before anybody is asked, even one that the Agent's settings call
 *   read-only; reading, writing files, and waiting for or stopping what runs are not.
 * - Given a compaction inside a Task, the Task is told the goal again before its next request,
 *   also when a refused request caused it, or when only a message that has just come in makes the
 *   Task go on; one at the Task's end tells nothing. A script that failed then is asked again.
 * - Given a limit reached before such a compaction or by it, one message tells the Task both:
 *   the one that waited to be delivered is taken back, and written anew for the new context.
 * - Given a message that arrives between two Tasks, the next Task gets it as steering; when the
 *   run ends instead, it starts a Task of its own. So it does with one that a Task took at its very
 *   end and did not deliver.
 *
 * Ending:
 * - Given the user's stop between two Tasks, the goal ends as `cancelled`; a run that breaks off
 *   there ends it as `aborted`.
 * - Given either of the user's stops as the goal comes to rest, while the stop hook decides or
 *   before the run has ended, the goal ends as `cancelled`.
 * - Given a report queued just as the user stops the rest, it starts no Task; neither does one
 *   that the goal's last round left unread.
 * - Given a report owed since before the goal, it starts an ordinary Task once the goal is over.
 * - Given a goal the user stopped, the next Task is told, once, that it is over, also when the
 *   Session has moved to a new runtime since; one the model ended itself is not told again.
 * - Given a plugin that cannot be asked, the user's stop still ends the goal.
 * - Given a record that is deleted during a rest, the goal ends as `blocked` and the work it
 *   waited for starts nothing.
 * - Given a resting goal, another one that starts ends it; one that is refused leaves it be.
 * - Given a schedule's prompt answered during the rest, what it started reports as usual once the
 *   goal is over, and what the goal starts after it does not.
 * - Given a round whose run is gone (the server crashed), the next message ends the goal as
 *   `aborted` and runs as an ordinary Task; a report of the goal's own ends it and starts none; the
 *   unfinished turn sent again ends it too and is told so, and goes on with a goal at rest that a
 *   report can wake.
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
  imageUrlMessage,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionScratchpadDir,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, ApproveFn, PreToolUseFn } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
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
const report = (id = EVAL.id): AmspRecord =>
  userText(`[background_task_done]\nkind: command\nid: ${id}\n[/background_task_done]`, "harness");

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

/** The first record of the context a compaction has opened. */
const opening = sessionMeta({
  session_id: "s",
  model_id: "m",
  provider: "custom",
  model_context_window: 1000,
  system_prompt: "sys",
  agent_state: "/root/p1/a1/agent_state",
  workspace: "/tmp/w",
  source: "user",
});

/** A compaction; `goesOn` when the Task then uses the context that it has opened. */
function* compaction(goesOn = true): Generator<AmspRecord> {
  yield compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 });
  yield* request(0);
  yield compactionEnd({ reason: "context", mode: "summarize", status: "completed" });
  if (goesOn) yield opening;
}

interface RunOptions {
  approve: ApproveFn;
  signal: AbortSignal;
  preToolUse?: PreToolUseFn;
}
type Run = (opts: RunOptions) => AsyncGenerator<AmspRecord>;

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
  /** The user's words the plugin was given with each message to a goal at rest. */
  let written: string[];
  /** How often a runtime was loaded for the Session. */
  let loads: number;
  /** The plugin takes this long to answer a wake. */
  let deciding: Promise<void> | null;
  let working: boolean;
  /** Work that runs besides the evaluation. */
  let others: Array<{ kind: "command" | "subagent"; id: string; label: string }>;
  /** Whether a turn waits to be sent again. */
  let unfinished: boolean;
  let notices: AmspRecord[];
  let onNotice: () => void;
  let onState: () => void;
  /** Whether every end of background work is reported, as the host asked last. */
  let everyEnd: boolean;
  /** What each silencing picked: whether a report owed since then is taken back. */
  let silenced: Array<(owedSince: number) => boolean>;
  /** What the plugin waits for before it answers, if anything. */
  let asking: ReturnType<typeof gate> | null = null;

  const readRecord = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await fs.readFile(recordFile, "utf8")) as Record<string, unknown>;
  const write = async (patch: Record<string, unknown>): Promise<void> => {
    const record = await readRecord().catch(() => ({}));
    await fs.writeFile(recordFile, JSON.stringify({ ...record, ...patch }));
  };

  /** The plugin in miniature: what each question does to the record, and what it answers. */
  async function plugin(prompt: string, extras: Record<string, unknown>) {
    const { action = "start", cause, limit, retried } = extras;
    asked.push({
      action,
      ...(cause ? { cause } : {}),
      ...(limit ? { limit } : {}),
      ...(retried ? { retried } : {}),
    });
    if (cause === "user") written.push(prompt);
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
          own: [{ from: new Date(now).toISOString(), to: null }],
        });
        return { context: "round 1" };
      case "wake":
        await deciding;
        if (cause === "user") {
          // Somebody else's message has no words of the user's (persistent.mjs, wake).
          const { own } = (await readRecord()) as { own: Array<{ to: string | null }> };
          if (!prompt) await write({ own: [{ ...own[0], to: new Date(now).toISOString() }] });
          return { context: "answer the user" };
        }
        await write(
          cause === "deadline"
            ? { status: "wrapping_up", wrap_up: "time", round: 2, awaiting: [] }
            : { status: "active", round: 2, awaiting: [] },
        );
        return { context: `woken: ${String(cause)}` };
      case "limit":
        await write({ status: "wrapping_up", wrap_up: limit });
        return { context: `limit: ${String(limit)}` };
      case "restate": {
        const work = JSON.parse(String(extras.background_work)) as unknown[];
        return { context: `the goal again, ${work.length} at work` };
      }
      case "cancel":
      case "abandon":
        await write({
          status: action === "cancel" ? "cancelled" : "aborted",
          ended: true,
          ended_at: new Date(now).toISOString(),
        });
        return {};
      case "ended":
        if ((await readRecord()).told) return {};
        await write({ told: true });
        return { context: "the goal is over" };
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
    const { own } = (await readRecord()) as { own: Array<{ from: string; to: string | null }> };
    if (own.at(-1)!.to !== null)
      patch = { ...patch, own: [...own, { from: new Date(Date.now()).toISOString(), to: null }] };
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
    await installGoalPackage("2027.01.01.1");
    recordFile = path.join(sessionScratchpadDir(root, "p1", "a1", sessionId), "GOAL.record.json");
    await fs.mkdir(path.dirname(recordFile), { recursive: true });
    db = openDatabase(":memory:", [SESSION_SCHEMA]);
    const sessions = wire(SessionsRepo, { db: db });
    sessions.insert(row);
    channels = new ChannelHub();
    state = new AgentStateStore();
    [runs, inputs, steered, asked, written, notices, silenced] = [[], [], [], [], [], [], []];
    asking = null;
    [taskOpen, working, deciding, failing, loads] = [false, true, null, new Set(), 0];
    everyEnd = false;
    [others, unfinished] = [[], false];
    const session = fakeSession(sessionId, {
      runUserPromptHook: async (_name, prompt, extras) => {
        await asking?.opened;
        return plugin(prompt, extras ?? {});
      },
      async *run(input, opts) {
        const run = runs[inputs.length];
        inputs.push(input.map(textOf));
        taskOpen = true;
        try {
          if (run) yield* run(opts as RunOptions);
        } finally {
          taskOpen = false;
        }
      },
      toolPermission: (name) =>
        /^(read_file|exec_command|run_subagent|.*__status)$/.test(name) ? "r" : "rw",
      steer: (input) => {
        if (taskOpen) steered.push(...input.map(textOf));
        return taskOpen;
      },
      // Nothing here delivers what waits, so all of it can be taken back.
      unsteer: (input) => {
        const at = steered.indexOf(textOf(input[0]!));
        if (at >= 0) steered.splice(at, 1);
        return at >= 0;
      },
      listBackgroundWork: () =>
        [...(working ? [EVAL] : []), ...others].map((w) => ({ ...w, reports: true })),
      hasPendingInput: () => unfinished,
      hasOutstandingBackgroundWork: () => working || others.length > 0 || notices.length > 0,
      reportAllBackgroundWork: (on) => void (everyEnd = on),
      silenceBackgroundWork: (which) => {
        silenced.push(which);
        notices = notices.filter((notice) => !which(Date.parse(notice.timestamp)));
      },
      onBackgroundNotice: (listener) => void (onNotice = listener),
      onBackgroundState: (listener) => void (onState = listener),
      takeBackgroundNotices: (count = Infinity) => notices.splice(0, count),
      pendingBackgroundNotices: () => notices.length,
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
  const goalStart = async () => Date.parse(String((await readRecord()).started_at));
  /** One silencing happened, of what is owed since a time from the goal's start to its end, and nothing before. */
  function expectOwnWorkSilenced(start: number): void {
    const end = Date.parse(states().at(-1)!.persistent!.endedAt!);
    expect(everyEnd).toBe(false);
    expect(silenced).toHaveLength(1);
    expect([start - 1, start, end].map(silenced[0]!)).toEqual([false, true, true]);
  }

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
    it("nothing ends without a report, and the channel and GET /goal agree", async () => {
      await restingGoal();
      expect(everyEnd).toBe(true);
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
      expectOwnWorkSilenced(await goalStart());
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

    it("one piece of it that ends without a report wakes it, though another still runs", async () => {
      const review = { kind: "subagent" as const, id: "sub-1", label: "review candidate A" };
      others = [review];
      runs.push(() => decides("stop", { status: "resting", awaiting: [review, EVAL] }));
      runs.push(() => ends("complete"));
      await start();
      await quiet();
      expect(inputs).toHaveLength(1);
      others = [];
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

    it("a report that comes while the plugin writes its message follows it into the Task", async () => {
      await restingGoal();
      const asking = gate();
      deciding = asking.opened;
      const first = report();
      notices.push(first);
      onNotice();
      await until(() => asked.some(({ cause }) => cause === "report"));
      notices.push(report());
      asking.open();
      await until(() => inputs.length === 2);
      expect(inputs[1]).toEqual([textOf(first), "woken: report"]);
      expect(notices).toHaveLength(1);
      notices.splice(0);
      await quiet();
    });

    it("a message quicker than a report that is queued finds no work lost", async () => {
      const server = { kind: "command" as const, id: "proc-dev", label: "npm run dev" };
      others = [server];
      runs.push(() => decides("stop", { status: "resting", awaiting: [EVAL, server] }));
      runs.push(async function* () {
        notices.splice(0);
        yield* ends("complete");
      });
      await start();
      await quiet();
      working = false;
      notices.push(report());
      await manager.startTask(sessionId, [userText("how is it going?")]);
      await quiet();
      expect(inputs.slice(1)).toEqual([["how is it going?", "answer the user"]]);
    });

    it("a deadline the plugin cannot be asked about still ends the goal, and nothing starts", async () => {
      await restingGoal();
      failing.add("wake");
      await vi.advanceTimersByTimeAsync(HOUR);
      await until(() => states().at(-1)?.status === "time_limited");
      await vi.advanceTimersByTimeAsync(HOUR);
      await quiet();
      expect(inputs).toHaveLength(1);
      expectOwnWorkSilenced(await goalStart());
      expect(await readRecord()).toMatchObject({ status: "time_limited", ended: true });
    });

    it("the plugin is told the user's own words, and none for a schedule's prompt", async () => {
      await restingGoal();
      const skills = "[use_skills]\nskills: evals\n[/use_skills]";
      const quoted = "[code]\nmax_tokens = 1000\n[/code]\nis the baseline's setting";
      for (const input of [
        [userText(`${skills}\n\nuse fewer tokens`), imageUrlMessage("data:image/png;base64,aGk=")],
        [userText(quoted)],
        [userText(skills)],
        [userText("the morning report", "server")],
      ]) {
        runs.push(() => rests());
        await manager.startTask(sessionId, input);
        await idle();
      }
      expect(written).toEqual(["use fewer tokens\n[attached image]", quoted, skills, ""]);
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
      expect(inputs[2]).toEqual(["hello", "the goal is over"]);
    });

    it("a deadline that passes between two generations is met by the new one", async () => {
      await restingGoal();
      runs.push(() => ends("time_limited"));
      manager.detach();
      await vi.advanceTimersByTimeAsync(HOUR + 1000);
      expect(inputs).toHaveLength(1);
      manager = newGeneration();
      await until(() => inputs.length === 2);
      await idle();
      expect(inputs[1]).toEqual(["woken: deadline"]);
      expect(states().at(-1)).toMatchObject({ status: "time_limited" });
    });

    it("a message that a shutdown overtakes while the plugin is asked is kept, and asks the model nothing", async () => {
      await restingGoal();
      asking = gate();
      const cut: boolean[] = [];
      runs.push(async function* ({ signal }) {
        cut.push(signal.aborted);
      });
      void manager.startTask(sessionId, [userText("how is it going?")]);
      await until(asking.reached);
      const down = manager.shutdown();
      asking.open();
      await down;
      expect(cut).toEqual([true]);
      expect(inputs[1]![0]).toBe("how is it going?");
      expect(await readRecord()).toMatchObject({ status: "resting" });
    });

    it("a deadline that passed while the computer slept is met within a minute of waking", async () => {
      await restingGoal();
      runs.push(() => ends("time_limited"));
      vi.setSystemTime(Date.now() + 2 * HOUR);
      await vi.advanceTimersByTimeAsync(60_000);
      await until(() => inputs.length === 2);
      await idle();
      expect(inputs[1]).toEqual(["woken: deadline"]);
    });

    it.each([
      ["breaks off", "resting", async () => {}],
      ["is cut off by a shutdown", "resting", () => manager.shutdown()],
      ["is stopped by the user", "cancelled", async () => void manager.abortTask(sessionId)],
    ])("an answer that %s leaves the goal %s", async (_case, status, act) => {
      await restingGoal();
      const answering = gate();
      runs.push(async function* () {
        yield* request(1);
        await answering.opened;
      });
      await manager.startTask(sessionId, [userText("how is it going?")]);
      await until(answering.reached);
      const acting = act();
      answering.open();
      await acting;
      await quiet();
      expect(await readRecord()).toMatchObject({ status });
      expect(states().at(-1)).toMatchObject({ status });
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

    it("a Task cut off without the plugin ends the goal by the limit all the same", async () => {
      failing.add("cut_off");
      runs.push(async function* ({ signal }) {
        while (!signal.aborted) yield* request(1, 60);
      });
      await start({ budget: 100 });
      await idle();
      const { tokens_used } = await readRecord();
      expect(await readRecord()).toMatchObject({ status: "budget_limited", ended: true });
      expect(states().at(-1)).toMatchObject({ status: "budget_limited", used: tokens_used });
      expect(tokens_used).toBeGreaterThan(100);
    });

    it("a deadline that passes during an approval denies the Task's own call, and nobody is asked again", async () => {
      const decisions: string[] = [];
      const call = toolCall({ toolCallId: "call-0", name: "exec_command", arguments: "{}" });
      db.exec("UPDATE sessions SET approval_mode = 'always-ask'");
      runs.push(async function* ({ approve }) {
        yield requestBegin();
        yield call;
        decisions.push(String(await approve(call)));
        yield toolCallOutput({ toolCallId: "call-0", output: "denied", status: "completed" });
        decisions.push(String(await approve(call)));
        yield* ends("time_limited");
      });
      await start({ timeLimit: 60 });
      await until(() => manager.pendingApprovals(sessionId).length === 1);
      await vi.advanceTimersByTimeAsync(60_000);
      await idle();
      expect(decisions).toEqual(["deny", "deny"]);
      expect(steered).toEqual(["limit: time"]);
    });

    it("a subagent's question outlasts the deadline, and its next one is asked as well", async () => {
      const wrappingUp = gate();
      const asks = (id: string) => ({
        ...toolCall({ toolCallId: id, name: "exec_command", arguments: "{}" }),
        origin: ["session-child"],
      });
      const answers: string[] = [];
      db.exec("UPDATE sessions SET approval_mode = 'always-ask'");
      runs.push(async function* ({ approve }) {
        void approve(asks("before")).then((answer) => answers.push(`before: ${answer}`));
        yield* request(1);
        await wrappingUp.opened;
        yield* request(1);
        void approve(asks("after")).then((answer) => answers.push(`after: ${answer}`));
        yield* ends("time_limited");
      });
      await start({ timeLimit: 60 });
      await until(wrappingUp.reached);
      await vi.advanceTimersByTimeAsync(60_000);
      wrappingUp.open();
      await idle();
      expect(steered).toEqual(["limit: time"]);
      expect(answers).toEqual([]);
      for (const id of ["before", "after"]) manager.decideApproval(sessionId, id, "allow");
      await quiet();
      expect(answers).toEqual(["before: allow", "after: allow"]);
    });

    describe("a call that may start work", () => {
      const calls: Array<[name: string, args: Record<string, unknown>, startsWork: boolean]> = [
        ["exec_command", { cmd: "python eval.py B" }, true],
        ["run_subagent", { prompt: "Evaluate B." }, true],
        ["input_subagent", { subagent_id: "a", prompt: "Now B." }, true],
        ["input_subagent", { subagent_id: "a", prompt: "Now B.", abort: true }, true],
        ["input_command", { process_id: "a", chars: "\n" }, true],
        ["mcp__jobs__submit", {}, true],
        ["read_file", { file_path: "A.json" }, false],
        ["write_file", { file_path: "report.md", content: "" }, false],
        ["edit_file", { file_path: "report.md", old_string: "a", new_string: "b" }, false],
        ["input_subagent", { subagent_id: "a", prompt: " " }, false],
        ["input_subagent", { subagent_id: "a", abort: true }, false],
        ["input_command", { process_id: "a", chars: "" }, false],
        ["input_command", { process_id: "a", chars: "\u0003" }, false],
        ["input_command", { process_id: "a", chars: "B", kill: true }, false],
        ["mcp__jobs__status", {}, false],
      ];
      const refusedBy = async ({ preToolUse }: RunOptions): Promise<boolean[]> => {
        const refused: boolean[] = [];
        for (const [name, args] of calls) {
          const call = toolCall({ toolCallId: "c", name, arguments: JSON.stringify(args) });
          refused.push((await preToolUse!(call))?.decision === "deny");
        }
        return refused;
      };
      const none = calls.map(() => false);
      const expected = calls.map(([, , startsWork]) => startsWork);

      it("is refused in the reply during which the deadline passes", async () => {
        const seen: boolean[][] = [];
        runs.push(async function* (opts) {
          yield requestBegin();
          seen.push(await refusedBy(opts));
          vi.setSystemTime(Date.now() + 60_000);
          seen.push(await refusedBy(opts));
          yield* ends("time_limited");
        });
        await start({ timeLimit: 60 });
        await idle();
        expect(seen).toEqual([none, expected]);
        expect(actions()).toEqual(["start"]);
      });

      it("is refused once the budget is used up, and says so to the model and in the Trace", async () => {
        const seen: boolean[][] = [];
        let answer: Awaited<ReturnType<PreToolUseFn>> = null;
        runs.push(async function* (opts) {
          yield* request(1, 60);
          seen.push(await refusedBy(opts));
          yield* request(1, 60);
          seen.push(await refusedBy(opts));
          answer = await opts.preToolUse!(
            toolCall({ toolCallId: "c", name: "exec_command", arguments: "{}" }),
          );
          yield* ends("budget_limited");
        });
        await start({ budget: 100 });
        await idle();
        expect(seen).toEqual([none, expected]);
        const refusal = {
          name: "goal",
          decision: "deny",
          reason: expect.stringContaining("the goal has reached its token budget"),
        };
        expect(answer).toMatchObject({
          ...refusal,
          events: [{ payload: { type: "hook", hook: "pre_tool_use", ...refusal } }],
        });
      });

      it("is refused in the wrap-up round after a rest, and not in a Task once the goal is over", async () => {
        const seen: boolean[][] = [];
        let guarded: boolean | undefined;
        await restingGoal();
        runs.push(
          async function* (opts) {
            vi.setSystemTime(Date.now() - HOUR); // A clock that is set back undoes no limit.
            seen.push(await refusedBy(opts));
            yield* ends("time_limited");
          },
          async function* ({ preToolUse }) {
            guarded = preToolUse !== undefined;
          },
        );
        await vi.advanceTimersByTimeAsync(HOUR);
        await until(() => inputs.length === 2);
        await idle();
        await manager.startTask(sessionId, [userText("Take B as well.")]);
        await until(() => guarded !== undefined);
        await idle();
        expect(seen).toEqual([expected]);
        expect(guarded).toBe(false);
      });
    });

    it("a schedule's prompt at rest meets no limit of the goal's and costs it nothing, until its Task turns to the goal", async () => {
      await restingGoal();
      db.exec("UPDATE sessions SET approval_mode = 'always-ask'");
      const answers: unknown[] = [];
      runs.push(async function* ({ preToolUse, approve }) {
        const call = toolCall({ toolCallId: "c", name: "exec_command", arguments: "{}" });
        // Asked before the deadline, and answered after it.
        answers.push(await approve(call), (await preToolUse!(call))?.decision);
        yield report("a-command-of-its-own");
        yield* request(1, 60);
        expect(steered).toEqual([]);
        yield report();
        yield* request(1, 60);
        answers.push((await preToolUse!(call))?.decision, await approve(call));
        yield* ends("time_limited");
      });
      await manager.startTask(sessionId, [userText("refresh the data", "server")]);
      await until(() => manager.pendingApprovals(sessionId).length === 1);
      await vi.advanceTimersByTimeAsync(HOUR);
      manager.decideApproval(sessionId, "c", "allow");
      await idle();
      expect(answers).toEqual(["allow", undefined, "deny", "deny"]);
      expect(steered).toEqual(["limit: time"]);
      // (What the last one says is the record's, which the plugin in miniature does not count into.)
      expect(Math.max(...states().map((s) => s.used))).toBe(60);
    });

    it("a compaction inside the Task brings the goal back; one at its end does not", async () => {
      runs.push(async function* () {
        yield* request(1);
        yield* compaction();
        expect(steered).toEqual(["the goal again, 1 at work"]);
        yield* request(0);
        yield* compaction(false);
        yield* ends("complete");
      });
      await start();
      await idle();
      expect(steered).toHaveLength(1);
      expect(states().at(-1)).toMatchObject({ status: "complete" });
    });

    it("a message that makes the Task go on behind a compaction at its end finds the goal there", async () => {
      runs.push(async function* () {
        yield* request(0);
        yield* compaction();
        expect(steered).toEqual(["the goal again, 1 at work"]);
        yield* request(0);
        yield* ends("complete");
      });
      await start();
      await idle();
      expect(steered).toHaveLength(1);
    });

    it("a compaction whose word for the Task failed is made up for before a later request", async () => {
      failing.add("restate");
      runs.push(async function* () {
        yield* request(1);
        yield* compaction();
        expect(steered).toEqual([]);
        failing.clear();
        yield* request(1);
        expect(steered).toEqual(["the goal again, 1 at work"]);
        yield* request(1);
        yield* ends("complete");
      });
      await start();
      await idle();
      expect(steered).toHaveLength(1);
    });

    it.each([
      ["before a compaction", 100, ["limit: budget"], "the goal again, 1 at work"],
      ["by a compaction", 105, [], "limit: budget"],
    ])(
      "a budget used up %s is told once, for the context that follows",
      async (_case, budget, before, after) => {
        runs.push(async function* () {
          yield* request(1, 100);
          expect(steered).toEqual(before);
          yield* compaction();
          expect(steered).toEqual([after]);
          yield* request(1);
          yield* ends("budget_limited");
        });
        await start({ budget });
        await idle();
        expect(steered).toEqual([after]);
      },
    );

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
      expect(steered).toEqual(["the goal again, 1 at work"]);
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

    it.each([
      ["the next Task of the run", true],
      ["the goal at rest", false],
    ])("a message a Task took and did not deliver reaches %s", async (_case, goesOn) => {
      const last = gate();
      runs.push(async function* () {
        yield* request(0);
        await last.opened;
        if (!goesOn) return yield* rests();
        yield* decides("continue", { round: 2 });
        taskOpen = true;
        yield* request(1);
        yield* ends("complete");
      });
      runs.push(() => rests());
      await start();
      await until(last.reached);
      const words = "use fewer tokens";
      manager.steer(sessionId, [userText(words)], { text: words, images: [], files: [] });
      expect(steered.splice(0)).toEqual([words]);
      last.open();
      await until(() => steered.length + inputs.length === 2);
      await quiet();
      expect(steered).toEqual(goesOn ? [words] : []);
      expect(inputs.slice(1)).toEqual(goesOn ? [] : [[words, "answer the user"]]);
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

    describe.each([
      ["the goal's stop", async () => (await manager.stopGoal(sessionId)).stopped],
      ["the composer's stop", async () => manager.abortTask(sessionId)],
    ])("%s as the goal comes to rest", (_which, stop) => {
      it.each([
        ["while the stop hook decides", true],
        ["before the run has ended", false],
      ])("%s ends it as cancelled", async (_when, deciding) => {
        const last = gate();
        runs.push(async function* () {
          if (deciding) await last.opened;
          yield* rests();
          if (!deciding) await last.opened;
        });
        await start();
        await until(last.reached);
        expect(await stop()).toBe(true);
        last.open();
        await quiet();
        expect(await readRecord()).toMatchObject({ status: "cancelled", ended: true });
        expect(states().at(-1)).toMatchObject({ status: "cancelled" });
        expect(inputs).toHaveLength(1);
      });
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

    it.each([
      ["as the user stops the rest", async () => {}],
      ["after the user stopped it", quiet],
    ])("a report owed since before the goal starts an ordinary Task, %s", async (_case, wait) => {
      const earlier = report();
      await vi.advanceTimersByTimeAsync(1000);
      await restingGoal();
      const stopping = manager.stopGoal(sessionId);
      await wait();
      notices.push(earlier);
      onNotice();
      expect(await stopping).toEqual({ stopped: true });
      await until(() => inputs.length === 2);
      await quiet();
      expect(inputs.slice(1)).toEqual([
        [expect.stringContaining("[background_task_done]"), "the goal is over"],
      ]);
      expect(actions()).toEqual(["start", "cancel", "ended"]);
      expect(await readRecord()).toMatchObject({ status: "cancelled", round: 1 });
    });

    it.each([
      ["blocked", ["the goal is over"]],
      ["time_limited", ["the goal is over"]],
      ["complete", []],
    ])("the first message after a goal ended as %s says so: %j", async (ending, told) => {
      runs.push(() => ends(ending));
      await start();
      await idle();
      for (const text of ["go on", "and again"]) {
        await manager.startTask(sessionId, [userText(text)]);
        await idle();
      }
      expect(inputs.slice(1)).toEqual([["go on", ...told], ["and again"]]);
    });

    it("a report owed since before the goal starts a Task after it is complete, and says no more", async () => {
      const earlier = report();
      await vi.advanceTimersByTimeAsync(1000);
      runs.push(async function* () {
        notices.push(earlier);
        yield* ends("complete");
      });
      await start();
      await until(() => inputs.length === 2);
      await quiet();
      expect(inputs[1]).toEqual([expect.stringContaining("[background_task_done]")]);
      expect(actions()).toEqual(["start"]);
    });

    it("what a schedule's prompt started during the rest still reports once the goal is over", async () => {
      await restingGoal();
      const started: AmspRecord[] = [];
      runs.push(async function* () {
        await vi.advanceTimersByTimeAsync(1000);
        started.push(report());
        yield* request(0);
        yield* rests();
      });
      await manager.startTask(sessionId, [userText("the morning report", "server")]);
      await idle();
      await vi.advanceTimersByTimeAsync(1000);
      // The user's own message is the goal's, and so is what it starts.
      runs.push(async function* () {
        await vi.advanceTimersByTimeAsync(1000);
        started.push(report());
        yield* request(0);
        yield* rests();
      });
      await manager.startTask(sessionId, [userText("how is it going?")]);
      await idle();
      expect(started).toHaveLength(2);
      await manager.stopGoal(sessionId);
      expect(started.map((notice) => silenced[0]!(Date.parse(notice.timestamp)))).toEqual([
        false,
        true,
      ]);
    });

    it("the user's stop holds when the plugin cannot be asked", async () => {
      await restingGoal();
      failing.add("cancel");
      expect(await manager.stopGoal(sessionId)).toEqual({ stopped: true });
      expect(await readRecord()).toMatchObject({ status: "cancelled", ended: true });
      expect(states().at(-1)).toMatchObject({ status: "cancelled" });
      expectOwnWorkSilenced(await goalStart());
    });

    it.each([
      ["the report", async () => onNotice()],
      ["the user's stop", () => manager.stopGoal(sessionId)],
    ])(
      "a record deleted during the rest ends the goal at %s, and the awaited work starts nothing",
      async (_case, act) => {
        await restingGoal();
        const since = await goalStart();
        await fs.rm(recordFile);
        notices.push(report());
        await act();
        await until(() => states().at(-1)?.status === "blocked");
        await quiet();
        expect(inputs).toHaveLength(1);
        expectOwnWorkSilenced(since);
      },
    );

    it("another goal takes the resting one's place", async () => {
      await restingGoal();
      const since = await goalStart();
      const objective = "write the report";
      await manager.startGoal(sessionId, {
        messages: [userText(objective)],
        objective,
        budget: -1,
      });
      await idle();
      expect(actions()).toEqual(["start", "start"]);
      expect(states().at(-1)).toMatchObject({ status: "cancelled", objective: "improve accuracy" });
      expectOwnWorkSilenced(since);
    });

    it("a start that is refused leaves the resting goal as it was", async () => {
      await restingGoal();
      failing.add("start");
      await expect(start()).rejects.toMatchObject({ status: 409, code: "goal_start_failed" });
      expect(await manager.persistentGoal(sessionId)).toMatchObject({ status: "resting" });
      expect(silenced).toEqual([]);
      // Its deadline still ends it.
      runs.push(() => ends("time_limited"));
      await vi.advanceTimersByTimeAsync(HOUR);
      await until(() => inputs.length === 2);
      await idle();
      expect(states().at(-1)).toMatchObject({ status: "time_limited" });
    });

    it("a round whose run is gone ends as aborted at the next message, which runs as an ordinary Task", async () => {
      await plugin("improve accuracy", { persistent: true, budget: -1 });
      expect(await manager.persistentGoal(sessionId)).toMatchObject({ status: "aborted" });
      await manager.startTask(sessionId, [userText("hello")]);
      await idle();
      expect(inputs).toEqual([["hello", "the goal is over"]]);
      expect(await readRecord()).toMatchObject({ status: "aborted", ended: true });
      await manager.startTask(sessionId, [userText("and again")]);
      await idle();
      expect(inputs[1]).toEqual(["and again"]);
      expect(actions()).toEqual(["start", "abandon", "ended"]);
    });

    it("the unfinished turn of a round whose run is gone, sent again, does not bring the goal back, and is told so", async () => {
      await plugin("improve accuracy", { persistent: true, budget: -1 });
      unfinished = true;
      for (let i = 0; i < 2; i += 1) {
        await manager.retryTask(sessionId);
        await idle();
      }
      expect(inputs).toEqual([["the goal is over"], []]);
      expect(await readRecord()).toMatchObject({ status: "aborted", ended: true });
      const ended = { action: "ended", retried: true };
      expect(asked.slice(1)).toEqual([{ action: "abandon" }, ended, ended]);
    });

    it("once a goal is over, the plugin is asked about it again only while an unfinished turn is held", async () => {
      await restingGoal();
      await manager.stopGoal(sessionId);
      await manager.startTask(sessionId, [userText("go on")]);
      await idle();
      for (const held of [false, true]) {
        unfinished = held;
        asked.splice(0);
        await manager.startTask(sessionId, [userText("go on")]);
        await idle();
        expect(actions()).toEqual(held ? ["ended"] : []);
      }
    });

    it("an unfinished turn sent again goes on with a goal at rest that a report can still wake", async () => {
      await plugin("improve accuracy", { persistent: true, budget: -1 });
      await write({ status: "resting", awaiting: [EVAL] });
      unfinished = true;
      runs.push(() => rests());
      await manager.retryTask(sessionId);
      await idle();
      expect(inputs).toEqual([[]]);
      expect(actions()).toEqual(["start"]);
      expect(await manager.persistentGoal(sessionId)).toMatchObject({ status: "resting" });
    });

    it("a round whose run is gone, found by a report of the goal's own, ends as aborted and starts no Task", async () => {
      await plugin("improve accuracy", { persistent: true, budget: -1 });
      notices.push(report());
      onNotice();
      await until(() => states().at(-1)?.status === "aborted");
      await quiet();
      expect(inputs).toEqual([]);
      // The word that it is over keeps for the next Task.
      await manager.startTask(sessionId, [userText("hello")]);
      await idle();
      expect(inputs).toEqual([["hello", "the goal is over"]]);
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
