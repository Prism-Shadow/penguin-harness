#!/usr/bin/env node
// Self-Evolution Mode's stop hook. After every Task, before the model whenever a subagent is home,
// and when the time it asked for is over, it takes the run one step further and says what is due:
// `turns.mjs` has the words. It scores and decides nothing in them, and once the report is out it
// compares its figures with the run's own.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "notices": true when asked before the
//           model, "wake": true when asked because the time is over }
// stdout: nothing without a run; otherwise one JSON object with
//         "decision": "continue", "input" when the main Agent has something to do, with
//         "calls_only" when that is only starting subagents, so that the user reads nothing of it;
//         "decision": "stop" to a question asked before the model when nothing is due: the model
//         is not asked at all;
//         "subagent_workspace": the Workspace of the subagents that turn starts;
//         "hold_notices": which notices wait for which subagents;
//         "wake_after_s": when to ask again although nothing has happened;
//         "decision": "stop", "reason", "output": { run, outcome, from, to, … } once, when a run
//         is over: the record a host and the Trace keep.
import path from "node:path";
import { holdsAgent, recover } from "./agent-state.mjs";
import { readInput } from "./files.mjs";
import { atWork, holdOf, observe } from "./crew.mjs";
import { enter } from "./lock.mjs";
import { nextLook } from "./pulse.mjs";
import { breakOff, keepFaults, loadRun, noteFault, saveRun, stopRun, tick } from "./run.mjs";
import {
  answeredIn,
  endOf,
  harnessTexts,
  lastTask,
  readSession,
  readTrace,
  saidIn,
  taskWith,
  toolCalls,
} from "./trace.mjs";
import {
  faultIn,
  handoverFault,
  lastTurn,
  messageTurn,
  overText,
  plainText,
  startTurn,
  strayTurn,
} from "./turns.mjs";
import { subagentWorkspace } from "./workspace.mjs";

const input = readInput();
const tracePath = typeof input.trace_path === "string" ? input.trace_path : "";
if (!input.session_id || !tracePath) process.exit(0);
const current = readTrace(tracePath);
const agentState = current.find((r) => r?.type === "session_meta" && !r.origin?.length)?.payload
  ?.agent_state;
if (typeof agentState !== "string") process.exit(0);
const scratchpad = path.join(path.dirname(agentState), "scratchpad", String(input.session_id));
if (!loadRun(scratchpad)) process.exit(0);
enter(scratchpad);
let run = loadRun(scratchpad);
if (!run || run.status === "offered") process.exit(0);

/** Asked before the model was, or without a Task: nothing has been said since the last answer. */
const before = input.notices === true;
const woken = input.wake === true;
/** What is answered when nothing is due: the model is not asked either. */
const NOTHING = before ? { decision: "stop" } : {};

/** How long it waits after the model could not be reached, by how often that was so in a row. */
const UNREACHED_S = [30, 60, 120];
/** The shortest wait the harness grants. */
const SOON_S = 10;

/**
 * Ends the hook with an answer. `last` opens the last turn: nothing is kept back any more, so what
 * is still to be told of the subagents joins that turn and opens none behind it.
 */
function answer(result = NOTHING, last = false, soon = false) {
  const over = run.status !== "running";
  // The harness asks only so often in vain. A run is over before that; its last word may wait longer.
  const waits = over ? [...UNREACHED_S, 300] : UNREACHED_S;
  const again = run.unreached && waits[Math.min(run.unreached, waits.length) - 1];
  // Behind the end of a run there is a last word to say, which a stopped turn did not leave room for.
  const running = run.status === "running" && !soon;
  const next = running ? nextLook(run) : last || run.reported ? 0 : SOON_S;
  const wake = again && next && !over ? Math.min(again, next) : again || next;
  const full = {
    ...result,
    ...(last ? {} : holdOf(run)),
    ...(wake ? { wake_after_s: wake } : {}),
  };
  saveRun(run);
  if (Object.keys(full).length > 0) process.stdout.write(`${JSON.stringify(full)}\n`);
  process.exit(0);
}
/** So much of a text tells the turn it opens from all others. */
const BEGINNING = 60;
/** Gives the main Agent a turn. `says` is what is marked as said by it, in case it never gets there. */
function goOn(text, reason, { last = false, silent = false, says } = {}) {
  run.saying = { ...says, at: new Date().toISOString(), text: text.slice(0, BEGINNING) };
  const about = { decision: "continue", input: text, reason };
  answer(silent ? { ...about, calls_only: true, ...subagentWorkspace(run) } : about, last);
}

/** Notes whether the model answered in the Task that just ended; it may be out of reach for a while. */
function noteAnswer(end) {
  const now = new Date().toISOString();
  if (silent(end)) {
    run.unreached = (run.unreached ?? 0) + 1;
    if (end === "outage") run.unreached_at = now;
    else delete run.unreached_at;
  } else if (end === "completed") {
    if (run.unreached) run.answered_at = now;
    delete run.unreached;
    delete run.unreached_at;
  }
}

/** Everybody looks silent after a restart, so the time is counted from here on. */
const countAnew = () => (run.awake_from = new Date().toISOString());

/**
 * What became of the turn this hook opened last: whether it was broken off, and what was said in it.
 * After a crash the harness closes its record without asking the hook, and may open another turn
 * behind it, so that turn is looked up. What it was to say is due again unless it was said in full:
 * half a message is none.
 */
