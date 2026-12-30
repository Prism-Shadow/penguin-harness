// One background job: a folder of its own with BRIEF.md, a command that checks the result, and the
// result. A subagent reads only its folder and writes only there; the run takes the result over
// when the check has passed, as a frozen copy.
import fs from "node:fs";
import path from "node:path";
import {
  hashTree,
  lengthOf,
  listFiles,
  readJson,
  readText,
  visiblePath,
  writeJson,
  writeLauncher,
  writeText,
} from "./files.mjs";
import { readLesson } from "./lesson.mjs";
import { apart, bestOf, readApart } from "./compare.mjs";
import { cleaned, privateLeft, tried, tryExample } from "./example.mjs";
import { FAILING, openRun, tryOpen } from "./open.mjs";
import { addedErrors, asksForFigure, costOf, differing, strayDates } from "./claims.mjs";
import { changesIn, mendErrors, MORE_ROOM, readLook, REST } from "./places.mjs";
import { readPrivate } from "./private.mjs";
import { READBACK, readBack } from "./readback.mjs";
import { readAgreed, readConclusions, readSays, readStandard, standardSheet } from "./key.mjs";
import { isProgram } from "./lines.mjs";
import { checkList, keyLost, readCriteria } from "./score.mjs";
import { behaviour, sentencesWith, wordsIn } from "./shown.mjs";
import { alikeIn } from "./variety.mjs";
import {
  disputeSheet,
  leaked,
  readInputs,
  readSolved,
  readTrials,
  runTrials,
  solveSheet,
  tells,
  trialsFile,
  valued,
} from "./trials.mjs";
import { countErrors, gradeSheet, readGrades, tooLongIn } from "./wishes.mjs";

const PASSED = "passed.json";
/** Whether the sentence for the user was asked for once more. */
const ASKED = "asked-says.json";
/** Whether a set of trials that are too much alike was sent back; that happens once. */
const ALIKE = "alike.json";
/** Written once the first part of a job in two parts is in: what waited is in the folder now. */
const OPENED = "opened.json";
const OWN_FILES = new Set([
  PASSED,
  OPENED,
  ASKED,
  ALIKE,
  READBACK,
  FAILING,
  "job.json",
  "check",
  "check.cmd",
  "BRIEF.md",
]);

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
/** Where a run notes what was sent back for its length, by job. */
export const LONG = "long";
const heldDir = (dir) => inRun(dir, "held", readJson(path.join(dir, "job.json")).id);

const trialsOf = (dir, job) =>
  job.trials ? readJson(trialsFile(inRun(dir), job.trials)).trials : [];
/** What came out when the check command ran the trials: `{ [label]: { [trial]: result } }`. */
const measuredFile = (dir, job) => inRun(dir, "measured", `${job.id}.json`);

/** The checks a job has to hold against facts: all there are, or the disputed ones. */
const checksOf = (job) =>
  checkList(job.criteria).filter(({ id }) => !job.only || job.only.includes(id));
/** Those of them whose right result is still to be found: a key conclusion's is settled, and a level has none. */
const factChecksOf = (job) => checksOf(job).filter((c) => !c.key && !c.level);
/** The trials only a reader can decide, because what must come out has no fixed value. */
const readTrialsOf = (dir, job) =>
  trialsOf(dir, job).filter((t) => t.statement && (!job.only || job.only.includes(t.id)));

/** Lays down the first part, `facts.json`, and keeps `answers` (label to writer) for the second. */
export function holdAnswers(dir, answers) {
  const job = readJson(path.join(dir, "job.json"));
  for (const [label, copy] of Object.entries(answers)) copy(path.join(heldDir(dir), label));
  const facts = factChecksOf(job).map(({ id, text }) => [
    id,
    { check: text, expected: "", source: "", ref: "", live: false },
  ]);
  writeJson(path.join(dir, "facts.json"), Object.fromEntries(facts));
}

/** How many trials a reviewer or a judge thinks up for an answer that is a program. */
const MIN_TESTS = 10;
const holdsProgram = (dir) =>
  listFiles(heldDir(dir)).some((f) => f.includes("/files/") && isProgram(f));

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
  return factChecksOf(job).flatMap(({ id, criterion }) => {
    const row = facts[id] ?? {};
    if (!isText(row.expected)) return [`facts.json: "${id}".expected is empty`];
    const wrong = wrongSource(row, criteria[criterion]);
    return wrong ? [`facts.json: the source of "${id}" ${wrong}`] : [];
  });
}

/** What is wrong with where a row has its fact from, or null. */
function wrongSource(row, criterion = {}) {
  const source = sources[row.source];
  return source ? source(row, criterion) : `must be one of ${Object.keys(sources).join(", ")}`;
}

/** The facts of a job by id, wherever its kind writes them down. */
function rowsOf(dir) {
  const job = readJson(path.join(dir, "job.json"));
  if (job.kind === "look") {
    const looked = Object.entries(readJson(path.join(dir, "look.json")) ?? {});
    return looked.filter(([id]) => id !== REST);
  }
  if (job.kind === "optimize" || job.kind === "mend") {
    const { added = [] } = readJson(path.join(dir, "log.json")) ?? {};
    return added.filter((row) => row.source !== "open").map((row, i) => [i, row]);
  }
  if (job.kind === "key" || job.kind === "agree") {
    const { conclusions = [] } =
      (job.kind === "key" ? readJson(path.join(dir, "key.json")) : readJson(firstPartFile(dir))) ??
      {};
    return conclusions.map((row, i) => [i, row]);
  }
  const facts = readJson(path.join(dir, "facts.json")) ?? {};
  return factChecksOf(job).map(({ id }) => [id, facts[id] ?? {}]);
}

