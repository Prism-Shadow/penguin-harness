/**
 * Persistent goals (PRFC-0032) in the goal plugin's scripts, run the way the harness runs them —
 * Node subprocesses with JSON on stdin — against a fake Trace, scratchpad and background work
 * list.
 *
 * Starting:
 * - A persistent start fixes the start time and the deadline, and the model's file is what the
 *   round-1 message quotes.
 *
 * The decision at the end of a Task, first match wins:
 * - `complete` ends the goal; the hook then stays silent for it.
 * - The user's stop ends it as `cancelled`; a server shutdown, the turn cap and a failed request
 *   end it as `aborted`. Any of these three leaves a goal at rest that had nothing left to do but
 *   wait, in a round or in an answer. What has ended the rest by then, the deadline included, wakes
 *   it next; a report that the broken Task had taken is not told as lost.
 * - A passed deadline or a used budget starts one wrap-up round, which ends the goal as
 *   `time_limited` or `budget_limited` whatever live status the model leaves, work still running
 *   or a request that failed included. The user's stop during it ends the goal as `cancelled`.
 * - The round cap ends it as `aborted`.
 * - `resting` rests while a command runs, also one that would not report, or a subagent's round
 *   that reports; the round does not move. A round the user started in a subagent does not count.
 * - `resting` with nothing running is refused: the next round says why.
 * - `active` with work running gets the next round, which lists that work; after three rounds
 *   without a tool call the goal rests by itself, and the round that ends the rest says so.
 * - When some of the work a goal rests on ends while it answers a message, with a report or
 *   without, the next round starts, also when other work still runs: `resting` was asked for
 *   before that. The round names the work, and may rest on what is left.
 *
 * The file the model edits:
 * - Rewritten from what the message showed, emptied, no longer JSON or holding a status the model
 *   may not write, it costs the goal nothing: the next round restates the objective and the
 *   updates, and the file is whole again.
 * - With the harness's own record gone, the goal ends as `blocked` and no round runs without an
 *   objective.
 *
 * Updates:
 * - A message sent into a Task is kept verbatim and restated in every later round.
 *
 * While a Task runs:
 * - A limit turns the rest of the Task into the wrap-up: the goal ends when the Task does, and
 *   the model's file is left alone meanwhile. A goal the model has already ended is not touched.
 * - A limit takes in the messages the Task has received, like a compaction. When the context was
 *   compacted as well, what is told also names the work that runs, even to a model that had
 *   already ended the goal: it has nothing else to go by.
 * - A Task the host cuts off past its wrap-up ends the goal as the limit, not as `cancelled`.
 * - After a compaction the Task is told the goal again, with the messages it has received so far,
 *   each recorded once, and what still runs; after a limit it is told to wrap up again. In an
 *   answer at rest it is told of the rest, which of the awaited work no longer runs and what else
 *   does, unless the model has withdrawn that rest.
 * - The usage in either message is what the goal has used by then, the running Task included,
 *   which still counts once when it ends.
 *
 * Re-entry of a resting goal:
 * - A report starts a new round that restates the updates and names the work that still runs.
 * - Work that reports more than once under one id (a subagent sent a follow-up) wakes each rest
 *   on it: every report is a new outcome.
 * - Work that is gone without a report starts a new round that says its outcome is unknown, apart
 *   from the work that still runs; a message of the user's that found it so is an update, and the
 *   round is told to answer it.
 * - A user message is recorded as an update; the goal stays resting, the round does not move,
 *   and the Task that answers it rests again.
 * - Somebody else's message, such as a schedule's prompt, is no update, and what its Task starts
 *   is not the goal's: the record keeps when the goal's own work was started, and that of the
 *   goals before it. Neither is what the Task uses, until the Task turns to the goal: with a report
 *   the goal waits for, or the user's words. A limit reached by then starts the wrap-up after the
 *   Task, not in its place.
 * - A user message to a rest whose work is gone with no report pending ends the goal as
 *   `aborted`; with a report pending it is answered like any other.
 * - The deadline starts the wrap-up round. It names the work that runs if the context has been
 *   compacted since the goal's last message, as one that follows a Task does.
 * - A Task that began without the goal's message (the script failed then) still has the user's
 *   message recorded when it ends, also with another plugin's context behind it, and only its
 *   own usage is counted. What opens its context and what a compaction inside it says are no
 *   messages of the user's.
 * - An answer that failed and is sent again is still whose it was, somebody else's included, and
 *   adds no update.
 * - A cancelled goal, and one whose run is gone, stay ended: nothing wakes them. The model learns
 *   of it once, from the next Task; an ending of its own is not told. If the context has been
 *   compacted or the model switched since, it is given the objective, the updates and the work
 *   that runs with it. When the next Task is the unfinished turn that the user sends again, it is
 *   told to go on with that. If the Task that carried the word broke off unanswered and its context
 *   has been replaced since, it is given once more, with all of that.
 * - A message the user sent into a Task that never came to its end, for the server was killed, is
 *   kept all the same: by the next wake, or as the goal is given up.
 *
 * Goals that are not persistent:
 * - `resting` stays outside their protocol and ends them as `blocked`, as any unknown status does,
 *   also when a persistent goal ran on the Session before.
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
let recordFile: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-persistent-goal-"));
  scratchpad = path.join(root, "agents", "a1", "scratchpad", "s1");
  tracePath = path.join(root, "agents", "a1", "traces", "2026-12-19", "s1_001.jsonl");
  goalFile = path.join(scratchpad, "GOAL.json");
  recordFile = path.join(scratchpad, "GOAL.record.json");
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
/** What the host tells a live persistent goal outside a wake; `trace_path` as the harness passes it. */
const tell = (action: string, extras: Record<string, unknown> = {}) =>
  run("start.mjs", {
    hook: "user_prompt",
    session_id: "s1",
    trace_path: tracePath,
    scratchpad_dir: scratchpad,
    prompt: "",
    action,
    ...extras,
  });

