// The exam: checks somebody wrote from the request alone, the sheet a grader fills in, and the
// counting. A check is `{ tried, right, words, run?, stdin?, wish? }`; one with `run` starts a file
// of the result with that input, all others are settled by reading.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { parseLoose, readText, writeJson, writeText } from "./files.mjs";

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

/** What a check's command prints in `dir`. It can only start a file that lies there: no other command. */
function outputOf({ run, stdin }, dir) {
  const [first, ...rest] = run.split(/\s+/);
  const file = STARTS.has(first) ? rest[0] : first;
  const at = path.resolve(dir, file ?? "");
  const known = STARTS.has(first) || first.startsWith("./");
  if (!known || !at.startsWith(dir + path.sep) || !fs.existsSync(at))
    return `(the result has no file that \`${run}\` starts)`;
  const program = STARTS.has(first) ? first : at;
  const input = stdin.endsWith("\n") ? stdin : `${stdin}\n`;
  const res = spawnSync(program, rest, { cwd: dir, input, encoding: "utf8", timeout: RUN_MS });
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
export function sheetText(checks, versions) {
  const labels = Object.keys(versions);
  return checks
    .map((c) => {
      const seen = new Map();
      const came = labels.map((label) => {
        if (!c.run) return null;
        const out = outputOf(c, versions[label]);
        const same = seen.get(out);
        seen.set(out, same ?? label);
        return same ? `${label}: the same as ${same}` : `${label}:\n    ${quoted(out)}`;
      });
      return [about(c), ...came.filter(Boolean)].join("\n");
    })
    .join("\n\n");
}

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
    const why = typeof row.void === "string" ? row.void.trim() : "";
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
    /**
     * Chance alone gives this lead between two readings of one and the same work in about 3 of 100.
     * One wish the first version missed is enough where nothing is lost: he has asked for it.
     */
    gain:
      valid.length >= FEWEST &&
      !wishLost &&
      ((won.length - lost.length >= 3 && won.length >= 2 * lost.length) ||
        (lost.length === 0 && checks.some((c) => c.wish && won.includes(c.n)))),
  };
}

const mean = (values) => Math.round((10 * values.reduce((a, b) => a + b, 0)) / values.length) / 10;
/** At least so many points more on average, and so many of the 16 pairs won (a tie is half a pair). */
const [POINTS, PAIRS] = [5, 14];
/** Whether the tries with the lesson are better than those without, by their points. */
export function helps(without, having) {
  const pairs = having.flatMap((w) => without.map((o) => (w > o ? 1 : w === o ? 0.5 : 0)));
  const [from, to] = [mean(without), mean(having)];
  const won = pairs.reduce((a, b) => a + b, 0);
  return { from, to, pairs: won, helps: to - from >= POINTS && won >= PAIRS };
}