/**
 * The checks (or key conclusions) nobody could hold against anything: the subagent says so, or
 * names a page it never got to see or a command it never ran. `calls` are its tool calls, as its
 * Trace has them.
 */
export function unverified(dir, calls) {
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
  return rowsOf(dir)
    .filter(([, { source, ref }]) => {
      if (source === "page") return !(String(ref).match(PAGE) ?? []).some(seen);
      return source === "none" || source === undefined || (source === "command" && !ran);
    })
    .map(([id]) => id);
}

export const pagesIn = (rows) =>
  rows.filter((row) => row?.source === "page").flatMap((row) => String(row.ref).match(PAGE) ?? []);
/** The pages a reviewer took its facts from: a judge may start from them, not from its verdicts. */
export const pagesOf = (dir) =>
  pagesIn(Object.values(readJson(path.join(dir, "facts.json")) ?? {}));
/** The pages the key conclusions of a task rest on. */
export const keyPages = (key) => pagesIn(key?.conclusions ?? []);

/** What a reviewer found that changes by the hour, with the time: later judges go by the same data. */
export const liveData = (dir) => {
  const { at = "" } = readJson(path.join(dir, OPENED)) ?? {};
  return Object.values(readJson(path.join(dir, "facts.json")) ?? {})
    .filter((row) => row?.live === true && isText(row.expected))
    .map(({ check, expected, ref }) => ({ at, check, expected, ref }));
};

const isOpened = (dir) => fs.existsSync(path.join(dir, OPENED));
const waits = (dir, job) =>
  ["review", "judge", "agree"].includes(job?.kind) && !isOpened(dir) ? job.kind : null;

/** Lays down the two proposals; the standard they are not to see yet waits outside the folder. */
export function holdStandard(dir, proposals, criteria) {
  writeJson(path.join(dir, "proposals.json"), proposals);
  writeJson(path.join(heldDir(dir), "standard.json"), { criteria });
}
/** What of a standard can be held against a key: a level asks for something else than the result. */
const factsIn = (criteria) => checkList(criteria).filter((c) => !c.level);
/** The key as it was settled in part 1, out of reach of part 2. */
const firstPartFile = (dir) => path.join(heldDir(dir), "key.json");

/** Closes part 1 of settling the key and hands the standard over, or says what is missing. */
function openStandard(dir, job) {
  const value = readJson(path.join(dir, "key.json"));
  const { conclusions, errors } = readAgreed(
    value,
    readJson(path.join(dir, "proposals.json")),
    job.given,
    wrongSource,
  );
  if (errors) return { errors };
  const settled = conclusions.some((c) => !c.open);
  const { says, wrong } = settled ? readSays(value.says, conclusions, job.given) : {};
  // Asked for once: the values count without a good sentence, too.
  const asked = path.join(dir, ASKED);
  if (wrong && !fs.existsSync(asked)) {
    writeJson(asked, { at: new Date().toISOString() });
    return { errors: [`key.json: ${wrong}`] };
  }
  writeJson(firstPartFile(dir), { conclusions, ...(says ? { says } : {}) });
  writeJson(path.join(dir, OPENED), { at: new Date().toISOString() });
  if (conclusions.length === 0) return { next: null };
  const { criteria } = readJson(path.join(heldDir(dir), "standard.json"));
  const sheet = path.join(dir, "standard.json");
  writeJson(sheet, standardSheet(criteria, conclusions, factsIn(criteria)));
  return {
    next: [
      `Part 1 is in and cannot be changed any more. Now do part 2: ${visiblePath(sheet)} to fill in`,
    ],
  };
}

/** What the first part of a review or judgement still lacks. */
function firstPart(dir, job) {
  const facts = readJson(path.join(dir, "facts.json"));
  if (!facts) return ["facts.json is missing or is not valid JSON"];
  return [...readFacts(facts, job), ...(!job.trials && holdsProgram(dir) ? readTests(dir) : [])];
}

/** What a sheet asks once for every answer of a set. */
const byLabel = (job, value) =>
  job.labels ? Object.fromEntries(job.labels.map((l) => [l, value])) : value;
const reason = (job) => byLabel(job, "");
/** The most important thing still to improve: whoever scores levels has to look for it. */
const IMPROVE = { criterion: null, what: "", evidence: "", matters: null };
const improves = (job) => !job.only && job.criteria.some((c) => c.levels);

/** Lets the last `count` levels of a criterion fall, whatever the sheet says about them. */
function lower(job, verdicts, criterion, count) {
  const levels = checkList(job.criteria).filter((c) => c.criterion === criterion - 1 && c.level);
  for (const { id } of levels.slice(-count)) verdicts[id] = false;
}

/**
 * Reads a list of passages of each answer (`name` in the sheet), each with a yes or no (`flag`).
 * A passage costs its criterion as many of the last levels as `cost` says.
 */
