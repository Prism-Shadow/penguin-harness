#!/usr/bin/env node
// The one command of Self-Evolution Mode.
//
//   evolve.mjs run <scratchpad> begin|check|take|status|stop|undo <run>   for the main Agent
//   evolve.mjs job <scratchpad> <job> exam|compare <n>...|status          for a subagent
import fs from "node:fs";
import path from "node:path";
import { undo, upgradeInUse } from "./agent-state.mjs";
import { atFirst, inputsOf, statusFor } from "./briefs.mjs";
import { readChecks, readInputs, readMarks, sheetText, wrongOn } from "./exam.mjs";
import { listFiles, parseLoose, readJson, readText, writeJson } from "./files.mjs";
import { enter } from "./lock.mjs";
import { openingText, takeNews, undoneText } from "./report.mjs";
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

const OK = { text: "OK", code: 0 };
const again = (why) => ({ text: `Not yet: ${why}.`, code: 1 });

function forMain(scratchpad, command, id) {
  enter(scratchpad);
  if (command === "check") {
    begin(scratchpad, "check");
    return "Noted. Now do what the user asked and answer him as you always do, without a word on this mode.";
  }
  if (command === "begin") {
    const { language } = begin(scratchpad, "loop");
    return `Begun. Your message to the user is now the text between the two marks, word for word, and it ends your turn: in a few seconds you are told to go on with his task.\n<message>\n${openingText(language)}\n</message>`;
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

/** With a copy of the worker's version: what a program writes while it is tried is no part of it. */
function onCopy(dir, use) {
  const copy = path.join(dir, `tried-${Date.now()}`);
  fs.cpSync(path.join(dir, "work/result"), copy, { recursive: true });
  const result = use(copy);
  fs.rmSync(copy, { recursive: true, force: true });
  return result;
}

const linesIn = (file) => (readText(file) ?? "").trimEnd().split("\n").length;
const AT_A_TIME = 20;
/** For the worker: where his version is wrong by what others worked out, on what he has seen so far. */
function compared(run, job, settled) {
  const dir = jobDir(run, job);
  const file = path.join(dir, "seen.json");
  const at = placesOf(run, passOf(run));
  const inputs = inputsOf(at);
  if (!passOf(run).program || inputs.length === 0)
    return "There is nothing to compare with: go by the checks and your own trials.";
  const seen = readJson(file) ?? { open: atFirst(inputs), settled: [] };
  seen.settled = [...new Set([...seen.settled, ...settled.map(Number)])];
  const start = readJson(at.open).checks.find((c) => c.run).run;
  const look = () => {
    const found = onCopy(dir, (yours) => wrongOn(start, inputs.slice(0, seen.open), yours));
    const left = found.filter((r) => !seen.settled.includes(r.n));
    return { left, wrong: left.filter((r) => r.sure) };
  };
  const lines = [];
  let { left, wrong } = look();
  while (wrong.length === 0 && seen.open < inputs.length) {
    const more = Math.min(Math.ceil(inputs.length / 4), inputs.length - seen.open);
    seen.open += more;
    ({ left, wrong } = look());
    lines.push(
      `All before are right. ${more} new ones: at first sight yours is wrong on ${wrong.length} of them.`,
    );
  }
  writeJson(file, seen);
  const rest = left.length - wrong.length;
  lines.push(
    `${seen.open} of ${inputs.length} inputs seen, ${seen.settled.length} settled by you. On ${wrong.length} yours lacks a figure that is right by the writer; on ${rest} more it states one where the person has to be asked first.`,
  );
  const made = (of) => listFiles(of).filter((f) => !fs.existsSync(path.join(at.origin, f)));
  const long = (of) => made(of).reduce((n, f) => n + linesIn(path.join(of, f)), 0);
  lines.push(
    `Yours has ${long(path.join(dir, "work/result"))} lines, the first version ${long(path.join(dir, "work/first"))}.`,
  );
  return [lines.join("\n"), ...left.slice(0, AT_A_TIME).map((r) => r.shown)].join("\n\n");
}

/** Fewer inputs than this are a slip, not a list. */
const FEW_INPUTS = 20;
/** Tries or looks over what a subagent has, whichever his job is. */
function exam(run, job) {
  const dir = jobDir(run, job);
  const work = path.join(dir, "work");
  const file = (name) => path.join(work, name);
  const kind = job.step.replace(/-\d+$/, "");
  if (kind === "work") {
    const { checks } = readJson(placesOf(run, passOf(run)).open);
    return { text: onCopy(dir, (yours) => sheetText(checks, { yours })), code: 0 };
  }
  if (kind === "grade" || kind === "judge") {
    const checks = parseLoose(readText(file("checks-frozen.json")));
    const labels = kind === "grade" ? ["X", "Y"] : Object.keys(job.labels);
    const { error } = readMarks(file("marks.json"), checks, labels);
    return error ? again(error) : OK;
  }
  if (kind === "check")
    return Array.isArray(parseLoose(readText(file("mistakes.json")) ?? ""))
      ? OK
      : again("mistakes.json is missing or no JSON list");
  if (kind === "apart") {
    const read = readInputs(file("inputs.json"));
    if (!read && ["figures.md", "none.md"].some((name) => readText(file(name))?.trim())) return OK;
    const { inputs, unusable } = read ?? { inputs: [], unusable: 0 };
    if (inputs.length >= FEW_INPUTS && unusable === 0) return OK;
    return again(
      `${inputs.length} inputs in inputs.json, ${unusable} entries without one${read ? "" : ", and no figures.md"}`,
    );
  }
  if (kind === "sibling" && !readText(file("task.md"))?.trim()) return again("task.md is empty");
  const { error } = readChecks(file("checks.json"));
  return error ? again(error) : OK;
}

function main([mode, scratchpad, ...rest]) {
  if (mode === "run") return { text: forMain(scratchpad, rest[0] ?? "status", rest[1]), code: 0 };
  const run = mode === "job" && loadRun(scratchpad);
  const job = run && run.jobs.find((j) => j.id === rest[0]);
  if (!job)
    return { text: "usage: evolve begin|check|status|stop|undo, or exam|compare|status", code: 2 };
  if (rest[1] === "compare") return { text: compared(run, job, rest.slice(2)), code: 0 };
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
