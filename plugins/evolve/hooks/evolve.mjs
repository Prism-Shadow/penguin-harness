#!/usr/bin/env node
// The command of Self-Evolution Mode. The start hook hands the main Agent a launcher with the
// Session's folder baked in; what each command prints is the next instruction, so a model follows
// one step at a time.
//
//   evolve.mjs run <scratchpad> begin <run>
//   evolve.mjs run <scratchpad> next|report|status|stop
//   evolve.mjs run <scratchpad> undo <run>
//   evolve.mjs check <job folder>        a subagent's last step
//   evolve.mjs undo <agent folder> <run> takes back the upgrade that run made
import fs from "node:fs";
import path from "node:path";
import { holdsAgent, recover, undo, upgradeInUse } from "./agent-state.mjs";
import { readJson, readText, visiblePath } from "./files.mjs";
import { checkJob } from "./jobs.mjs";
import {
  evolutionBlock,
  finalInstruction,
  phaseLine,
  progressLine,
  say,
  standardText,
} from "./report.mjs";
import {
  advance,
  beginRun,
  loadOffer,
  loadRun,
  observe,
  RunError,
  saveRun,
  stopRun,
} from "./run.mjs";
import { readSession } from "./trace.mjs";

const JOB_TITLES = {
  work: "Do the task",
  trials: "Write trials",
  solve: "Work the trials out",
  sibling: "Write a check task",
  review: "Review the first result",
  lesson: "Write the lesson",
  judge: "Score the results",
};

/** The jobs nobody has started yet, as calls to make. */
function toStart(run) {
  const jobs = run.jobs.filter((j) => j.state === "issued");
  if (jobs.length === 0) return null;
  const agent = path.basename(run.agent_dir);
  return [
    `Start ${jobs.length === 1 ? "this subagent" : `these ${jobs.length} subagents, all in this turn`} with run_subagent and run_in_background: true. Copy each prompt exactly; do not add to it, and do not open the folders yourself.`,
    ...jobs.map(
      (j, i) =>
        `${i + 1}. description: "${JOB_TITLES[j.kind]}"\n   prompt: "Caller agent: ${agent}. Read ${visiblePath(path.join(j.dir, "BRIEF.md"))} and do exactly what it says."`,
    ),
  ].join("\n");
}

const atWork = (run) => run.jobs.filter((j) => j.state === "started").length;

function endText(run) {
  if (run.status === "failed") {
    return `The run ended without a result: ${run.reason}. The Agent was not changed. Tell the user this in one or two plain sentences, and give them the best answer there is${bestSoFar(run)}. If subagents of the run still work, stop them with input_subagent and abort: true.`;
  }
  if (run.status === "stopped") {
    return `The run was stopped (${run.reason}). The Agent was not changed. Start nothing more for it; if subagents of it still work, stop them with input_subagent and abort: true. Tell the user in one sentence.`;
  }
  return run.reason ? `There is no run: ${run.reason}.` : "There is no run.";
}

function bestSoFar(run) {
  const base = run.jobs?.find((j) => j.step === "base-1" && j.state === "done");
  return base ? `: ${visiblePath(path.join(base.dir, "answer.md"))}` : ": do the task yourself";
}

/** The last instruction of a run. */
const reportInstruction = (run) =>
  `The run is over. ${
    run.outcome === "improved"
      ? `If the user later asks to take this upgrade back, run \`${run.command} undo ${run.run}\`. `
      : ""
  }${finalInstruction(run)}`;

function nextText(run, phaseBefore) {
  if (run.reported) {
    return "That run is over and the user has its result. Nothing is left to do for it: say nothing about it and end your turn.";
  }
  if (run.status === "done") return reportInstruction(run);
  if (run.status !== "running") return endText(run);
  const start = toStart(run);
  const again = `Do not wait or poll: a notice arrives by itself when a subagent is finished. Then run \`${run.command} next\` again.`;
  if (run.phase === phaseBefore && !start) {
    return `Nothing to do now, ${atWork(run)} subagent(s) are at work. ${again} End your turn. ${say(progressLine(run))}`;
  }
  // The same news is not told twice: more subagents of a step the user has heard of.
  const news = phaseLine(run);
  const line = news === run.told ? progressLine(run) : news;
  saveRun(Object.assign(run, { told: news }));
  const card = run.phase !== phaseBefore && (run.phase === "optimize" || run.phase === "verify");
  const end = `${again} End your turn. ${say(card ? `${line}\n\n${evolutionBlock(run)}` : line)}`;
  return start ? `${start}\n\n${end}` : end;
}