function readPassages(job, value, verdicts, { name, flag, cost }) {
  if (!improves(job)) return { errors: [] };
  const errors = [];
  const inLevels = job.criteria.flatMap((c, i) => (c.levels ? [i + 1] : []));
  const found = {};
  for (const label of job.labels ?? ["pass"]) {
    const at = job.labels ? `${name}.${label}` : name;
    const rows = job.labels ? value?.[label] : value;
    if (!Array.isArray(rows)) {
      errors.push(`${at} must be a list, empty when there is no such passage`);
      continue;
    }
    found[label] = [];
    for (const row of rows) {
      if (!isText(row?.part) || typeof row[flag] !== "boolean") {
        errors.push(`${at}: every entry needs \`part\` and \`${flag}\` (true or false)`);
      } else if (!inLevels.includes(row.criterion)) {
        errors.push(`${at}: \`criterion\` must be one of ${inLevels.join(", ")}`);
      } else {
        const { criterion, part } = row;
        const why = isText(row.why) ? { why: row.why.trim() } : {};
        found[label].push({
          criterion: criterion - 1,
          part: part.trim(),
          [flag]: row[flag],
          ...why,
        });
        lower(
          job,
          verdicts[label],
          criterion,
          cost(row[flag], keyLost(job.criteria, verdicts[label])),
        );
      }
    }
  }
  return { errors, [name]: job.labels ? found : found.pass };
}

/** What the user could do without; more when it makes the main conclusion look uncertain. */
const SPARE = { name: "spare", flag: "clouds", cost: (clouds) => (clouds ? 2 : 1) };
/** A fact nobody can find a source for; more when a source says otherwise. */
const CLAIMS = {
  name: "unsupported",
  flag: "wrong",
  cost: costOf,
};

/** Whether the reader finds the way to the main figure in one place, and where. */
function readSteps(job, value) {
  if (!wantsSteps(job)) return { errors: [] };
  const errors = [];
  const found = {};
  for (const label of job.labels ?? ["pass"]) {
    const row = (job.labels ? value?.[label] : value) ?? {};
    const at = job.labels ? `steps.${label}` : "steps";
    if (typeof row.shown !== "boolean") errors.push(`${at}.shown must be true or false`);
    else if (row.shown && !isText(row.where)) errors.push(`${at}.where is empty`);
    found[label] = row.shown;
  }
  return { errors, steps: job.labels ? found : found.pass };
}
const wantsSteps = (job) => improves(job) && asksForFigure(job.criteria);

/** Reads it; where it matters, the last level of its criterion does not hold, whatever the sheet says. */
function readImprove(job, value, verdicts) {
  if (!improves(job)) return { errors: [] };
  const errors = [];
  const inLevels = job.criteria.flatMap((c, i) => (c.levels ? [i + 1] : []));
  const found = {};
  for (const label of job.labels ?? ["pass"]) {
    const row = (job.labels ? value?.[label] : value) ?? {};
    const at = job.labels ? `improve.${label}` : "improve";
    if (!inLevels.includes(row.criterion))
      errors.push(`${at}.criterion must be one of ${inLevels.join(", ")}`);
    if (!isText(row.what) || !isText(row.evidence))
      errors.push(`${at} needs \`what\` and \`evidence\``);
    if (typeof row.matters !== "boolean") errors.push(`${at}.matters must be true or false`);
    if (errors.length > 0) continue;
    const { criterion, what, evidence, matters } = row;
    found[label] = {
      criterion: criterion - 1,
      what: what.trim(),
      evidence: evidence.trim(),
      matters,
    };
    if (matters) lower(job, verdicts[label], criterion, 1);
  }
  return { errors, improve: job.labels ? found : found.pass };
}

