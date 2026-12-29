// The exam: checks somebody wrote from the request alone, the sheet a grader fills in, and the
// counting. A check is `{ tried, right, words, run?, stdin?, wish? }`; one with `run` starts a file
// of the result with that input, all others are settled by reading.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { listFiles, parseLoose, readText, writeJson, writeText } from "./files.mjs";

/** Fewer checks than this say nothing about a gain. */
export const FEWEST = 12;
const MOST = 40;
const RUN_MS = 10_000;
const SHOWN = 1500;
const STARTS = new Set(["python3", "python", "node", "ruby", "perl", "php", "bash", "sh"]);

const list = (file) => {
  const value = parseLoose(readText(file) ?? "");
  return Array.isArray(value) ? value : null;
};

/** The checks in a file, or what keeps them from being used. */
export function readChecks(file) {
  const raw = list(file);
  if (!raw) return { error: `${path.basename(file)} is missing or no JSON list` };
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const checks = raw
    .filter((c) => text(c?.tried) && text(c?.right))
    .slice(0, MOST)
    .map((c, i) => ({
      n: i + 1,
      tried: text(c.tried),
      right: text(c.right),
      words: text(c.words),
      ...(text(c.run) ? { run: text(c.run), stdin: String(c.stdin ?? "") } : {}),
      ...(c.wish === true ? { wish: true } : {}),
    }));
  if (checks.length < FEWEST)
    return { error: `${checks.length} checks have \`tried\` and \`right\`; about 24 are needed` };
  return { checks };
}

/** Packed, so that nobody who lists or searches the folders reads the sealed checks by accident. */
export const seal = (file, checks) =>
  writeText(file, gzipSync(JSON.stringify(checks)).toString("base64"));
export const unseal = (file) =>
  JSON.parse(gunzipSync(Buffer.from(readText(file), "base64")).toString("utf8"));

export const isProgram = (checks) => checks.filter((c) => c.run).length * 2 >= checks.length;

/**
 * How a check's command is started in `dir`, or null. It can only start a file that lies there: no
 * other command. A file that is not at its place is taken from the folder the result has put it in.
 */
function startOf(run, dir) {
  const [first, ...args] = run.split(/\s+/);
  const named = STARTS.has(first);
  const file = (named ? args[0] : first) ?? "";
  if (!file || !(named || first.startsWith("./"))) return null;
  let at = path.resolve(dir, file);
  let cwd = dir;
  if (!at.startsWith(dir + path.sep)) return null;
  if (!fs.existsSync(at)) {
    const same = listFiles(dir).filter((f) => path.basename(f) === path.basename(file));
    if (same.length !== 1) return null;
    at = path.join(dir, same[0]);
    cwd = path.dirname(at);
  }
  return named ? { program: first, args: [at, ...args.slice(1)], cwd } : { program: at, args, cwd };
}
/** Whether a result has the program its checks start. */
export const hasProgram = (checks, dir) => checks.some((c) => c.run && startOf(c.run, dir));

function outputOf({ run, stdin }, dir) {
  const start = startOf(run, dir);
  if (!start) return `(the result has no file that \`${run}\` starts)`;
  const input = stdin.endsWith("\n") ? stdin : `${stdin}\n`;
  const { program, args, cwd } = start;
  const res = spawnSync(program, args, { cwd, input, encoding: "utf8", timeout: RUN_MS });
  const late = res.error?.code === "ETIMEDOUT" ? "\n(stopped after 10 seconds)" : "";
  const out = `${res.stdout ?? ""}${res.status ? `\n${(res.stderr ?? "").slice(-300)}` : ""}${late}`;
  return out.trim().slice(0, SHOWN) || "(nothing was printed)";
}