const meta = () => ({
  type: "session_meta",
  payload: { session_id: "s1", agent_state: path.join(root, "agents", "a1", "agent_state") },
});
const taskBegin = { type: "event_msg", payload: { type: "task_begin" } };
const harness = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "user", text, sender: "harness" },
});
/** A message the user sent into the running Task; the Trace stamps each record with its instant. */
const steering = (text: string, timestamp = "2026-12-19T10:00:00.000Z") => ({
  timestamp,
  type: "model_msg",
  payload: { type: "text", role: "user", text: `[user_steering]\n${text}\n[/user_steering]` },
});
const toolCall = () => ({
  type: "model_msg",
  payload: { type: "tool_call", name: "exec_command", tool_call_id: "t1", arguments: "{}" },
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
/** The end of a compaction: the model has nothing of what the records before it say. */
const compacted = (status = "completed") => ({
  type: "event_msg",
  payload: { type: "compaction_end", status },
});
/** The end of a switch to another model, whose context opens without what the records before it say. */
const switched = (update: object = { provider: "custom", model_id: "next" }) => ({
  type: "event_msg",
  payload: { type: "session_update", ...update },
});
const requestBegin = { type: "event_msg", payload: { type: "request_begin" } };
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
const readJson = async (file: string) =>
  JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
/** The goal as the harness keeps it. */
const readGoal = () => readJson(recordFile);
async function patchGoal(patch: Record<string, unknown>): Promise<void> {
  await fs.writeFile(recordFile, JSON.stringify({ ...(await readGoal()), ...patch }), "utf8");
}
/** The model's edit of its file: the `status` field alone. */
async function ask(status: string): Promise<void> {
  await fs.writeFile(goalFile, JSON.stringify({ ...(await readJson(goalFile)), status }), "utf8");
}
/** One finished Task of round `n`: its injected input, then `body`. */
async function task(body: unknown[], records: unknown[] = []): Promise<void> {
  await writeTrace([meta(), ...records, taskBegin, harness("goal round protocol"), ...body]);
}

/** A goal resting on candidate A's evaluation, after one round. */
async function restingOnA(): Promise<void> {
  start();
  // What is awaited is the rest's: in a round the model is shown no empty list of it.
  expect(await readJson(goalFile)).not.toHaveProperty("awaiting");
  await ask("resting");
  await task([usage(100), toolCall(), requestEnd()]);
  expect(stop([evalA]).output?.status).toBe("resting");
  expect(await readJson(goalFile)).toMatchObject({ awaiting: [{ id: "proc-a" }] });
}

describe("starting a persistent goal", () => {
  it("fixes the start and the deadline, and the model's file is what the message quotes", async () => {
    const answer = start({ time_limit: 60 });
    const goal = await readGoal();
    expect(goal).toMatchObject({ objective: "improve validation accuracy", round: 1, updates: [] });
    expect(Date.parse(String(goal.deadline)) - Date.parse(String(goal.started_at))).toBe(60_000);
    const quoted = /```json\n([\s\S]*?)\n```/.exec(answer.context!)![1]!;
    expect(JSON.parse(quoted)).toEqual(await readJson(goalFile));
  });
});

describe("the decision at the end of a Task", () => {
  it("complete ends the goal, and the hook is silent for it afterwards", async () => {
    start();
    await ask("complete");
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "complete" } });
    const goal = await readGoal();
    expect(goal).toMatchObject({ status: "complete", ended: true });
    expect(Date.parse(String(goal.ended_at))).toBeGreaterThanOrEqual(
      Date.parse(String(goal.started_at)),
    );
    expect(stop([evalA])).toEqual({});
  });

  it.each([
    ["the user's stop", [abort("user_abort")], "cancelled"],
    ["the user's stop during a reconnect wait", [abort("backoff_interrupted")], "cancelled"],
    ["the user's stop during a compaction", [abort("compaction_interrupted")], "cancelled"],
    ["a server shutdown", [abort("server_shutdown")], "aborted"],
    ["the turn cap", [abort("max_turns")], "aborted"],
    ["a failed request", [requestEnd("fatal")], "aborted"],
  ])("%s ends the goal as %3$s", async (_cause, body, ending) => {
    start();
    await task(body);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: ending } });
  });

  it.each([
    ["a server shutdown", [abort("server_shutdown")]],
    ["the turn cap", [abort("max_turns")]],
    ["a failed request", [requestEnd("fatal")]],
  ])("%s leaves a goal at rest that had only to wait", async (_cause, body) => {
    // In the round that asked for the rest, and in the answer to a message during it.
    start();
    await ask("resting");
    await task([usage(10), toolCall(), ...body]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "resting" } });
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await task([usage(10), ...body]);
    expect(stop([evalA])).toMatchObject({ output: { status: "resting", round: 1 } });
    expect(await readGoal()).toMatchObject({ tokens_used: 20, awaiting: [{ id: "proc-a" }] });
  });

  it.each([
    ["the user stops it", "resting", [abort("user_abort")], "cancelled"],
    ["the model had turned back to work", "active", [requestEnd("fatal")], "aborted"],
  ])("an answer at rest that breaks off ends the goal when %s", async (_case, left, body, end) => {
    await restingOnA();
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await ask(left);
    await task([usage(10), ...body]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: end } });
  });

  const reach = {
    time: () => patchGoal({ deadline: "2026-01-01T00:00:00.000Z" }),
    budget: () => patchGoal({ budget: 5 }),
  };
  it.each([
    ["a report of the work", [], "report", "active"],
    ["the loss of it, with something else running", [devServer], "lost", "active"],
    ["the deadline", [evalA], "deadline", "wrapping_up"],
  ] as const)(
    "what ended the rest while an answer failed wakes the goal next: %s",
    async (_what, left, cause, status) => {
      await restingOnA();
      wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
      if (cause === "deadline") await reach.time();
      await task([usage(10), requestEnd("fatal")]);
      const work = [...left];
      expect(stop(work)).toMatchObject({ decision: "stop", output: { status: "resting" } });
      const { awaiting } = await readGoal();
      expect((awaiting as Work[]).map((w) => w.id).sort()).toEqual(
        [...new Set(["proc-a", ...work.map((w) => w.id)])].sort(),
      );
      wake({ cause, background_work: JSON.stringify(work) });
      expect(await readGoal()).toMatchObject({ status, round: 2 });
    },
  );

  it("a report that had reached an answer before it failed is not told as lost", async () => {
    await restingOnA();
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await task([toolCall(), report(evalA), requestBegin, requestEnd("fatal")]);
    expect(stop().output).toMatchObject({ status: "resting" });
    const { context } = wake({ cause: "lost", trace_path: tracePath });
    expect(context).toContain("has reported; its outcome is in the message");
    expect(context).not.toContain("no report of it will come");
  });

  it.each([
    ["time", "resting", [requestEnd()], "time_limited"],
    ["time", "active", [requestEnd()], "time_limited"],
    ["time", "active", [requestEnd("fatal")], "time_limited"],
    ["budget", "resting", [requestEnd()], "budget_limited"],
    ["budget", "wrapping_up", [requestEnd()], "budget_limited"],
    ["budget", "active", [abort("user_abort")], "cancelled"],
  ] as const)(
    "a reached %s limit gives one wrap-up round; left %s, it ends the goal as %4$s",
    async (limit, left, body, ending) => {
      start();
      await reach[limit]();
      await task([usage(10), requestEnd()]);
      const wrapUp = stop([evalA]);
      expect(wrapUp).toMatchObject({ decision: "continue", output: { status: "wrapping_up" } });
      expect(wrapUp.input).toContain("Do not start new substantive work.\nThe system refuses it");
      expect(wrapUp.input).not.toContain("`resting`");
      await ask(left);
      await task([usage(10), ...body]);
      expect(stop([evalA])).toMatchObject({
        decision: "stop",
        output: { status: ending, round: 2 },
      });
    },
  );

  it("the round cap ends the goal as aborted", async () => {
    start();
    await patchGoal({ round: 100 });
    await task([usage(10), toolCall(), requestEnd()]);
    expect(stop()).toMatchObject({ decision: "stop", output: { status: "aborted", round: 100 } });
  });

  it("resting rests on every running command and on a subagent that reports, without moving the round", async () => {
    start();
    await ask("resting");
    await task([usage(100), toolCall(), requestEnd()]);
    const answer = stop([evalA, devServer, reviewer]);
    expect(answer).toMatchObject({ decision: "stop", output: { status: "resting", round: 1 } });
    expect(String(answer.output?.awaiting_ids).split("\n")).toEqual([
      "command:proc-a",
      "command:proc-dev",
      "subagent:sub-1",
    ]);
    expect(await readGoal()).toMatchObject({ status: "resting", tokens_used: 100 });
  });

  it.each([
    ["nothing runs", []],
    ["only the user's own conversation with a subagent runs", [{ ...reviewer, reports: false }]],
  ])("resting while %s is refused, and the next round says why", async (_case, work) => {
    start();
    await ask("resting");
    await task([usage(10), toolCall(), requestEnd()]);
    const answer = stop(work);
    expect(answer).toMatchObject({ decision: "continue", output: { status: "active", round: 2 } });
    expect(answer.input).toContain("it was refused");
  });

  it("active with work running gets the next round, which lists that work", async () => {
    start();
    await task([usage(10), toolCall(), requestEnd()]);
    const answer = stop([evalA]);
    expect(answer).toMatchObject({ decision: "continue", output: { round: 2 } });
    expect(answer.input).toContain("- command proc-a: python eval.py A");
  });

  it("three rounds without a tool call while work runs rest by themselves, and the wake says so", async () => {
    start();
    for (const round of [2, 3]) {
      await task([usage(10), requestEnd()]);
      expect(stop([evalA])).toMatchObject({ decision: "continue", output: { round } });
    }
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toMatchObject({
      decision: "stop",
      output: { status: "resting", round: 3 },
    });
    expect(wake({ cause: "report" }).context).toContain("The goal rested by itself");
  });

  it.each([
    ["reported into the answer", "resting", [report(reviewer)]],
    ["was lost during the answer", "resting", []],
    ["was lost, and the rest withdrawn", "active", []],
  ])(
    "a rest is over when some of its work %s, though other work runs",
    async (_case, status, records) => {
      start();
      await ask("resting");
      await task([usage(10), toolCall(), requestEnd()]);
      stop([reviewer, devServer]);
      const background_work = JSON.stringify([reviewer, devServer]);
      wake({ cause: "user", prompt: "how is it going?", background_work });
      await ask(status);
      await task([usage(10), toolCall(), ...records, requestEnd()]);
      const answer = stop([devServer]);
      expect(answer).toMatchObject({ decision: "continue", output: { round: 2 } });
      expect(answer.input).toMatch(
        /no longer running[^]*- subagent sub-1: [^]*still running[^\n]*\n- command proc-dev: /,
      );
      // Told what is left, the round may rest on that.
      await ask("resting");
      await task([usage(10), requestEnd()]);
      expect(stop([devServer]).output).toMatchObject({ status: "resting", round: 2 });
    },
  );
});

