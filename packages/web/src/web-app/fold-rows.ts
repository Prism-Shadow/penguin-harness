/**
 * Cards in a grid of figures or charts that stand in another row once the page takes its width.
 *
 * Carried there they would fly over the cards that stay. So a copy fades out where the card stood,
 * and after that the card fades in where it stands now. Both keep beside the card before them, whose
 * width is on its way, and are cut where the grid ends and where what follows it starts.
 */
import { COPY, copyOf, EARLY, LATE, WHOLE, type Fade, type Place, type Seen } from "./fold-copy";

const GRIDS = '[class~="grid"], [class*="grid-cols-"]';

/** The grids fold-grid.ts sees to: their cells are all alike. */
const CELLS = '[data-slot="destination-grid"]';
const STILL = 0.5;
/** What stands in one row starts at one height. */
const ROW = 6;

/** What is not shown of a card, in px, as the fold begins and at its end. Below zero is all shown. */
export interface Cut {
  el: HTMLElement;
  side: [number, number];
  foot: [number, number] | null;
  round: string;
}

/** The row each of them stands in. */
function rowsOf(places: Place[]): number[] {
  const tops: number[] = [];
  return places.map(({ y }) => {
    const row = tops.findIndex((top) => Math.abs(top - y) < ROW);
    return row < 0 ? tops.push(y) - 1 : row;
  });
}

/** The same for the foot of what stands at `at`: `lacks` is how far short the grid is of its `end`. */
const footOf = (at: Place, grid: Place, ...lacks: [number, number]): [number, number] => {
  const under = grid.y + grid.height - at.y - at.height;
  return [lacks[0] - under, lacks[1] - under];
};

/** What stands in the grid's cells: a group that draws no box (`display: contents`) is no cell, what
 * it holds is. */
const itemsOf = (grid: Element): HTMLElement[] =>
  [...grid.children].flatMap((el) =>
    !(el instanceof HTMLElement) || el.hasAttribute(COPY)
      ? []
      : getComputedStyle(el).display === "contents"
        ? itemsOf(el)
        : [el],
  );

/** A card, or a picture with its name under it, also inside a place to drop a file on. */
const isCard = (el: HTMLElement) =>
  [
    el,
    ...el.children,
    ...(el.matches('[data-slot="file-upload"]') ? el.querySelectorAll(":scope > * > *") : []),
  ].some((box) => {
    const { borderTopWidth, boxShadow } = getComputedStyle(box);
    return borderTopWidth !== "0px" || boxShadow !== "none";
  });

/**
 * Sees to the grids in `root` whose cards changed their row since `before`. The places there become
 * the ones the cards come in at, so what carries a page (fold-carry.ts) only takes them along.
 */
export function rerow(
  root: HTMLElement,
  before: Map<HTMLElement, Place> & { away: ReadonlyMap<HTMLElement, Place> },
  placeOf: (el: HTMLElement) => Place,
  seen: ReadonlyMap<HTMLElement, Seen>,
): { grids: HTMLElement[]; copies: HTMLElement[]; fades: Fade[]; cuts: Cut[] } {
  const grids: HTMLElement[] = [];
  const copies = new Map<HTMLElement, HTMLElement>();
  const fades: Fade[] = [];
  const cuts: Cut[] = [];
  const stood = (el: Element) =>
    before.get(el as HTMLElement) ?? before.away.get(el as HTMLElement);
  for (const grid of root.querySelectorAll<HTMLElement>(GRIDS)) {
    const gridWas = before.get(grid);
    if (gridWas === undefined || grid.children.length < 2 || grid.matches(CELLS)) continue;
    const items = itemsOf(grid);
    const was = items.map(stood);
    if (!was.every((at) => at !== undefined)) continue;
    const old = rowsOf(was);
    if (getComputedStyle(grid).display !== "grid" || !items.every(isCard)) continue;
    const now = items.map(placeOf);
    const rows = rowsOf(now);
    if (rows.every((row, i) => row === old[i])) continue;
    const gridNow = placeOf(grid);
    grids.push(grid);
    // What follows the grid, there or further up, goes up or down past the rows that come or go.
    let follows: Element | null = null;
    for (let at: Element = grid; follows === null && at !== root; at = at.parentElement!)
      for (
        let next = at.nextElementSibling;
        follows === null && next;
        next = next.nextElementSibling
      )
        if (stood(next) !== undefined && placeOf(next as HTMLElement).height > 0) follows = next;
    const sinks = follows === null ? 0 : placeOf(follows as HTMLElement).y - stood(follows)!.y;
    /** How far off the card before the `i`th one ends, in the row that one has in `all`. The first of
     * a row starts where the grid does. */
    const off = (i: number, all: number[]) => {
      const k = items.findLastIndex(
        (_, at) => at < i && all[at] === all[i] && old[at] === rows[at],
      );
      if (k < 0) return gridNow.x - gridWas.x;
      return now[k]!.x + now[k]!.width - was[k]!.x - was[k]!.width;
    };
    /** How far a card that starts at `x` reaches past the end of the grid. */
    const past = (x: number, { width }: Place, grid: Place) => x + width - grid.x - grid.width;
    items.forEach((el, i) => {
      if (old[i] === rows[i]) return;
      const shown = seen.get(el) ?? WHOLE;
      const round = getComputedStyle(el).borderRadius;
      const [from, to] = [was[i]!, now[i]!];
      const left = before.get(el);
      if (left !== undefined) {
        const end = from.x + off(i, old);
        const copy = copyOf(
          el,
          { of: el, comes: true },
          {
            left: `${end - gridNow.x}px`,
            top: `${from.y - gridWas.y}px`,
            width: `${from.width}px`,
            height: `${from.height}px`,
            margin: "0",
          },
        );
        before.set(copy, { ...from, text: null });
        copies.set(copy, grid);
        fades.push({ el: copy, from: shown.own, to: 0, begin: 1, end: EARLY });
        cuts.push({
          el: copy,
          side: [past(from.x, from, gridWas), past(end, from, gridNow)],
          foot: sinks < 0 ? footOf(from, gridWas, 0, -sinks) : null,
          round,
        });
      }
      const x = to.x - off(i, rows);
      const start = { ...to, x, y: to.y + gridWas.y - gridNow.y, text: null, reached: false };
      const drop = (part: Element) => {
        for (const child of part.children) {
          before.delete(child as HTMLElement);
          drop(child);
        }
      };
      drop(el);
      before.set(el, start);
      fades.push({ el, from: shown.copy, to: 1, begin: EARLY, end: LATE });
      cuts.push({
        el,
        side: [past(x, to, gridWas), past(to.x, to, gridNow)],
        foot: sinks > 0 ? footOf(to, gridNow, sinks, 0) : null,
        round,
      });
    });
    // In a card whose width goes with the edge it would change its rows on the way.
    const width = `${gridNow.width}px`;
    const { gridTemplateColumns } = getComputedStyle(grid);
    Object.assign(grid.style, { position: "relative", minWidth: width, maxWidth: width });
    grid.style.gridTemplateColumns = gridTemplateColumns;
  }
  for (const [copy, grid] of copies) grid.append(copy);
  return { grids, copies: [...copies.keys()], fades, cuts };
}
