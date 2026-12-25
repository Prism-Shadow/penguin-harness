#!/usr/bin/env node
// Self-Evolution Mode's stop hook. After every Task, and before the model whenever subagents it
// waited for are over, it takes the run one step further and says what is due: `turns.mjs` has the
// words. It scores and decides nothing in them, and once the report is out it compares its
// figures with the run's own.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "notices": true when asked before the model }
// stdout: nothing without a run; otherwise one JSON object with
//         "decision": "continue", "input" when the main Agent has something to do, with
//         "calls_only" when that is only starting subagents, so that the user reads nothing of it;
//         "decision": "stop" to a question asked before the model when nothing is due: the model
//         is not asked at all;
//         "hold_notices": which notices wait for which subagents, so that no turn opens
//         before there is something to do;
//         "decision": "stop", "reason", "output": { run, outcome, from, to, … } once, when a run
//         is over: the record a host and the Trace keep.
import path from "node:path";
import { holdsAgent, recover } from "./agent-state.mjs";
import { readInput } from "./files.mjs";
import { atWork, follow, goingHome, holdOf, isHome, observe } from "./crew.mjs";
import { enter } from "./lock.mjs";
import { breakOff, keepFaults, loadRun, noteFault, saveRun, stopRun, tick } from "./run.mjs";
import { endOf, lastTask, readSession, readTrace, saidIn, toolCalls } from "./trace.mjs";
import { faultIn, handoverFault, lastTurn, overText, plainText, turnOf } from "./turns.mjs";

const input = readInput();
const tracePath = typeof input.trace_path === "string" ? input.trace_path : "";
if (!input.session_id || !tracePath) process.exit(0);
const current = readTrace(tracePath);
const agentState = current.find((r) => r?.type === "session_meta" && !r.origin?.length)?.payload
  ?.agent_state;
if (typeof agentState !== "string") process.exit(0);
const scratchpad = path.join(path.dirname(agentState), "scratchpad", String(input.session_id));
if (!loadRun(scratchpad)) process.exit(0);
let leave = enter(scratchpad);
let run = loadRun(scratchpad);
if (!run || run.status === "offered") process.exit(0);

/** Notices opened this Task, and the model has not been asked yet. */
const before = input.notices === true;

/**
 * Ends the hook with an answer. `last` opens the last turn: nothing is kept back any more, so what
 * is still to be told of the subagents joins that turn and opens none behind it.
 */
function answer(result = {}, last = false) {
  saveRun(run);
  const full = { ...result, ...(last ? {} : holdOf(run)) };
  if (Object.keys(full).length > 0) process.stdout.write(`${JSON.stringify(full)}\n`);
  process.exit(0);
}
const goOn = (text, reason, { last = false, silent = false } = {}) =>
  answer(
    { decision: "continue", input: text, reason, ...(silent ? { calls_only: true } : {}) },
    last,
  );

/** How long the last turn waits for those who are on their way home. */
const HOME_MS = 20_000;
/**
 * Lets everybody who only waits end before the last turn is given. A subagent that ends after it
 * would have the harness open a turn of its own, with nothing in it for the user. Whoever is at work
 * is stopped in that turn (`leaveOff`).
 */
async function allGone() {
  saveRun(run);
  const going = goingHome(run);
  if (going.length === 0) return;
  leave();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 250));
  const end = Date.now() + HOME_MS;
  while (Date.now() < end && !going.every((w) => isHome(run, w))) await pause();
  // The harness hears of an end right after the Trace has it.
  await pause();
  leave = enter(scratchpad);
  run = loadRun(scratchpad);
  follow(run);
}

