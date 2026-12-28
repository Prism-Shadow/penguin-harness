// Trials: what a result that can be run is measured by. Each is an input and what must come out.
// They are written from the task alone, before anybody has seen a result, by several authors who
// do not see each other; somebody else works out every expected value again, and only what both
// arrive at counts. The set is then frozen, run on every version by the check command of a
// reviewer or a judge, and counted here. No model decides whether a value came out right.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { numbersIn, plain, READ, sameValue, says } from "./answers.mjs";
import { randomId } from "./files.mjs";

/**
 * Who writes the trials of a task. One author's trials resemble each other, so whoever improves a
 * result on the `open` ones must not be able to learn from them how the `sealed` ones are put:
 * those have authors of their own, and more of them. A task a lesson is tried on has `other`.
 */
export const AUTHORS = {
  open: { count: 2, asked: 18 },
  sealed: { count: 4, asked: 16 },
  guard: { count: 3, asked: 17 },
  other: { count: 2, asked: 16 },
  /** Inputs alone, on which the first versions of a program are compared. */
  inputs: { asked: 40 },
};
/** An author may hand in a quarter less or half as many again. */
export const least = (asked) => Math.ceil(asked * 0.75);
const most = (asked) => Math.round(asked * 1.5);
/** The fewest agreed trials that say anything; below that the judges judge as they do elsewhere. */
export const LEAST_AGREED = 12;
/**
 * What makes an ordinary input a hard one. Results differ by kind, one better at this and one at
 * that, so what a set says depends on its mix: every kind has the same share of an author's trials.
 */
const HARD = ["several", "later", "limit"];
const ONE_IN = 4;
/** Only one trial in so many may have a statement, which somebody has to judge, in place of a value. */
const ONE_STATEMENT_IN = 8;
const TIMEOUT_MS = 10_000;
const AT_ONCE = 4;
const LONGEST_OUTPUT = 20_000;

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isValue = (v) => isText(v) || (typeof v === "number" && Number.isFinite(v));
/** Two figures in one value, each with its name: an output with both in other words would be wrong. */
const TWO_FIGURES = /\p{L}\s+[$€£¥]?\d[\d.,]*\s*[,;，；、]\s*\p{L}+\s+[$€£¥]?\d/u;
/** A value that tells about the output instead of standing in it, such as "(empty)". */
const DESCRIBES =
  /^(\((empty|blank|nothing|none|null|missing)\)|empty|blank|nothing|no output|空|空白|为空|（空）|无输出)$/i;
/** A text without its spaces and signs. */
export const wordsOnly = (text) => plain(text).replace(/[^\p{L}\p{N}]+/gu, "");

/** How a trial reads to a subagent. */
const inputOf = (t) => ({
  command: t.command,
  ...(t.stdin.length > 0 ? { stdin: t.stdin } : {}),
  ...(t.last_line_only ? { last_line_only: true } : {}),
});

/**
 * Reads the `asked` trials of an author; `criteria` are the ones the trials may belong to. Trials
 * `chosen` for what fails need no mix of kinds, and there may be `few` of them.
 */
