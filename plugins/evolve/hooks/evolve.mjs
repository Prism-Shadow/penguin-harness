#!/usr/bin/env node
// The command of Self-Evolution Mode. The start hook hands the main Agent a launcher with the
// Session's folder baked in. The Agent begins a run with it and leaves the rest to the stop hook.
//
//   evolve.mjs run <scratchpad> begin <run>
//   evolve.mjs run <scratchpad> more      has a run that ended without a gain go on
//   evolve.mjs run <scratchpad> status|stop
//   evolve.mjs run <scratchpad> undo <run>
//   evolve.mjs check <job folder>        a subagent's last step
//   evolve.mjs next <scratchpad> <id>    waits for a subagent's next job
//   evolve.mjs undo <agent folder> <run> takes back the upgrade that run made
import fs from "node:fs";
import path from "node:path";
import { undo, upgradeInUse } from "./agent-state.mjs";
import { atWork } from "./crew.mjs";
import { readJson } from "./files.mjs";
import { checkJob, THEN } from "./jobs.mjs";
import { enter } from "./lock.mjs";
import { waitForNext } from "./wait.mjs";
import { phaseOf, stoppedByUser } from "./report.mjs";
import { beginRun, goOn, loadOffer, loadRun, RunError, saveRun, stopRun, tick } from "./run.mjs";
import { overText, turnOf } from "./turns.mjs";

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

/**
 * Tells the main Agent how a run ended; the stop hook then need not. What the user gets after a stop
 * is a message of its own, for the subagents have to be stopped first: here the main Agent only
 * answers him. Asked to write nothing, a model writes that it writes nothing.
 */
function explain(run) {
  if (run.status === "done" || stoppedByUser(run))
    return "Self-evolution run: it is over, as the user wished. Tell him in one short sentence that you have stopped, and end your turn; call nothing. What he has got from it comes with the next message, which you are asked for right away.";
  run.explained = true;
  saveRun(run);
  return overText(run);
}

function runCommand(scratchpad, command, id) {
  if (command === "undo") return undoText(path.dirname(path.dirname(scratchpad)), id);
  const run = command === "begin" ? loadOffer(scratchpad, id) : loadRun(scratchpad);
  if (!run)
    throw new RunError(
      "no run was prepared here; the user starts one by sending a message with Self-Evolution Mode on.",
    );
  if (command === "begin") {
    beginRun(run, readJson(path.join(scratchpad, "evolve", run.run, "setup.json")));
    tick(run);
    if (run.status !== "running") return explain(run);
    const { text } = turnOf(run);
    saveRun(run);
    return text;
  }
  if (command === "more") {
    goOn(run);
    tick(run);
    const { text } = turnOf(run, "The run goes on where it stopped.");
    saveRun(run);
    return text;
  }
  if (command === "status") {
    if (run.status === "running")
      return `${phaseOf(run)} ${atWork(run).length} subagent(s) at work.`;
    return run.status === "done" ? `The last run is over: ${run.outcome}.` : overText(run);
  }
  if (command === "stop") {
    if (run.reported)
      return "Nothing is running any more, and the user has the report. Answer him.";
    if (run.status === "running") stopRun(run, "the user asked for it");
    return explain(run);
  }
  if (run.status === "running")
    return "Nothing is due now. You are called when there is something to do.";
  throw new RunError(`unknown command "${command}"`);
}

/** What a subagent that has passed its check does next, when it was started for more than one job. */
function thenText(dir) {
  const { next } = readJson(path.join(dir, THEN)) ?? {};
  return next
    ? `. This part is done, and there is one more for you later. Run \`${next}\` once, with \`run_in_background\` set to true, and end your turn. It waits, and its output reaches you as a message that names your next part.`
    : "";
}

async function main([mode, target, command, id]) {
  if (mode === "check" && target) {
    const errors = await checkJob(target);
    return errors
      ? { text: `NOT DONE YET:\n- ${errors.join("\n- ")}`, code: 1 }
      : { text: `OK${thenText(target)}`, code: 0 };
  }
  if (mode === "next" && target && command)
    return { text: waitForNext(target, command, { once: id === "--now" }), code: 0 };
  if (mode === "undo" && target && fs.existsSync(target))
    return { text: undoText(target, command), code: 0 };
  if (mode === "run" && target) {
    enter(target);
    return { text: runCommand(target, command ?? "status", id), code: 0 };
  }
  return {
    text: "usage: evolve.mjs run <scratchpad> begin <run>|more|status|stop|undo <run>",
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
