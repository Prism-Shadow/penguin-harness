/**
 * Persistent goals (PRFC-0032) in the server's session manager, on a fake Session that answers
 * the way the goal plugin would: its host-triggered hook writes the goal file, and its runs
 * yield the goal hook's records. The plugin's own decisions are tested where they live (core's
 * persistent-goal-hooks.test.ts); these scenarios hold the host's part.
 *
 * - Given a goal resting with a deadline, when the deadline passes with nobody writing, the
 *   wrap-up round starts on its own, the goal ends as `time_limited`, and the work it waited
 *   for is silenced.
 * - Given a goal resting with a deadline, a wake before the deadline disarms the timer: the
 *   deadline passing during the woken round starts no second Task.
 * - Given a run that ends with the goal at rest, the goal is not closed as aborted.
 * - Given a resting goal and a report queued just as the user stops it, the stop ends the goal
 *   and the report starts no Task.
 * - Given a round that ends the goal while a report from work that has just ended is queued,
 *   the report starts no Task after it.
 * - Given a resting goal, starting another goal stops it as `cancelled` first.
 * - Given an ordinary Task running and no goal, the goal stop leaves the Task alone.
 * - Given a report waking a resting goal, while the plugin decides, the report stays queued and
 *   the rest still reads as one that can end; the Task then starts with the report and the
 *   goal's message behind it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import { hookEvent, hooksDir, sessionScratchpadDir, userText } from "@prismshadow/penguin-core";
import type { AmspRecord, BackgroundWorkRef } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionManager } from "../src/session-manager.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { makeTempRoot, removeTempRoot } from "./helpers.js";

const HOUR = 3_600_000;
const EVAL = { kind: "command" as const, id: "proc-a", label: "python eval.py A", reports: true };

/** The goal hook's record of a persistent goal, as core streams it. */
function goalRecord(decision: "continue" | "stop", status: string, round: number): AmspRecord {
  return hookEvent({
    hook: "stop",
    name: "goal",
    decision,
    output: {
      status,
      round,
      tokens_used: 10 * round,
      budget: -1,
      persistent: true,
      awaiting: status === "resting" ? EVAL.label : "",
    },
  });
}

const report = (id: string): AmspRecord =>
  userText(
    `[background_task_done]\nAutomatic notification from the harness.\nkind: command\nid: ${id}\nstatus: completed\n[/background_task_done]`,
    "harness",
  );