describe("the file the model edits", () => {
  it.each([
    ["rewritten from what the message showed", (shown: string) => shown, "active"],
    ["cut down to its status", () => '{"status":"active"}', "active"],
    ["emptied", () => "", "restored it"],
    ["no longer JSON", () => '{"status": "resting" "round": 1}', "restored it"],
    ["given a status that is the system's", () => '{"status":"time_limited"}', "restored it"],
    ["given the wrap-up's status", () => '{"status":"wrapping_up"}', "restored it"],
  ])("%s, it costs the goal nothing", async (_case, content, told) => {
    const { context } = start({ time_limit: 3600 });
    const deadline = (await readGoal()).deadline;
    await patchGoal({ updates: [{ at: "t", text: "use fewer tokens" }] });
    await fs.writeFile(goalFile, content(/```json\n([\s\S]*?)\n```/.exec(context!)![1]!), "utf8");
    await task([usage(10), toolCall(), requestEnd()]);
    const answer = stop();
    expect(answer).toMatchObject({ decision: "continue", output: { status: "active", round: 2 } });
    expect(answer.input).toContain("improve validation accuracy");
    expect(answer.input).toContain("1. use fewer tokens");
    expect(answer.input).toContain(told);
    expect(await readJson(goalFile)).toMatchObject({ status: "active", round: 2, deadline });
  });

  it.each([
    ["gone", () => fs.rm(recordFile)],
    ["not JSON", () => fs.writeFile(recordFile, "{", "utf8")],
  ])(
    "with the harness's record %s, the goal ends as blocked and stays ended",
    async (_case, harm) => {
      start();
      await harm();
      await task([usage(10), requestEnd()]);
      expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "blocked" } });
      expect(stop([evalA])).toEqual({});
    },
  );
});