export function readTrials(
  { trials: list, without },
  criteria,
  asked,
  { chosen = false, few = false } = {},
) {
  const errors = [];
  const runnable = criteria.flatMap((c, i) => (c.run ? [i + 1] : []));
  if (!Array.isArray(list)) return { errors: ["`trials` must be a list"] };
  if ((!few && list.length < least(asked)) || list.length > most(asked)) {
    errors.push(`\`trials\` needs ${least(asked)} to ${most(asked)} entries, found ${list.length}`);
  }
  const trials = list.map((entry, i) => {
    const e = entry ?? {};
    const at = `trials[${i}]`;
    const stdin = typeof e.stdin === "string" ? e.stdin.split("\n") : (e.stdin ?? []);
    if (!runnable.includes(e.criterion))
      errors.push(`${at}.criterion must be one of ${runnable.join(", ")}`);
    if (!isText(e.command)) errors.push(`${at}.command is missing`);
    if (!Array.isArray(stdin) || !stdin.every((l) => typeof l === "string"))
      errors.push(`${at}.stdin must be a list of lines`);
    if (!isText(e.because)) errors.push(`${at}.because is missing: the words that decide it`);
    const expect = Array.isArray(e.expect) ? e.expect : [];
    if (isText(e.statement) === expect.length > 0)
      errors.push(`${at} needs either \`expect\` or \`statement\``);
    if (!expect.every((x) => isText(x?.what) && isValue(x.value)))
      errors.push(`${at}.expect: every entry needs \`what\` and \`value\``);
    else if (expect.some((x) => TWO_FIGURES.test(String(x.value))))
      errors.push(
        `${at}.expect: one figure in each \`value\`; give every figure an entry of its own`,
      );
    else if (expect.some((x) => DESCRIBES.test(String(x.value).trim())))
      errors.push(
        `${at}: a value is looked for in the output word for word, so it cannot be a description like "empty"; give the whole line that shows it, or a \`statement\``,
      );
    else if (expect.length > 0) {
      const input = [e.command, ...(Array.isArray(stdin) ? stdin : [])].join("\n");
      if (expect.every((x) => says(input, x.value, x.what)))
        errors.push(
          `${at}: every expected value already stands in the input, so a result that only repeats its input would pass; choose another input`,
        );
    }
    return {
      criterion: e.criterion - 1,
      command: String(e.command ?? "").trim(),
      stdin: Array.isArray(stdin) ? stdin : [],
      ...(e.last_line_only === true ? { last_line_only: true } : {}),
      ...(expect.length > 0
        ? { expect: expect.map((x) => ({ what: String(x?.what), value: String(x?.value) })) }
        : { statement: String(e.statement ?? "").trim() }),
      ...(HARD.includes(e.hard) ? { hard: e.hard } : {}),
      because: String(e.because ?? "").trim(),
    };
  });
  if (chosen) return errors.length > 0 ? { errors } : { trials };
  const share = Math.floor(list.length / ONE_IN);
  const rare = HARD.filter(
    (kind) => !isText(without?.[kind]) && trials.filter((t) => t.hard === kind).length < share,
  );
  if (rare.length > 0)
    errors.push(
      `at least ${share} trials each need the \`hard\` value ${rare.join(" and ")}, and there are fewer. Replace easy trials by such ones, and give a value only to a trial that really is of that kind`,
    );
  const missing = runnable.filter((n) => !trials.some((t) => t.criterion === n - 1));
  if (missing.length > 0) errors.push(`no trial belongs to criterion ${missing.join(", ")}`);
  if (trials.filter((t) => t.statement).length > list.length / ONE_STATEMENT_IN)
    errors.push(
      `at most one trial in ${ONE_STATEMENT_IN} may have a \`statement\`; give the others values`,
    );
  return errors.length > 0 ? { errors } : { trials };
}

/** Reads inputs that nobody has said the outcome of. */
export function readInputs({ inputs: list }, asked) {
  if (!Array.isArray(list)) return { errors: ["`inputs` must be a list"] };
  const errors = [];
  const inputs = list.map((e, i) => {
    const stdin = typeof e?.stdin === "string" ? e.stdin.split("\n") : (e?.stdin ?? []);
    const lines = Array.isArray(stdin) && stdin.every((l) => typeof l === "string");
    if (!isText(e?.command)) errors.push(`inputs[${i}].command is missing`);
    if (!lines) errors.push(`inputs[${i}].stdin must be a list of lines`);
    return { command: String(e?.command ?? "").trim(), stdin: lines ? stdin : [] };
  });
  if (errors.length === 0 && (once(inputs).length < least(asked) || list.length > most(asked)))
    errors.push(
      `\`inputs\` needs ${least(asked)} to ${most(asked)} different entries, found ${once(inputs).length}`,
    );
  return errors.length > 0 ? { errors } : { inputs: once(inputs) };
}

/**
 * The sheet of somebody who works the trials out again: the inputs, without what the author expects.
 * While a set is written, `sorting`, he also says of every value whether the task asks a result to
 * give it at all: a result may do the sum in silence and is right all the same.
 */
export const solveSheet = (trials, sorting = false) =>
  Object.fromEntries(
    trials.map((t, i) => [
      `${i + 1}`,
      {
        ...inputOf(t),
        ...(t.expect
          ? {
              expect: t.expect.map(({ what }) => ({
                what,
                ...(sorting ? { asked: null } : {}),
                value: "",
              })),
            }
          : { statement: t.statement, holds: null }),
        undecided: false,
      },
    ]),
  );