describe("persistent goals in the session manager", () => {
  let root: string;
  let db: DatabaseSync;
  let channels: ChannelHub;
  let manager: SessionManager;
  let sessionId: string;
  let goalFile: string;
  let events: ChannelEvent[];
  let runs: AmspRecord[][];
  let wakes: Array<Record<string, unknown>>;
  let silenced: BackgroundWorkRef[];
  /** The Session's background work as the fake lists it. */
  let work: Array<typeof EVAL>;
  let notices: AmspRecord[];
  let onNotice: (() => void) | null;
  /** What each run does, by its index: the goal file it leaves and the records it yields. */
  let scriptRuns: Array<{
    file: Record<string, unknown>;
    records: AmspRecord[];
    hold?: Promise<void>;
  }>;
  /** The goal file the plugin's wake writes, and the context it answers with. */
  let wakeAnswer: (extras: Record<string, unknown>) => {
    file?: Record<string, unknown>;
    context?: string;
    /** The plugin is still deciding until this settles. */
    hold?: Promise<void>;
  };

  const goal = (fields: Record<string, unknown>) => ({
    objective: "improve accuracy",
    budget: -1,
    tokens_used: 0,
    persistent: true,
    started_at: new Date(Date.now()).toISOString(),
    deadline: new Date(Date.now() + HOUR).toISOString(),
    updates: [],
    awaiting: [],
    ...fields,
  });
  const write = (file: Record<string, unknown>) =>
    fs.writeFile(goalFile, JSON.stringify(file, null, 2));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    root = await makeTempRoot();
    sessionId = uniqueSessionId();
    const row = sessionRow(sessionId, { projectId: "p1", agentId: "a1" });
    const goalPackage = path.join(hooksDir(root, "p1", "a1"), "goal");
    await fs.mkdir(goalPackage, { recursive: true });
    await fs.writeFile(path.join(goalPackage, "hooks.json"), "{}");
    goalFile = path.join(sessionScratchpadDir(root, "p1", "a1", sessionId), "GOAL.json");
    await fs.mkdir(path.dirname(goalFile), { recursive: true });
    db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db: db });
    sessions.insert(row);
    channels = new ChannelHub();
    runs = [];
    wakes = [];
    silenced = [];
    work = [EVAL];
    notices = [];
    onNotice = null;
    scriptRuns = [];
    wakeAnswer = () => ({});
    const session = fakeSession(sessionId, {
      async runUserPromptHook(_name, _prompt, extras) {
        const e = (extras ?? {}) as Record<string, unknown>;
        if (e.action === undefined) {
          await write(goal({ status: "active", round: 1 }));
          return { context: "round 1 protocol" };
        }
        wakes.push(e);
        const answer = wakeAnswer(e);
        await answer.hold;
        if (answer.file) await write(answer.file);
        return answer.context ? { context: answer.context } : {};
      },
      async *run(input: AmspRecord[]) {
        const step = scriptRuns[runs.length];
        runs.push(input);
        if (!step) return;
        await step.hold;
        await write(step.file);
        yield* step.records;
      },
      listBackgroundWork: () => work,
      silenceBackgroundWork: (refs) => void silenced.push(...refs),
      onBackgroundNotice: (listener) => void (onNotice = listener),
      takeBackgroundNotices: () => notices.splice(0),
      hasPendingBackgroundNotices: () => notices.length > 0,
    });
    manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: { load: async () => session },
      recorder: { record: async () => {} },
      log: () => {},
      root,
    });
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

  const goalEvents = () =>
    events
      .filter((e) => e.event === "server_event")
      .map((e) => JSON.parse(e.data) as { type: string; [k: string]: unknown })
      .filter((e) => e.type.startsWith("goal_"));
  /** Lets the manager's promises and the clock move until `cond` holds. */
  async function until(cond: () => boolean): Promise<void> {
    // Fake time moves the timers; the real event loop turns too, for the file reads and writes.
    const start = performance.now();
    while (!cond() && performance.now() - start < 10_000) {
      await vi.advanceTimersByTimeAsync(5);
      await new Promise((r) => setImmediate(r));
    }
    expect(cond()).toBe(true);
  }
  const idle = () => until(() => manager.statusOf(sessionId) === "idle");

  /** Starts the goal; its first run ends with the goal resting on the evaluation. */
  async function restingGoal(): Promise<void> {
    scriptRuns.push({
      file: goal({ status: "resting", round: 1, awaiting: [EVAL] }),
      records: [goalRecord("stop", "resting", 1)],
    });
    await manager.startGoal(sessionId, {
      messages: [userText("improve accuracy")],
      objective: "improve accuracy",
      budget: -1,
      persistent: { timeLimit: 3600 },
    });
    await idle();
  }

  it("a run that ends with the goal at rest does not close the goal", async () => {
    await restingGoal();
    expect(goalEvents().map((e) => e.type)).toEqual(["goal_started", "goal_round", "goal_resting"]);
    expect(goalEvents()[0]).toMatchObject({ persistent: { deadline: expect.any(String) } });
    expect(goalEvents()[2]).toMatchObject({ round: 1, awaiting: [EVAL.label] });
  });

  it("the deadline wakes a resting goal into its wrap-up round, which ends it as time_limited", async () => {
    await restingGoal();
    wakeAnswer = (e) =>
      e.cause === "deadline"
        ? { file: goal({ status: "wrapping_up", wrap_up: "time", round: 2 }), context: "wrap up" }
        : {};
    scriptRuns.push({
      file: goal({ status: "time_limited", round: 2, ended: true }),
      records: [goalRecord("stop", "time_limited", 2)],
    });
    await vi.advanceTimersByTimeAsync(HOUR - 1000);
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    await until(() => runs.length === 2);
    await idle();
    expect(wakes).toEqual([expect.objectContaining({ action: "wake", cause: "deadline" })]);
    expect((runs[1]!.at(-1)!.payload as { text: string }).text).toBe("wrap up");
    expect(goalEvents().slice(-2)).toEqual([
      expect.objectContaining({ type: "goal_round", round: 2 }),
      expect.objectContaining({ type: "goal_finished", outcome: "time_limited", rounds: 2 }),
    ]);
    expect(silenced).toEqual([{ kind: "command", id: "proc-a" }]);
  });

  it("a wake before the deadline disarms it: the deadline passing in the woken round starts nothing more", async () => {
    await restingGoal();
    wakeAnswer = (e) =>
      e.cause === "report"
        ? { file: goal({ status: "active", round: 2 }), context: "round 2 protocol" }
        : {};
    // The woken round is still running when the deadline passes.
    let finishRound: () => void = () => {};
    scriptRuns.push({
      file: goal({ status: "complete", round: 2, ended: true }),
      records: [goalRecord("stop", "complete", 2)],
      hold: new Promise<void>((r) => (finishRound = r)),
    });
    notices.push(report("proc-a"));
    onNotice!();
    await until(() => runs.length === 2);
    expect(wakes).toEqual([expect.objectContaining({ cause: "report" })]);
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(manager.statusOf(sessionId)).toBe("running");
    finishRound();
    await idle();
    expect(wakes).toHaveLength(1);
    expect(runs).toHaveLength(2);
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_finished", outcome: "complete" });
  });

  const cancelled = (e: Record<string, unknown>) =>
    e.action === "cancel" ? { file: goal({ status: "cancelled", round: 1, ended: true }) } : {};

  it("a report queued just as the user stops the rest starts no Task", async () => {
    await restingGoal();
    wakeAnswer = cancelled;
    notices.push(report("proc-a"));
    const stopping = manager.stopGoal(sessionId);
    onNotice!();
    expect(await stopping).toEqual({ stopped: true });
    await vi.advanceTimersByTimeAsync(50);
    await idle();
    expect(runs).toHaveLength(1);
    expect(notices).toEqual([]);
    expect(wakes).toEqual([expect.objectContaining({ action: "cancel" })]);
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_finished", outcome: "cancelled" });
  });

  it("a round that ends the goal leaves no queued report behind to start a Task", async () => {
    let finishRound: () => void = () => {};
    scriptRuns.push({
      file: goal({ status: "complete", round: 1, ended: true }),
      records: [goalRecord("stop", "complete", 1)],
      hold: new Promise<void>((r) => (finishRound = r)),
    });
    await manager.startGoal(sessionId, {
      messages: [userText("improve accuracy")],
      objective: "improve accuracy",
      budget: -1,
      persistent: { timeLimit: null },
    });
    await until(() => runs.length === 1);
    // Work that ended while the round ran: its report is queued but the round never read it.
    notices.push(report("proc-b"));
    finishRound();
    await idle();
    await vi.advanceTimersByTimeAsync(50);
    expect(runs).toHaveLength(1);
    expect(notices).toEqual([]);
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_finished", outcome: "complete" });
  });

  it("starting another goal stops the resting one as cancelled first", async () => {
    await restingGoal();
    wakeAnswer = cancelled;
    scriptRuns.push({ file: goal({ status: "active", round: 1 }), records: [] });
    await manager.startGoal(sessionId, {
      messages: [userText("write the report")],
      objective: "write the report",
      budget: -1,
    });
    await idle();
    expect(wakes).toEqual([expect.objectContaining({ action: "cancel" })]);
    expect(silenced).toEqual([{ kind: "command", id: "proc-a" }]);
    const types = goalEvents().map((e) => e.type);
    expect(types.slice(3, 5)).toEqual(["goal_finished", "goal_started"]);
    expect(goalEvents()[3]).toMatchObject({ outcome: "cancelled" });
  });

  it("a rest being woken still reads as one that can end while the plugin decides", async () => {
    await restingGoal();
    let decide: () => void = () => {};
    wakeAnswer = () => ({
      file: goal({ status: "active", round: 2 }),
      context: "round 2 protocol",
      hold: new Promise<void>((r) => (decide = r)),
    });
    scriptRuns.push({
      file: goal({ status: "complete", round: 2, ended: true }),
      records: [goalRecord("stop", "complete", 2)],
    });
    // The evaluation has ended: it is no longer listed, and its report is the one queued.
    work = [];
    notices.push(report("proc-a"));
    onNotice!();
    await until(() => wakes.length === 1);
    // No Task runs yet and the goal file still reads resting; the report waits in the queue.
    expect(notices).toHaveLength(1);
    expect(manager.statusOf(sessionId)).toBe("idle");
    expect(manager.restCanEnd(sessionId, [{ kind: "command", id: "proc-a" }])).toBe(true);
    decide();
    await until(() => runs.length === 2);
    expect(runs[1]!.map((m) => (m.payload as { text: string }).text)).toEqual([
      expect.stringContaining("[background_task_done]"),
      "round 2 protocol",
    ]);
    await idle();
    expect(goalEvents().at(-1)).toMatchObject({ type: "goal_finished", outcome: "complete" });
  });

  it("the goal stop leaves an ordinary Task alone when no goal is live", async () => {
    let finishTask: () => void = () => {};
    scriptRuns.push({
      file: {},
      records: [],
      hold: new Promise<void>((r) => (finishTask = r)),
    });
    await manager.startTask(sessionId, [userText("hello")]);
    await until(() => runs.length === 1);
    expect(await manager.stopGoal(sessionId)).toEqual({ stopped: false });
    expect(manager.statusOf(sessionId)).toBe("running");
    finishTask();
    await idle();
  });
});
