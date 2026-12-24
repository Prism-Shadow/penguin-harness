/**
 * The line a reader is at, by which a transcript keeps its place when the groups around it open or
 * fold: the find bar opens every group and folds them back, and a conversation can come back with
 * its groups another way than it was left.
 *
 * - A line inside a group that has folded is gone. The head of that group stands for it, where the
 *   reader last saw it: at the top edge if it was above, since an open group's head sticks there.
 * - A head that sticks says nothing about where the text is, so it is never the line itself.
 */

const FOLD = '[data-slot="trace-collapsible"]';
const HEAD = '[data-slot="trace-collapsible-trigger"]';

/** The head of a group. A group inside it has its own. */
const headOf = (fold: Element): Element | null => fold.querySelector(HEAD);

const isFolded = (head: Element): boolean => head.getAttribute("aria-expanded") === "false";

const topIn = (scroller: Element, el: Element): number =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

export interface ReadingLine {
  line: Element;
  /** Its top edge, from that of the transcript. */
  top: number;
  /** The groups it is in, the outermost first, each with the place its head has on screen. */
  groups: ReadonlyArray<{ head: Element; top: number }>;
  /** The first word on screen, for a text that wraps anew: a paragraph's own top says little then. */
  word?: { text: Text; at: number; top: number };
}

/** The row of words that the letter `at` of a text is in, from the transcript's top edge. Null when it is gone. */
function rowOf(scroller: Element, text: Text, at: number): { top: number; height: number } | null {
  if (!text.isConnected || at >= text.length) return null;
  const range = document.createRange();
  range.setStart(text, at);
  range.setEnd(text, at + 1);
  const rect = range.getClientRects()[0];
  if (rect === undefined) return null;
  return { top: rect.top - scroller.getBoundingClientRect().top, height: rect.height };
}

/** The first line on screen, or the one `at` is in when that is on screen: a hit the reader went to. */
export function readingLine(scroller: Element, at?: Element | null): ReadingLine | null {
  const screen = scroller.getBoundingClientRect();
  const isOn = (el: Element) => {
    const { top, bottom, height } = el.getBoundingClientRect();
    return height > 0 && bottom > screen.top + 1 && top < screen.bottom;
  };
  const sticks = (el: Element) => {
    const fold = el.matches(HEAD) ? el.closest(FOLD) : null;
    return fold !== null && topIn(fold, el) > 1;
  };
  let line: Element | undefined = at && scroller.contains(at) && isOn(at) ? at : undefined;
  if (line === undefined) {
    const next = (among: Iterable<Element>) =>
      [...among].find((el) => el instanceof HTMLElement && isOn(el) && !sticks(el));
    line = next(scroller.querySelectorAll("[data-stream-block]"));
    for (let inner = line; inner !== undefined; inner = next(inner.children)) line = inner;
  }
  if (line === undefined) return null;
  const groups: { head: Element; top: number }[] = [];
  for (
    let fold = line.closest(FOLD);
    fold !== null && scroller.contains(fold);
    fold = fold.parentElement?.closest(FOLD) ?? null
  ) {
    const head = headOf(fold);
    if (head !== null) groups.unshift({ head, top: Math.max(0, topIn(scroller, head)) });
  }
  return { line, top: topIn(scroller, line), groups };
}

/** How often the next row is looked for below one that the top edge cuts, or below a picture. */
const PLACES_TRIED = 12;
const PICTURE_STEP_PX = 40;

/** The first line on screen with the word that begins its first whole row, to be found again at another width. */
export function readingWord(scroller: Element): ReadingLine | null {
  const at = readingLine(scroller);
  if (at === null) return null;
  const words = at.line.closest('[data-slot="markdown"]') ?? at.line;
  const end = scroller.getBoundingClientRect().bottom;
  const { left, top } = words.getBoundingClientRect();
  let y = Math.max(scroller.getBoundingClientRect().top, top) + 2;
  let word: ReadingLine["word"];
  for (let i = 0; i < PLACES_TRIED && (word === undefined || word.top < 0) && y < end; i += 1) {
    const caret = document.caretPositionFromPoint?.(left + 2, y);
    if (!caret) break;
    const text = caret.offsetNode;
    if (!(text instanceof Text) || !words.contains(text)) {
      y += PICTURE_STEP_PX;
      continue;
    }
    const letter = Math.max(0, Math.min(caret.offset, text.length - 1));
    const row = rowOf(scroller, text, letter);
    if (row === null) break;
    word = { text, at: letter, top: row.top };
    y += Math.max(4, row.height / 2);
  }
  return word === undefined ? at : { ...at, word };
}

/**
 * How far the line, or the head that stands for it now, is from where the reader had it. Null when
 * neither is there any more.
 */
export function driftOf(
  scroller: Element,
  { line, top, groups, word }: ReadingLine,
): number | null {
  const folded = groups.find(({ head }) => head.isConnected && isFolded(head));
  if (folded !== undefined) return topIn(scroller, folded.head) - folded.top;
  const row = word === undefined ? null : rowOf(scroller, word.text, word.at);
  if (row !== null) return row.top - word!.top;
  return line.isConnected ? topIn(scroller, line) - top : null;
}

/** A line that is found again in a row drawn anew. */
export interface SavedLine {
  /** The way down to it from its row: at every step, which child. */
  path: readonly number[];
  top: number;
  groups: readonly number[];
}

export function saveLine(row: Element, { line, top, groups }: ReadingLine): SavedLine {
  const path: number[] = [];
  for (let el = line; el !== row && el.parentElement !== null; el = el.parentElement)
    path.unshift([...el.parentElement.children].indexOf(el));
  return { path, top, groups: groups.map((group) => group.top) };
}

/** The saved line in its row as it is now, or the head of the outermost folded group it is in. */
export function lineAgain(row: Element, { path, top, groups }: SavedLine): ReadingLine | null {
  let line = row;
  let depth = 0;
  for (const step of path) {
    if (line.matches(FOLD)) {
      const head = headOf(line);
      if (head !== null && isFolded(head) && line.children[step] !== head)
        return { line: head, top: groups[depth] ?? top, groups: [] };
      depth += 1;
    }
    const next = line.children[step];
    if (next === undefined) return null;
    line = next;
  }
  return { line, top, groups: [] };
}
