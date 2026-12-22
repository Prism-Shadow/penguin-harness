// One background job: a folder of its own with BRIEF.md, a command that checks the result, and the
// result. A subagent reads only its folder and writes only there; the run takes the result over
// when the check has passed, as a frozen copy.
import fs from "node:fs";
import path from "node:path";
import {
  hashTree,
  readJson,
  readText,
  visiblePath,
  writeJson,
  writeLauncher,
  writeText,
} from "./files.mjs";
import { readLesson } from "./lesson.mjs";
import { checkList, readCriteria } from "./score.mjs";

const PASSED = "passed.json";
const OWN_FILES = new Set([PASSED, "job.json", "check", "check.cmd", "BRIEF.md"]);

/** Creates a job folder; `write(dir, check)` lays its inputs down and returns the brief. */
export function createJob(jobsDir, id, spec, write) {
  const dir = path.join(jobsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const check = writeLauncher(dir, "check", ["check", dir]);
  writeJson(path.join(dir, "job.json"), { id, ...spec });
  writeText(path.join(dir, "BRIEF.md"), write(visiblePath(dir), check, dir));
  return dir;
}

/** The verdict sheet a judge or a reviewer fills in: every check is there, undecided. */
export function blankSheet(criteria, labels) {
  const verdicts = Object.fromEntries(labels.map((label) => [label, null]));
  return Object.fromEntries(
    checkList(criteria).map(({ id, text }) => [
      id,
      { check: text, expected: "", ...verdicts, why: "" },
    ]),
  );
}

function readSheet(sheet, criteria, labels) {
  const errors = [];
  const verdicts = Object.fromEntries(labels.map((label) => [label, {}]));
  for (const { id } of checkList(criteria)) {
    const row = sheet?.[id];
    if (!row || typeof row !== "object") {
      errors.push(`checks["${id}"] is missing`);
      continue;
    }
    for (const label of labels) {
      if (typeof row[label] !== "boolean")
        errors.push(`checks["${id}"].${label} must be true or false`);
      else verdicts[label][id] = row[label];
    }
    if (!String(row.why ?? "").trim()) errors.push(`checks["${id}"].why is empty`);
  }
  return { errors, verdicts };
}

const isText = (v) => typeof v === "string" && v.trim() !== "";

const readers = {
  work(dir) {
    const text = (readText(path.join(dir, "answer.md")) ?? "").trim();
    return text.length < 2 ? { errors: ["answer.md is missing or empty"] } : { result: {} };
  },
  sibling(dir) {
    const value = readJson(path.join(dir, "sibling.json"));
    if (!value) return { errors: ["sibling.json is missing or is not valid JSON"] };
    if (isText(value.none)) return { result: { none: value.none.trim() } };
    const errors = ["title", "task", "answer_key"]
      .filter((key) => !isText(value[key]))
      .map((key) => `\`${key}\` is missing`);
    const read = readCriteria(value.criteria);
    if (read.errors) errors.push(...read.errors);
    if (errors.length > 0) return { errors };
    return {
      result: {
        title: value.title.trim(),
        task: value.task.trim(),
        answer_key: value.answer_key.trim(),
        criteria: read.criteria,
      },
    };
  },
  review(dir, job) {
    const value = readJson(path.join(dir, "review.json"));
    if (!value) return { errors: ["review.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(value.checks, job.criteria, ["pass"]);
    const causes = Array.isArray(value.causes)
      ? value.causes.filter(isText).map((c) => c.trim())
      : [];
    const lost = Object.values(verdicts.pass).includes(false);
    if (errors.length === 0 && lost && causes.length === 0) {
      errors.push("`causes` is empty although a check failed; say why it failed");
    }
    if (errors.length > 0) return { errors };
    return { result: { verdicts: verdicts.pass, causes: lost ? causes.slice(0, 4) : [] } };
  },
  lesson(dir, job) {
    const { lesson, errors } = readLesson(
      readJson(path.join(dir, "lesson.json")),
      path.join(dir, "lesson.md"),
      {
        taskText: job.task_text,
        checks: job.checks,
        taken: (name) => job.taken.includes(name),
      },
    );
    return errors ? { errors } : { result: lesson };
  },
  judge(dir, job) {
    const value = readJson(path.join(dir, "scores.json"));
    if (!value) return { errors: ["scores.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(value.checks, job.criteria, job.labels);
    if (errors.length > 0) return { errors };
    const why = Object.fromEntries(Object.entries(value.checks).map(([id, row]) => [id, row.why]));
    return { result: { verdicts, why } };
  },
};

/** Reads a job's result: `{ result }`, or `{ errors }` for the subagent to fix. */
export function readResult(dir) {
  const job = readJson(path.join(dir, "job.json"));
  if (!job || !readers[job.kind]) return { errors: ["job.json was changed; restore it"] };
  return readers[job.kind](dir, job);
}

const resultHash = (dir) => hashTree(dir, (rel) => OWN_FILES.has(rel));

/** The subagent's last step: passes the result, or says what is missing. */
export function checkJob(dir) {
  const { errors } = readResult(dir);
  if (errors) {
    fs.rmSync(path.join(dir, PASSED), { force: true });
    return errors;
  }
  writeJson(path.join(dir, PASSED), { hash: resultHash(dir), at: new Date().toISOString() });
  return null;
}

/**
 * A job's checked result: null until its check has passed on exactly what is there now. Once the
 * subagent has ended nothing changes any more, so the check it forgot is run for it.
 */
export function passedResult(dir, ended = false) {
  if (ended) checkJob(dir);
  const passed = readJson(path.join(dir, PASSED));
  if (!passed || passed.hash !== resultHash(dir)) return null;
  const { result } = readResult(dir);
  return result ? { result, at: passed.at } : null;
}

/** Copies an answer and its files, `clean` applied to the answer's text. */
export function copyWork(from, to, clean = (text) => text) {
  fs.mkdirSync(to, { recursive: true });
  writeText(path.join(to, "answer.md"), clean(readText(path.join(from, "answer.md")) ?? ""));
  const files = path.join(from, "files");
  if (fs.existsSync(files)) {
    fs.cpSync(files, path.join(to, "files"), {
      recursive: true,
      filter: (src) =>
        !/(^|[\\/])(node_modules|\.git|__pycache__|\.venv)$/.test(src) &&
        !fs.lstatSync(src).isSymbolicLink(),
    });
  }
}
