/**
 * What of the palette's list is on screen while one view takes the place of another. Results change
 * under a key pressed many times a second, so a view is written a few rows a frame, from the top:
 *
 * - the frame that works out the view writes none of it, and the last view's rows stand until
 *   their turn;
 * - an entry keeps the element that stands at its place, so its words change and little else;
 * - rows past the new end stand until the last frame: to take a screenful away has a cost too;
 * - what is scrolled to is drawn whole at once.
 */
import { heightOf, windowOf, type PaletteEntry, type PaletteView } from "./palette-view";

/** What one frame writes, in halves of a row whose mark stays. */
export const PER_FRAME = 6;
const COST = {
  /** Other words and another place in a row that stands, or a heading. */
  words: 2,
  /** A plain mark besides, one that the rows of a group share. */
  mark: 3,
  /** A drawing of the row's own, in colour: some fifty shapes for an app or a setting. */
  drawing: 5,
};

/** Above the list's edge, out of sight: where an element waits for its turn. */
export const ASIDE = -10;

/** An entry as it stands on screen. */
export interface Placed {
  entry: PaletteEntry;
  top: number;
  /** The view it was written from. */
  view: PaletteView;
  /** Where a row stands among its view's rows, from 1, and how many those are. */
  place: number;
  of: number;
}

export interface Drawn {
  view: PaletteView;
  /** Where its search looked. */
  place: string;
  from: number;
  to: number;
  /** The entry the first element was made for: a jump writes over the elements that stand. */
  base: number;
  /** Entries before this one are the view's; the rest are still the last view's. -1: not begun. */
  fresh: number;
  /** What the last view left on screen, until all of its places are written over or free. */
  before: ReadonlyMap<number, Placed> | null;
}

/** The list's first view: its first frame is left to the panel's foot, which comes in then. */
export function firstDrawn(view: PaletteView, place: string, room: number): Drawn {
  return { view, place, ...windowOf(view, 0, room), base: 0, fresh: -1, before: null };
}

/** What stands at each place: the view's entry, or the last view's while its turn has not come. */
export function placedAt({ view, from, to, fresh, before }: Drawn): Map<number, Placed> {
  const out = new Map<number, Placed>();
  const written = new Set<string>();
  let floor = 0;
  for (let i = from; i < Math.min(fresh, to); i++) {
    const entry = view.entries[i]!;
    if (entry.kind === "row") written.add(entry.item.id);
    const top = view.tops[i]!;
    const { rows } = view;
    out.set(i, { entry, top, view, place: rows.indexOf(i) + 1, of: rows.length });
    floor = top + heightOf(view, entry);
  }
  // A row the new ones already reach over is not left under them, and one that has its new place is
  // not seen at its old one too. Neither gives up its element.
  for (const [i, old] of before ?? []) {
    if (i < Math.max(from, fresh)) continue;
    const gone = old.top < floor || (old.entry.kind === "row" && written.has(old.entry.item.id));
    out.set(i, gone ? { ...old, top: ASIDE } : old);
  }
  return out;
}

/** The same entries `by` places on and `up` higher: what was on screen, for a list at its top. */
function shifted(placed: ReadonlyMap<number, Placed>, by: number, up: number) {
  if (by === 0 && up === 0) return placed;
  return new Map([...placed].map(([i, p]) => [i + by, { ...p, top: p.top - up }]));
}

/**
 * Another view takes over, none of it written yet. One of another tab or text starts at the top,
 * with what was on screen there until its turn; an answer that arrives later leaves the reader
 * where they are. Rows that looked elsewhere (`place`) are gone at once.
 */
export function followed(
  drawn: Drawn,
  view: PaletteView,
  place: string,
  scrolled: number,
  room: number,
): Drawn {
  const top = drawn.view.key === view.key ? scrolled : 0;
  const span = windowOf(view, top, room);
  const by = drawn.view.key === view.key ? 0 : span.from - drawn.from;
  const before = drawn.place === place ? shifted(placedAt(drawn), by, scrolled - top) : null;
  const fresh = drawn.fresh === -1 ? -1 : span.from;
  return { view, place, ...span, base: drawn.base + by, fresh, before };
}

/** What entry `i` costs to write over what stands at its place; one that says the same is free. */
function costOf(view: PaletteView, i: number, old: Placed | undefined): number {
  const entry = view.entries[i]!;
  if (entry.kind !== "row") return COST.words;
  const { icon, id } = entry.item;
  if (old?.entry.kind === "row") {
    const same = old.entry.item.id === id;
    if (same && old.view.text === view.text && old.top === view.tops[i]) return 0;
    if (same || old.entry.item.icon === icon) return COST.words;
  }
  const shares = (other: PaletteEntry | undefined) =>
    other?.kind === "row" && other.item.icon === icon;
  return shares(view.entries[i - 1]) || shares(view.entries[i + 1]) ? COST.mark : COST.drawing;
}

/** Whether there is more of the view to write, or rows of the last one to take away. */
export const isUnfinished = ({ fresh, to, before }: Drawn): boolean =>
  fresh < to || before !== null;

/** The view one more frame on. */
export function further(drawn: Drawn): Drawn {
  const { view, from, to, fresh, before } = drawn;
  if (fresh === -1) return { ...drawn, fresh: from };
  if (fresh >= to) return { ...drawn, before: null };
  let i = Math.max(fresh, from);
  for (let left = PER_FRAME; i < to; i++) {
    left -= costOf(view, i, before?.get(i));
    if (left < 0) break;
  }
  const past = [...(before?.keys() ?? [])].some((at) => at >= to);
  return { ...drawn, fresh: i, before: i >= to && !past ? null : before };
}

/** The entries between the edges with the list scrolled to `top`; after a jump, in the elements of those that left. */
export function scrolledTo(drawn: Drawn, top: number, room: number): Drawn {
  const { from, to } = windowOf(drawn.view, top, room);
  if (from === drawn.from && to === drawn.to) return drawn;
  const apart = from >= drawn.to || to <= drawn.from;
  const base = apart ? drawn.base + from - drawn.from : drawn.base;
  return { ...drawn, from, to, base, fresh: to, before: null };
}

/** The entries between the edges of a list that is now `room` high. */
export function resizedTo(drawn: Drawn, top: number, room: number): Drawn {
  const { from, to } = windowOf(drawn.view, top, room);
  return from === drawn.from && to === drawn.to ? drawn : { ...drawn, from, to };
}
