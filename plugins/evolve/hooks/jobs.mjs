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
import { disputeSheet, leaked, readSolved, readTrials, runTrials, solveSheet } from "./trials.mjs";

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
const inRun = (dir, ...rest) =>
  path.join(dir, "..", "..", readJson(path.join(dir, "job.json")).run, ...rest);
const heldDir = (dir) => inRun(dir, "held", readJson(path.join(dir, "job.json")).id);

/** The frozen trials of a set, kept with the run and out of every job's folder. */
export const trialsFile = (runDir, name) => path.join(runDir, "trials", `${name}.json`);
const trialsOf = (dir, job) =>
  job.trials ? readJson(trialsFile(inRun(dir), job.trials)).trials : [];
/** What came out when the check command ran the trials: `{ [label]: { [trial]: result } }`. */
const measuredFile = (dir, job) => inRun(dir, "measured", `${job.id}.json`);

/** The checks a job has to hold against facts: all there are, or the disputed ones. */
const checksOf = (job) =>
  checkList(job.criteria).filter(({ id }) => !job.only || job.only.includes(id));
/** The trials only a reader can decide, because what must come out has no fixed value. */
const readTrialsOf = (dir, job) =>
  trialsOf(dir, job).filter((t) => t.statement && (!job.only || job.only.includes(t.id)));