const quoted = (text) => text.split("\n").join("\n    ");
const about = (c) =>
  [
    `## ${c.n}. ${c.tried}${c.wish ? " (a wish about the form)" : ""}`,
    ...(c.run ? [`Input:\n    ${quoted(c.stdin)}`] : []),
    `Right: ${c.right}`,
    ...(c.words ? [`Decided by: ${c.words}`] : []),
  ].join("\n");

/** The checks with what every version in `versions` (label to folder) gives for them. */
export const sheetText = (checks, versions) =>
  checks
    .map((c) => {
      if (!c.run) return about(c);
      const outs = Object.entries(versions).map(([label, dir]) => [label, outputOf(c, dir)]);
      return [about(c), sideBySide(outs)].join("\n");
    })
    .join("\n\n");

/** What several versions print, each text once. */
export function sideBySide(outs) {
  const seen = new Map();
  return outs
    .map(([label, out]) => {
      const same = seen.get(out);
      seen.set(out, same ?? label);
      return same ? `${label}: the same as ${same}` : `${label}:\n    ${quoted(out)}`;
    })
    .join("\n");
}

const DISPUTED = 30;
const ALIKE = 3;
/** All of it has to be over well before the hook's time is, and before its lock looks left behind. */
const COMPARE_MS = 20_000;
const numbers = (text) => new Set((text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
/** How far apart two outputs are, 0 to 1: the numbers only one of them has. Two programs never word alike. */
function apart(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  const common = [...x].filter((n) => y.has(n)).length;
  const all = x.size + y.size - common;
  return all === 0 ? 0 : 1 - common / all;
}
/**
 * The inputs on which programs written for the same task come to other numbers than the first
 * version, those first where it stands alone. `versions[0]` is the first version.
 */
export function disputed(run, inputs, versions) {
  const end = Date.now() + COMPARE_MS;
  const rows = [];
  for (const stdin of new Set(inputs)) {
    if (Date.now() > end) break;
    const outs = versions.map(([label, dir]) => [label, outputOf({ run, stdin }, dir)]);
    const [first, ...others] = outs.map(([, out]) => out);
    const away = others.reduce((sum, out) => sum + apart(first, out), 0);
    rows.push({ stdin, outs, far: away - (others.length > 1 ? apart(...others) / 2 : 0), away });
  }
  // One fault can be behind most of them: a first version that answers alike comes up ALIKE times,
  // then the others have their turn.
  const seen = new Map();
  const found = rows
    .filter((r) => r.away > 0)
    .sort((a, b) => b.far - a.far)
    .map((r) => {
      const answer = r.outs[0][1].replace(/\d+/g, "0");
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      return { ...r, turn: Math.ceil(seen.get(answer) / ALIKE) };
    })
    .sort((a, b) => a.turn - b.turn);
  return { tried: rows.length, found: found.slice(0, DISPUTED) };
}

/** Inputs an author wrote for a program, as texts; about 40 are asked for. */
export const readInputs = (file) =>
  (list(file) ?? [])
    .map((v) => (Array.isArray(v) ? v.join("\n") : typeof v === "string" ? v : v?.stdin))
    .filter((v) => typeof v === "string" && v.trim());

/** Of a text, one row more: whether a version has right what everything in it hangs on. */
export const withKey = (checks, text) => [
  ...checks,
  { n: checks.length + 1, tried: text, right: "what follows from the task", words: "", key: true },
];

/** The form a grader fills in: nothing about it has to be guessed. */
export const writeForm = (file, checks, labels) =>
  writeJson(
    file,
    checks.map(({ n, tried, key }) => ({
      n,
      tried,
      right: Object.fromEntries(labels.map((l) => [l, null])),
      came: Object.fromEntries(labels.map((l) => [l, ""])),
      ...(key ? { figure: "" } : {}),
      void: "",
    })),
  );

/** The marks of a filled form, one row per check, or what is still missing. */
export function readMarks(file, checks, labels) {
  const rows = list(file);
  if (!rows) return { error: `${path.basename(file)} is no JSON list any more` };
  const marks = checks.map((c) => {
    const row = rows.find((r) => Number(r?.n) === c.n) ?? {};
    const why = typeof row.void === "string" ? row.void.trim() : "";
    const figure = c.key ? { figure: String(row.figure ?? "").trim() } : {};
    return {
      n: c.n,
      right: row.right ?? {},
      came: row.came ?? {},
      ...figure,
      ...(why ? { void: why } : {}),
    };
  });
  const open = marks.filter((m) => !m.void && labels.some((l) => typeof m.right[l] !== "boolean"));
  if (open.length > 0)
    return { error: `\`right\` is not true or false yet in ${open.map((m) => m.n).join(", ")}` };
  // The user is told of a wrong main figure, and with what it was compared.
  const bare = marks.find((m) => m.figure === "" && !m.void && labels.some((l) => !m.right[l]));
  if (bare) return { error: `\`figure\` is empty in ${bare.n}` };
  return { marks };
}

/** How many of the checks that hold a version passed. */
export function tally(marks, label) {
  const valid = marks.filter((m) => !m.void);
  const passed = valid.filter((m) => m.right[label]).length;
  return { passed, of: valid.length, points: Math.round((1000 * passed) / valid.length) / 10 || 0 };
}

/** The version `to` against the version `from` on the same sheet. */
export function compare(checks, marks, from, to) {
  const valid = marks.filter((m) => !m.void);
  const won = valid.filter((m) => !m.right[from] && m.right[to]).map((m) => m.n);
  const lost = valid.filter((m) => m.right[from] && !m.right[to]).map((m) => m.n);
  const wishLost = checks.some((c) => c.wish && lost.includes(c.n));
  const key = checks.find((c) => c.key)?.n;
  const wrongKey = valid.some((m) => m.n === key && !m.right[to]);
  return {
    from: tally(marks, from),
    to: tally(marks, to),
    won,
    lost,
    wishLost,
    wrongKey,
    /**
     * Chance alone gives this lead between two readings of one and the same work in about 3 of 100.
     * One wish the first version missed is enough where nothing is lost: he has asked for it. So is
     * a wrong main figure put right where no more is lost than won. With a wrong one nothing is
     * better, whatever else it wins: the user would decide by it.
     */
    gain:
      valid.length >= FEWEST &&
      !wishLost &&
      !wrongKey &&
      ((won.includes(key) && won.length >= lost.length) ||
        (won.length - lost.length >= 3 && won.length >= 2 * lost.length) ||
        (lost.length === 0 && checks.some((c) => c.wish && won.includes(c.n)))),
  };
}

const mean = (values) => Math.round((10 * values.reduce((a, b) => a + b, 0)) / values.length) / 10;
/**
 * The points of the tries of one or two tasks, four without the lesson and four with it each. A pair
 * is one try with it against one without on the same task; a tie is half a pair. 15 of 16 pairs won
 * are enough, with fewer than 9 it is over, and in between a second task decides with 23.5 of 32.
 *
 * For a useless lesson every split of the eight tries is equally likely. Counted out over all splits
 * and all patterns of ties, it passes in at most 9.8 of 100 cases, the POINTS left out of account.
 */
const POINTS = 5;
const [SURE, HOPE, BOTH] = [15, 9, 23.5];
export function proofOf(tasks) {
  const pairs = tasks
    .flatMap(({ without, having }) => having.flatMap((w) => without.map((o) => [w, o])))
    .reduce((sum, [w, o]) => sum + (w > o ? 1 : w === o ? 0.5 : 0), 0);
  const from = mean(tasks.flatMap((t) => t.without));
  const to = mean(tasks.flatMap((t) => t.having));
  const helps = to - from >= POINTS && pairs >= (tasks.length === 1 ? SURE : BOTH);
  return { tasks, from, to, pairs, helps, open: !helps && tasks.length === 1 && pairs >= HOPE };
}
