#!/usr/bin/env node
// Self-Evolution Mode's stop hook. After every Task, and before the model whenever subagents it
// waited for are over, it takes the run one step further and answers in the main Agent's place:
// it starts the subagents that are due and tells the user what is new, word for word.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "notices": true when asked before the model }
// stdout: nothing without a run; otherwise one JSON object with
//         "reply": { "calls", "text" }, the step that is due, or {} when notices bring none;
//         "hold_notices", "until": the subagents the next step needs, so that no turn opens
//         before there is something to do;
//         "decision": "continue", "input" once, when a run ends without a result and the main
//         Agent has to help the user itself;
//         "decision": "stop", "reason", "output": { run, outcome, from, to, … } once, when a run
//         is over: the record a host and the Trace keep.
import path from "node:path";
import { holdsAgent, recover } from "./agent-state.mjs";
import { readInput, visiblePath } from "./files.mjs";
import { hear, note, noteResult, tell } from "./news.mjs";
import { endText, resultText } from "./report.mjs";
import { advance, atWork, holdOf, loadRun, observe, saveRun, stopRun } from "./run.mjs";
import { endOf, lastTask, readSession, readTrace, toolCalls } from "./trace.mjs";

const JOB_TITLES = {
  work: "Do the task",
  trials: "Write trials",
  solve: "Work the trials out",
  sibling: "Write a check task",
  review: "Review the first result",
  lesson: "Write the lesson",
  judge: "Score the results",
};

const input = readInput();
const tracePath = typeof input.trace_path === "string" ? input.trace_path : "";
if (!input.session_id || !tracePath) process.exit(0);
const current = readTrace(tracePath);
const agentState = current.find((r) => r?.type === "session_meta" && !r.origin?.length)?.payload
  ?.agent_state;
if (typeof agentState !== "string") process.exit(0);
const scratchpad = path.join(path.dirname(agentState), "scratchpad", String(input.session_id));
const run = loadRun(scratchpad);
if (!run || run.status === "offered" || (run.reported && atWork(run).length === 0)) process.exit(0);

/** Notices opened this Task, and the model has not been asked yet. */
const before = input.notices === true;
const records = readSession(run.agent_dir, run.session);
const task = lastTask(current);

/** Ends the hook with an answer; before the model, one that has nothing to say says so. */
function answer(result = {}) {
  saveRun(run);
  const silent = before && !result.reply && result.decision !== "continue";
  const full = { ...result, ...(silent ? { reply: {} } : {}), ...holdOf(run) };
  if (Object.keys(full).length > 0) process.stdout.write(`${JSON.stringify(full)}\n`);
  process.exit(0);
}

/** The one event of a finished run. */
function conclude() {
  run.reported = true;
  const { from, to } = run.agent ?? {};
  answer({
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
  });
}

/** The jobs nobody has started yet, as calls to make. */
function starts() {
  const agent = path.basename(run.agent_dir);
  return run.jobs
    .filter((j) => j.state === "issued")
    .map((j) => ({
      name: "run_subagent",
      arguments: {
        description: JOB_TITLES[j.kind],
        prompt: `Caller agent: ${agent}. Read ${visiblePath(path.join(j.dir, "BRIEF.md"))} and do exactly what it says.`,
        run_in_background: true,
      },
    }));
}

observe(run, records);
if (run.reported) answer();
hear(run, records);
const end = before ? "completed" : endOf(task);
if (run.status === "running" && end === "aborted") {
  // Stopping a turn that worked on the run stops the run. Stopping the answer to something else does not.
  const onRun = toolCalls(task).some((c) => /[\\/]evolve[\\/]+(evolve|jobs)\b/.test(c.args));
  if (!onRun) answer();
  stopRun(run, "the user stopped it");
  conclude();
}
// The model could not be reached, and no reply is played after that: the next turn goes on.
if (run.status === "running" && end === "failed") answer();
if (run.status === "running") {
  if (holdsAgent(run.agent_dir, run.run)) {
    recover(run.agent_dir);
    advance(run);
  } else stopRun(run, "it was idle for so long that another conversation took over the Agent");
}
if (run.status === "running") {
  note(run);
  const calls = starts();
  const text = tell(run);
  answer(calls.length > 0 || text ? { reply: { calls, text } } : {});
}
if (run.status === "done") {
  noteResult(run, resultText(run));
  const text = tell(run);
  if (text) answer({ reply: { text } });
} else if (!run.explained) {
  run.explained = true;
  answer({ decision: "continue", input: endText(run), reason: run.status });
}
conclude();
