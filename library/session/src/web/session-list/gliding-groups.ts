/**
 * The folders glide with the rows. A row that comes into a list or leaves it moves the rows after
 * it, which the kit's MotionList glides to their places. What stands under that list, its folders
 * and headings, is no part of it: it took its new place at once, and for the length of a glide the
 * names of one folder lay over the names of the next. Here it takes the same way, in the same time.
 *
 * A folder moves in two parts, its row and its rows, and its own box stays: hold-place.ts measures
 * by that. The rows of a list that changed too glide by themselves, all the way on screen.
 *
 * What stays out of view from its old place to its new one takes the new one at once.
 */
const PARTS =
  '[data-session-list-head], [data-session-group-head], [data-session-group] > [data-slot="collapsible-content"]';

/** How far beyond the view a part still glides (px): the reader may scroll there on its way. */
const NEAR = 300;

// The glide each part is running, so a change mid-glide starts the next from where it is.
const glides = new WeakMap<Element, Animation>();

/** Where the parts showed before the commit under way, once a list says that its rows change. */
let before: { list: Element; tops: Map<HTMLElement, number>; changed: Set<Element> } | null = null;

/** Before the commit: the rows in `rows` are about to come or go. */
export function groupsWillMove(rows: HTMLElement): void {
  const list = rows.closest('[data-slot="sidebar-content"]');
  if (!list) return;
  if (before === null) {
    const parts = Array.from(list.querySelectorAll<HTMLElement>(PARTS));
    before = {
      list,
      tops: new Map(parts.map((part) => [part, part.getBoundingClientRect().top])),
      changed: new Set(),
    };
  }
  const own = rows.closest(PARTS);
  if (own) before.changed.add(own);
}

/** Whether the commit under way changes the rows of a list on screen. */
export const groupsMove = (): boolean => before !== null;

/**
 * After the commit: the first list to come here moves the parts for all of them. Without a timing
 * they are where they belong at once.
 */
export function glideGroups(timing: KeyframeAnimationOptions | null): void {
  if (before === null) return;
  const { list, tops, changed } = before;
  before = null;
  for (const part of tops.keys()) glides.get(part)?.cancel();
  if (timing === null) return;
  const view = list.getBoundingClientRect();
  const moves: [HTMLElement, number][] = [];
  for (const [part, from] of tops) {
    if (changed.has(part) || !part.isConnected || typeof part.animate !== "function") continue;
    const { top, height } = part.getBoundingClientRect();
    const dy = from - top;
    // By the whole way, not by its ends: a part may come in from above and go out below.
    if (Math.max(from, top) + height < view.top - NEAR || Math.min(from, top) > view.bottom + NEAR)
      continue;
    if (Math.abs(dy) >= 1) moves.push([part, dy]);
  }
  for (const [part, dy] of moves)
    glides.set(part, part.animate({ transform: [`translateY(${dy}px)`, "none"] }, timing));
}