/** The sheet for the trials two people disagree on: both values, in no order. */
export const disputeSheet = (disputes, sorting = false) =>
  Object.fromEntries(
    disputes.map(({ trial, solved }, i) => {
      const flip = parseInt(randomId(), 16) % 2 === 1;
      return [
        `${i + 1}`,
        {
          ...inputOf(trial),
          ...(trial.expect
            ? {
                expect: trial.expect.map(({ what, value }, k) => {
                  const two = [value, String(solved.expect?.[k]?.value ?? "")];
                  return {
                    what,
                    proposed: flip ? two.reverse() : two,
                    ...(sorting ? { asked: null } : {}),
                    value: "",
                  };
                }),
              }
            : { statement: trial.statement, holds: null }),
          undecided: false,
        },
      ];
    }),
  );

/** Reads a filled-in sheet of either kind against the one that was laid down. */
export function readSolved(sheet, given) {
  const errors = [];
  const solved = Object.entries(given).map(([id, asked]) => {
    const row = sheet?.[id];
    if (!row) errors.push(`"${id}" is missing`);
    else if (row.undecided === true) return { undecided: true };
    else if (asked.expect) {
      if (!asked.expect.every((x, k) => !("asked" in x) || isYesNo(row.expect?.[k]?.asked)))
        errors.push(`"${id}": every \`asked\` must be true or false`);
      else if (!asked.expect.every((_, k) => unasked(row, k) || isValue(row.expect?.[k]?.value)))
        errors.push(`"${id}": give every \`value\`, or set \`undecided\` to true`);
    } else if (typeof row.holds !== "boolean")
      errors.push(`"${id}": \`holds\` must be true or false, or set \`undecided\` to true`);
    return row ?? {};
  });
  return errors.length > 0 ? { errors } : { solved };
}

const isYesNo = (v) => typeof v === "boolean";
/** Whether somebody holds a value for one the task does not ask a result to give. */
const unasked = (solved, k) => solved?.expect?.[k]?.asked === false;

/** Whether somebody else arrived at what the author expects. */
export const agrees = (trial, solved) =>
  !solved.undecided &&
  (trial.expect
    ? trial.expect.every(
        ({ value }, k) => unasked(solved, k) || sameValue(value, solved.expect[k].value),
      )
    : solved.holds === true);

/**
 * A trial with only the values that everybody who worked it out holds for asked; null when what is
 * left of them would let a result pass that only repeats its input.
 */
export function onlyAsked(trial, ...solved) {
  if (!trial?.expect) return trial;
  const expect = trial.expect.filter((_, k) => !solved.some((by) => unasked(by, k)));
  if (expect.length === trial.expect.length) return trial;
  const input = [trial.command, ...trial.stdin].join("\n");
  return expect.every((x) => says(input, x.value, x.what)) ? null : { ...trial, expect };
}

/** A trial as the third person settled it, or null when that is neither side's or nobody's. */
export function settled({ trial, solved }, verdict) {
  if (agrees(trial, verdict)) return trial;
  if (verdict.undecided || !trial.expect || solved.undecided) return null;
  const other = {
    ...trial,
    expect: trial.expect.map((x, k) => ({ ...x, value: String(solved.expect[k].value) })),
  };
  return agrees(other, verdict) ? other : null;
}

/** Each input once, and none of those there are `before`. */
export function once(trials, before = []) {
  const key = (t) => JSON.stringify([t.command, t.stdin]);
  const seen = new Set(before.map(key));
  return trials.filter((t) => !seen.has(key(t)) && seen.add(key(t)));
}

/** Trials under ids of their own, each input once, `before` being the ones there are already. */
export function numbered(trials, before = []) {
  // Some of a set may have been left out, so their number does not say which ids are taken.
  const last = Math.max(0, ...before.map((t) => Number(t.id.slice(1))));
  return once(trials, before).map((t, i) => ({ id: `t${last + i + 1}`, ...t }));
}

/** The frozen trials of a set, kept with the run and out of every job's folder. */
export const trialsFile = (runDir, name) => path.join(runDir, "trials", `${name}.json`);

/** Open trials as they were ruled on: one that was found wrong is out, or has the right value now. */
export const asRuled = (trials, ruled = {}) =>
  trials.flatMap((t) => {
    const ruling = ruled[t.id];
    if (!ruling || ruling.stands) return [t];
    return ruling.expect ? [{ ...t, expect: ruling.expect }] : [];
  });

/** The trials with a fixed value: a script alone says how they end. */
export const valued = (trials) => trials.filter((t) => t.expect);

