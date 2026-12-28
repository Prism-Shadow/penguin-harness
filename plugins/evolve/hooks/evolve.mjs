#!/usr/bin/env node
// The one command of Self-Evolution Mode.
//
//   evolve.mjs run <scratchpad> begin|take|status|stop|undo <run>   for the main Agent
//   evolve.mjs job <scratchpad> <job> exam|status                   for a subagent
import fs from "node:fs";
import path from "node:path";
import { undo, upgradeInUse } from "./agent-state.mjs";
import { statusFor } from "./briefs.mjs";
import { readChecks, readMarks, sheetText, writeForm } from "./exam.mjs";
import { parseLoose, readJson, readText, writeJson, writeText } from "./files.mjs";
import { enter } from "./lock.mjs";
import { takeNews, undoneText } from "./report.mjs";
import {
  begin,
  carryOut,
  endRun,
  jobDir,
  loadRun,
  passOf,
  placesOf,
  RunError,
  saveRun,
  used,
} from "./run.mjs";
import { layOut } from "./work.mjs";

const OK = { text: "OK", code: 0 };
const again = (why) => ({ text: `Not yet: ${why}.`, code: 1 });

function forMain(scratchpad, command, id) {
  enter(scratchpad);
  if (command === "begin") {
    begin(scratchpad);
    return "Begun. Now do the task and answer the user as you always do.";
  }
  if (command === "undo") {
    const agentDir = path.dirname(path.dirname(scratchpad));
    const run = id ?? upgradeInUse(agentDir)?.run;
    return undoneText(run ? undo(agentDir, run) : { refused: "there is no upgrade in use" });
  }
  const run = loadRun(scratchpad);
  if (!run) throw new RunError("there is no run in this conversation");
  if (command === "status") {
    const { minutes, tokens } = used(run);
    return `${run.status}; ${minutes} of ${run.limit.minutes} minutes, ${tokens} of ${run.limit.tokens} new Tokens.`;
  }
  if (command === "stop") {
    if (run.status !== "running") return "Nothing is running any more.";
    endRun(run, "stopped", "user");
    run.tell = [];
    delete run.pending;
    saveRun(run);
    return "Stopped. Say so to the user in one sentence: what he has stays as it is, and the Agent keeps its version.";
  }
  if (command !== "take") throw new RunError(`unknown command "${command}"`);
  if (run.pending) carryOut(run);
  const text = takeNews(run);
  saveRun(run);
  return text || "There is nothing to tell.";
}

/** Tries, freezes or looks over what a subagent has, whichever his job is. */
function exam(run, job) {
  const dir = jobDir(run, job);
  const work = path.join(dir, "work");
  const file = (name) => path.join(work, name);
  const at = placesOf(run, passOf(run));
  const kind = job.step.replace(/-\d+$/, "");
  if (kind === "work") {
    const { checks } = readJson(at.open);
    // On a copy: what a program writes while it is tried is no part of the version.
    const tried = path.join(dir, `tried-${Date.now()}`);
    fs.cpSync(file("result"), tried, { recursive: true });
    const text = sheetText(
      checks.filter((c) => c.run),
      { yours: tried },
    );
    fs.rmSync(tried, { recursive: true, force: true });
    const read = checks.filter((c) => !c.run).map((c) => `${c.n}. ${c.tried}\nRight: ${c.right}`);
    return {
      text: [
        text,
        read.length ? `Read your version and settle these yourself:\n${read.join("\n")}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      code: 0,
    };
  }
  if ((kind === "sibling" || kind === "harder") && !readText(file("task.md"))?.trim())
    return again("task.md is empty");
  if (kind === "harder") return OK;
  if (kind === "grade" || kind === "judge") {
    const checks = parseLoose(readText(file("checks-frozen.json")));
    const labels = kind === "grade" ? ["X", "Y"] : Object.keys(job.labels);
    const { error } = readMarks(file("marks.json"), checks, labels);
    return error ? again(error) : OK;
  }
  const { checks, error } = readChecks(file("checks.json"));
  if (error) return again(error);
  if (kind !== "open") return OK;
  const frozen = path.join(dir, "frozen.json");
  if (!readText(frozen)) {
    writeJson(frozen, { checks });
    const seen = path.join(dir, "seen");
    layOut(seen, at.first, at.origin);
    writeForm(file("marks.json"), checks, ["result"]);
    writeText(file("sheet.md"), sheetText(checks, { result: seen }));
    return {
      text: `The checks are frozen. The result is in ${seen}, its message to the user in ${path.join(at.first, "answer.md")}, and what it gives for each check in sheet.md. Now fill in marks.json.`,
      code: 0,
    };
  }
  const { error: missing } = readMarks(file("marks.json"), readJson(frozen).checks, ["result"]);
  return missing ? again(missing) : OK;
}

function main([mode, scratchpad, ...rest]) {
  if (mode === "run") return { text: forMain(scratchpad, rest[0] ?? "status", rest[1]), code: 0 };
  const run = mode === "job" && loadRun(scratchpad);
  const job = run && run.jobs.find((j) => j.id === rest[0]);
  if (!job) return { text: "usage: evolve begin|status|stop|undo, or exam|status", code: 2 };
  return rest[1] === "exam" ? exam(run, job) : { text: statusFor(run, job), code: 0 };
}

let result;
try {
  result = main(process.argv.slice(2));
} catch (err) {
  if (!(err instanceof RunError)) throw err;
  result = { text: `Not done: ${err.message}.`, code: 1 };
}
process.stdout.write(`${result.text}\n`);
process.exitCode = result.code;