/** The one event of a finished run. */
function conclude(last = false) {
  run.reported = true;
  const { from, to } = run.agent ?? {};
  const event = {
    decision: "stop",
    reason: `${run.outcome ?? run.status}${from !== to ? ` · v${from} → v${to}` : ""}`,
    output: {
      run: run.run,
      status: run.status,
      ...(run.outcome ? { outcome: run.outcome } : {}),
      ...(run.agent ? { from, to } : {}),
      ...(run.duration_s !== undefined ? { duration_s: run.duration_s } : {}),
      ...(run.subagents !== undefined ? { subagents: run.subagents } : {}),
    },
  };
  answer(event, last);
}

/**
 * A fault in the mode's own scripts must not cost the user what he has coming: the run ends with
 * the best result that is confirmed, and the fault goes into its record. It starts from the state as it was saved last, for what the
 * failed step made of it may be the very fault.
 */
function rescue(err) {
  run = loadRun(scratchpad) ?? run;
  if (run.reported) return;
  // His last message is written: only the end of the run is left to be noted down.
  const written = run.asked_report || run.explained;
  try {
    if (run.status === "running") breakOff(run, err);
    else {
      noteFault(run, err);
      keepFaults(run);
    }
  } catch {
    if (run.status !== "done") Object.assign(run, { status: "failed", reason: String(err) });
  }
  if (written) conclude(true);
  const done = run.status === "done";
  run[done ? "asked_report" : "explained"] = true;
  let text;
  try {
    text = done ? lastTurn(run) : overText(run);
  } catch {
    text = plainText(run);
  }
  goOn(text, run.outcome ?? run.status, { last: true });
}

/** Takes the run a step further and answers with what is due. */
async function goFurther() {
  if (run.reported && atWork(run).length === 0) return;
  const records = readSession(run.agent_dir, run.session);
  const task = lastTask(current);
  observe(run, records);
  if (run.reported) {
    answer(before ? { decision: "stop" } : {});
  }
  const end = before ? "completed" : endOf(task);
  if (run.status === "running" && end === "aborted") {
    // Stopping a turn that worked on the run stops the run. Stopping the answer to something else does not.
    const onRun = toolCalls(task).some((c) =>
      /[\\/]evolve[\\/]+(evolve|jobs|crew)\b|scratchpad[\\/]+task-/.test(c.args),
    );
    if (!onRun) answer();
    stopRun(run, "the user stopped it");
    // Where there is something better to hand over, that comes with the next turn.
    if (run.status === "done" || (run.delivered && run.best !== "base")) answer();
    conclude();
  }
  // The model could not be reached: the next turn goes on.
  if (end === "failed") answer();
  const missed = handoverFault(run, (at) => saidIn(records.filter((r) => r?.timestamp >= at)));
  if (run.status === "running") {
    if (holdsAgent(run.agent_dir, run.run)) {
      recover(run.agent_dir);
      tick(run);
    } else stopRun(run, "it was idle for so long that another conversation took over the Agent");
  }
  if (run.status === "running" && missed) goOn(missed, "handover");
  if (run.status === "running") {
    const turn = turnOf(run);
    if (turn?.gaveUp) stopRun(run, "one of its subagents could not be started");
    else if (turn) goOn(turn.text, run.phase, turn);
    else answer(before ? { decision: "stop" } : {});
  }
  if (run.status === "done") {
    if (!run.asked_report) {
      await allGone();
      run.asked_report = true;
      goOn(lastTurn(run), run.outcome, { last: true });
    }
    // A correction is a turn of its own; it only completes what the user was given before it.
    run.passed_on = `${run.passed_on ?? ""}\n${saidIn(task)}`;
    const fault = faultIn(run, run.passed_on);
    run.report_check = fault
      ? run.corrected
        ? "wrong"
        : "asked"
      : run.corrected
        ? "corrected"
        : "right";
    if (fault && !run.corrected) {
      run.corrected = true;
      run.fault = fault;
      goOn(`Self-Evolution Mode: in your last message ${fault}`, "correction");
    }
  } else if (!run.explained) {
    await allGone();
    run.explained = true;
    goOn(overText(run), run.status, { last: true });
  }
  conclude();
}

try {
  await goFurther();
} catch (err) {
  rescue(err);
}