/** The criteria with the ids of their trials; one that ends up with none is judged by its checks. */
export const withTrials = (criteria, trials) =>
  criteria.map((c, i) => {
    const ids = trials.filter((t) => t.criterion === i).map((t) => t.id);
    return c.run && ids.length > 0 ? { ...c, trials: ids } : c;
  });

// ---------------------------------------------------------------- running them

function exec(command, cwd, lines) {
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" };
  delete env.ELECTRON_RUN_AS_NODE;
  const group = process.platform !== "win32";
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, env, shell: true, detached: group });
    let [out, err, late] = ["", "", false];
    const keep = (text, more) => (text + more).slice(0, LONGEST_OUTPUT);
    child.stdout.setEncoding("utf8").on("data", (d) => (out = keep(out, d)));
    child.stderr.setEncoding("utf8").on("data", (d) => (err = keep(err, d)));
    child.stdin.on("error", () => {}); // It ended without reading its input.
    const timer = setTimeout(() => {
      late = true;
      try {
        if (group) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // It ended just now.
      }
    }, TIMEOUT_MS);
    const done = (status, problem) => {
      clearTimeout(timer);
      if (late) resolve({ out, err: `stopped after ${TIMEOUT_MS / 1000} s`, status: "none" });
      else resolve({ out, err: problem ?? err, status });
    };
    child.on("error", (e) => done("none", e.message));
    child.on("close", (code) => done(code ?? "none"));
    child.stdin.end(lines.length > 0 ? `${lines.join("\n")}\n` : "");
  });
}

/** What the last line of the input added to the output of the lines before it. */
function added(before, all) {
  const [a, b] = [before.split("\n"), all.split("\n")];
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same += 1;
  return b.slice(same).join("\n");
}

/** Runs one trial in a fresh copy of the result's files. */
async function runOne(files, trial, scratch) {
  const run = async (lines) => {
    const cwd = path.join(scratch, randomId());
    fs.mkdirSync(cwd, { recursive: true });
    if (fs.existsSync(files)) fs.cpSync(files, cwd, { recursive: true });
    try {
      return await exec(trial.command, cwd, lines);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
    }
  };
  const { out, err, status } = await run(trial.stdin);
  const said =
    trial.last_line_only && trial.stdin.length > 1
      ? added((await run(trial.stdin.slice(0, -1))).out, out)
      : out;
  // Whoever reads it sees everything a user of the result would: the errors and the exit status, too.
  const beside = [
    ...(err.trim() ? [`[standard error] ${err.trim().slice(-400)}`] : []),
    ...(status === 0 ? [] : [`[exit status ${status}]`]),
  ];
  // What decides is what goes on record, so that anybody can decide it again.
  const read = said.trim().slice(0, READ);
  return {
    output: [read || "(nothing printed)", ...beside].join("\n"),
    said: read,
    failed: status !== 0,
    ...(trial.expect
      ? { pass: trial.expect.every(({ value, what }) => says(read, value, what)) }
      : {}),
  };
}

/** Runs every trial on the files of one result: `{ [id]: { output, pass? } }`. */
export async function runTrials(files, trials, scratch) {
  const results = {};
  const queue = [...trials];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift())
      results[t.id] = await runOne(files, t, scratch);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
  return results;
}

/** Whether a text names a figure of a right conclusion that its reader could not have from the task. */
export function tells(text, values, taskText) {
  const known = new Set(numbersIn(taskText));
  const own = new Set(values.flatMap(numbersIn).filter((n) => n >= 10 && !known.has(n)));
  return numbersIn(text).some((n) => own.has(n));
}

/**
 * Words of a trial that stand in `text`: a cause goes to the author of the lesson, who must learn
 * what kind of input went wrong and never which one.
 */
export function leaked(text, trials, taskText) {
  const known = new Set(numbersIn(taskText));
  const own = new Set(
    trials
      .flatMap((t) => [...t.stdin, ...(t.expect ?? []).map((x) => x.value)])
      .flatMap(numbersIn)
      .filter((n) => n >= 10 && !known.has(n)),
  );
  const lines = trials.flatMap((t) => t.stdin).map(plain);
  return (
    numbersIn(text).some((n) => own.has(n)) ||
    lines.some((l) => l.length >= 12 && !plain(taskText).includes(l) && plain(text).includes(l))
  );
}
