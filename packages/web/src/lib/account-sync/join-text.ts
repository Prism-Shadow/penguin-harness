/**
 * Joins what was typed in two boxes that show the same draft, on two devices or in two windows:
 * both began at `was`, one stands at `theirs` by now and the other at `mine`.
 *
 * What either side wrote stays, and what either side took away is gone. That second half is what
 * keeps a sent message from coming back: with `theirs` empty, only what was written here since is
 * left. Everything goes by whole words, so none comes out that nobody wrote. Where both wrote at
 * the same place, theirs comes first and mine on a line of its own; where both rewrote the same
 * word, or two side by side, both versions stand whole.
 */

/** `[from, to)` of the old text became `put`. */
interface Edit {
  from: number;
  to: number;
  put: string;
}

/** Where a place in one text stands in another. */
export type Place = (at: number) => number;

export interface JoinedText {
  text: string;
  /** Where a caret at `at` in `mine` stands in `text`: behind the same words as before. */
  place: Place;
}

/** Written without spaces between the words, so each character counts as one. */
const UNSPACED = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
const IN_WORD = new RegExp(`^(?![${UNSPACED}])[\\p{L}\\p{M}\\p{N}_]`, "u");
/** What an emoji of several signs goes on with: a colour, a form, a further one tied to it. */
const EMOJI_MORE = "\\p{Emoji_Modifier}|\\uFE0F|\\u200D";
const EMOJI = `\\p{Extended_Pictographic}(?:${EMOJI_MORE}\\p{Extended_Pictographic})*`;
const IN_EMOJI = new RegExp(`^(?:${EMOJI_MORE})`, "u");
const TOKENS = new RegExp(
  `${EMOJI}|(?:(?![${UNSPACED}])[\\p{L}\\p{M}\\p{N}_])+|\\s+|[\\s\\S]`,
  "gu",
);

/** With more words changed than this, the stretch from the first to the last is one change. */
const CHANGED_MAX = 400;

const isHan = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at);
  return code >= 0x4e00 && code <= 0x9fff;
};

/** The words of `text` and what stands between them, in order. */
function tokensOf(text: string): string[] {
  const tokens: string[] = [];
  let at = 0;
  while (at < text.length) {
    // Most of a Chinese text: no need to look for more.
    if (isHan(text, at)) {
      tokens.push(text[at]!);
      at += 1;
      continue;
    }
    let to = at + 1;
    while (to < text.length && !isHan(text, to)) to += 1;
    for (const token of text.slice(at, to).match(TOKENS) ?? []) tokens.push(token);
    at = to;
  }
  return tokens;
}

const inWord = (text: string, at: number) => IN_WORD.test(text.slice(at, at + 2));

const isLowSurrogate = (text: string, at: number): boolean =>
  (text.charCodeAt(at) & 0xfc00) === 0xdc00;

/** Whether a cut at `at` would go through a word or an emoji. */
const cutsWord = (text: string, at: number): boolean =>
  at > 0 &&
  at < text.length &&
  (isLowSurrogate(text, at) ||
    text[at - 1] === "\u200D" ||
    IN_EMOJI.test(text.slice(at, at + 2)) ||
    (inWord(text, at - 1) && inWord(text, at)));

/** How much of both texts is the same at the start, and behind that at the end. */
function sameEnds(a: string, b: string): [start: number, end: number] {
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a.charCodeAt(start) === b.charCodeAt(start)) start += 1;
  if (isLowSurrogate(a, start) || isLowSurrogate(b, start)) start -= start > 0 ? 1 : 0;
  let end = 0;
  while (
    end < most - start &&
    a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)
  ) {
    end += 1;
  }
  if (end > 0 && isLowSurrogate(a, a.length - end)) end -= 1;
  return [start, end];
}

/** Whether words were put in the place of others. */
const rewrites = (old: string, put: string) => old.trim() !== "" && put.trim() !== "";

/** `a` and `b` in a row, their words kept apart. */
const row = (a: string, b: string): string =>
  a !== "" && b !== "" && inWord(a, a.length - 1) && inWord(b, 0) ? `${a} ${b}` : a + b;

/**
 * Which words of `a` stay in `b`, and where they stand there: -1 for one that goes. As few change
 * as possible; null when these are more than {@link CHANGED_MAX}. The work grows with the changes
 * and not with the text (Myers, An O(ND) Difference Algorithm).
 */