/** Hands the answers over, with the trials run on each, and lays down the sheet to fill in. */
async function openAnswers(dir, job) {
  const labels = job.labels ?? ["pass"];
  const facts = readJson(path.join(dir, "facts.json"));
  fs.cpSync(heldDir(dir), dir, { recursive: true });
  const undecided = Object.fromEntries(labels.map((label) => [label, null]));
  const checks = Object.fromEntries(
    checksOf(job).map(({ id, text, value }) => [
      id,
      { check: text, expected: value ?? facts[id]?.expected ?? "", ...undecided, why: reason(job) },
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
      why: reason(job),
    };
  }
  if (job.ranking && trials.length > 0) {
    const counted = labels.map((label) => {
      const failed = trials.filter((t) => measured[label][t.id].pass === false);
      const kinds = [...new Set(failed.map((t) => t.because))];
      return [label, { failed: failed.length, of: trials.length, where: kinds }];
    });
    writeJson(path.join(dir, "measured.json"), Object.fromEntries(counted));
  }
  const reasons = job.kind === "review" || job.causes;
  for (const label of reasons && trials.length > 0 ? labels : []) {
    const failed = trials.filter((t) => measured[label][t.id].pass === false);
    writeJson(
      path.join(dir, job.labels ? `failed-trials-${label}.json` : "failed-trials.json"),
      failed.map((t) => ({
        id: t.id,
        criterion: job.criteria[t.criterion].name,
        ...input(t),
        expected: t.expect,
        because: t.because,
        output: measured[label][t.id].output,
      })),
    );
  }
  const tests =
    !job.trials && holdsProgram(dir)
      ? readJson(path.join(dir, "tests.json")).tests.map((t) => ({ ...t, ...undecided }))
      : null;
  const sheet = job.kind === "review" ? "review.json" : "scores.json";
  writeJson(path.join(dir, sheet), {
    ...(tests ? { tests } : {}),
    checks,
    ...(job.kind === "review" ? { causes: [] } : {}),
    ...(job.causes ? { causes: Object.fromEntries(labels.map((label) => [label, null])) } : {}),
    ...(job.ranking ? { ranking: [] } : {}),
    ...(improves(job)
      ? {
          spare: byLabel(job, null),
          unsupported: byLabel(job, null),
          improve: byLabel(job, { ...IMPROVE }),
        }
      : {}),
    ...(wantsSteps(job) ? { steps: byLabel(job, { shown: null, where: "" }) } : {}),
    ...(job.wishes?.length > 0 ? { wishes: gradeSheet(job.wishes, labels) } : {}),
  });
  if (job.labels && improves(job)) {
    const text = (label) => readText(path.join(dir, label, "answer.md")) ?? "";
    const answers = Object.fromEntries(labels.map((label) => [label, text(label)]));
    const lists = Object.entries(differing(answers)).map(([label, statements]) => {
      const never = job.never_opened?.[label] ?? [];
      return [label, { statements, ...(never.length > 0 ? { never_opened: never } : {}) }];
    });
    writeJson(path.join(dir, "differences.json"), Object.fromEntries(lists));
  }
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

/** So long the versions run on inputs nobody has worked out; what they have not come to is left. */
const INPUTS_MS = 60_000;
const INPUTS_AT_ONCE = 20;
/** What every version prints on each of those inputs: `{ [step]: { [id]: { said, failed } } }`. */
async function printEach(dir, job, filesOf) {
  const list = readJson(trialsFile(inRun(dir), job.inputs)).trials;
  const printed = Object.fromEntries(job.each.map((step) => [step, {}]));
  const until = Date.now() + INPUTS_MS;
  for (let i = 0; i < list.length && Date.now() < until; i += INPUTS_AT_ONCE) {
    const some = list.slice(i, i + INPUTS_AT_ONCE);
    for (const step of job.each) {
      const results = await runTrials(filesOf(step), some, path.join(dir, `.inputs-${step}`));
      for (const [id, { said, failed }] of Object.entries(results))
        printed[step][id] = { said, failed };
    }
  }
  return { list, printed };
}

/** Which first version passes which open trial, and where they part on other inputs. */
const countFile = (dir, job) => inRun(dir, "counts", `${job.id}.json`);
async function countEach(dir, job) {
  const trials = valued(trialsOf(dir, job));
  const passed = {};
  const filesOf = (step) => path.join(inRun(dir), "frozen", step, "files");
  for (const step of job.each) {
    const results = await runTrials(filesOf(step), trials, path.join(dir, `.trials-${step}`));
    passed[step] = trials.flatMap((t) => (results[t.id].pass ? [t.id] : []));
  }
  const { list, printed } = job.inputs ? await printEach(dir, job, filesOf) : {};
  writeJson(countFile(dir, job), {
    passed,
    ...(list ? { apart: apart(list, printed, bestOf(passed, job.fit), job.each[0]) } : {}),
  });
}

// ---------------------------------------------------------------- a program that is kept as an example

const SHEETS = { lesson: "lesson.json", read: "read.json" };
/** What this one named as private, together with what others have before him. */
const privateOf = (job, own) => [...job.known_private, ...own];
const keptTexts = (dir, job) =>
  (job.kind === "lesson"
    ? [
        ...listFiles(path.join(dir, "example")).map((rel) => `example/${rel}`),
        ...["lesson.md", "lesson.json"],
      ]
    : listFiles(path.join(dir, "skill")).map((rel) => `skill/${rel}`)
  ).map((rel) => ({ path: rel, text: readText(path.join(dir, rel)) ?? "" }));
function namedPrivate(dir, job) {
  const sheet = readJson(path.join(dir, SHEETS[job.kind])) ?? {};
  // The list itself is no part of what is kept.
  const texts = keptTexts(dir, job).filter((f) => f.path !== "lesson.json");
  const { private: _, ...rest } = sheet;
  if (job.kind === "lesson") texts.push({ path: "lesson.json", text: JSON.stringify(rest) });
  const all = texts.map((f) => `${f.path}\n${f.text}`).join("\n");
  return { sheet, texts, ...readPrivate(sheet.private, all, SHEETS[job.kind]) };
}
/** Runs the tests of the task on the program, with everything that is private replaced. */
async function tryKept(dir, job) {
  const { list } = namedPrivate(dir, job);
  if (list)
    await tryExample(inRun(dir), dir, measuredFile(dir, job), job.example, privateOf(job, list));
}
/** What is wrong with the list of what is private, or what the tests say of the program without it. */
function withoutPrivate(dir, job) {
  const { errors, list, texts, sheet } = namedPrivate(dir, job);
  if (errors) return { errors, sheet };
  const all = privateOf(job, list);
  const left = privateLeft(cleaned(texts, all));
  if (left.length > 0)
    return {
      sheet,
      errors: [
        `this looks like contact data, a key, the number of an account, an address or a path of a computer, and it may not be kept: ${left
          .slice(0, 5)
          .map((x) => JSON.stringify(x))
          .join(
            ", ",
          )}. Name each in \`private\`, with something neutral of the same form instead, such as name@example.com`,
      ],
    };
  const tests = tried(measuredFile(dir, job), all);
  if (!tests) return { errors: ["the tests have not run on this yet; run the check command"] };
  return { list, tests, sheet };
}
const brokenBy = ({ lost }) =>
  `with what you put in for what is private ${lost.length} tests fail that passed before, for example on ${JSON.stringify(lost[0])}. Choose something else of the same kind and form`;

function readExample(dir, job, lesson) {
  const { errors, list, tests } = withoutPrivate(dir, job);
  if (errors) return { errors };
  if (tests.lost.length > 0) return { errors: [brokenBy(tests)] };
  const { of, failed, faults } = tests;
  return {
    result: { ...lesson, example: job.example.step, private: list, tests: { of, failed, faults } },
  };
}
function readFresh(dir, job, result) {
  const { errors, list, tests, sheet } = withoutPrivate(dir, job);
  if (sheet?.cannot_replace === true) return { result: { ...result, cannot_replace: true } };
  if (errors) return { errors };
  return tests.lost.length > 0
    ? { errors: [`${brokenBy(tests)}, or set \`cannot_replace\` to true`] }
    : { result: { ...result, private: list } };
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
    for (const label of job.labels ?? [null]) {
      // A bare sentence for all of them is taken for what it is.
      const why = typeof row.why === "string" ? row.why : row.why?.[label];
      if (!isText(why)) errors.push(`checks["${id}"].why${label ? `.${label}` : ""} is empty`);
    }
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

/** What a reason must not give away: the input or a figure of a trial, or a key conclusion. */
function given(dir, job, what, texts) {
  const task = job.task_text ?? "";
  if (texts.some((c) => leaked(c, trialsOf(dir, job), task)))
    return [
      `${what} repeats the input or a figure of a trial; say what KIND of input went wrong and which step was missing, so that the trial itself stays unknown`,
    ];
  if (texts.some((c) => tells(c, secretsOf(job.criteria), task)))
    return [`${what} gives the right conclusion away; say what was done wrong, not what is right`];
  return [];
}
const secretsOf = (criteria) =>
  (criteria ?? []).flatMap((c) => c.key ?? []).flatMap((k) => (k.value ? [k.value] : []));

/** How long an improved answer may get before each part that came in has to be accounted for. */
const LONGER = { times: 1.3, least: 300 };
export const roomFor = (first) => Math.round(Math.max(first * LONGER.times, first + LONGER.least));

/** Whether an improved answer grew, and nobody said what each part that came in is good for. */
function tooLong(dir, first) {
  const text = readText(path.join(dir, "answer.md")) ?? "";
  const [now, most] = [lengthOf(text), roomFor(first)];
  if (now <= most) return [];
  const { longer } = readJson(path.join(dir, "log.json")) ?? {};
  const rows = Array.isArray(longer) ? longer : [];
  const good = rows.filter(
    (r) => isText(r?.part) && isText(r.without) && text.includes(r.part.trim()),
  );
  return good.length > 0 && good.length === rows.length
    ? []
    : [
        `answer.md has ${now} characters, the first result ${first}. Cut it to ${most} at most: work what you gained into what was there, and drop what the user can do without. What is worth more room all the same goes into log.json, one entry for every passage that came in: "longer": [{ "part": "its first words, copied exactly", "without": "what this user would do wrong without it" }]`,
      ];
}

/**
 * Why an answer lost points, in sentences. What was run is not believed on a reviewer's word: with
 * each cause he names the trials that fail for it (`tests`, in the same order).
 */
function readCauses(dir, job, value) {
  const rows = Array.isArray(value) ? value : [];
  if (!job.trials) return { causes: rows.filter(isText).map((c) => c.trim()), errors: [] };
  const failed = Object.entries(readJson(measuredFile(dir, job))?.pass ?? {}).flatMap(([id, t]) =>
    t.pass === false ? [id] : [],
  );
  const errors = rows.flatMap((row, i) => {
    if (!isText(row?.cause) || !Array.isArray(row.trials))
      return [
        `causes[${i}] needs \`cause\` and \`trials\`, a list that is empty when no trial shows it`,
      ];
    const wrong = row.trials.filter((id) => !failed.includes(id));
    return wrong.length > 0
      ? [`causes[${i}].trials: ${wrong.join(", ")} is not in failed-trials.json`]
      : [];
  });
  return errors.length > 0
    ? { causes: [], errors }
    : { causes: rows.map((r) => r.cause.trim()), tests: rows.map((r) => r.trials), errors };
}

const readers = {
  work(dir) {
    const text = (readText(path.join(dir, "answer.md")) ?? "").trim();
    return text.length < 2 ? { errors: ["answer.md is missing or empty"] } : { result: {} };
  },
  count(dir, job) {
    const result = readJson(countFile(dir, job));
    return result ? { result } : { errors: ["the command has not run yet"] };
  },
  inputs(dir, job) {
    const value = readJson(path.join(dir, "inputs.json"));
    if (!value) return { errors: ["inputs.json is missing or is not valid JSON"] };
    const { inputs, errors } = readInputs(value, job.asked);
    return errors ? { errors } : { result: { inputs } };
  },
  decide(dir, job) {
    const { decided, errors } = readApart(readJson(path.join(dir, "decided.json")), job.sheet);
    return errors ? { errors } : { result: { decided } };
  },
  optimize(dir, job, ended) {
    const { errors = [] } = readers.work(dir);
    const { faults, added } = readJson(path.join(dir, "log.json")) ?? {};
    // Said together with the rest: once only the log was named, and he wrote an empty one and stopped.
    const open = job.open && openRun(dir, inRun(dir), job, { ended });
    if (open) errors.push(...open.errors);
    // The user is not shown such sentences anyway, so work that is over is not refused for them.
    const praise = open && !ended ? behaviour(readText(path.join(dir, "answer.md")) ?? "") : [];
    if (praise.length > 0)
      errors.push(
        `answer.md says how the program behaves or that it was tested: ${praise
          .slice(0, 3)
          .map((s) => `"${s.slice(0, 80)}"`)
          .join(
            ", ",
          )}. The user is told that in numbers, from tests. Say where the program is, how to start it and what it does not do, and take the rest out`,
      );
    if (!Array.isArray(faults)) return { errors: [...errors, "log.json needs a list `faults`"] };
    const rows = faults.filter((f) => isText(f?.fault) && isText(f.change));
    if (rows.length < faults.length)
      errors.push("log.json: every entry of `faults` needs `fault` and `change`");
    const { first_length, task_text = "" } = readJson(path.join(dir, "job.json"));
    const answer = readText(path.join(dir, "answer.md")) ?? "";
    errors.push(...tooLong(dir, first_length), ...countErrors(dir, job.room));
    const long = tooLongIn(dir, job.room);
    // The user is told when that is what was against it in the end.
    if (long) writeJson(inRun(dir, LONG, `${job.id}.json`), long);
    errors.push(...addedErrors(added, answer, wrongSource));
    const before = `${task_text}\n${readText(path.join(dir, "best", "answer.md")) ?? ""}`;
    const stray = Array.isArray(added) ? strayDates(added, answer, before) : [];
    if (stray.length > 0)
      errors.push(
        `answer.md names days (month-day) that stand neither in the task nor in the result you started from: ${stray.join(", ")}. Give each such statement a row in \`added\` that says where the day comes from, or take the day out`,
      );
    if (errors.length > 0) return { errors };
    const pages = pagesIn(added);
    return {
      result: {
        faults: rows.slice(0, 6),
        added,
        ...(open ? { open: open.counts, passed: open.passed, objections: open.objections } : {}),
        ...(open?.left ? { left: open.left } : {}),
        ...(open?.guard ? { guard: open.guard } : {}),
        ...(open?.shown ? { shown: open.shown } : {}),
        ...(pages.length > 0 ? { pages } : {}),
      },
    };
  },
  case(dir, job) {
    const value = readJson(path.join(dir, "case.json"));
    if (!value) return { errors: ["case.json is missing or is not valid JSON"] };
    if (isText(value.none)) return { result: { none: value.none.trim() } };
    const errors = ["title", "task"]
      .filter((key) => !isText(value[key]))
      .map((key) => `\`${key}\` is missing`);
    const read = readCriteria(value.criteria, String(value.task ?? ""));
    if (read.errors) errors.push(...read.errors);
    if (job.runs && read.criteria && !read.criteria.some((c) => c.run))
      errors.push('mark the criteria that running the result shows with "run": true');
    if (errors.length > 0) return { errors };
    const { criteria } = read;
    return { result: { title: value.title.trim(), task: value.task.trim(), criteria } };
  },
  trials(dir, job) {
    const value = readJson(path.join(dir, "trials.json"));
    if (!value) return { errors: ["trials.json is missing or is not valid JSON"] };
    if (isText(value.none)) return { result: { none: value.none.trim() } };
    const { trials, errors } = readTrials(value, job.criteria, job.asked);
    if (errors) return { errors };
    // They count for nothing, and another author is asked in his place.
    return { result: alikeIn(trials) ? { trials: [], alike: true, written: trials } : { trials } };
  },
  solve(dir, job) {
    const { solved, errors } = readSolved(readJson(path.join(dir, "solved.json")), job.sheet);
    return errors ? { errors } : { result: { solved } };
  },
  key(dir, job) {
    const value = readJson(path.join(dir, "key.json"));
    if (!value) return { errors: ["key.json is missing or is not valid JSON"] };
    const { errors, ...result } = readConclusions(value, job.given, wrongSource);
    return errors ? { errors } : { result };
  },
  agree(dir, job) {
    const { conclusions, says } = readJson(firstPartFile(dir));
    if (conclusions.length === 0) return { result: { conclusions } };
    const { criteria } = readJson(path.join(heldDir(dir), "standard.json"));
    const checks = factsIn(criteria);
    const { errors, ...marks } = readStandard(readJson(path.join(dir, "standard.json")), {
      criteria,
      conclusions,
      checks,
      given: job.given,
    });
    return errors ? { errors } : { result: { conclusions, says, criteria, checks, marks } };
  },
  review(dir, job) {
    const value = readJson(path.join(dir, "review.json"));
    if (!value) return { errors: ["review.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(dir, job, value);
    const { causes, tests, errors: untold } = readCauses(dir, job, value.causes);
    errors.push(...untold);
    const lost = job.lost || Object.values(verdicts.pass).includes(false);
    const { errors: more, improve } = readImprove(job, value.improve, verdicts);
    const { errors: padded, spare } = readPassages(job, value.spare, verdicts, SPARE);
    const { errors: bare, unsupported } = readPassages(job, value.unsupported, verdicts, CLAIMS);
    const { errors: unseen, steps } = readSteps(job, value.steps);
    errors.push(...more, ...padded, ...bare, ...unseen);
    if (errors.length === 0 && lost && causes.length === 0) {
      errors.push("`causes` is empty although a check or a trial failed; say why it failed");
    }
    errors.push(...given(dir, job, "`causes`", causes));
    if (errors.length > 0) return { errors };
    const column = (name) =>
      Object.fromEntries(Object.entries(value.checks).map(([id, row]) => [id, row[name]]));
    return {
      result: {
        verdicts: verdicts.pass,
        asked: column("check"),
        why: column("why"),
        causes: lost ? causes.slice(0, 4) : [],
        ...(tests ? { tests: lost ? tests.slice(0, 4) : [] } : {}),
        ...(improve ? { improve, spare, unsupported } : {}),
        ...(steps === undefined ? {} : { steps }),
      },
    };
  },
  lesson(dir, job) {
    const { lesson, errors } = readLesson(
      readJson(path.join(dir, "lesson.json")),
      path.join(dir, "lesson.md"),
      {
        taskText: [job.task_text, ...(job.secrets ?? [])].join("\n"),
        checks: job.checks,
        taken: (name) => job.taken.includes(name),
        causes: job.causes_known,
        after: job.causes_known && wordsIn(path.join(dir, "after")),
        page: Boolean(job.example),
      },
    );
    if (errors) return { errors };
    return job.example ? readExample(dir, job, lesson) : { result: lesson };
  },
  read(dir, job) {
    const { cannot } = readJson(path.join(dir, "read.json")) ?? {};
    if (!Array.isArray(cannot))
      return { errors: ["read.json needs a list `cannot`, empty when every step can be done"] };
    const errors = cannot.flatMap(({ step, why } = {}, i) => {
      if (!isText(step) || !sentencesWith(job.text, step))
        return [`cannot[${i}].step must be words of the text, copied exactly`];
      if (!isText(why)) return [`cannot[${i}].why is empty`];
      // It goes to the author of the lesson, who is not to know what it will be tried on.
      return tells(why, [job.task_text], job.text)
        ? [`cannot[${i}].why names a figure of the task; say it without one`]
        : [];
    });
    if (errors.length > 0) return { errors };
    const result = {
      cannot: cannot.map(({ step, why }) => ({ step: step.trim(), why: why.trim() })),
    };
    return job.example ? readFresh(dir, job, result) : { result };
  },
  look(dir, job) {
    const { looked, errors } = readLook(
      readJson(path.join(dir, "look.json")),
      job.ids,
      wrongSource,
    );
    return errors ? { errors } : { result: { looked } };
  },
  mend(dir, job) {
    const { errors = [] } = readers.work(dir);
    const log = readJson(path.join(dir, "log.json")) ?? {};
    const old = path.join(dir, "before");
    const [before, after] = [wordsIn(old), wordsIn(dir)];
    errors.push(...mendErrors({ before, after, places: job.places, also: log.also }));
    const answer = readText(path.join(dir, "answer.md")) ?? "";
    errors.push(...addedErrors(log.added, answer, wrongSource));
    const stray = Array.isArray(log.added)
      ? strayDates(log.added, answer, `${job.task_text}\n${before}`)
      : [];
    if (stray.length > 0)
      errors.push(
        `answer.md names days (month-day) that stood neither in the task nor in the answer before: ${stray.join(", ")}. Give each such statement a row in \`added\` that says where the day comes from, or take the day out`,
      );
    const [was, now] = [lengthOf(before), lengthOf(after)];
    if (now > was + MORE_ROOM)
      errors.push(
        `the answer had ${was} characters and now has ${now}. A correction takes about the room of what was wrong; ${MORE_ROOM} more at most`,
      );
    errors.push(...countErrors(dir, job.room));
    if (errors.length > 0) return { errors };
    const files = filesApart(path.join(old, "files"), path.join(dir, "files"));
    const pages = pagesIn(log.added);
    return {
      result: {
        ...changesIn(before, after),
        files,
        also: log.also ?? [],
        added: log.added,
        ...(pages.length > 0 ? { pages } : {}),
      },
    };
  },
  judge(dir, job) {
    const value = readJson(path.join(dir, "scores.json"));
    if (!value) return { errors: ["scores.json is missing or is not valid JSON"] };
    const { errors, verdicts } = readSheet(dir, job, value);
    if (errors.length > 0) return { errors };
    const labels = job.labels;
    const texts = (list) => (Array.isArray(list) ? list.filter(isText).map((c) => c.trim()) : []);
    const causes = Object.fromEntries(labels.map((l) => [l, texts(value.causes?.[l]).slice(0, 4)]));
    if (job.causes) {
      for (const label of labels) {
        errors.push(...given(dir, job, `causes.${label}`, causes[label]));
        if (Object.values(verdicts[label]).includes(false) && causes[label].length === 0)
          errors.push(`causes.${label} is empty although a check or a trial failed`);
      }
    }
    const ranking = texts(value.ranking);
    if (job.ranking && [...ranking].sort().join() !== [...labels].sort().join())
      errors.push(`\`ranking\` must hold ${labels.join(", ")}, each once`);
    const { errors: more, improve } = readImprove(job, value.improve, verdicts);
    const { errors: padded, spare } = readPassages(job, value.spare, verdicts, SPARE);
    const { errors: bare, unsupported } = readPassages(job, value.unsupported, verdicts, CLAIMS);
    const { errors: unseen, steps } = readSteps(job, value.steps);
    const { grades, whys, errors: ungraded } = readGrades(value.wishes, job.wishes ?? [], labels);
    errors.push(...more, ...padded, ...bare, ...unseen, ...ungraded);
    if (errors.length > 0) return { errors };
    const why = Object.fromEntries(
      Object.entries(value.checks).map(([id, row]) => [
        id,
        Object.fromEntries(
          labels.map((l) => [l, typeof row.why === "string" ? row.why : row.why[l]]),
        ),
      ]),
    );
    return {
      result: {
        verdicts,
        why,
        ...(improve ? { improve, spare, unsupported } : {}),
        ...(steps === undefined ? {} : { steps }),
        ...(job.causes ? { causes } : {}),
        ...(job.ranking ? { ranking } : {}),
        ...(job.wishes?.length > 0 ? { wishes: { grades, whys } } : {}),
      },
    };
  },
};

/** The files that are not the same in two folders, whichever of them has them. */
function filesApart(a, b) {
  const bytes = (dir, file) => {
    const at = path.join(dir, file);
    return fs.existsSync(at) ? fs.readFileSync(at) : Buffer.alloc(0);
  };
  const all = new Set([...listFiles(a), ...listFiles(b)]);
  return [...all].filter((file) => !bytes(a, file).equals(bytes(b, file)));
}

/** Lays down the sheet of somebody who works out trials: `trials` alone, or what two disagreed on. */
export function solveSpec({ trials, disputes, sorting }) {
  return { sheet: trials ? solveSheet(trials, sorting) : disputeSheet(disputes, sorting) };
}

/** Reads a job's result: `{ result }`, or `{ errors }` for the subagent to fix. */
function readResult(dir, ended) {
  const job = readJson(path.join(dir, "job.json"));
  if (!job || !readers[job.kind]) return { errors: ["job.json was changed; restore it"] };
  return waits(dir, job) ? { errors: ["part 1 is not done"] } : readers[job.kind](dir, job, ended);
}

const resultHash = (dir) => hashTree(dir, (rel) => OWN_FILES.has(rel));

/** The verdicts of a reviewer or a judge, each with its reason, for him to read once more. */
const givenVerdicts = ({ verdicts, why }) =>
  Object.entries(why ?? {}).flatMap(([id, reason]) =>
    typeof reason === "string"
      ? [{ id, holds: verdicts[id], why: reason }]
      : Object.entries(reason).map(([label, text]) => ({
          id: `${label}, ${id}`,
          holds: verdicts[label][id],
          why: text,
        })),
  );

/** Marks a result as passed, or says what is missing. */
function pass(dir, ended) {
  const { errors: missing, result } = readResult(dir, ended);
  const errors = missing ?? (result.verdicts ? readBack(dir, givenVerdicts(result)) : null);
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
  const first = waits(dir, job);
  if (first === "agree") {
    const { errors, next } = openStandard(dir, job);
    return errors ?? next ?? pass(dir);
  }
  if (first) {
    const errors = firstPart(dir, job);
    if (errors.length > 0) return errors;
    const next = await openAnswers(dir, job);
    // Where everything is measured and nothing is left to read, the work is done.
    return pass(dir) && next;
  }
  if (job.open) await tryOpen(dir, inRun(dir), job);
  if (job.kind === "count") await countEach(dir, job);
  if (job.example) await tryKept(dir, job);
  return (job.kind === "trials" && sendBack(dir)) || pass(dir);
}

/** What the author of trials that are too much alike hears, once. */
function sendBack(dir) {
  const { result } = readResult(dir);
  if (!result?.alike || fs.existsSync(path.join(dir, ALIKE))) return null;
  writeJson(path.join(dir, ALIKE), { at: new Date().toISOString() });
  const { alike } = alikeIn(result.written);
  return [
    `these inputs are put too much alike; with their figures taken out they are nearly the same sentence. Whoever knows one of them knows them all. Keep what each one tries, but put most of them in another way: another occasion, another order of what is said, other words, one message or several. This is asked only once; a set that is still alike is not used.\n${alike.map((text) => `   - ${text}`).join("\n")}`,
  ];
}

/**
 * A job's checked result: null until its check has passed on exactly what is there now. Once the
 * subagent has ended nothing changes any more, so the check it forgot is run for it.
 */
export function passedResult(dir, ended = false) {
  if (ended) pass(dir, ended);
  const passed = readJson(path.join(dir, PASSED));
  if (!passed || passed.hash !== resultHash(dir)) return null;
  const { result } = readResult(dir, ended);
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