describe("updates", () => {
  it("a message sent into a Task is kept verbatim and restated in later rounds", async () => {
    start();
    const constraint = "the candidate must use no more tokens than the baseline";
    const skills = "[use_skills]\nx\n[/use_skills]";
    // A bracketed block of the user's own is their words, not the product's marker.
    const quoted = "[code]\nmax_tokens = 1000\n[/code]\nis the baseline's setting";
    const clip = { type: "model_msg", payload: { type: "inline_data", role: "user" } };
    await task([
      usage(10),
      steering(`${skills}\n${constraint}`),
      steering(quoted, "2026-12-19T10:00:01.000Z"),
      steering(skills, "2026-12-19T10:00:02.000Z"),
      steering("as I say here", "2026-12-19T10:00:03.000Z"),
      clip,
      steering("", "2026-12-19T10:00:04.000Z"),
      clip,
      toolCall(),
      requestEnd(),
    ]);
    stop();
    expect((await readGoal()).updates).toMatchObject([
      { text: constraint },
      { text: quoted },
      { text: skills },
      { text: "as I say here\n[attached audio]" },
      { text: "[attached audio]" },
    ]);
    await task([usage(10), toolCall(), requestEnd()]);
    const answer = stop();
    expect(answer.input).toContain(`1. ${constraint}`);
    expect(answer.input).toContain("a later update overrides an earlier one");
  });
});

