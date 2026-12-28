// What the user asked of the form of the result: how long, in which language, in what tone, what to
// leave out. A better result that keeps such a wish less well than the first one is not better for
// him, whatever it gained. So the wishes are taken down in his own words with the standard, before
// anybody has seen an answer. What can be counted a script counts, on the files, while the work goes
// on; everything else the judges grade without knowing whose answer they read.
import path from "node:path";
import { lengthOf, listFiles, readText } from "./files.mjs";
import { isProgram } from "./lines.mjs";
import { inOrdinary, mostOf, SIZE } from "./size.mjs";
import { figures } from "./score.mjs";
import { numbersIn } from "./answers.mjs";
import { wordsOnly } from "./trials.mjs";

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
   \`count\` only where the wish can be counted: \`what\` is \`lines\` (of a program), \`words\` or \`characters\`; \`most\` or \`least\` is the number he named. Where he named none ("short"), leave the number out: the script then holds the characters of a result against those of the first one. \`"in": "answer"\` when he means the words beside the files and not the files.`;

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

/** The wishes for something short: a number of his that is the most, or none at all. */
export const shortWishes = (wishes) =>
  wishes.filter(({ count }) => count && (count.most || !count.least));
/** Those among them that name a number. */
export const limitsIn = (wishes) => wishes.filter(({ count }) => count.most);

/** What a wish for something short holds a result to, by the `first` one; `limited`: he named a number for the same thing. */
function sizeRoom({ count }, first, limited) {
  const { most, in: where } = count;
  const size = { what: SIZE, ...(where ? { in: where } : {}) };
  const had = countIn(first, size);
  if (had === 0) return [];
  if (!most) return limited ? [] : [{ count: size, first: had, most: mostOf(had) }];
  if (count.what !== "lines") return [];
  const lines = countIn(first, count);
  const room = inOrdinary(Math.max(most, lines), { characters: had, lines });
  return [{ count: size, first: had, most: room, ordinary: true }];
}

/**
 * How far another result may go, measured on the `first` one: for every counted wish rows `{ words,
 * count, first, most?, least? }`. A number of the user's holds as he named it, unless the first
 * result had missed it already: then the other one may not miss it by more. One for lines means
 * ordinary lines, so the characters may be no more than so many lines of the first result have.
 */
export const roomOf = (wishes, first) =>
  wishes.flatMap((wish) => {
    const { words, count } = wish;
    if (!count) return [];
    const { most, least } = count;
    const had = countIn(first, count);
    const limited = limitsIn(shortWishes(wishes)).some((w) => w.count.in === count.in);
    const named =
      had === 0 || !(most || least)
        ? []
        : [
            {
              count,
              first: had,
              ...(least ? { least: Math.min(least, had) } : {}),
              ...(most ? { most: Math.max(most, had) } : {}),
            },
          ];
    const short = shortWishes([wish]).length > 0 ? sizeRoom(wish, first, limited) : [];
    return [...named, ...short].map((row) => ({ words, ...row }));
  });

const missedBy = (dir, { count, most = Infinity, least = 0 }) => {
  const now = countIn(dir, count);
  return now > most || now < least ? now : null;
};
/** The first row a result is too long for, with what it has: `{ words, what, first, most, now }`. */
export function tooLongIn(dir, room = []) {
  for (const { words, count, first, most, ordinary } of room) {
    const now = countIn(dir, count);
    if (now > most)
      return { words, what: count.what, first, most, now, ...(ordinary ? { ordinary } : {}) };
  }
  return null;
}
/** Whether a result keeps every wish that can be counted. */
export const keepsCount = (dir, room = []) => room.every((row) => missedBy(dir, row) === null);

/** What is wrong with a result, for whoever made it. */
export const countErrors = (dir, room = []) =>
  room.flatMap((row) => {
    const now = missedBy(dir, row);
    if (now === null) return [];
    const { words, count, most, first } = row;
    const [has, unit] = [`the user asked for "${words}". The result has ${now}`, unitOf(row)];
    if (!(now > most)) return [`${has} ${unit}, and ${row.least} is the least it may have`];
    return [
      `${has} ${unit}, the first one ${first}, and ${most} is the most it may have. Leave out what the task does not need, or leave undone what gains least; what does not fit into that room cannot be kept, however good it is.${count.what === SIZE ? ` ${NO_SQUEEZING}` : ""}`,
    ];
  });
const unitOf = ({ count }) =>
  count.what === SIZE ? "characters, white space not counted" : count.what;
export const NO_SQUEEZING =
  "Taking out blank lines or putting statements together gains nothing here and makes it harder to read.";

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

const limits = (row) =>
  [
    ...(row.most ? [`at most ${row.most} ${unitOf(row)}`] : []),
    ...(row.least ? [`at least ${row.least} ${unitOf(row)}`] : []),
  ].join(", ") + ` (the first result has ${row.first})`;

/** What whoever makes another result has to keep to; empty where the user asked nothing of the kind. */
export function wishPart(wishes, room) {
  if (wishes.length === 0) return "";
  const lines = wishes.map(({ words, count }) => {
    const rows = room.filter((r) => r.words === words);
    return `- "${words}": ${rows.length > 0 ? `${rows.map(limits).join("; and ")}. The check counts them.` : count ? "kept when the number he named is." : "to be kept as well as in the first result. Two readers compare the two."}`;
  });
  return `
## What the user asked of the form
This comes before every gain: a result that keeps one of these less well than the first one is not taken, however much more it gets right.
${lines.join("\n")}
${room.some((r) => r.count.what === SIZE) ? `The size is counted in characters without white space, comments included. ${NO_SQUEEZING} Make it short by leaving out what the task does not need.\n` : ""}`;
}

/** What a judge is asked about them. */
export const gradePart = (wishes) =>
  wishes.length === 0
    ? ""
    : `
- \`wishes\`: what the user asked of the form, in his words. For each, under every letter: 2 when the answer does it, 1 when it does it in part, 0 when it does not. All letters of one wish before the next one; answers that do it equally well get the same number, whatever else they are worth. In \`why\`, under the letter, the place that shows it.`;
