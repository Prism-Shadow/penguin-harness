// How long the programs of the tries are. A program somebody starts from brings all of itself along,
// and a user who asked for short code is not served by a copy that keeps what the new task never
// needed, however much more it gets right.
import path from "node:path";
import { listFiles } from "./files.mjs";
import { isProgram } from "./lines.mjs";
import { inOrdinary, mostOf, SIZE, tooMuch } from "./size.mjs";
import { wordsOnly } from "./trials.mjs";
import { countIn, limitsIn, shortWishes } from "./wishes.mjs";

const hasOne = (dir) => listFiles(path.join(dir, "files")).some(isProgram);
const counted = (dirs, what) => dirs.map((dir) => (hasOne(dir) ? countIn(dir, { what }) : null));
/** The sum of those that are there, and how many they are. */
function total(counts) {
  const there = counts.filter((n) => n !== null);
  return { sum: there.reduce((sum, n) => sum + n, 0), n: there.length };
}
const mean = ({ sum, n }) => sum / n;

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

/** Rounded down, so that whoever keeps to it is inside. */
const round = (n) => {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  return Math.floor(n / step) * step;
};
/** What a program has to a line, taken over all of them. */
const written = (dirs) => ({
  characters: total(counted(dirs, SIZE)).sum,
  lines: total(counted(dirs, "lines")).sum,
});

/**
 * What the page of a Skill says of the length, from the tries without it: the `characters` that are
 * the most, with about how many `lines` that is, or the `words` of a limit the user set. Null where
 * he asked for nothing short, or where they made no program.
 */
export function roomOfTries(without, wishes) {
  const short = shortWishes(wishes).filter(({ count }) => count.in !== "answer");
  const limits = limitsIn(short);
  const usual = total(counted(without, SIZE));
  const made = written(without);
  if (limits.length > 0) {
    const mostIn = (what) =>
      Math.min(...limits.filter(({ count }) => count.what === what).map(({ count }) => count.most));
    const lines = mostIn("lines");
    const words = limits.map(({ words }) => words);
    if (lines === Infinity || usual.n === 0) return { words };
    // Of two limits the tighter one holds.
    return { words, characters: Math.min(round(inOrdinary(lines, made)), mostIn(SIZE)) };
  }
  if (short.length === 0 || usual.n === 0) return null;
  const characters = round(mostOf(mean(usual)));
  const lines = (characters * made.lines) / made.characters;
  return {
    characters,
    lines: Math.max(1, lines < 20 ? Math.round(lines) : Math.round(lines / 10) * 10),
  };
}

/**
 * The characters of the programs in the folders of the tries, and whether those with a lesson are
 * too long for what the user asked: `{ without, with, lines, asked?, limit?, over? }`. Null where
 * one side has no program. A limit the other task sets as well holds for every single try, and takes
 * the place of what holds for the average.
 */
export function sizeOfTries(without, with_, { wishes, text }) {
  const size = { without: counted(without, SIZE), with: counted(with_, SIZE) };
  const [from, to] = [total(size.without), total(size.with)];
  if (from.n === 0 || to.n === 0) return null;
  size.lines = { without: counted(without, "lines"), with: counted(with_, "lines") };
  const short = shortWishes(wishes).filter(({ count }) => count.in !== "answer");
  const limits = limitsIn(short).filter((wish) => setIn(text, wish));
  const asked = (limits[0] ?? short[0])?.words;
  if (!asked) return size;
  const limit = limits.flatMap(({ words, count: { what, most } }) =>
    [
      { what, most },
      ...(what === "lines" ? [{ what: SIZE, most: inOrdinary(most, written(without)) }] : []),
    ].map((row) => ({ words, ...row, with: counted(with_, row.what) })),
  );
  const over = limit.length > 0 ? limit.some(broken) : tooMuch(to, from);
  return {
    ...size,
    asked,
    ...(limit.length > 0 ? { limit } : {}),
    ...(over ? { over: true } : {}),
  };
}
const broken = (row) => row.with.some((n) => n > row.most);

/** What the user is told of them: the averages, or the longest one where it broke his limit. */
export function sizeTold({ without, with: with_, limit = [], asked }) {
  const [from, to] = [without, with_].map((counts) => Math.round(mean(total(counts))));
  const row = limit.find(broken);
  if (!row) return { from, to, asked };
  const { words, what, most } = row;
  return { from, to, asked: words, longest: Math.max(...row.with), what, most };
}