function undoText(agentDir, run) {
  if (!run) {
    const last = upgradeInUse(agentDir);
    return last
      ? `Nothing was undone: it was not said which upgrade is meant. The one in use took the Agent from version ${last.agent.from} to ${last.agent.to}, for the task “${last.request.slice(0, 80)}”. Ask the user whether to take that one back; only on a yes, run this command again with ${last.run} at its end.`
      : "Nothing was undone: this Agent is not on a version that Self-Evolution Mode made. Tell the user so in one sentence.";
  }
  const done = undo(agentDir, run);
  if (done.refused) return `Nothing was undone: ${done.refused}. Tell the user so in one sentence.`;
  const what =
    done.lesson?.kind === "skill"
      ? `the Skill \`${done.lesson.name}\` is as it was before`
      : "AGENTS.md is as it was before";
  return `Undone: the Agent is back at version ${done.to} (it was ${done.from}), and ${what}.${
    done.kept.length > 0
      ? ` These files were edited since and were left as they are: ${done.kept.join(", ")}.`
      : ""
  } Tell the user this in one or two sentences.`;
}

const standOf = (run) => run.phase + run.jobs.map((j) => j.state).join();

function runCommand(scratchpad, command, id) {
  if (command === "undo") return undoText(path.dirname(path.dirname(scratchpad)), id);
  const run = command === "begin" ? loadOffer(scratchpad, id) : loadRun(scratchpad);
  if (!run)
    throw new RunError(
      "no run was prepared here; the user starts one by sending a message with Self-Evolution Mode on.",
    );
  if (command === "begin") {
    beginRun(run, readJson(path.join(scratchpad, "evolve", run.run, "setup.json")));
    advance(run);
    if (run.status !== "running") return endText(run);
    return `The standard is frozen.\n\n${toStart(run)}\n\nDo not wait or poll: a notice arrives by itself when one is finished. Then run \`${run.command} next\`. End your turn. ${say(standardText(run))}`;
  }
  if (command === "status") {
    if (run.status === "running") return `${phaseLine(run)} ${atWork(run)} subagent(s) at work.`;
    return run.status === "done" ? `The last run is over: ${run.outcome}.` : endText(run);
  }
  if (command === "stop") {
    if (run.status === "running") stopRun(run, "the user asked for it");
    return endText(run);
  }
  if (command === "report") {
    return run.status === "done" ? reportInstruction(run) : nextText(run, run.phase);
  }
  if (command === "next") {
    const before = run.phase;
    if (run.status === "running") {
      if (!holdsAgent(run.agent_dir, run.run)) {
        stopRun(run, "it was idle for so long that another conversation took over the Agent");
        return endText(run);
      }
      recover(run.agent_dir);
      const stood = standOf(run);
      observe(run, readSession(run.agent_dir, run.session));
      advance(run);
      // Only a step that moved counts as progress; asking for `next` alone does not.
      if (standOf(run) !== stood) run.stalls = 0;
      saveRun(run);
    }
    return nextText(run, before);
  }
  throw new RunError(`unknown command "${command}"`);
}

async function main([mode, target, command, id]) {
  if (mode === "check" && target) {
    const errors = await checkJob(target);
    return errors
      ? { text: `NOT DONE YET:\n- ${errors.join("\n- ")}`, code: 1 }
      : { text: "OK", code: 0 };
  }
  if (mode === "undo" && target && fs.existsSync(target))
    return { text: undoText(target, command), code: 0 };
  if (mode === "run" && target) return { text: runCommand(target, command ?? "next", id), code: 0 };
  return {
    text: "usage: evolve.mjs run <scratchpad> begin <run>|next|report|status|stop|undo <run>",
    code: 2,
  };
}

let result;
try {
  result = await main(process.argv.slice(2));
} catch (err) {
  if (!(err instanceof RunError)) throw err;
  result = { text: `Not accepted: ${err.message}`, code: 1 };
}
process.stdout.write(`${result.text}\n`);
process.exitCode = result.code;
