/**
 * Persistent goals (PRFC-0032) in the goal plugin's scripts, run the way the harness runs them —
 * Node subprocesses with JSON on stdin — against a fake Trace, scratchpad and background work
 * list.
 *
 * Starting:
 * - A persistent start records the start time and a deadline from the time limit, and its
 *   round-1 message tells the model how to rest.
 *
 * The decision at the end of a Task, first match wins:
 * - `complete` ends the goal; the hook then stays silent for it.
 * - The user's stop ends it as `cancelled`; a server shutdown, the turn cap and a failed request
 *   end it as `aborted`.
 * - After the wrap-up round it ends as `time_limited` or `budget_limited`, whichever caused it.
 * - The round cap ends it as `aborted`.
 * - A passed deadline or a used budget starts one wrap-up round.
 * - `resting` with reporting work live rests: the run ends, the awaited work is recorded and the
 *   round does not move.
 * - `resting` with only polled work live is refused: the next round says why.
 * - `active` with reporting work live gets the next round, which lists that work.
 *
 * Updates:
 * - A steering message sent during a Task is recorded verbatim and restated in every later
 *   message, including the first one after a compaction.
 *
 * Re-entry:
 * - A report starts a new round that restates the updates.
 * - Work that reports more than once under one id (a subagent sent a follow-up) wakes each rest
 *   on it: every report is a new outcome.
 * - A user message is recorded as an update; the goal stays resting, the round does not move,
 *   and the Task that answers it rests again.
 * - A user message to a rest whose awaited work is gone and has no report pending ends the goal
 *   as `aborted`; with a report pending it is answered like any other.
 * - The deadline starts the wrap-up round.
 * - Cancelling a rest ends the goal as `cancelled`, and nothing wakes it afterwards.
 *
 * Goals that are not persistent:
 * - `resting` stays outside their protocol and ends them as `blocked`, as any unknown status does.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const hooksDir = path.resolve(import.meta.dirname, "../../../plugins/goal/hooks");

let root: string;
let scratchpad: string;
let tracePath: string;
let goalFile: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-persistent-goal-"));
  scratchpad = path.join(root, "agents", "a1", "scratchpad", "s1");
  tracePath = path.join(root, "agents", "a1", "traces", "2026-12-19", "s1_001.jsonl");
  goalFile = path.join(scratchpad, "GOAL.json");
  await fs.mkdir(path.dirname(tracePath), { recursive: true });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

type Answer = {
  decision?: string;
  input?: string;
  reason?: string;
  context?: string;
  output?: Record<string, unknown>;
};

function run(script: string, input: unknown): Answer {
  const res = spawnSync(process.execPath, [path.join(hooksDir, script)], {
    input: JSON.stringify(input),
    encoding: "utf8",
    cwd: hooksDir,
  });
  expect(res.status, res.stderr).toBe(0);
  const text = res.stdout.trim();
  return text ? (JSON.parse(text) as Answer) : {};
}

interface Work {
  kind: "command" | "subagent";
  id: string;
  label: string;
  reports: boolean;
}
const evalA: Work = { kind: "command", id: "proc-a", label: "python eval.py A", reports: true };
const devServer: Work = { kind: "command", id: "proc-dev", label: "npm run dev", reports: false };
const reviewer: Work = { kind: "subagent", id: "sub-1", label: "review candidate", reports: true };

const start = (extras: Record<string, unknown> = {}) =>
  run("start.mjs", {
    hook: "user_prompt",
    session_id: "s1",
    scratchpad_dir: scratchpad,
    prompt: "improve validation accuracy",
    budget: -1,
    persistent: true,
    ...extras,
  });
const stop = (work: Work[] = [], file = tracePath) =>
  run("stop.mjs", { hook: "stop", session_id: "s1", trace_path: file, background_work: work });
const wake = (extras: Record<string, unknown>) =>
  run("start.mjs", {
    hook: "user_prompt",
    session_id: "s1",
    scratchpad_dir: scratchpad,
    prompt: "",
    action: "wake",
    background_work: "[]",
    ...extras,
  });
const cancel = () =>
  run("start.mjs", {
    hook: "user_prompt",
    session_id: "s1",
    scratchpad_dir: scratchpad,
    prompt: "",
    action: "cancel",
  });

const meta = () => ({
  type: "session_meta",
  payload: { session_id: "s1", agent_state: path.join(root, "agents", "a1", "agent_state") },
});
const harness = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "user", text, sender: "harness" },
});
const steering = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "user", text: `[user_steering]\n${text}\n[/user_steering]` },
});
const report = (work: Work) =>
  harness(
    `[background_task_done]\nAutomatic notification from the harness.\nkind: ${work.kind}\nid: ${work.id}\nstatus: completed\n[/background_task_done]\n\nreviewed`,
  );
const usage = (total: number) => ({
  type: "event_msg",
  payload: {
    type: "token_usage",
    session: { total, cache_read: 0, cache_write: 0, output: 0 },
    request: { total, cache_read: 0, cache_write: 0, output: 0 },
  },
});
const requestEnd = (status = "completed") => ({
  type: "event_msg",
  payload: { type: "request_end", status },
});
const abort = (code: string) => ({
  type: "event_msg",
  payload: { type: "abort", error_code: code },
});

async function writeTrace(records: unknown[], file = tracePath): Promise<void> {
  await fs.writeFile(file, records.map((r) => `${JSON.stringify(r)}\n`).join(""), "utf8");
}
async function readGoal(): Promise<Record<string, unknown>> {
  return JSON.parse(await fs.readFile(goalFile, "utf8")) as Record<string, unknown>;
}
async function patchGoal(patch: Record<string, unknown>): Promise<void> {
  await fs.writeFile(goalFile, JSON.stringify({ ...(await readGoal()), ...patch }), "utf8");
}
/** One finished Task of round `n`: its injected input, then `body`. */
async function task(body: unknown[], records: unknown[] = []): Promise<void> {
  await writeTrace([meta(), ...records, harness("goal round protocol"), ...body]);
}

