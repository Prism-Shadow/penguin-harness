// The exam: checks somebody wrote from the request alone, the sheet a grader fills in, and the
// counting. A check is `{ tried, right, words, run?, stdin?, files?, wish? }`; one with `run` starts
// a file of the result with that input, all others are settled by reading.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { listFiles, parseLoose, readText, writeJson, writeText } from "./files.mjs";

/** Fewer checks than this say nothing about a gain. */
const FEWEST = 12;
const MOST = 60;
const STARTS = new Set(["python3", "python", "node", "ruby", "perl", "php", "bash", "sh"]);

const list = (file) => {
  const value = parseLoose(readText(file) ?? "");
  return Array.isArray(value) ? value : null;
};
const text = (v) => (typeof v === "string" ? v.trim() : "");
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** What a program is started with: `{ run, stdin, files }`, the last two only where there are any. */
function caseOf(value) {
  const files = Object.entries(isObject(value.files) ? value.files : {})
    .filter(([name]) => name && !path.isAbsolute(name) && !name.split(/[\\/]/).includes(".."))
    .map(([name, content]) => [name, String(content)]);
  return {
    ...(text(value.run) ? { run: text(value.run) } : {}),
    stdin: Array.isArray(value.stdin) ? value.stdin.join("\n") : String(value.stdin ?? ""),
    ...(files.length > 0 ? { files: Object.fromEntries(files) } : {}),
  };
}
/** The same for a reader. */
const caseText = ({ run, stdin, files = {} }) =>
  [
    ...(Object.keys(files).length > 0 ? [run] : []),
    ...(stdin.trim() ? [stdin.trim()] : []),
    ...Object.entries(files).map(([name, content]) => `[${name}]\n${content.trim()}`),
  ].join("\n");

/** The checks in a file, or what keeps them from being used. */
export function readChecks(file) {
  const raw = list(file);
  if (!raw) return { error: `${path.basename(file)} is missing or no JSON list` };
  const checks = raw
    .filter((c) => text(c?.tried) && text(c?.right))
    .slice(0, MOST)
    .map((c, i) => ({
      n: i + 1,
      tried: text(c.tried),
      right: text(c.right),
      words: text(c.words),
      ...(text(c.run) ? caseOf(c) : {}),
      ...(c.wish === true ? { wish: true } : {}),
    }));
  if (checks.length < FEWEST)
    return { error: `only ${checks.length} checks have both \`tried\` and \`right\`` };
  return { checks };
}

/** Packed, so that nobody who lists or searches the folders reads the sealed checks by accident. */
export const seal = (file, checks) =>
  writeText(file, gzipSync(JSON.stringify(checks)).toString("base64"));
export const unseal = (file) =>
  JSON.parse(gunzipSync(Buffer.from(readText(file), "base64")).toString("utf8"));

export const isProgram = (checks) => checks.filter((c) => c.run).length * 2 >= checks.length;

/**
 * How a check's command is started in `dir`, or null: the program, the file in `dir` and where. It
 * can only start a file that lies there, no other command. One that is not at its place is taken
 * from the folder the result has put it in.
 */
function startOf(run, dir) {
  const [first, ...args] = run.split(/\s+/);
  const named = STARTS.has(first);
  const file = (named ? args[0] : first) ?? "";
  if (!file || !(named || first.startsWith("./"))) return null;
  const at = path.resolve(dir, file);
  if (!at.startsWith(dir + path.sep)) return null;
  const rest = named ? args.slice(1) : args;
  const program = named ? first : null;
  if (fs.existsSync(at)) return { program, file: path.relative(dir, at), args: rest, folder: "" };
  const same = listFiles(dir).filter((f) => path.basename(f) === path.basename(file));
  if (same.length !== 1) return null;
  return { program, file: same[0], args: rest, folder: path.dirname(same[0]) };
}
/** Whether a result has the program its checks start. */
export const hasProgram = (checks, dir) => checks.some((c) => c.run && startOf(c.run, dir));