function keptWords(a: readonly string[], b: readonly string[]): Int32Array | null {
  /** How far into `a` each diagonal has come, `CHANGED_MAX + 1` being the one both start on. */
  const reach = new Int32Array(2 * CHANGED_MAX + 3);
  const mid = CHANGED_MAX + 1;
  const steps: Int32Array[] = [];
  const comesFromAbove = (row: Int32Array, center: number, k: number, d: number) =>
    k === -d || (k !== d && row[center + k - 1]! < row[center + k + 1]!);
  for (let d = 0; d <= CHANGED_MAX; d += 1) {
    // What the last step has reached, for the way back.
    steps.push(reach.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = comesFromAbove(reach, mid, k, d) ? reach[mid + k + 1]! : reach[mid + k - 1]! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x += 1;
      reach[mid + k] = x;
      if (x < a.length || x - k < b.length) continue;
      const kept = new Int32Array(a.length).fill(-1);
      for (let step = d, on = k; step >= 0; step -= 1) {
        const row = steps[step]!;
        const above = comesFromAbove(row, step + 1, on, step);
        const from = step === 0 ? 0 : row[step + 1 + (above ? on + 1 : on - 1)]! + (above ? 0 : 1);
        for (; x > from; x -= 1) kept[x - 1] = x - 1 - on;
        if (step === 0) break;
        on += above ? 1 : -1;
        x = row[step + 1 + on]!;
      }
      return kept;
    }
  }
  return null;
}

/** The changes that make `now` of `was`, in order, each of whole words. */
function editsOf(was: string, now: string): Edit[] {
  if (was === now) return [];
  let [start, end] = sameEnds(was, now);
  while (cutsWord(was, start) || cutsWord(now, start)) start -= 1;
  while (end > 0 && (cutsWord(was, was.length - end) || cutsWord(now, now.length - end))) end -= 1;
  const [old, put] = [was.slice(start, was.length - end), now.slice(start, now.length - end)];
  const whole = [{ from: start, to: was.length - end, put }];
  if (old === "" || put === "") return whole;
  const a = tokensOf(old);
  const b = tokensOf(put);
  const kept = keptWords(a, b);
  if (kept === null) return whole;
  const edits: Edit[] = [];
  let at = start;
  let open: Edit | null = null;
  /** What stands between the change before and the next one, when that is only space. */
  let gap = "";
  const close = () => {
    if (open !== null) edits.push(open);
    open = null;
    gap = "";
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && kept[i] === j) {
      // Words rewritten side by side are one change: with one of them gone, the space is too.
      const isBeside = open !== null && gap === "" && a[i]!.trim() === "";
      if (isBeside && rewrites(was.slice(open!.from, open!.to), open!.put)) gap = a[i]!;
      else close();
      at += a[i]!.length;
      i += 1;
      j += 1;
      continue;
    }
    open ??= { from: at, to: at, put: "" };
    if (gap !== "") {
      open.put += gap;
      open.to = at;
      gap = "";
    }
    if (i < a.length && kept[i] === -1) {
      at += a[i]!.length;
      open.to = at;
      i += 1;
    } else {
      open.put += b[j]!;
      j += 1;
    }
  }
  close();
  return edits;
}

/** `was` from `from` to `to` with `edits` made in it. */
function madeIn(was: string, from: number, to: number, edits: readonly Edit[]): string {
  let text = "";
  let read = from;
  for (const edit of edits) {
    text += was.slice(read, edit.from) + edit.put;
    read = edit.to;
  }
  return text + was.slice(read, to);
}

/** Both wrote at one place: what stands there now, and where in it `mine` begins. */
function bothAt(theirs: string, mine: string, mineFirst: boolean): [text: string, mineAt: number] {
  if (theirs === "") return [mine, 0];
  if (mine === "" || mine === theirs) return [theirs, 0];
  const [first, second] = mineFirst ? [mine, theirs] : [theirs, mine];
  const next = second.replace(/^[ \t]+/, "");
  const line = first.endsWith("\n") || next.startsWith("\n") ? "" : "\n";
  const skipped = second.length - next.length;
  return [first + line + next, mineFirst ? 0 : first.length + line.length - skipped];
}

/** The stretches of `sent` that `was` does not have. */
function addedTo(was: string, sent: string): Array<[from: number, to: number]> {
  let moved = 0;
  return editsOf(was, sent).flatMap(({ from, to, put }) => {
    const start = from + moved;
    moved += put.length - (to - from);
    return put.trim() === "" ? [] : [[start, start + put.length] as [number, number]];
  });
}

/** The words that `a` and `b` have in common, in order. */
export function commonWords(a: string, b: string): string {
  let text = "";
  let read = 0;
  for (const { from, to } of editsOf(a, b)) {
    text = row(text, a.slice(read, from));
    read = to;
  }
  return row(text, a.slice(read));
}

/**
 * `was` with what both sides have added to it since, for two texts that already hold words of each
 * other: these are there once. A few words that both happen to use in what they wrote are not
 * taken for that, or their sentences would come out in pieces.
 */