function lastTurnOf(records) {
  const { saying } = run;
  // The first turn of a run is opened by the user, and the run's command says what to write in it.
  if (!saying?.text) {
    const task = before || woken ? [] : lastTask(records);
    const turn = toolCalls(task)
      .flatMap((c) => /^RSI Loop:[^]*/m.exec(c.output) ?? [])
      .join("\n");
    return { cut: brokenOff(endOf(task)), said: "", printed: turn, words: saidIn(task) };
  }
  delete run.saying;
  const task = taskWith(records, saying.text, saying.at);
  const end = task ? endOf(task) : "shutdown";
  const said = saidIn(task ?? []);
  if (end === "shutdown") countAnew();
  const cut = brokenOff(end);
  const { news = [], mark, handover, putsRight } = saying;
  if (cut && !saidIn(answeredIn(task ?? []))) {
    run.told = run.told?.filter((id) => !news.includes(id));
    if (mark) delete run[mark];
    if (handover && !said) run.handover.asked -= 1;
  }
  if (cut && handover) run.handover.cut = true;
  if (run.asked_report) run.passed_on = `${run.passed_on ?? ""}\n${said}`;
  const turn = harnessTexts(task ?? []).find((text) => text.startsWith(saying.text));
  // What puts another message right is not put right itself.
  return { cut, said, ...(turn && !cut && !putsRight ? { turn, words: said } : {}) };
}

/** Looks for what the last message had beside its text; `run.untidy` is the turn that puts it right. */
function lookOver({ turn, printed, words }) {
  const given = turn || printed;
  if (!given || !words) return;
  run.untidy ??= strayTurn(run, given, words, !turn) ?? undefined;
}
/** Has the user told so, once what is missing in that message is there. */
function tidyUp() {
  const text = run.untidy;
  delete run.untidy;
  if (text)
    goOn(text, "stray lines", { last: run.status !== "running", says: { putsRight: true } });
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
  goOn(text, run.outcome ?? run.status, {
    last: true,
    says: { mark: done ? "asked_report" : "explained" },
  });
}

/** Whether a Task was about the run: the hook opened it, or something was called for the run in it. */
const worksOnRun = (task) =>
  harnessTexts(task).some((text) => /^RSI Loop:/m.test(text)) ||
  toolCalls(task).some((c) =>
    /[\\/]evolve[\\/]+(evolve|jobs)\b|scratchpad[\\/]+task-/.test(c.args),
  );

/** Whether a turn ended without a word of the model. */
const silent = (end) => end === "failed" || end === "outage";
/** Whether it ended without what it was opened for: by the model or the server, not by the user. */
const brokenOff = (end) => end === "shutdown" || silent(end);

/** Takes the run a step further and answers with what is due. */
function goFurther() {
  if (run.reported && atWork(run).length === 0) return;
  const records = readSession(run.agent_dir, run.session);
  const task = lastTask(current);
  const end = before || woken ? "completed" : endOf(task);
  if (!run.reported && !before && !woken) noteAnswer(end);
  if (end === "shutdown") countAnew();
  const ours = run.reported ? { cut: false, said: "" } : lastTurnOf(records);
  observe(run, records, ours.cut);
  // The next server asks again.
  if (run.reported || end === "shutdown") answer(NOTHING, false, end === "shutdown");
  if (run.status === "running" && end === "aborted") {
    // Stopping a turn that worked on the run stops the run. Stopping the answer to something else does not.
    if (!worksOnRun(task)) answer();
    stopRun(run, "the user stopped it");
    // A turn that was stopped is not followed by another. What he has from the run comes in a moment.
    answer();
  }
  if (run.status === "running") {
    if (holdsAgent(run.agent_dir, run.run)) {
      recover(run.agent_dir);
      tick(run);
    } else
      stopRun(
        run,
        "it was idle for so long that another conversation took over the Agent",
        "taken",
      );
  }
  // The timer asks again.
  if (silent(end)) answer();
  lookOver(ours);
  const missed = handoverFault(run, (at) => saidIn(records.filter((r) => r?.timestamp >= at)));
  if (run.status === "running") {
    if (missed) goOn(missed, "handover", { says: { handover: true } });
    tidyUp();
    // Those who can begin do so first; what there is to tell comes with a turn of its own.
    const starts = startTurn(run);
    if (starts) goOn(starts, run.phase, { silent: true });
    const message = messageTurn(run);
    if (message)
      goOn(message.text, run.phase, { says: { news: message.news, handover: message.handover } });
    answer();
  }
  if (run.status === "done") {
    if (!run.asked_report) {
      run.asked_report = true;
      goOn(lastTurn(run), run.outcome, { last: true, says: { mark: "asked_report" } });
    }
    // A correction is a turn of its own; it only completes what the user was given before it.
    if (!ours.said) run.passed_on = `${run.passed_on ?? ""}\n${saidIn(task)}`;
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
      goOn(fault, "correction", { says: { mark: "corrected" } });
    }
  } else if (!run.explained) {
    run.explained = true;
    goOn(overText(run), run.status, { last: true, says: { mark: "explained" } });
  }
  tidyUp();
  conclude();
}

try {
  goFurther();
} catch (err) {
  rescue(err);
}
