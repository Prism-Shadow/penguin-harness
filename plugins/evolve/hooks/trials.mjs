// Trials: what a result that can be run is measured by. Each is an input and what must come out.
// They are written from the task alone, before anybody has seen a result, by two authors who do
// not see each other; somebody else works out every expected value again, and only what both
// arrive at counts. The set is then frozen, run on every version by the check command of a
// reviewer or a judge, and counted here. No model decides whether a value came out right.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomId } from "./files.mjs";

/** How many trials one author writes. */
export const PER_AUTHOR = { least: 12, asked: 16, most: 24 };
/** The fewest agreed trials that say anything, half of them each; below that the judges judge as they do elsewhere. */
export const LEAST_AGREED = 12;
const TIMEOUT_MS = 10_000;
const AT_ONCE = 4;
const LONGEST_OUTPUT = 20_000;

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isValue = (v) => isText(v) || (typeof v === "number" && Number.isFinite(v));
/** A value that tells about the output instead of standing in it, such as "(empty)". */
const DESCRIBES =
  /^(\((empty|blank|nothing|none|null|missing)\)|empty|blank|nothing|no output|空|空白|为空|（空）|无输出)$/i;
const plain = (text) => String(text).normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?/g;
const numbersIn = (text) =>
  (plain(text).match(NUMBER) ?? []).map((raw) => Number(raw.replaceAll(",", "")));

/** A value as a number when it is one, whatever currency or unit stands beside it; else null. */
function asNumber(value) {
  const text = plain(value);
  const found = text.match(NUMBER) ?? [];
  return found.length === 1 &&
    /^[-+$€£¥]*[\d.,]+\s*(%|[a-z]{1,3}|\p{Script=Han}{1,2})?$/u.test(text)
    ? Number(found[0].replaceAll(",", ""))
    : null;
}

const close = (a, b) => Math.abs(a - b) < 0.005;

const sameValue = (a, b) => {
  const [x, y] = [asNumber(a), asNumber(b)];
  return x !== null && y !== null ? close(x, y) : plain(a) === plain(b);
};

/** Whether an output says a value: a number as a number of its own, a text word for word. */
export function says(output, value) {
  const number = asNumber(value);
  return number === null
    ? plain(output).includes(plain(value))
    : numbersIn(output).some((n) => close(n, number));
}

/** How a trial reads to a subagent. */
const inputOf = (t) => ({
  command: t.command,
  ...(t.stdin.length > 0 ? { stdin: t.stdin } : {}),
  ...(t.last_line_only ? { last_line_only: true } : {}),
});

/** Reads an author's `trials`; `criteria` are the ones the trials may belong to. */
export function readTrials(list, criteria) {
  const errors = [];
  const runnable = criteria.flatMap((c, i) => (c.run ? [i + 1] : []));
  if (!Array.isArray(list)) return { errors: ["`trials` must be a list"] };
  if (list.length < PER_AUTHOR.least || list.length > PER_AUTHOR.most) {
    errors.push(
      `\`trials\` needs ${PER_AUTHOR.least} to ${PER_AUTHOR.most} entries, found ${list.length}`,
    );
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
    else if (expect.some((x) => DESCRIBES.test(String(x.value).trim())))
      errors.push(
        `${at}: a value is looked for in the output word for word, so it cannot be a description like "empty"; give the whole line that shows it, or a \`statement\``,
      );
    else if (expect.length > 0) {
      const input = [e.command, ...(Array.isArray(stdin) ? stdin : [])].join("\n");
      if (expect.every((x) => says(input, x.value)))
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
      because: String(e.because ?? "").trim(),
    };
  });
  const missing = runnable.filter((n) => !trials.some((t) => t.criterion === n - 1));
  if (missing.length > 0) errors.push(`no trial belongs to criterion ${missing.join(", ")}`);
  if (trials.filter((t) => t.statement).length > list.length / 3)
    errors.push("at most a third of the trials may have a `statement`; give the others values");
  return errors.length > 0 ? { errors } : { trials };
}

/** The sheet of somebody who works the trials out again: the inputs, without what the author expects. */
export const solveSheet = (trials) =>
  Object.fromEntries(
    trials.map((t, i) => [
      `${i + 1}`,
      {
        ...inputOf(t),
        ...(t.expect
          ? { expect: t.expect.map(({ what }) => ({ what, value: "" })) }
          : { statement: t.statement, holds: null }),
        undecided: false,
      },
    ]),
  );

/** The sheet for the trials two people disagree on: both values, in no order. */
export const disputeSheet = (disputes) =>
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
                  return { what, proposed: flip ? two.reverse() : two, value: "" };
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
      if (!asked.expect.every((_, k) => isValue(row.expect?.[k]?.value)))
        errors.push(`"${id}": give every \`value\`, or set \`undecided\` to true`);
    } else if (typeof row.holds !== "boolean")
      errors.push(`"${id}": \`holds\` must be true or false, or set \`undecided\` to true`);
    return row ?? {};
  });
  return errors.length > 0 ? { errors } : { solved };
}

/** Whether somebody else arrived at what the author expects. */
export const agrees = (trial, solved) =>
  !solved.undecided &&
  (trial.expect
    ? trial.expect.every(({ value }, k) => sameValue(value, solved.expect[k].value))
    : solved.holds === true);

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

/** The trials of a set under their ids, each input once. */
export function numbered(trials) {
  const seen = new Set();
  return trials
    .filter((t) => {
      const key = JSON.stringify([t.command, t.stdin]);
      return !seen.has(key) && seen.add(key);
    })
    .map((t, i) => ({ id: `t${i + 1}`, ...t }));
}

/** Two halves of a set that ask for the same: the trials of every criterion go to them in turn. */
export function split(trials) {
  const halves = [[], []];
  [...trials].sort((a, b) => a.criterion - b.criterion).forEach((t, i) => halves[i % 2].push(t));
  return halves;
}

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
  return {
    output: [said.trim().slice(0, 1200) || "(nothing printed)", ...beside].join("\n"),
    ...(trial.expect ? { pass: trial.expect.every(({ value }) => says(said, value)) } : {}),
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
