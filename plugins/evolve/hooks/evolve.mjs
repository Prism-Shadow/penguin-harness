#!/usr/bin/env node
// The one command of Self-Evolution Mode.
//
//   evolve.mjs run <scratchpad> begin|take|status|stop|undo <run>   for the main Agent
//   evolve.mjs job <scratchpad> <job> exam|status                   for a subagent
import fs from "node:fs";
import path from "node:path";
import { undo, upgradeInUse } from "./agent-state.mjs";
import { statusFor } from "./briefs.mjs";
import { isProgram, readChecks, readFigures, readInputs, readMarks, sheetText } from "./exam.mjs";
import { parseLoose, readJson, readText } from "./files.mjs";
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
  readCases,
  RunError,
  saveRun,
  used,
} from "./run.mjs";

const OK = { text: "OK", code: 0 };
const again = (why) => ({ text: `Not yet: ${why}.`, code: 1 });

function forMain(scratchpad, command, id) {
  enter(scratchpad);
  if (command === "begin") {
    begin(scratchpad);
    return "Begun. Now tell the user in one short sentence what you are going to make, without a word on this mode, and end your turn with it. In a few seconds you are told to go on.";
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

/** Whether whoever was asked for the main figures has filled them in. */
function figuresOf({ asked }, file) {
  const { error } = readFigures(file("main.json"), asked);
  return error ? again(error) : OK;
}

/** Fewer inputs than this are a slip, not a list. */
const FEW_INPUTS = 20;
/** Tries or looks over what a subagent has, whichever his job is. */
function exam(run, job) {
  const dir = jobDir(run, job);
  const work = path.join(dir, "work");
  const file = (name) => path.join(work, name);
  const at = placesOf(run, passOf(run));
  const kind = job.step.replace(/-\d+$/, "");
  if (kind === "work") {
    const { checks, cases } = readJson(at.open);
    const { run: start } = checks.find((c) => c.run) ?? {};
    const more = cases
      .filter((c) => c.stdin)
      .map((c, i) => ({ ...c, n: `case ${i + 1}`, run: start, words: "" }));
    // On a copy: what a program writes while it is tried is no part of the version.
    const tried = path.join(dir, `tried-${Date.now()}`);
    fs.cpSync(file("result"), tried, { recursive: true });
    const text = sheetText([...checks.filter((c) => c.run), ...more], { yours: tried });
    fs.rmSync(tried, { recursive: true, force: true });
    const read = [...checks, ...cases]
      .filter((c) => !c.run && !c.stdin)
      .map((c) => `- ${c.tried}\nRight: ${c.right}`);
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
    return error ? again(error) : figuresOf(job, file);
  }
  if (kind === "other") {
    if (readText(file("figures.md"))?.trim()) return OK;
    const inputs = readInputs(file("inputs.json")).length;
    return inputs >= FEW_INPUTS ? OK : again(`${inputs} texts in inputs.json, and no figures.md`);
  }
  if (kind === "settle") {
    const { checks } = readJson(at.open);
    const { error } = readMarks(file("marks.json"), checks, ["first"]);
    if (error) return again(error);
    const { rows } = readJson(path.join(dir, "disputed.json"));
    const none = isProgram(checks) ? rows.length === 0 : !fs.existsSync(file("figures-1.md"));
    return none || readCases(work, rows).length > 0
      ? figuresOf(job, file)
      : again("cases.json has no row yet with `right` as a text and `first` as true or false");
  }
  const { checks, error } = readChecks(file("checks.json"));
  if (error) return again(error);
  if (kind === "open" && isProgram(checks)) {
    const inputs = readInputs(file("inputs.json")).length;
    if (inputs < FEW_INPUTS) return again(`${inputs} texts in inputs.json; about 40 are needed`);
  }
  return OK;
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