describe("while a Task runs", () => {
  it.each([
    ["time", "reached its deadline", "time_limited"],
    ["budget", "reached its token budget", "budget_limited"],
  ])("a reached %s limit makes the rest of the Task the wrap-up", async (limit, told, ending) => {
    start();
    const before = await fs.readFile(goalFile, "utf8");
    expect(tell("limit", { limit }).context).toMatch(
      new RegExp(`${told}\\. .*\\nThe system refuses it: every command, every subagent`),
    );
    expect(await fs.readFile(goalFile, "utf8")).toBe(before);
    // Asked again when the answer got lost on its way.
    expect(tell("limit", { limit }).context).toContain(told);
    await ask("resting");
    await task([usage(10), toolCall(), requestEnd()]);
    expect(stop([evalA])).toMatchObject({
      decision: "stop",
      output: { status: ending, round: 1 },
    });
  });

  it("a limit says nothing to a Task whose model has already ended the goal", async () => {
    const round = harness(start().context!);
    await ask("complete");
    await task([round, usage(10), toolCall()]);
    expect(tell("limit", { limit: "time" })).toEqual({});
    await task([round, usage(10), toolCall(), requestEnd()]);
    expect(stop()).toMatchObject({ output: { status: "complete" } });
  });

  it("a limit takes in the Task's messages, and after a compaction it leaves nothing out", async () => {
    const round = harness(start({ budget: 50 }).context!);
    const said = [round, usage(40), steering("use fewer tokens")];
    const limit = { limit: "budget", background_work: JSON.stringify([evalA, reviewer]) };
    await task(said);
    // The context still holds what was started. One that a compaction failed to replace does too.
    for (const more of [[], [compacted("aborted")]]) {
      await task([...said, ...more]);
      const { context } = tell("limit", limit);
      expect(context).toContain("1. use fewer tokens");
      expect(context).not.toContain("proc-a");
    }
    await ask("complete");
    await task([...said, compacted()]);
    const { context } = tell("limit", limit);
    expect(context).toContain("reached its token budget");
    expect(context).toContain("improve validation accuracy");
    expect(context).toContain("1. use fewer tokens");
    expect(context).toContain(
      "Still running:\n- command proc-a: python eval.py A\n- subagent sub-1: review candidate\n",
    );
    // Told in the new context, it knows again.
    const told = harness(`[user_steering]\n${context}\n[/user_steering]`);
    await task([...said, compacted(), told, usage(5)]);
    expect(tell("limit", limit)).toEqual({});
    expect((await readGoal()).updates).toMatchObject([{ text: "use fewer tokens" }]);
  });

  it("a Task cut off past its wrap-up ends the goal as the limit", async () => {
    start();
    tell("limit", { limit: "time" });
    expect(tell("cut_off")).toEqual({});
    await task([usage(10), toolCall(), abort("user_abort")]);
    expect(stop([evalA])).toMatchObject({ output: { status: "time_limited" } });
  });

  it("after a compaction the Task is told the goal and its messages again, each recorded once", async () => {
    start({ time_limit: 3600 });
    const rule = steering("use fewer tokens");
    await task([usage(10), rule]);
    const { context } = tell("restate", { background_work: JSON.stringify([evalA]) });
    expect(context).toContain("still running:\n- command proc-a: python eval.py A");
    expect(context).toContain("improve validation accuracy");
    expect(context).toContain("1. use fewer tokens");
    expect(context).toContain("`resting`");
    // The Task goes on in the next shard and receives another message before it ends.
    const next = path.join(path.dirname(tracePath), "s1_002.jsonl");
    const later = steering("and finish today", "2026-12-19T10:05:00.000Z");
    await writeTrace([meta(), later, usage(10), toolCall(), requestEnd()], next);
    stop([], next);
    expect((await readGoal()).updates).toMatchObject([
      { text: "use fewer tokens" },
      { text: "and finish today" },
    ]);
    expect((await readGoal()).tokens_used).toBe(20);
  });

  it("after a compaction in an answer at rest the Task is told of the rest, not of a round", async () => {
    await restingOnA();
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await task([usage(10)]);
    const { context } = tell("restate", { background_work: JSON.stringify([evalA, devServer]) });
    expect(context).toContain("The persistent goal is resting");
    expect(context).toContain("The context was just compacted");
    // What the answer itself has started, for example.
    expect(context).toContain("\nAlso running:\n- command proc-dev: npm run dev\n");
    expect(context).toContain("1. how is it going?");
    expect(context).not.toContain("work toward the objective until it");
    expect(context).toContain("- command proc-a: python eval.py A\n");
    expect(tell("restate").context).toContain("python eval.py A (no longer running)\n");
    expect(context).toContain("You may act on the update now");
    // A model that has withdrawn the rest to act on the message is not sent back to it.
    await ask("active");
    const working = tell("restate").context;
    expect(working).toContain("work toward the objective until it");
    expect(working).toContain('"status": "active"');
    expect(working).not.toContain("is resting");
  });

  it("after a compaction behind a limit the Task is told to wrap up again", async () => {
    start();
    tell("limit", { limit: "budget" });
    await task([usage(10)]);
    const { context } = tell("restate", { background_work: JSON.stringify([evalA]) });
    expect(context).toContain("reached its token budget");
    expect(context).toContain("Still running:\n- command proc-a: ");
  });

  it("what the Task is told counts what it has used so far, and it still counts once", async () => {
    start({ budget: 50 });
    await task([usage(40), toolCall()]);
    expect(tell("restate", { tokens_used: 40 }).context).toContain("Tokens used: 40 / 50.");
    await task([usage(40), usage(15), toolCall()]);
    const { context } = tell("limit", { limit: "budget", tokens_used: 55 });
    expect(context).toContain("Tokens used: 55 / 50.");
    expect(context).toContain('"tokens_used": 55');
    await task([usage(40), usage(15), toolCall(), usage(5), requestEnd()]);
    stop();
    expect((await readGoal()).tokens_used).toBe(60);
  });

  it("what the host tells a running Task does not cut the round's usage short", async () => {
    start();
    const told = {
      type: "model_msg",
      payload: {
        type: "text",
        role: "user",
        sender: "harness",
        text: "[user_steering]\nThis message was sent automatically.\n[/user_steering]",
      },
    };
    await task([usage(30), told, usage(12), toolCall(), requestEnd()]);
    stop();
    expect(await readGoal()).toMatchObject({ tokens_used: 42, updates: [] });
  });
});

