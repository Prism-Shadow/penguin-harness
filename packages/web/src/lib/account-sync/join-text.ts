/**
 * Joins what was typed in two boxes that show the same draft, on two devices or in two windows:
 * both began at `was`, one stands at `theirs` by now and the other at `mine`.
 *
 * What either side wrote stays, and what either side took away is gone. That second half is what
 * keeps a sent message from coming back: with `theirs` empty, only what was written here since is
 * left. Where both wrote at the same place, theirs comes first and mine on a line of its own; a
 * side that is in the middle of a word finishes it first, so that no word is torn.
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
const TOKENS = new RegExp(`(?:(?![${UNSPACED}])[\\p{L}\\p{M}\\p{N}_])+|\\s+|[\\s\\S]`, "gu");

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

/** Whether a cut at `at` would go through a word. */
const cutsWord = (text: string, at: number): boolean =>
  at > 0 && at < text.length && inWord(text, at - 1) && inWord(text, at);

const isLowSurrogate = (text: string, at: number): boolean =>
  (text.charCodeAt(at) & 0xfc00) === 0xdc00;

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

/** One change, cut down to the letters when it only adds or only removes some; else whole. */
function trimmed({ from, put }: Edit, old: string): Edit {
  const [start, end] = sameEnds(old, put);
  const rest = old.length - end;
  if (start < rest && start < put.length - end) return { from, to: from + old.length, put };
  return { from: from + start, to: from + rest, put: put.slice(start, put.length - end) };
}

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

/** The changes that make `now` of `was`, in order; a changed word counts as a whole. */
function editsOf(was: string, now: string): Edit[] {
  let [start, end] = sameEnds(was, now);
  if (start === was.length - end || start === now.length - end) {
    if (was === now) return [];
    return [{ from: start, to: was.length - end, put: now.slice(start, now.length - end) }];
  }
  while (cutsWord(was, start) || cutsWord(now, start)) start -= 1;
  while (end > 0 && (cutsWord(was, was.length - end) || cutsWord(now, now.length - end))) end -= 1;
  const a = tokensOf(was.slice(start, was.length - end));
  const b = tokensOf(now.slice(start, now.length - end));
  const kept = keptWords(a, b);
  if (kept === null) return [{ from: start, to: was.length - end, put: b.join("") }];
  const edits: Edit[] = [];
  let at = start;
  let open: (Edit & { old: string }) | null = null;
  /** What stands between the change before and the next one, when that is only space. */
  let gap = "";
  const close = () => {
    if (open !== null) edits.push(trimmed(open, open.old));
    open = null;
  };
  const replaces = (edit: (Edit & { old: string }) | null) =>
    edit !== null && edit.old !== "" && edit.put !== "" && trimmed(edit, edit.old).put === edit.put;
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && kept[i] === j) {
      // Words changed side by side are one change: with one of them gone, the space between is too.
      if (open !== null && a[i]!.trim() === "" && gap === "" && replaces(open)) gap = a[i]!;
      else {
        close();
        gap = "";
      }
      at += a[i]!.length;
      i += 1;
      j += 1;
      continue;
    }
    if (open === null) open = { from: at, to: at, put: "", old: "" };
    if (gap !== "") {
      open.old += gap;
      open.put += gap;
      gap = "";
    }
    const removes = i < a.length && kept[i] === -1;
    if (removes) {
      open.old += a[i]!;
      at += a[i]!.length;
      i += 1;
    } else {
      open.put += b[j]!;
      j += 1;
    }
  }
  close();
  return edits;
}

/** Both only add at one place, in the middle of the same word: then both words stand, whole. */
function wholeWords(was: string, there: Edit[], here: Edit[]): void {
  for (const [t, their] of there.entries()) {
    const m = here.findIndex(({ from }) => from === their.from);
    const my = here[m];
    if (my === undefined || their.to !== their.from || my.to !== my.from) continue;
    const at = my.from;
    if (at === 0 || !inWord(was, at - 1) || !inWord(their.put, 0) || !inWord(my.put, 0)) continue;
    const before = Math.max(0, there[t - 1]?.to ?? 0, here[m - 1]?.to ?? 0);
    const after = Math.min(
      was.length,
      there[t + 1]?.from ?? Infinity,
      here[m + 1]?.from ?? Infinity,
    );
    let from = at;
    let to = at;
    while (from > before && (from === at || cutsWord(was, from))) from -= 1;
    while (to < after && inWord(was, to)) to += 1;
    const whole = ({ put }: Edit) => was.slice(from, at) + put + was.slice(at, to);
    there[t] = { from, to, put: whole(their) };
    here[m] = { from, to, put: whole(my) };
  }
}

/** Both wrote at one place: what stands there now, and where in it `mine` begins. */
function bothAt(
  was: string,
  at: number,
  theirs: string,
  mine: string,
): [text: string, mineAt: number] {
  if (theirs === "") return [mine, 0];
  if (mine === "" || mine === theirs) return [theirs, 0];
  const rank = (put: string) =>
    at > 0 && inWord(was, at - 1) && inWord(put, 0) ? 0 : put.startsWith("\n") ? 2 : 1;
  const mineFirst = rank(mine) < rank(theirs);
  const [first, second] = mineFirst ? [mine, theirs] : [theirs, mine];
  const next = second.replace(/^[ \t]+/, "");
  const line = first.endsWith("\n") || next.startsWith("\n") ? "" : "\n";
  const skipped = second.length - next.length;
  return [first + line + next, mineFirst ? 0 : first.length + line.length - skipped];
}

/** The stretches of `sent` that `was` does not have, as whole words. */
function addedTo(was: string, sent: string): Array<[from: number, to: number]> {
  let moved = 0;
  return editsOf(was, sent).flatMap(({ from, to, put }) => {
    let [start, end] = [from + moved, from + moved + put.length];
    moved += put.length - (to - from);
    if (put.trim() === "") return [];
    while (cutsWord(sent, start)) start -= 1;
    while (cutsWord(sent, end)) end += 1;
    return [[start, end] as [number, number]];
  });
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
  wholeWords(was, there, here);

  let text = "";
  /** Stretches of `mine` and where they stand in `text`. */
  const stretches: { from: number; length: number; at: number }[] = [];
  let read = 0;
  let mineRead = 0;
  const keep = (to: number) => {
    stretches.push({ from: mineRead, length: to - read, at: text.length });
    text += was.slice(read, to);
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
    const theirPuts: string[] = [];
    const myPuts: string[] = [];
    let myRemoved = 0;
    const meets = (edit: Edit | undefined, others: readonly string[]): edit is Edit =>
      edit !== undefined &&
      (edit.from < to ||
        (edit.from === to &&
          ((to === from && edit.to >= to) || (edit.put !== "" && others.some(Boolean)))));
    for (;;) {
      const their = there[t];
      const my = here[m];
      if (meets(their, myPuts)) {
        theirPuts.push(their.put);
        to = Math.max(to, their.to);
        t += 1;
      } else if (meets(my, theirPuts)) {
        myPuts.push(my.put);
        myRemoved += my.to - my.from;
        to = Math.max(to, my.to);
        m += 1;
      } else break;
    }
    const mine = myPuts.join("");
    const [put, mineAt] = bothAt(was, from, theirPuts.join(""), mine);
    const myLength = to - from - myRemoved + mine.length;
    stretches.push({ from: mineRead, length: mine.length, at: text.length + mineAt });
    text += put;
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
