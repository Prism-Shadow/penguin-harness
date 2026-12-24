/**
 * The line a reader is at, by which a transcript keeps its place when the groups around it open or
 * fold: the find bar opens every group and folds them back, and a conversation can come back with
 * its groups another way than it was left.
 *
 * - A line inside a group that has folded is gone. The head of that group stands for it, where the
 *   reader last saw it: at the top edge if it was above, since an open group's head sticks there.
 * - A head that sticks says nothing about where the text is, so it is never the line itself.
 */

/** Elements that a long reply has left out for now, their number in the spacer (reply-parts.tsx). */
const LEFT_OUT = "data-reply-spacer";
const elementsIn = (el: Element): number =>
  el.hasAttribute(LEFT_OUT) ? Number(el.getAttribute(LEFT_OUT)) : 1;

/** Which child of its parent `el` is, those that are left out counted. */
function placeAmong(el: Element): number {
  let place = 0;
  for (let one = el.previousElementSibling; one !== null; one = one.previousElementSibling)
    place += elementsIn(one);
  return place;
}

/** The child at that place, or none when it is left out. */
function childAt(parent: Element, place: number): Element | undefined {
  let at = 0;
  for (const child of parent.children) {
    if (at === place && !child.hasAttribute(LEFT_OUT)) return child;
    at += elementsIn(child);
    if (at > place) return undefined;
  }
  return undefined;
}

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

/**
 * How far the line, or the head that stands for it now, is from where the reader had it. Null when
 * neither is there any more.
 */
export function driftOf(scroller: Element, { line, top, groups }: ReadingLine): number | null {
  const folded = groups.find(({ head }) => head.isConnected && isFolded(head));
  if (folded !== undefined) return topIn(scroller, folded.head) - folded.top;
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
    path.unshift(placeAmong(el));
  return { path, top, groups: groups.map((group) => group.top) };
}

/** The saved line in its row as it is now, or the head of the outermost folded group it is in. */
export function lineAgain(row: Element, { path, top, groups }: SavedLine): ReadingLine | null {
  let line = row;
  let depth = 0;
  for (const step of path) {
    if (line.matches(FOLD)) {
      const head = headOf(line);
      if (head !== null && isFolded(head) && childAt(line, step) !== head)
        return { line: head, top: groups[depth] ?? top, groups: [] };
      depth += 1;
    }
    const next = childAt(line, step);
    if (next === undefined) return null;
    line = next;
  }
  return { line, top, groups: [] };
}