/** What a version prints for each of the cases, in their order. */
function outputsOf(cases, dir) {
  const starts = cases.map((c) => startOf(c.run, dir));
  const jobs = starts.flatMap((start, i) => (start ? [{ ...cases[i], ...start }] : []));
  const none = (c) => `(the result has no file that \`${c.run}\` starts)`;
  if (jobs.length === 0) return cases.map(none);
  const res = spawnSync(process.execPath, [path.join(import.meta.dirname, "runner.mjs")], {
    input: JSON.stringify({ dir, jobs }),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  if (res.status !== 0) throw new Error(`the versions could not be run: ${res.stderr.slice(-300)}`);
  const outs = JSON.parse(res.stdout);
  return starts.map((start, i) => (start ? outs.shift() : none(cases[i])));
}

const quoted = (words) => words.split("\n").join("\n    ");
const about = (c) =>
  [
    `## ${c.n}. ${c.tried}${c.wish ? " (a wish about the form)" : ""}`,
    ...(c.run ? [`Input:\n    ${quoted(caseText(c))}`] : []),
    `Right: ${c.right}`,
    ...(c.words ? [`Decided by: ${c.words}`] : []),
  ].join("\n");

/** The checks with what every version in `versions` (label to folder) gives for them. */
export function sheetText(checks, versions) {
  const runs = checks.filter((c) => c.run);
  const outs = Object.entries(versions).map(([label, dir]) => [label, outputsOf(runs, dir)]);
  const shown = (c) => sideBySide(outs.map(([label, all]) => [label, all[runs.indexOf(c)]]));
  return checks
    .map((c) => (c.run && outs.length > 0 ? `${about(c)}\n${shown(c)}` : about(c)))
    .join("\n\n");
}

/** What several versions print, each text once. */
function sideBySide(outs) {
  const seen = new Map();
  return outs
    .map(([label, out]) => {
      const same = seen.get(out);
      seen.set(out, same ?? label);
      return same ? `${label}: the same as ${same}` : `${label}:\n    ${quoted(out)}`;
    })
    .join("\n");
}

const numbers = (words) =>
  new Set((words.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
const ALIKE = 3;
/**
 * Of the first `open` inputs those on which a version is wrong by the figures their writer gave, or,
 * where he gave none, comes to others than the first version. Who wrote an input knows what is meant
 * by it, which programs can all get wrong in the same way. What the first version prints is kept in
 * the file `known`.
 */
export function differences(run, inputs, { yours, first }, known, open) {
  const cases = inputs.map((c) => ({ run, ...c }));
  const before = readText(known);
  const firsts = before ? JSON.parse(before) : outputsOf(cases, first);
  if (!before) writeJson(known, firsts);
  const rows = outputsOf(cases.slice(0, open), yours).map((out, i) => {
    const { right = "", ...c } = cases[i];
    const has = numbers(out);
    const asked = [...numbers(right)].filter((n) => n !== 0);
    const other = [...numbers(firsts[i])].sort().join() !== [...has].sort().join();
    const said = right ? `\nRight, by whoever wrote it: ${right}` : "";
    const printed = sideBySide([
      ["yours", out],
      ["first", firsts[i]],
    ]);
    return {
      n: i + 1,
      answer: out.replace(/\d+/g, "0"),
      shown: `## ${i + 1}\nInput:\n    ${quoted(caseText(c))}${said}\n${printed}`,
      far: asked.length > 0 ? 2 * asked.some((n) => !has.has(n)) : Number(other),
    };
  });
  // One fault can be behind most of them: what is answered alike comes up ALIKE times, then the
  // others have their turn.
  const seen = new Map();
  const found = rows
    .filter((r) => r.far > 0)
    .map((r) => {
      seen.set(r.answer, (seen.get(r.answer) ?? 0) + 1);
      return { ...r, turn: Math.ceil(seen.get(r.answer) / ALIKE) };
    })
    .sort((a, b) => b.far - a.far || a.turn - b.turn);
  return { all: cases.length, found };
}

/** Inputs an author wrote for a program: what it is started with, and the figures that are right. */
export const readInputs = (file) =>
  (list(file) ?? [])
    .map((v) => (isObject(v) ? { ...caseOf(v), right: text(v.right) } : caseOf({ stdin: v })))
    .filter((c) => c.stdin.trim() || c.files);

/** An exam of which a reader threw out more than this share is no measure: he against its author. */
const VOID_SHARE = 1 / 8;
export const thrownOut = (marks) =>
  marks.filter((m) => m.void).length > Math.max(3, VOID_SHARE * marks.length);

/** The form a grader fills in: nothing about it has to be guessed. */
export const writeForm = (file, checks, labels) =>
  writeJson(
    file,
    checks.map(({ n, tried }) => ({
      n,
      tried,
      right: Object.fromEntries(labels.map((l) => [l, null])),
      came: Object.fromEntries(labels.map((l) => [l, ""])),
      void: "",
    })),
  );

/** The marks of a filled form, one row per check, or what is still missing. */
export function readMarks(file, checks, labels) {
  const rows = list(file);
  if (!rows) return { error: `${path.basename(file)} is no JSON list any more` };
  const marks = checks.map((c) => {
    const row = rows.find((r) => Number(r?.n) === c.n) ?? {};
    const why = text(row.void);
    return { n: c.n, right: row.right ?? {}, came: row.came ?? {}, ...(why ? { void: why } : {}) };
  });
  const open = marks.filter((m) => !m.void && labels.some((l) => typeof m.right[l] !== "boolean"));
  if (open.length > 0)
    return { error: `\`right\` is not true or false yet in ${open.map((m) => m.n).join(", ")}` };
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
  return {
    from: tally(marks, from),
    to: tally(marks, to),
    won,
    lost,
    wishLost,
    // A lead of three was asked for once. It kept two clearly better programs from their users, and
    // of the versions with a smaller lead none was worse by an exam from outside.
    gain: won.length > lost.length && !wishLost,
  };
}

const mean = (values) => Math.round((10 * values.reduce((a, b) => a + b, 0)) / values.length) / 10;
/**
 * The points of the tries of a task, four without the lesson and four with it. A pair is one try with
 * it against one without; a tie is half a pair. 15 of the 16 pairs have to be won.
 *
 * For a useless lesson every split of the eight tries is equally likely. Counted out over all splits
 * and all patterns of ties, it passes in at most 4.3 of 100 cases, the POINTS left out of account.
 */
const POINTS = 5;
const PAIRS = 15;
export function proofOf(title, without, having) {
  const pairs = having
    .flatMap((w) => without.map((o) => (w > o ? 1 : w === o ? 0.5 : 0)))
    .reduce((a, b) => a + b, 0);
  const from = mean(without);
  const to = mean(having);
  return { title, without, having, from, to, pairs, helps: to - from >= POINTS && pairs >= PAIRS };
}