/** Lays down the first part, `facts.json`, and keeps `answers` (label to writer) for the second. */
export function holdAnswers(dir, answers) {
  const job = readJson(path.join(dir, "job.json"));
  for (const [label, copy] of Object.entries(answers)) copy(path.join(heldDir(dir), label));
  const facts = checksOf(job).map(({ id, text }) => [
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
        `tests.json: the answer is a program, so write ${MIN_TESTS} trials or more before you see it, found ${good.length}: { "tests": [{ "input": "what a user would really type or do", "expected": "the correct result" }] }. At least half of them awkward: a limit just reached and just missed, rules acting together, valid input in an unusual form, input that is incomplete or corrected later`,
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

function readFacts(facts, job) {
  const { criteria } = job;
  return checksOf(job).flatMap(({ id, criterion }) => {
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
export function unverified(dir, calls) {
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
  return checksOf(readJson(path.join(dir, "job.json")))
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

const isOpened = (dir) => fs.existsSync(path.join(dir, OPENED));

/** What the first part of a review or judgement still lacks. */
function firstPart(dir, job) {
  const facts = readJson(path.join(dir, "facts.json"));
  if (!facts) return ["facts.json is missing or is not valid JSON"];
  return [...readFacts(facts, job), ...(!job.trials && isProgram(dir) ? readTests(dir) : [])];
}

/** Hands the answers over, with the trials run on each, and lays down the sheet to fill in. */
async function openAnswers(dir, job) {
  const labels = job.labels ?? ["pass"];
  const facts = readJson(path.join(dir, "facts.json"));
  fs.cpSync(heldDir(dir), dir, { recursive: true });
  const undecided = Object.fromEntries(labels.map((label) => [label, null]));
  const checks = Object.fromEntries(
    checksOf(job).map(({ id, text }) => [
      id,
      { check: text, expected: facts[id].expected, ...undecided, why: "" },
    ]),
  );
  const trials = trialsOf(dir, job);
  const measured = {};
  for (const label of trials.length > 0 ? labels : []) {
    const files = path.join(dir, job.labels ? label : "work", "files");
    measured[label] = await runTrials(files, trials, path.join(dir, `.trials-${label}`));
  }
  writeJson(measuredFile(dir, job), measured);
  const input = ({ command, stdin }) => ({ command, ...(stdin.length > 0 ? { stdin } : {}) });
  for (const t of readTrialsOf(dir, job)) {
    const output = Object.fromEntries(labels.map((label) => [label, measured[label][t.id].output]));
    checks[t.id] = {
      check: t.statement,
      input: input(t),
      output: job.labels ? output : output.pass,
      ...undecided,
      why: "",
    };
  }
  if (job.kind === "review" && trials.length > 0) {
    const failed = trials.filter((t) => measured.pass[t.id].pass === false);
    writeJson(
      path.join(dir, "failed-trials.json"),
      failed.map((t) => ({
        criterion: job.criteria[t.criterion].name,
        ...input(t),
        expected: t.expect,
        because: t.because,
        output: measured.pass[t.id].output,
      })),
    );
  }
  const tests =
    !job.trials && isProgram(dir)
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

/** The verdicts of a filled-in sheet, the script's own on the trials that have a value included. */
function readSheet(dir, job, { checks: sheet, tests }) {
  const errors = [];
  const labels = job.labels ?? ["pass"];
  const measured = readJson(measuredFile(dir, job)) ?? {};
  const byValue = trialsOf(dir, job).filter((t) => t.expect && !job.only);
  const verdicts = Object.fromEntries(
    labels.map((label) => [
      label,
      Object.fromEntries(byValue.map((t) => [t.id, measured[label][t.id].pass])),
    ]),
  );
  for (const { id } of [...checksOf(job), ...readTrialsOf(dir, job)]) {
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
  sibling(dir, job) {
    const value = readJson(path.join(dir, "sibling.json"));
    if (!value) return { errors: ["sibling.json is missing or is not valid JSON"] };
    if (isText(value.none)) return { result: { none: value.none.trim() } };
    const errors = ["title", "task", "answer_key"]
      .filter((key) => !isText(value[key]))
      .map((key) => `\`${key}\` is missing`);
    const read = readCriteria(value.criteria);
    if (read.errors) errors.push(...read.errors);
    const runs = read.criteria?.some((c) => c.run);
    if (job.run_criteria && read.criteria && !runs)
      errors.push('mark the criteria that running the result shows with "run": true');
    const trials = runs ? readTrials(value.trials, read.criteria) : {};
    if (trials.errors) errors.push(...trials.errors);
    if (errors.length > 0) return { errors };
    return {
      result: {
        ...(trials.trials ? { trials: trials.trials } : {}),
        title: value.title.trim(),
        task: value.task.trim(),
        answer_key: value.answer_key.trim(),
        criteria: read.criteria,
      },
    };
  },
  trials(dir, job) {
    const value = readJson(path.join(dir, "trials.json"));
    if (!value) return { errors: ["trials.json is missing or is not valid JSON"] };
    if (isText(value.none)) return { result: { none: value.none.trim() } };
    const { trials, errors } = readTrials(value.trials, job.criteria);
    return errors ? { errors } : { result: { trials } };
  },
  solve(dir, job) {
    const { solved, errors } = readSolved(readJson(path.join(dir, "solved.json")), job.sheet);
    return errors ? { errors } : { result: { solved } };
  },
  review(dir, job) {
    const value = readJson(path.join(dir, "review.json"));
    if (!value) return { errors: ["review.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(dir, job, value);
    const causes = Array.isArray(value.causes)
      ? value.causes.filter(isText).map((c) => c.trim())
      : [];
    const lost = job.lost || Object.values(verdicts.pass).includes(false);
    if (errors.length === 0 && lost && causes.length === 0) {
      errors.push("`causes` is empty although a check or a trial failed; say why it failed");
    }
    if (causes.some((c) => leaked(c, trialsOf(dir, job), job.task_text ?? ""))) {
      errors.push(
        "`causes` repeats the input or a figure of a trial; say what KIND of input went wrong and which step was missing, so that the trial itself stays unknown",
      );
    }
    if (errors.length > 0) return { errors };
    const column = (name) =>
      Object.fromEntries(Object.entries(value.checks).map(([id, row]) => [id, row[name]]));
    return {
      result: {
        verdicts: verdicts.pass,
        asked: column("check"),
        why: column("why"),
        causes: lost ? causes.slice(0, 4) : [],
      },
    };
  },
  lesson(dir, job) {
    const { lesson, errors } = readLesson(
      readJson(path.join(dir, "lesson.json")),
      path.join(dir, "lesson.md"),
      {
        taskText: job.task_text,
        checks: job.checks,
        taken: (name) => job.taken.includes(name),
        causes: job.causes,
      },
    );
    return errors ? { errors } : { result: lesson };
  },
  judge(dir, job) {
    const value = readJson(path.join(dir, "scores.json"));
    if (!value) return { errors: ["scores.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(dir, job, value);
    if (errors.length > 0) return { errors };
    const why = Object.fromEntries(Object.entries(value.checks).map(([id, row]) => [id, row.why]));
    return { result: { verdicts, why } };
  },
};

/** Lays down the sheet of somebody who works out trials: `trials` alone, or what two disagreed on. */
export function solveSpec({ trials, disputes }) {
  return { sheet: trials ? solveSheet(trials) : disputeSheet(disputes) };
}

/** Reads a job's result: `{ result }`, or `{ errors }` for the subagent to fix. */
function readResult(dir) {
  const job = readJson(path.join(dir, "job.json"));
  if (!job || !readers[job.kind]) return { errors: ["job.json was changed; restore it"] };
  const waits = (job.kind === "review" || job.kind === "judge") && !isOpened(dir);
  return waits ? { errors: ["part 1 is not done"] } : readers[job.kind](dir, job);
}

const resultHash = (dir) => hashTree(dir, (rel) => OWN_FILES.has(rel));

/** Marks a result as passed, or says what is missing. */
function pass(dir) {
  const { errors } = readResult(dir);
  if (errors) {
    fs.rmSync(path.join(dir, PASSED), { force: true });
    return errors;
  }
  writeJson(path.join(dir, PASSED), { hash: resultHash(dir), at: new Date().toISOString() });
  return null;
}

/**
 * The subagent's last step: passes the result, or says what is missing. This is also where the
 * trials run: the subagent calls it with its command tool, so they run under the permissions and
 * in the sandbox the user has set, and never from a hook.
 */
export async function checkJob(dir) {
  const job = readJson(path.join(dir, "job.json"));
  if ((job?.kind === "review" || job?.kind === "judge") && !isOpened(dir)) {
    const errors = firstPart(dir, job);
    if (errors.length > 0) return errors;
    const next = await openAnswers(dir, job);
    // Where everything is measured and nothing is left to read, the work is done.
    return pass(dir) && next;
  }
  return pass(dir);
}

/**
 * A job's checked result: null until its check has passed on exactly what is there now. Once the
 * subagent has ended nothing changes any more, so the check it forgot is run for it.
 */
export function passedResult(dir, ended = false) {
  if (ended) pass(dir);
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
