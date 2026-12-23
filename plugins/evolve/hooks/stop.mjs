#!/usr/bin/env node
// Self-Evolution Mode's stop hook: after every Task, decides whether the run needs the main Agent
// once more or the turn may end.
//
// stdin:  { "hook": "stop", "session_id", "trace_path" }
// stdout: nothing without a run; while background subagents work,
//         { "hold_notices", "until" }: which of them the next step needs, so that no turn opens
//         before there is something to do;
//         { "decision": "continue", "input" } when the next step is the main Agent's;
//         { "decision": "stop", "reason", "output": { run, outcome, from, to, … } } once, when a
//         run is over: the record a host and the Trace keep.
import path from "node:path";
import { readInput } from "./files.mjs";
import { hear, overdue, untold } from "./news.mjs";
import { finalInstruction, say, strayed } from "./report.mjs";
import { handOver, holdOf, loadRun, observe, saveRun, stopRun } from "./run.mjs";
import { endOf, lastTask, readTrace, saidIn, toolCalls } from "./trace.mjs";

/** Turns in a row the hook asks for the same step before it lets go. */
const MAX_STALLS = 3;
/** How often the last message is asked for again when it is not the text the script printed. */
const MAX_RESENDS = 2;

const input = readInput();
const tracePath = typeof input.trace_path === "string" ? input.trace_path : "";
if (!input.session_id || !tracePath) process.exit(0);
const records = readTrace(tracePath);
const agentState = records.find((r) => r?.type === "session_meta" && !r.origin?.length)?.payload
  ?.agent_state;
if (typeof agentState !== "string") process.exit(0);
const scratchpad = path.join(path.dirname(agentState), "scratchpad", String(input.session_id));
const run = loadRun(scratchpad);
if (!run || run.status === "offered" || run.reported) process.exit(0);

const emit = (result) => {
  const answer = { ...result, ...(run.status === "running" ? holdOf(run) : {}) };
  if (Object.keys(answer).length > 0) process.stdout.write(`${JSON.stringify(answer)}\n`);
};
const task = lastTask(records);
const end = endOf(task);

/** The one event of a finished run. */
function conclude() {
  run.reported = true;
  saveRun(run);
  const versions =
    run.agent && run.agent.from !== run.agent.to ? ` · v${run.agent.from} → v${run.agent.to}` : "";
  emit({
    decision: "stop",
    reason: `${run.outcome ?? run.status}${versions}`,
    output: {
      run: run.run,
      status: run.status,
      ...(run.outcome ? { outcome: run.outcome } : {}),
      ...(run.agent ? { from: run.agent.from, to: run.agent.to } : {}),
      ...(run.duration_s !== undefined ? { duration_s: run.duration_s } : {}),
      ...(run.subagents !== undefined ? { subagents: run.subagents } : {}),
    },
  });
}

/** Asks for one more turn, unless that was asked for too often without anything happening. */
function again(text) {
  run.stalls = (run.stalls ?? 0) + 1;
  if (run.stalls > MAX_STALLS) {
    if (run.status === "running")
      stopRun(run, `the same step was asked for ${MAX_STALLS} times and nothing happened`);
    return conclude();
  }
  saveRun(run);
  emit({ decision: "continue", input: text, reason: `step due: ${run.phase ?? run.status}` });
}

hear(run, records);
if (run.status === "running") {
  observe(run, records);
  if (end === "aborted") {
    // Stopping a turn that worked on the run stops the run. Stopping the answer to something else does not.
    const onRun = toolCalls(task).some((c) => /[\\/]evolve[\\/]+(evolve|jobs)\b/.test(c.args));
    if (onRun) {
      stopRun(run, "the user stopped it");
      conclude();
    } else {
      saveRun(run);
      emit({});
    }
  } else if (end === "completed") {
    // Due: a subagent nobody started, or one that ended and was not taken over yet. The end of
    // any other one arrives as a notice and opens a turn of its own.
    const due = run.jobs.some((j) => j.state === "issued" || (j.state === "started" && j.ended));
    if (due) {
      again(
        `Self-evolution run: a step is due. Run \`${run.command} next\` and do exactly what it prints.`,
      );
    } else {
      run.stalls = 0;
      // The user has to have read the standard and where the run is before the turn may end.
      const news = overdue(run);
      saveRun(run);
      emit(
        news
          ? {
              decision: "continue",
              input: `Self-evolution run: the user has not been told this yet. Run nothing. ${say(news)}`,
              reason: "news due",
            }
          : {},
      );
    }
  } else {
    saveRun(run);
    emit({});
  }
} else if (run.status === "done") {
  const lost = end === "completed" ? strayed(saidIn(task), run) : null;
  if (lost === null || run.resent >= MAX_RESENDS) conclude();
  else {
    run.resent = (run.resent ?? 0) + 1;
    // A model that cannot copy the text will not learn to: the file has the exact words.
    if (run.resent === MAX_RESENDS && !run.delivered.file) handOver(run);
    again(
      `Self-evolution run: your message is not the text it had to be. It strays at: "…${lost}…". ${finalInstruction(run, untold(run))}`,
    );
  }
} else conclude();