/** A goal resting on candidate A's evaluation, after one round. */
async function restingOnA(): Promise<void> {
  start();
  await patchGoal({ status: "resting" });
  await task([usage(100), requestEnd()]);
  expect(stop([evalA]).output?.status).toBe("resting");
}

describe("starting a persistent goal", () => {
  it("records the start and the deadline, and round 1 explains resting", async () => {
    const before = Date.now();
    const answer = start({ time_limit: 3600 });
    const goal = await readGoal();
    expect(goal).toMatchObject({ persistent: true, status: "active", round: 1, updates: [] });
    const deadline = Date.parse(goal.deadline as string) - Date.parse(goal.started_at as string);
    expect(deadline).toBe(3_600_000);
    expect(Date.parse(goal.started_at as string)).toBeGreaterThanOrEqual(before - 1000);
    expect(answer.context).toContain("set `status` to `resting`");
  });
});

describe("the decision at the end of a Task", () => {
  it("complete ends the goal, and the hook is silent for it afterwards", async () => {
    start();
    await patchGoal({ status: "complete" });
    await task([usage(50), requestEnd()]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "complete" } });
    expect(await readGoal()).toMatchObject({ status: "complete", ended: true });
    expect(stop([evalA])).toEqual({});
  });

  it.each([
    ["the user's stop", [abort("user_abort")], "cancelled"],
    ["a server shutdown", [abort("server_shutdown")], "aborted"],
    ["the turn cap", [abort("max_turns")], "aborted"],
    ["a failed request", [requestEnd("failed")], "aborted"],
  ])("%s ends the goal as %s", async (_name, cut, outcome) => {
    start();
    await patchGoal({ status: "resting" });
    await task([usage(10), ...cut]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: outcome } });
    expect(await readGoal()).toMatchObject({ status: outcome, ended: true, awaiting: [] });
  });

  it("a passed deadline starts one wrap-up round, which ends as time_limited", async () => {
    start({ time_limit: 60 });
    await patchGoal({ deadline: new Date(Date.now() - 1000).toISOString() });
    await task([usage(10), requestEnd()]);
    const wrap = stop([evalA]);
    expect(wrap.decision).toBe("continue");
    expect(wrap.input).toContain("reached its deadline");
    expect(wrap.input).toContain("`time_limited`");
    expect(await readGoal()).toMatchObject({ status: "wrapping_up", wrap_up: "time", round: 2 });
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "time_limited" } });
  });

  it("a used budget starts one wrap-up round, which ends as budget_limited", async () => {
    start({ budget: 100 });
    await task([usage(150), requestEnd()]);
    expect(stop([]).input).toContain("reached its token budget");
    await task([usage(10), requestEnd()]);
    expect(stop([])).toMatchObject({ decision: "stop", output: { status: "budget_limited" } });
  });

  it("the round cap ends the goal as aborted", async () => {
    start();
    await patchGoal({ round: 100 });
    await task([usage(10), requestEnd()]);
    expect(stop([])).toMatchObject({ decision: "stop", output: { status: "aborted" } });
  });

  it("resting with reporting work live rests without moving the round", async () => {
    start();
    await patchGoal({ status: "resting" });
    await task([usage(100), requestEnd()]);
    const answer = stop([evalA, devServer]);
    expect(answer).toMatchObject({
      decision: "stop",
      output: { status: "resting", round: 1, awaiting: "python eval.py A" },
    });
    expect(answer.input).toBeUndefined();
    expect(await readGoal()).toMatchObject({
      status: "resting",
      round: 1,
      awaiting: [{ kind: "command", id: "proc-a", label: "python eval.py A" }],
    });
    expect((await readGoal()).ended).toBeUndefined();
  });

  it("resting with only polled work live is refused, and the next round says why", async () => {
    start();
    await patchGoal({ status: "resting" });
    await task([usage(100), requestEnd()]);
    const answer = stop([devServer]);
    expect(answer.decision).toBe("continue");
    expect(answer.input).toContain("the rest was refused");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2, awaiting: [] });
  });

  it("active with reporting work live gets the next round, which lists that work", async () => {
    start();
    await task([usage(100), requestEnd()]);
    const answer = stop([evalA]);
    expect(answer.decision).toBe("continue");
    expect(answer.input).toContain("- command proc-a: python eval.py A");
    expect(answer.input).toContain("set `status` to `resting` and end your turn");
  });
});