describe("re-entry of a resting goal", () => {
  it("a report starts a new round that restates the updates and names the work that still runs", async () => {
    start();
    await ask("resting");
    await task([usage(10), toolCall(), requestEnd()]);
    stop([evalA, reviewer]);
    await patchGoal({ updates: [{ at: "t", text: "use fewer tokens" }] });
    const answer = wake({ cause: "report", background_work: JSON.stringify([reviewer]) });
    expect(answer.context).toContain("has reported");
    expect(answer.context).toContain("1. use fewer tokens");
    expect(answer.context).toContain("- subagent sub-1: review candidate");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2, awaiting: [] });
  });

  it("a subagent that reports twice under one id wakes both rests on it", async () => {
    start();
    await ask("resting");
    await task([usage(10), toolCall(), requestEnd()]);
    expect(stop([reviewer]).output).toMatchObject({ status: "resting", round: 1 });
    expect(wake({ cause: "report" }).context).toContain("has reported");
    // Round 2 reads the report, sends the same subagent a follow-up and rests on it again.
    await ask("resting");
    await task([report(reviewer), usage(10), toolCall(), requestEnd()]);
    expect(stop([reviewer]).output).toMatchObject({ status: "resting", round: 2 });
    expect(wake({ cause: "report" }).context).toContain("has reported");
    expect(await readGoal()).toMatchObject({ status: "active", round: 3 });
  });

  it("work that is gone without a report starts a new round that says its outcome is unknown, apart from what still runs", async () => {
    start();
    await ask("resting");
    await task([usage(10), toolCall(), requestEnd()]);
    stop([reviewer, devServer]);
    const answer = wake({ cause: "lost", background_work: JSON.stringify([devServer]) });
    expect(answer.context).toMatch(
      /no report of it will come[^]*- subagent sub-1: [^\n]*\n\n[^]*\n\n[^\n]*still running[^\n]*\n- command proc-dev: /,
    );
    expect(await readGoal()).toMatchObject({ status: "active", round: 2 });
  });

  it("a user message that finds the work lost is an update the new round answers", async () => {
    await restingOnA();
    const answer = wake({ cause: "lost", prompt: "Use the other dataset." });
    expect(answer.context).toContain("no report of it will come");
    expect(answer.context).toContain("answer it as well");
    expect(answer.context).toContain("1. Use the other dataset.");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2 });
  });

  const said = (text: string, sender?: string) => ({
    timestamp: "2026-12-19T11:00:00.000Z",
    type: "model_msg",
    payload: { type: "text", role: "user", text, ...(sender ? { sender } : {}) },
  });
  const opening = (tag: string) => said(`[${tag}]\nthe work so far\n[/${tag}]`);
  /** A compaction inside a Task, as the Trace has it, and the request that follows. */
  const compaction = [
    { type: "event_msg", payload: { type: "compaction_begin" } },
    said("Compact the transcript above."),
    requestBegin,
    requestEnd(),
    compacted(),
    opening("context_summary"),
    requestBegin,
    requestEnd(),
  ];

  it.each(["context_summary", "model_switch_from"])(
    "a Task that began without the goal's message, behind a %s, still counts once and keeps the user's",
    async (tag) => {
      await restingOnA();
      const earlier = [taskBegin, harness("goal round protocol"), usage(100), requestEnd()];
      await writeTrace([
        meta(),
        ...earlier,
        taskBegin,
        opening(tag),
        said("Use fewer tokens."),
        harness("Another plugin's context."),
        said("a scheduled prompt", "server"),
        requestBegin,
        usage(40),
        requestEnd(),
        ...compaction,
      ]);
      expect(stop([evalA])).toMatchObject({ output: { status: "resting", round: 1 } });
      const goal = await readGoal();
      expect(goal).toMatchObject({ tokens_used: 140, updates: [{ text: "Use fewer tokens." }] });
      expect(goal.updates).toHaveLength(1);
    },
  );

  it.each(["the user", "somebody else"])(
    "an answer to %s that failed and is sent again is still theirs, and adds no update",
    async (who) => {
      const theirs = who === "the user";
      await restingOnA();
      wake({
        cause: "user",
        ...(theirs ? { prompt: "how is it going?" } : {}),
        background_work: JSON.stringify([evalA]),
      });
      const { updates } = await readGoal();
      await task([requestBegin, requestEnd("fatal")]);
      expect(stop([evalA]).output).toMatchObject({ status: "resting", tokens_used: 100 });
      // Nothing of the turn is written a second time.
      await writeTrace([meta(), taskBegin, requestBegin, usage(40), requestEnd(), ...compaction]);
      expect(stop([evalA]).output).toMatchObject({
        status: "resting",
        tokens_used: theirs ? 140 : 100,
      });
      const goal = await readGoal();
      expect(goal.updates).toEqual(updates);
      expect((goal.own as unknown[]).at(-1)).toMatchObject({ to: null });
    },
  );

  it("a user message is an update answered without moving the round, then the goal rests again", async () => {
    await restingOnA();
    const answer = wake({
      cause: "user",
      prompt: "How is it going? Also add a constraint.",
      background_work: JSON.stringify([evalA]),
    });
    expect(answer.context).toContain("The persistent goal is resting");
    expect(answer.context).toContain("- command proc-a: python eval.py A");
    expect(await readGoal()).toMatchObject({
      status: "resting",
      round: 1,
      updates: [{ text: "How is it going? Also add a constraint." }],
    });
    // The Task that answers ends at the stop hook with the work still running.
    await writeTrace([meta(), taskBegin, harness(answer.context!), usage(40), requestEnd()]);
    expect(stop([evalA])).toMatchObject({
      decision: "stop",
      output: { status: "resting", round: 1 },
    });
    expect((await readGoal()).tokens_used).toBe(140);
  });

  it("a user message to a rest whose work is gone ends the goal as aborted, also past its deadline", async () => {
    await restingOnA();
    await patchGoal({ deadline: "2026-12-19T00:00:00.000Z" });
    expect(wake({ cause: "user", prompt: "hello" })).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "aborted", ended: true });
    expect(wake({ cause: "report" })).toEqual({});
    expect(await readGoal()).toMatchObject({ status: "aborted", round: 1 });
  });

  it("a user message to a rest whose work ended with its report pending is answered", async () => {
    await restingOnA();
    const answer = wake({ cause: "user", prompt: "hello", reports_pending: true });
    expect(answer.context).toContain("The persistent goal is resting");
    expect(await readGoal()).toMatchObject({ status: "resting" });
  });

  it("work started for somebody else's message is not the goal's; for the user's it is", async () => {
    await restingOnA();
    const own = async () => (await readGoal()).own as Array<{ from: string; to: string | null }>;
    const [first] = await own();
    expect(first).toEqual({ from: (await readGoal()).started_at, to: null });
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    expect(await own()).toEqual([first]);
    const asked = Date.now();
    const answer = wake({ cause: "user", background_work: JSON.stringify([evalA]) });
    expect(answer.context).toContain("not from the user and changes nothing about the goal");
    expect(answer.context).not.toContain("recorded as an update");
    const to = (await own())[0]!.to!;
    expect(Date.parse(to)).toBeGreaterThanOrEqual(asked);
    await task([usage(10), requestEnd()]);
    stop([evalA]);
    const [, next] = await own();
    expect(await own()).toEqual([{ ...first, to }, next]);
    expect(Date.parse(next!.from)).toBeGreaterThanOrEqual(Date.parse(to));
    expect(next!.to).toBeNull();
    // Once a report the goal waits for has reached such a Task, or the user has written into it, it
    // works for the goal too. One of a command the Task started itself changes nothing.
    for (const [turn, turns] of [
      [report(evalA), true],
      [steering("use the held-out set"), true],
      [report(devServer), false],
    ] as const) {
      wake({ cause: "user", background_work: JSON.stringify([evalA]) });
      const timestamp = new Date(Date.now() + 1000).toISOString();
      await task([usage(10), { ...turn, timestamp }, toolCall(), requestEnd()]);
      stop([evalA]);
      const { from, to } = (await own()).at(-1)!;
      expect([from === timestamp, to]).toEqual([turns, null]);
    }
    // The next Task is the goal's again, and the goal's end closes the time.
    await task([usage(10), requestEnd()]);
    stop([evalA]);
    expect(await own()).toHaveLength(5);
    tell("cancel");
    expect((await own())[4]!.to).toBe((await readGoal()).ended_at);
  });

  it.each(["deadline", "budget"])(
    "somebody else's message past the %s is answered first, and the wrap-up round follows",
    async (limit) => {
      await restingOnA();
      await patchGoal(
        limit === "budget" ? { budget: 100 } : { deadline: "2026-01-01T00:00:00.000Z" },
      );
      const answer = wake({ cause: "user", background_work: JSON.stringify([evalA]) });
      expect(answer.context).toContain("not from the user and changes nothing about the goal");
      expect(answer.context).not.toContain("has reached its");
      expect(await readGoal()).toMatchObject({ status: "resting", round: 1 });
      await task([usage(10), toolCall(), requestEnd()]);
      const next = stop([evalA]);
      expect(next).toMatchObject({ decision: "continue", output: { status: "wrapping_up" } });
      expect(next.input).toContain("has reached its");
    },
  );

  it("what somebody else's message costs is not the goal's, until the Task turns to the goal", async () => {
    await restingOnA();
    const others = () => wake({ cause: "user", background_work: JSON.stringify([evalA]) });
    others();
    await task([usage(40), toolCall(), report(devServer), usage(40), requestEnd()]);
    expect(stop([evalA]).output).toMatchObject({ status: "resting", tokens_used: 100 });
    others();
    await task([usage(40), steering("use the held-out set"), usage(7), requestEnd()]);
    expect(stop([evalA]).output).toMatchObject({ status: "resting", tokens_used: 107 });
    // The next answer is the user's, and counts from its start.
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await task([usage(3), requestEnd()]);
    expect(stop([evalA]).output).toMatchObject({ tokens_used: 110 });
  });

  it("work started after somebody else's Task broke off without a word is the goal's again", async () => {
    await restingOnA();
    wake({ cause: "user", background_work: JSON.stringify([evalA]) });
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    const own = (await readGoal()).own as Array<{ from: string; to: string | null }>;
    expect(own).toMatchObject([{ to: expect.any(String) }, { to: null }]);
  });

  it("the times of a goal's own work outlast it, whatever goal starts next", async () => {
    await restingOnA();
    tell("cancel");
    const before = (await readGoal()).own;
    start();
    expect(await readGoal()).toMatchObject({ silent: before, own: [{ to: null }] });
    // One that is live gives way: its time ends now. A goal that is not persistent keeps them too.
    const [{ from }] = (await readGoal()).own as [{ from: string }];
    start({ persistent: false });
    const kept = await readGoal();
    expect(kept).toEqual({
      persistent: false,
      silent: [...(before as []), { from, to: expect.any(String) }],
    });
    expect(stop()).toMatchObject({ output: { status: "active" } });
    start();
    expect((await readGoal()).silent).toEqual(kept.silent);
  });

  it("the deadline starts the wrap-up round, which names what runs once the context was compacted", async () => {
    const round = harness(start().context!);
    await ask("resting");
    await task([round, usage(100), toolCall(), requestEnd()]);
    stop([evalA]);
    const rest = await readGoal();
    const deadline = () =>
      wake({
        cause: "deadline",
        trace_path: tracePath,
        background_work: JSON.stringify([evalA]),
      }).context;
    const { round: next, status } = { ...rest, round: 2, status: "wrapping_up" };
    expect(deadline()).toMatch(/reached its deadline(?![^]*proc-a)/);
    expect(await readGoal()).toMatchObject({ status, wrap_up: "time", round: next });
    // The user compacts by hand while the goal rests.
    await fs.writeFile(recordFile, JSON.stringify(rest), "utf8");
    await task([round, usage(100), toolCall(), requestEnd(), compacted()]);
    expect(deadline()).toMatch(/reached its deadline[^]*Still running:\n- command proc-a: /);
  });

  it("a wrap-up round names what runs when the Task before it ended with a compaction", async () => {
    const round = harness(start({ budget: 50 }).context!);
    const done = [round, usage(60), toolCall(), requestEnd()];
    await task(done);
    const kept = await readGoal();
    expect(stop([evalA]).input).toMatch(/reached its token budget(?![^]*proc-a)/);
    await fs.writeFile(recordFile, JSON.stringify(kept), "utf8");
    await task([...done, compacted()]);
    expect(stop([evalA]).input).toMatch(
      /reached its token budget[^]*Still running:\n- command proc-a/,
    );
  });

  it.each([
    ["cancel", "cancelled"],
    ["abandon", "aborted"],
  ])("%s ends the goal as %s, and nothing wakes it afterwards", async (action, ending) => {
    await restingOnA();
    expect(tell(action)).toEqual({});
    expect(await readGoal()).toMatchObject({ status: ending, ended: true, awaiting: [] });
    expect(wake({ cause: "report" })).toEqual({});
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toEqual({});
    expect(await readGoal()).toMatchObject({ status: ending, round: 1 });
    const { context } = tell("ended");
    expect(context).toContain(`has ended as\n\`${ending}\``);
    // When a goal broke off is not known: after a restart its ending is only written now.
    const at = String((await readGoal()).ended_at);
    expect(context!.includes(at)).toBe(ending === "cancelled");
    expect(tell("ended")).toEqual({});
  });

  it("the unfinished turn that the user sends again is told that the goal is over, and to go on", async () => {
    start();
    await task([usage(10), toolCall(), requestEnd("fatal")]);
    stop([evalA]);
    const { context } = tell("ended", { retried: true });
    expect(context).toContain("has ended as\n`aborted`. Its run was cut off.\nNothing resumes it");
    expect(context).toContain("The user has sent the unfinished turn above again: go on with it");
    expect(context).toContain("no longer reports");
    expect(context).not.toContain("do not go on");
    expect(tell("ended", { retried: true })).toEqual({});
  });

  it("a blocked goal is told once as over, and to go on when the user has answered", async () => {
    start();
    await ask("blocked");
    await task([usage(10), requestEnd()]);
    stop();
    const { context } = tell("ended");
    expect(context).toContain("has ended as\n`blocked`.\nNothing resumes it");
    expect(context).toContain("Go on with the objective once the user has answered");
    expect(context).not.toContain("do not go on");
    expect(tell("ended")).toEqual({});
  });

  it.each([
    ["the context was compacted", compacted()],
    ["the model was switched", switched()],
  ])("a goal that is over is told in full when %s since", async (_, replaced) => {
    const round = harness(start().context!);
    await ask("blocked");
    const asked = [round, usage(10), steering("use fewer tokens"), toolCall(), requestEnd()];
    await task(asked);
    stop();
    const ended = await readGoal();
    const work = { background_work: JSON.stringify([{ ...reviewer, reports: false }]) };
    await task([...asked, compacted("aborted"), switched({})]);
    const { context: short } = tell("ended", work);
    expect(short).not.toMatch(/improve validation accuracy|use fewer tokens|sub-1/);
    await fs.writeFile(recordFile, JSON.stringify(ended), "utf8");
    await task([...asked, replaced]);
    const { context } = tell("ended", work);
    expect(context).toContain("Go on with the objective once the user has answered");
    expect(context).toMatch(/no longer in the context\. [^\n]*\n\nimprove validation accuracy\n/);
    expect(context).toContain("\n1. use fewer tokens\n");
    expect(context).toMatch(/no longer reports[^]*Still running:\n- subagent sub-1: /);
  });

  it("the word that broke off with its turn is given again in full once the context has been replaced", async () => {
    const round = [taskBegin, harness(start().context!), requestBegin, requestEnd("fatal")];
    await writeTrace([meta(), ...round]);
    stop();
    const word = tell("ended").context!;
    expect(word).not.toContain("improve validation accuracy");
    const told = async (...then: unknown[]) => {
      const turn = [taskBegin, said("go on"), harness(word), requestBegin];
      await writeTrace([meta(), ...round, ...turn, ...then]);
      return tell("ended").context ?? "";
    };
    // In the context that has the goal, the turn goes out again with the word it has.
    expect(await told(requestEnd("fatal"))).toBe("");
    // Another model without a summary, or a compaction, whose own request is no answer to it.
    const begin = { type: "event_msg", payload: { type: "compaction_begin" } };
    for (const replaced of [[switched()], [begin, requestBegin, requestEnd(), compacted()]])
      expect(await told(requestEnd("fatal"), ...replaced)).toContain("improve validation accuracy");
    // Once the model has answered, it knows.
    expect(await told(requestEnd(), switched())).toBe("");
  });

  it("what the user sent into a Task without an end is kept: by the next wake, or by the goal's end", async () => {
    const texts = async () =>
      ((await readGoal()).updates as Array<{ text: string }>).map((u) => u.text);
    const killed = [taskBegin, harness("Goal file: x"), toolCall(), steering("use fewer tokens")];
    await restingOnA();
    wake({ cause: "user", prompt: "how is it going?", background_work: JSON.stringify([evalA]) });
    await writeTrace([meta(), ...killed]);
    wake({ cause: "user", prompt: "and now?", trace_path: tracePath, reports_pending: true });
    expect(await texts()).toEqual(["how is it going?", "use fewer tokens", "and now?"]);
    wake({ cause: "report", trace_path: tracePath });
    expect(await texts()).toHaveLength(3);
    start();
    tell("abandon");
    expect(await texts()).toEqual(["use fewer tokens"]);
  });

  it("a goal that is complete is not told as over", async () => {
    start();
    await ask("complete");
    await task([usage(10), requestEnd()]);
    stop();
    expect(await readGoal()).toMatchObject({ status: "complete", ended: true });
    expect(tell("ended")).toEqual({});
  });
});

describe("goals that are not persistent", () => {
  it("treat resting as outside their protocol, also where a persistent goal ran before", async () => {
    await restingOnA();
    tell("cancel");
    start({ persistent: undefined });
    await ask("resting");
    await task([usage(10), requestEnd()]);
    expect(stop([evalA])).toMatchObject({ decision: "stop", output: { status: "blocked" } });
    expect((await readJson(goalFile)).persistent).toBeUndefined();
  });
});