export function withShared(was: string, theirs: string, mine: string): string {
  const countOf = (text: string) => tokensOf(text).filter((token) => token.trim() !== "").length;
  const here = new Map(editsOf(was, mine).map((edit) => [`${edit.from} ${edit.to}`, edit]));
  const shared = editsOf(was, theirs).flatMap((edit) => {
    const my = here.get(`${edit.from} ${edit.to}`);
    if (my === undefined) return [];
    const put = commonWords(edit.put, my.put);
    const fewest = Math.min(countOf(edit.put), countOf(my.put));
    return put.trim() !== "" && countOf(put) * 3 >= fewest ? [{ ...edit, put }] : [];
  });
  return madeIn(was, 0, was.length, shared);
}

/**
 * Whether what `sent` had added to `was` stands in `now`, whole and at its place: whether that
 * save got through. The same letters elsewhere, or as a part of longer words, say nothing: words
 * that are taken for arrived and are not would be lost.
 */
export function hasArrived(was: string, sent: string, now: string): boolean {
  const added = addedTo(was, sent);
  let moved = 0;
  for (const { from, to, put } of editsOf(sent, now)) {
    const [start, end] = [from + moved, from + moved + put.length];
    moved += put.length - (to - from);
    const joins = cutsWord(now, start) || cutsWord(now, end);
    const isTouched = added.some(
      ([a, b]) => (joins && from <= b && to >= a) || Math.max(a, from) < Math.min(b, to),
    );
    if (isTouched) return false;
  }
  return added.length > 0;
}

export function joinText(was: string, theirs: string, mine: string): JoinedText {
  if (theirs === was || theirs === mine) return { text: mine, place: (at) => at };
  const there = editsOf(was, theirs);
  const here = editsOf(was, mine);

  let text = "";
  /** Stretches of `mine` and where they stand in `text`. */
  const stretches: { from: number; length: number; at: number }[] = [];
  let read = 0;
  let mineRead = 0;
  const add = (piece: string): number => {
    text = row(text, piece);
    return text.length - piece.length;
  };
  const keep = (to: number) => {
    if (to === read) return;
    stretches.push({ from: mineRead, length: to - read, at: add(was.slice(read, to)) });
    mineRead += to - read;
    read = to;
  };
  let t = 0;
  let m = 0;
  while (t < there.length || m < here.length) {
    const from = Math.min(there[t]?.from ?? Infinity, here[m]?.from ?? Infinity);
    keep(from);
    // Everything that meets here, from both sides.
    let to = from;
    const theirs: Edit[] = [];
    const mine: Edit[] = [];
    const isRewritten = (edits: readonly Edit[]) =>
      edits.some((edit) => rewrites(was.slice(edit.from, edit.to), edit.put));
    const meets = (edit: Edit | undefined, others: readonly Edit[]): edit is Edit =>
      edit !== undefined &&
      (edit.from < to ||
        (edit.from === to &&
          ((to === from && edit.to >= to) ||
            (edit.put !== "" && others.some(({ put }) => put !== "")))) ||
        (isRewritten([edit]) && isRewritten(others) && was.slice(to, edit.from).trim() === ""));
    for (;;) {
      const their = there[t];
      const my = here[m];
      if (meets(their, mine)) {
        theirs.push(their);
        to = Math.max(to, their.to);
        t += 1;
      } else if (meets(my, theirs)) {
        mine.push(my);
        to = Math.max(to, my.to);
        m += 1;
      } else break;
    }
    const versionOf = (edits: readonly Edit[]) =>
      isRewritten(theirs) && isRewritten(mine)
        ? madeIn(was, from, to, edits)
        : edits.reduce((text, { put }) => row(text, put), "");
    const [their, my] = [versionOf(theirs), versionOf(mine)];
    const [firstOfTheirs, firstOfMine] = [theirs[0]?.from ?? from, mine[0]?.from ?? from];
    const [put, mineAt] = bothAt(
      their,
      my,
      firstOfMine < firstOfTheirs ||
        (firstOfMine === firstOfTheirs && their.startsWith("\n") && !my.startsWith("\n")),
    );
    const myLength = madeIn(was, from, to, mine).length;
    stretches.push({ from: mineRead, length: my.length, at: add(put) + mineAt });
    mineRead += myLength;
    read = to;
  }
  keep(was.length);

  // Theirs has gone, sent or deleted: the space that stood between it and mine goes too.
  const start = theirs.trim() === "" ? text.length - text.trimStart().length : 0;
  const place = (at: number) => {
    const stretch =
      stretches.find(({ from, length }) => length > 0 && at <= from + length) ??
      stretches[stretches.length - 1]!;
    const within = Math.min(Math.max(0, at - stretch.from), stretch.length);
    return Math.min(Math.max(0, stretch.at + within - start), text.length - start);
  };
  return { text: text.slice(start), place };
}
