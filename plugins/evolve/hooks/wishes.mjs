// What the user asked of the form of the result: how long, in which language, in what tone, what to
// leave out. A better result that keeps such a wish less well than the first one is not better for
// him, whatever it gained. So the wishes are taken down in his own words with the standard, before
// anybody has seen an answer. What can be counted a script counts, on the files, while the work goes
// on; everything else the judges grade without knowing whose answer they read.
import path from "node:path";
import { lengthOf, listFiles, readText } from "./files.mjs";
import { isProgram } from "./lines.mjs";
import { figures } from "./score.mjs";
import { numbersIn } from "./answers.mjs";
import { wordsOnly } from "./trials.mjs";

/** How much longer than the first result another one may be where the user named no number. */
const GROWTH = 1.1;
const MOST_WISHES = 6;
const LONGEST = 120;

const isText = (v) => typeof v === "string" && v.trim() !== "";
const countWords = (text) =>
  text.match(/\p{Script=Han}|[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const UNITS = {
  lines: (text) => text.replace(/\r?\n$/, "").split(/\r?\n/).length,
  words: countWords,
  characters: lengthOf,
};

// ---------------------------------------------------------------- taking them down

/** A number in words, which nobody can compare with a figure. */
const IN_WORDS =
  /[一二两三四五六七八九十百千半]|\b(one|two|three|four|five|six|seven|eight|nine|ten|dozen|twenty|thirty|forty|fifty|hundred)\b/i;
/** Whether the user named this number himself: a limit somebody else thought of is not his. */
const named = (n, words) => {
  const said = new Set([...figures(words), ...numbersIn(words)]);
  return said.has(n) || (said.size === 0 && IN_WORDS.test(words));
};

function readCount(count, words, at) {
  const errors = [];
  if (!Object.hasOwn(UNITS, count?.what ?? ""))
    errors.push(`${at}.count.what must be one of ${Object.keys(UNITS).join(", ")}`);
  for (const key of ["most", "least"]) {
    const n = count?.[key];
    if (n === undefined || n === null) continue;
    if (!Number.isInteger(n) || n < 1 || !named(n, words))
      errors.push(
        `${at}.count.${key} is a number that stands in \`words\`; leave it out where the user named none, and the script holds the result against the first one`,
      );
  }
  const { what, most, least } = count ?? {};
  return {
    errors,
    count: {
      what,
      ...(most ? { most } : {}),
      ...(least ? { least } : {}),
      ...(count?.in === "answer" ? { in: "answer" } : {}),
    },
  };
}

/**
 * Reads the wishes of a setup, `[{ words, count? }]`: `{ wishes, errors }`. `said` is all the user
 * has said; what does not stand in it is nobody's wish.
 */
export function readWishes(value, said) {
  if (!Array.isArray(value))
    return {
      wishes: [],
      errors: ["`wishes` must be a list, empty when the user asked nothing of the form"],
    };
  const errors = [];
  if (value.length > MOST_WISHES) errors.push(`\`wishes\` has ${MOST_WISHES} entries at most`);
  const wishes = value.map((wish, i) => {
    const at = `wishes[${i}]`;
    const words = String(wish?.words ?? "").trim();
    if (!wordsOnly(words) || words.length > LONGEST || !wordsOnly(said).includes(wordsOnly(words)))
      errors.push(
        `${at}.words must be the user's own words, copied exactly, ${LONGEST} characters at most`,
      );
    if (!wish?.count) return { words };
    const { count, errors: wrong } = readCount(wish.count, words, at);
    errors.push(...wrong);
    return { words, count };
  });
  return { wishes, errors };
}

/** The wishes as whoever writes the standard is asked for them. */
export const WISHES_EXAMPLE =
  '{ "words": "the user\'s own words, copied exactly", "count": { "what": "lines" } }';
export const WISHES_RULES = `\`wishes\` is a list of everything the user asked of the FORM of the result: how long or short, in which language, in what layout or tone, what to leave out. Not what it has to do, contain or find out. One entry for each, \`words\` copied from what he said; an empty list when he said nothing of the kind. Do not add one of your own.
   \`count\` only where the wish can be counted: \`what\` is \`lines\` (of a program), \`words\` or \`characters\`; \`most\` or \`least\` is the number he named. Where he named none ("short"), leave the number out: the first result is then the measure. \`"in": "answer"\` when he means the words beside the files and not the files.`;

// ---------------------------------------------------------------- what can be counted

/** The texts a wish on the form is about: the program, else the text in the files, else the answer. */
function textsOf(dir, count) {
  const answer = [path.join(dir, "answer.md")];
  if (count.in === "answer") return answer;
  const files = listFiles(path.join(dir, "files"));
  const programs = files.filter(isProgram);
  const found =
    programs.length > 0
      ? programs
      : files.filter((file) => /\.(md|markdown|txt|html?|tex|csv)$/i.test(file));
  return found.length > 0 ? found.map((file) => path.join(dir, "files", file)) : answer;
}
export const countIn = (dir, count) =>
  textsOf(dir, count).reduce((n, file) => n + UNITS[count.what](readText(file) ?? ""), 0);

/**
 * How far another result may go, measured on the `first` one: for every counted wish `{ words,
 * count, first, most?, least? }`. A number of the user's holds as he named it, unless the first
 * result had missed it already: then the other one may not miss it by more.
 */
export const roomOf = (wishes, first) =>
  wishes.flatMap(({ words, count }) => {
    const had = count ? countIn(first, count) : 0;
    if (had === 0) return [];
    const { most, least } = count;
    return [
      {
        words,
        count,
        first: had,
        ...(least ? { least: Math.min(least, had) } : {}),
        ...(most ? { most: Math.max(most, had) } : least ? {} : { most: Math.floor(had * GROWTH) }),
      },
    ];
  });

const missedBy = (dir, { count, most = Infinity, least = 0 }) => {
  const now = countIn(dir, count);
  return now > most || now < least ? now : null;
};
/** Whether a result keeps every wish that can be counted. */
export const keepsCount = (dir, room = []) => room.every((row) => missedBy(dir, row) === null);

/** What is wrong with a result, for whoever made it. */
export const countErrors = (dir, room = []) =>
  room.flatMap((row) => {
    const now = missedBy(dir, row);
    if (now === null) return [];
    const { words, count, most, first } = row;
    return [
      now > most
        ? `the user asked for "${words}". The result has ${now} ${count.what}, the first one ${first}, and ${most} is the most it may have. Make it shorter where nothing is lost, or leave undone what gains least; what does not fit into that room cannot be kept, however good it is`
        : `the user asked for "${words}". The result has ${now} ${count.what}, and ${row.least} is the least it may have`,
    ];
  });

// ---------------------------------------------------------------- what only a reader can tell

/** The wishes a judge grades: all that no script can count. */
export const graded = (wishes = []) => wishes.filter((wish) => !wish.count);
const idOf = (i) => `w${i + 1}`;
const GRADES = [0, 1, 2];

/** The part of a judge's sheet for them, one row for each wish. */
export const gradeSheet = (wishes, labels) =>
  Object.fromEntries(
    wishes.map(({ words }, i) => [
      idOf(i),
      {
        wish: words,
        ...Object.fromEntries(labels.map((label) => [label, null])),
        why: Object.fromEntries(labels.map((label) => [label, ""])),
      },
    ]),
  );
/** Reads it: `{ grades: { w1: { A: 2 } }, whys, errors }`. */
export function readGrades(sheet, wishes, labels) {
  const errors = [];
  const [grades, whys] = [{}, {}];
  wishes.forEach((_, i) => {
    const id = idOf(i);
    const row = sheet?.[id] ?? {};
    [grades[id], whys[id]] = [{}, {}];
    for (const label of labels) {
      const why = typeof row.why === "string" ? row.why : row.why?.[label];
      if (!GRADES.includes(row[label])) errors.push(`wishes.${id}.${label} must be 0, 1 or 2`);
      if (!isText(why)) errors.push(`wishes.${id}.why.${label} is empty`);
      grades[id][label] = row[label];
      whys[id][label] = why;
    }
  });
  return { grades, whys, errors };
}

/**
 * The wishes that every judge finds kept less well in `step` than in the `first` result: `{ words,
 * whys }`. Each of `sheets` is `(id, step) => ({ grade, why })`. One judge alone settles nothing.
 */
export const keptWorse = (wishes, sheets, first, step) =>
  wishes.flatMap(({ words }, i) => {
    const seen = sheets.map((of) => [of(idOf(i), first), of(idOf(i), step)]);
    return seen.length > 0 && seen.every(([was, now]) => now.grade < was.grade)
      ? [{ words, whys: seen.map(([, now]) => now.why) }]
      : [];
  });

// ---------------------------------------------------------------- in words

const limits = ({ count, most, least, first }) =>
  [
    ...(most ? [`at most ${most} ${count.what}`] : []),
    ...(least ? [`at least ${least} ${count.what}`] : []),
  ].join(", ") + ` (the first result has ${first})`;

/** What whoever makes another result has to keep to; empty where the user asked nothing of the kind. */
export function wishPart(wishes, room) {
  if (wishes.length === 0) return "";
  const lines = wishes.map(({ words, count }) => {
    const row = room.find((r) => r.words === words && r.count.what === count?.what);
    return `- "${words}": ${row ? `${limits(row)}. The check counts them.` : "to be kept as well as in the first result. Two readers compare the two."}`;
  });
  return `
## What the user asked of the form
This comes before every gain: a result that keeps one of these less well than the first one is not taken, however much more it gets right.
${lines.join("\n")}
`;
}

/** What a judge is asked about them. */
export const gradePart = (wishes) =>
  wishes.length === 0
    ? ""
    : `
- \`wishes\`: what the user asked of the form, in his words. For each, under every letter: 2 when the answer does it, 1 when it does it in part, 0 when it does not. All letters of one wish before the next one; answers that do it equally well get the same number, whatever else they are worth. In \`why\`, under the letter, the place that shows it.`;
