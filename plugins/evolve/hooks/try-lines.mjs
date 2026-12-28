// How long the programs of the tries are. A program somebody starts from brings all its lines along,
// and a user who asked for short code is not served by a copy that keeps what the new task never
// needed, however much more it gets right.
import path from "node:path";
import { listFiles } from "./files.mjs";
import { isProgram } from "./lines.mjs";
import { wordsOnly } from "./trials.mjs";
import { countIn } from "./wishes.mjs";

/** How many times the lines of the tries without a lesson those with it may have on average. */
const TIMES = 1.25;

const hasOne = (dir) => listFiles(path.join(dir, "files")).some(isProgram);
const linesIn = (dir) => (hasOne(dir) ? countIn(dir, { what: "lines" }) : null);
function mean(counts) {
  const there = counts.filter((n) => n !== null);
  return there.length === 0 ? null : there.reduce((sum, n) => sum + n, 0) / there.length;
}

/** How a text names what a limit counts, right behind its number. */
const UNITS = {
  lines: "行|lines?",
  words: "词|单词|字|words?",
  characters: "字符|字|characters?|chars?",
};
/** Whether the text of another task sets a limit, too: in the user's words, or with his number. */
const setIn = (text, { words, count: { what, most } }) =>
  wordsOnly(text).includes(wordsOnly(words)) ||
  new RegExp(`(?<![\\d.,])${most}[\\s-]*个?(${UNITS[what]})(?![a-z])`, "i").test(text);

const shortWishes = (wishes) =>
  wishes.filter(({ count }) => count && count.in !== "answer" && (count.most || !count.least));
/** The wish the programs are held to: a limit the other task sets, else the first for a short one. */
function wishFor(wishes, text) {
  const short = shortWishes(wishes);
  const limit = short.find((wish) => wish.count.most && setIn(text, wish));
  return { wish: limit ?? short[0], limited: Boolean(limit) };
}

/**
 * What the page of a Skill says of the length, from the tries without it: `{ words }` of a limit the
 * user set, `{ lines }` that are the most where he only asked for something short. Null where he did
 * not, or where they made no program.
 */
export function roomOfTries(without, wishes) {
  const short = shortWishes(wishes);
  const limit = short.find((wish) => wish.count.most);
  if (limit) return { words: limit.words };
  const usual = mean(without.map(linesIn));
  if (short.length === 0 || usual === null) return null;
  const most = usual * TIMES;
  return { lines: most < 100 ? Math.floor(most) : Math.floor(most / 10) * 10 };
}

/**
 * The lines of the programs in the folders of the tries, and whether those with a lesson are too long
 * for what the user asked: `{ without, with, asked?, limit?, over? }`. Null where one side has no
 * program. His own number holds for every single try, everything else for the average.
 */
export function linesOfTries(without, with_, { wishes, text }) {
  const lines = { without: without.map(linesIn), with: with_.map(linesIn) };
  const [from, to] = [mean(lines.without), mean(lines.with)];
  if (from === null || to === null) return null;
  const { wish, limited } = wishFor(wishes, text);
  if (!wish) return lines;
  const { what, most } = wish.count;
  const limit = limited
    ? { what, most, with: with_.map((dir) => (hasOne(dir) ? countIn(dir, { what }) : null)) }
    : undefined;
  const over = to > from * TIMES || limit?.with.some((n) => n > most);
  return {
    ...lines,
    asked: wish.words,
    ...(limit ? { limit } : {}),
    ...(over ? { over: true } : {}),
  };
}

/** What the user is told of them: the averages, or the longest one where it broke his limit. */
export function lengthTold({ without, with: with_, limit, asked }) {
  const [from, to] = [without, with_].map((counts) => Math.round(mean(counts)));
  const longest = limit ? Math.max(...limit.with) : 0;
  return { from, to, asked, ...(longest > limit?.most ? { longest, limit } : {}) };
}
