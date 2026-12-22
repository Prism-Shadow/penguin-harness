// One background job: a folder of its own with BRIEF.md, a command that checks the result, and the
// result. A subagent reads only its folder and writes only there; the run takes the result over
// when the check has passed, as a frozen copy.
import fs from "node:fs";
import path from "node:path";
import {
  hashTree,
  listFiles,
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
/** Written once the first part of a review or a judgement is in: the answers are in the folder now. */
const OPENED = "opened.json";
const OWN_FILES = new Set([PASSED, OPENED, "job.json", "check", "check.cmd", "BRIEF.md"]);

/** Creates a job folder; `write(dir, check)` lays its inputs down and returns the brief. */
export function createJob(jobsDir, id, spec, write) {
  const dir = path.join(jobsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const check = writeLauncher(dir, "check", ["check", dir]);
  writeJson(path.join(dir, "job.json"), { id, ...spec });
  writeText(path.join(dir, "BRIEF.md"), write(visiblePath(dir), check, dir));
  return dir;
}

/**
 * Where the answers wait until a reviewer or a judge has written down what is correct. Whoever
 * reads an answer first tends to find it right; so they establish the facts first, and the check
 * command hands the answers over afterwards.
 */
const heldDir = (dir) => {
  const { run, id } = readJson(path.join(dir, "job.json"));
  return path.join(dir, "..", "..", run, "held", id);
};

/** Lays down the first part, `facts.json`, and keeps `answers` (label to writer) for the second. */
export function holdAnswers(dir, criteria, answers) {
  for (const [label, copy] of Object.entries(answers)) copy(path.join(heldDir(dir), label));
  const facts = checkList(criteria).map(({ id, text }) => [
    id,
    { check: text, expected: "", source: "", ref: "" },
  ]);
  writeJson(path.join(dir, "facts.json"), Object.fromEntries(facts));
}

/** How many trials a reviewer or a judge thinks up for an answer that is a program. */
const MIN_TESTS = 10;
const PROGRAM = /\.(py|[cm]?[jt]sx?|sh|rb|go|rs|java|kt|swift|c|cc|cpp|cs|php|lua|sql|html)$/i;
const isProgram = (dir) =>
  listFiles(heldDir(dir)).some((f) => f.includes("/files/") && PROGRAM.test(f));

function readTests(dir) {
  const { tests } = readJson(path.join(dir, "tests.json")) ?? {};
  const good = Array.isArray(tests)
    ? tests.filter((t) => isText(t?.input) && isText(t.expected))
    : [];
  return good.length < MIN_TESTS
    ? [
        `tests.json: the answer is a program, so write ${MIN_TESTS} trials or more before you see it, found ${good.length}: { "tests": [{ "input": "what a user would really type or do", "expected": "the correct result" }] }. At least half of them awkward: other wording, spelled-out numbers, a limit just reached and just missed, a change of mind, two things at once, something missing`,
      ]
    : [];
}

const PAGE = /https?:\/\/[^\s"'<>()，。、；（）《》「」]+/g;
const SEARCH = /[/.](bing|google|duckduckgo|baidu|sogou|so)\.[a-z.]+\/(html\/?|search|s|web)\b/;

/** Where a fact comes from, and what each kind of source has to name. */
const sources = {
  page: ({ ref }) => {
    const pages = String(ref).match(PAGE) ?? [];
    if (pages.length === 0) return "names no address; give the page you opened, or `none`";
    return pages.every((p) => SEARCH.test(p))
      ? "is a search page; open a result that states the fact, or use `none`"
      : null;
  },
  command: () => null,
  file: () => null,
  task: () => null,
  opinion: (_, criterion) =>
    criterion.judged ? null : "is `opinion`, but this check is about a fact",
  none: () => null,
};

function readFacts(facts, criteria) {
  return checkList(criteria).flatMap(({ id, criterion }) => {
    const row = facts[id] ?? {};
    if (!isText(row.expected)) return [`facts.json: "${id}".expected is empty`];
    const source = sources[row.source];
    if (!source) {
      return [`facts.json: "${id}".source must be one of ${Object.keys(sources).join(", ")}`];
    }
    const wrong = source(row, criteria[criterion]);
    return wrong ? [`facts.json: the source of "${id}" ${wrong}`] : [];
  });
}

/**
 * The checks nobody could hold against anything: the reviewer says so, or names a page it never
 * got to see or a command it never ran. `calls` are its tool calls, as its Trace has them.
 */
export function unverified(dir, criteria, calls) {
  const facts = readJson(path.join(dir, "facts.json")) ?? {};
  const seen = (page) => {
    const address = page.replace(/^https?:\/\/|[.,;:/]+$/g, "");
    // A page that a script fills in is read through its site's interface, under the same long id.
    const host = address.split("/")[0];
    const ids = address.slice(host.length).match(/[\w-]{12,}/g) ?? [];
    return calls.some(
      ({ args, output }) =>
        output.trim().length >= 40 &&
        (args.includes(address) || (args.includes(host) && ids.some((id) => args.includes(id)))),
    );
  };
  const ran = calls.some((c) => c.name === "exec_command" && !/[\\/]check\b/.test(c.args));
  return checkList(criteria)
    .map(({ id }) => id)
    .filter((id) => {
      const { source, ref } = facts[id] ?? {};
      if (source === "page") return !(String(ref).match(PAGE) ?? []).some(seen);
      return source === "none" || source === undefined || (source === "command" && !ran);
    });
}

/** The pages a reviewer took its facts from: a judge may start from them, not from its verdicts. */
export const pagesOf = (dir) => [
  ...new Set(
    Object.values(readJson(path.join(dir, "facts.json")) ?? {})
      .filter((row) => row?.source === "page")
      .flatMap((row) => String(row.ref).match(PAGE) ?? []),
  ),
];

/** The first part of a review or judgement: null when it is in, else what to do about it. */
function firstPart(dir, job) {
  if (job.criteria === undefined || fs.existsSync(path.join(dir, OPENED))) return null;
  const facts = readJson(path.join(dir, "facts.json"));
  if (!facts) return ["facts.json is missing or is not valid JSON"];
  const program = isProgram(dir);
  const errors = [...readFacts(facts, job.criteria), ...(program ? readTests(dir) : [])];
  if (errors.length > 0) return errors;
  fs.cpSync(heldDir(dir), dir, { recursive: true });
  const checks = blankSheet(job.criteria, job.labels ?? ["pass"]);
  for (const [id, row] of Object.entries(checks)) row.expected = facts[id].expected;
  const undecided = Object.fromEntries((job.labels ?? ["pass"]).map((label) => [label, null]));
  const tests = program
    ? readJson(path.join(dir, "tests.json")).tests.map((t) => ({ ...t, ...undecided }))
    : null;
  const sheet = job.kind === "review" ? "review.json" : "scores.json";
  writeJson(path.join(dir, sheet), {
    ...(tests ? { tests } : {}),
    checks,
    ...(job.kind === "review" ? { causes: [] } : {}),
  });
  writeJson(path.join(dir, OPENED), { at: new Date().toISOString() });
  return [
    `Part 1 is in. Now do part 2: ${fs
      .readdirSync(heldDir(dir))
      .map((label) => visiblePath(path.join(dir, label, "answer.md")))
      .join(
        ", ",
      )} and the files beside are there to read, and ${visiblePath(path.join(dir, sheet))} to fill in`,
  ];
}

/** The verdict sheet a judge or a reviewer fills in: every check is there, undecided. */
function blankSheet(criteria, labels) {
  const verdicts = Object.fromEntries(labels.map((label) => [label, null]));
  return Object.fromEntries(
    checkList(criteria).map(({ id, text }) => [
      id,
      { check: text, expected: "", ...verdicts, why: "" },
    ]),
  );
}

function readSheet({ checks: sheet, tests }, criteria, labels) {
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
  for (const label of Array.isArray(tests) ? labels : []) {
    if (!tests.every((t) => typeof t?.[label] === "boolean")) {
      errors.push(`tests: run every trial and set "${label}" to true or false`);
    } else if (tests.some((t) => !t[label]) && !Object.values(verdicts[label]).includes(false)) {
      errors.push(
        `"${label}" failed a trial, but every check is true; the check that the trial belongs to does not hold`,
      );
    }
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
    const { errors, verdicts } = readSheet(value, job.criteria, ["pass"]);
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
    const { errors, verdicts } = readSheet(value, job.criteria, job.labels);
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
  const job = readJson(path.join(dir, "job.json"));
  const errors = (job && firstPart(dir, job)) ?? readResult(dir).errors;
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