describe("updates", () => {
  it("a steering message is recorded verbatim and restated after a compaction", async () => {
    start();
    const constraint = "the candidate must use no more tokens than the baseline";
    await task([
      usage(10),
      steering(`[use_skills]\nx\n[/use_skills]\n${constraint}`),
      requestEnd(),
    ]);
    stop([]);
    expect((await readGoal()).updates).toMatchObject([{ text: constraint }]);
    // The context is compacted: the next Task writes a new shard with no trace of the message.
    const next = path.join(path.dirname(tracePath), "s1_002.jsonl");
    await writeTrace([meta(), harness("handoff summary"), usage(10), requestEnd()], next);
    const answer = stop([], next);
    expect(answer.input).toContain(`1. ${constraint}`);
    expect(answer.input).toContain("a later update overrides an earlier one");
  });
});

describe("re-entry of a resting goal", () => {
  it("a report starts a new round that restates the updates", async () => {
    await restingOnA();
    await patchGoal({ updates: [{ at: "t", text: "use fewer tokens" }] });
    const answer = wake({ cause: "report" });
    expect(answer.context).toContain("has reported");
    expect(answer.context).toContain("1. use fewer tokens");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2, awaiting: [] });
  });

  it("a subagent that reports twice under one id wakes both rests on it", async () => {
    start();
    await patchGoal({ status: "resting" });
    await task([usage(10), requestEnd()]);
    expect(stop([reviewer]).output).toMatchObject({ status: "resting", round: 1 });
    expect(wake({ cause: "report" }).context).toContain("has reported");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2 });
    // Round 2 reads the report, sends the same subagent a follow-up and rests on it again.
    await patchGoal({ status: "resting" });
    await task([report(reviewer), usage(10), requestEnd()]);
    expect(stop([reviewer]).output).toMatchObject({ status: "resting", round: 2 });
    expect(wake({ cause: "report" }).context).toContain("has reported");
    expect(await readGoal()).toMatchObject({ status: "active", round: 3 });
  });

  it("a user message is an update answered without moving the round, then the goal rests again", async () => {
    await restingOnA();
    const answer = wake({
      cause: "user",
      prompt: "How is it going? Also add a constraint.",
      background_work: JSON.stringify([evalA]),
    });
    expect(answer.context).toContain("Answer the user");
    expect(answer.context).toContain("- command proc-a: python eval.py A");
    expect(await readGoal()).toMatchObject({
      status: "resting",
      round: 1,
      updates: [{ text: "How is it going? Also add a constraint." }],
    });
    // The Task that answers ends at the stop hook with the work still running.
    await writeTrace([meta(), harness(answer.context!), usage(40), requestEnd()]);
    expect(stop([evalA])).toMatchObject({
      decision: "stop",
      output: { status: "resting", round: 1 },
    });
    expect((await readGoal()).tokens_used).toBe(140);
  });

  it("a user message to a rest whose work is gone ends the goal as aborted", async () => {
    await restingOnA();
    expect(wake({ cause: "user", prompt: "hello" })).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "aborted", ended: true });
    expect(wake({ cause: "report" })).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "aborted", round: 1 });
  });

  it("a user message to a rest whose work ended with its report pending is answered", async () => {
    await restingOnA();
    const answer = wake({ cause: "user", prompt: "hello", reports_pending: true });
    expect(answer.context).toContain("Answer the user");
    expect(await readGoal()).toMatchObject({ status: "resting" });
  });

  it("the deadline starts the wrap-up round", async () => {
    await restingOnA();
    const answer = wake({ cause: "deadline" });
    expect(answer.context).toContain("reached its deadline");
    expect(await readGoal()).toMatchObject({ status: "wrapping_up", wrap_up: "time", round: 2 });
  });

  it("cancelling a rest ends the goal as cancelled, and nothing wakes it afterwards", async () => {
    await restingOnA();
    expect(cancel()).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "cancelled", ended: true, awaiting: [] });
    expect(wake({ cause: "report" })).toEqual({});
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "cancelled", round: 1 });
  });
});

describe("goals that are not persistent", () => {
  it("treat resting as outside their protocol and end as blocked", async () => {
    start({ persistent: undefined });
    await patchGoal({ status: "resting" });
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "blocked" } });
    expect((await readGoal()).persistent).toBeUndefined();
  });
});
