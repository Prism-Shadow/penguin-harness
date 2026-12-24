/**
 * A grid of cards that has more columns, or fewer, once the page takes its width for the fold.
 *
 * Cards then change their row. Carried from where they stood they would fly over each other. So it
 * is the grid's cells that are carried, each as its column goes and none over another, and where
 * another card stands in a cell now, the one there turns into it: a copy of the card that stood
 * there fades away on top of it. It lies in that card, so it moves and grows with it and costs a
 * frame nothing of its own. A card in a cell of its own that is new fades in, the copy of one whose
 * cell is gone fades out. So does the line under the grid, which goes up or down by a row.
 *
 * In a grid of a few cards one reads each: there a cell never says two names at once. The old card
 * goes first, and what the new one says comes after it, on the ground that stays.
 */
/** Where a part stood: its box and, for a part that holds text, where the text begins. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  text: number | null;
  /** A scroller that reached back for a fold now turned back: it is not where it stands. */
  reached: boolean;
}

/** How much one sees of a card that is turning into another, and of its copy in its former cell. */
export interface Seen {
  card: number;
  copy: number;
}

/** Fades something from `from` to `to`, while what is left of the way goes from `begin` to `end`. */
export interface Fade {
  el: HTMLElement;
  from: number;
  to: number;
  begin: number;
  end: number;
}

const GRIDS = '[data-slot="destination-grid"]';
const COPY = "data-fold-copy";
/** The card a copy is of, the one it lies on, and whether the first fades in elsewhere. */
const copies = new WeakMap<
  Element,
  { of: HTMLElement; on: HTMLElement | undefined; comes: boolean; apart: boolean }
>();
/** A grid that changes more cards than this on screen does so at once: each copy is laid out. */
const MOST = 40;
/** A grid of no more cards than this has one name at a time in each of its cells. */
const FEW = 12;
/** What is left of the way when the first things have gone, and when the last ones begin to come. */
const EARLY = 0.8;
const LATE = 0.25;
/** And, where one goes before the other comes, when that changes. */
const THEN = 0.7;

const WHOLE: Seen = { card: 1, copy: 0 };

/** The grids as they are when a fold begins. */
export interface Grids {
  /** How many columns each has. A card out of the window is in none of the places. */
  columns: ReadonlyMap<HTMLElement, number>;
  /** What one sees of the cards that are turning into others. */
  seen: ReadonlyMap<HTMLElement, Seen>;
}

/** What the card of an item says: its name, its icon, its mark. */
const wordsOf = (item: HTMLElement) =>
  [...item.firstElementChild!.children].filter((el) => !el.hasAttribute(COPY)) as HTMLElement[];

const columnsOf = (grid: HTMLElement) =>
  getComputedStyle(grid).gridTemplateColumns.split(" ").length;

export function readGrids(shell: HTMLElement): Grids {
  const seen = new Map<HTMLElement, Seen>();
  const of = (el: HTMLElement) => {
    if (!seen.has(el)) seen.set(el, { ...WHOLE });
    return seen.get(el)!;
  };
  for (const copy of shell.querySelectorAll<HTMLElement>(`[${COPY}]`)) {
    const { of: card, on, comes, apart } = copies.get(copy)!;
    const left = Number(getComputedStyle(copy).opacity);
    of(card).copy = left;
    if (on !== undefined)
      of(on).card = apart ? Number(getComputedStyle(wordsOf(on)[0]!).opacity) : 1 - left;
    if (comes) of(card).card = Number(getComputedStyle(card).opacity);
  }
  const columns = new Map<HTMLElement, number>();
  for (const grid of shell.querySelectorAll<HTMLElement>(GRIDS)) columns.set(grid, columnsOf(grid));
  return { columns, seen };
}

const near = (a: number, b: number) => Math.abs(a - b) < 2;

/** The cells of a grid: where its columns and its rows start, further ones by the same step. */
function cellsOf(items: (Place | undefined)[], columns: number) {
  const known = items.filter((at) => at !== undefined);
  const rows = new Map<number, number>();
  items.forEach((at, i) => at && rows.set(Math.floor(i / columns), at.y));
  const [first] = known;
  const start = items.indexOf(first) % columns;
  const beside = items.find((at, i) => at && i % columns !== start && near(at.y, first!.y));
  const step = beside
    ? (beside.x - first!.x) / ((items.indexOf(beside) % columns) - start)
    : first!.width;
  const [top, next] = [...rows.keys()].sort((a, b) => a - b);
  const down =
    next === undefined ? first!.height : (rows.get(next)! - rows.get(top!)!) / (next - top!);
  const at = (column: number, row: number) => ({
    x: first!.x + (column - start) * step,
    y: rows.get(row) ?? rows.get(top!)! + (row - top!) * down,
  });
  // An item that spans cells, or one out of its order, is none of this.
  const even = items.every((item, i) => {
    if (item === undefined) return true;
    const cell = at(i % columns, Math.floor(i / columns));
    return near(cell.x, item.x) && near(cell.y, item.y);
  });
  return { columns, at, even };
}

/**
 * Sees to the grids in `root` that have another number of columns now than in `before`. The places in
 * `before` of what changed its cell become those of the cell it is in, and the copies are added
 * there, so what carries a page (fold-carry.ts) carries both with their cells.
 *
 * What moves nothing is left to `lay`, for when all has been read: the copies that lie in a card, and
 * the width such a grid keeps all the way, also in a box whose own goes with the fold (`letGo` ends
 * that). Put there at once, they would have the page laid out once more in the frame of the press.
 */
export function regrid(
  root: HTMLElement,
  before: Map<HTMLElement, Place>,
  placeOf: (el: HTMLElement) => Place,
  { columns, seen }: Grids,
): { grids: HTMLElement[]; copies: HTMLElement[]; fades: Fade[]; lay: () => void } {
  const grids: HTMLElement[] = [];
  /** The copies, each with what it goes into. That is once all are made, so none is copied itself. */
  const made = new Map<HTMLElement, Element>();
  const layers = new Map<HTMLElement, Element>();
  const widths = new Map<HTMLElement, string>();
  const fades: Fade[] = [];
  for (const grid of root.querySelectorAll<HTMLElement>(GRIDS)) {
    if (!before.has(grid)) continue;
    const items = [...grid.children].filter((el) => el instanceof HTMLElement);
    const was = items.map((el) => before.get(el));
    if (was.filter(Boolean).length < 2) continue;
    const now = items.map(placeOf);
    const [old, cells] = [cellsOf(was, columns.get(grid)!), cellsOf(now, columnsOf(grid))];
    if (old.columns === cells.columns || !old.even || !cells.even) continue;
    const origin = placeOf(grid);
    const copyOf = (el: Element, style: Partial<CSSStyleDeclaration>) => {
      const left = el.cloneNode(true) as HTMLElement;
      for (const named of [left, ...left.querySelectorAll("[id]")]) named.removeAttribute("id");
      left.inert = true;
      left.setAttribute(COPY, "");
      // Once it has faded, until everything is let go of.
      Object.assign(left.style, { position: "absolute", opacity: "0", ...style });
      return left;
    };
    /** The copy of what stood at `from`, laid out at `to`, where its cell is now. */
    const copy = (el: HTMLElement, from: Place, to: { x: number; y: number }, width?: number) => {
      const left = copyOf(el, {
        left: `${to.x - origin.x}px`,
        top: `${to.y - origin.y}px`,
        width: `${width ?? from.width}px`,
        height: `${from.height}px`,
      });
      // It has the width of the cells now, so its card grows or shrinks as the others do.
      const card = before.get(el.firstElementChild as HTMLElement);
      if (card !== undefined) before.set(left.firstElementChild as HTMLElement, card);
      before.set(left, { ...from, text: null });
      made.set(left, grid);
      grid.style.position = "relative";
      return left;
    };
    /** The copy of the card in `el`, as a layer of the one in `on`. */
    const layer = (el: HTMLElement, on: HTMLElement) => {
      const style = { inset: "0", width: "auto", aspectRatio: "auto" };
      const left = copyOf(el.firstElementChild!, style);
      layers.set(left, on.firstElementChild!);
      return left;
    };
    /** What is in `el` stood `x` and `y` further. */
    const shift = (el: HTMLElement, x: number, y: number) => {
      const at = before.get(el);
      if (at === undefined) return;
      before.set(el, {
        ...at,
        x: at.x + x,
        y: at.y + y,
        text: at.text === null ? null : at.text + x,
      });
      for (const part of el.children) shift(part as HTMLElement, x, y);
    };
    const changed = items.flatMap((el, i) => {
      const [from, to] = [old, cells].map(({ columns }) => [i % columns, Math.floor(i / columns)]);
      const same = from![0] === to![0] && from![1] === to![1];
      return same || (was[i] === undefined && now[i]!.y > innerHeight)
        ? []
        : [{ el, from: from!, to: to!, was: was[i] }];
    });
    if (changed.length > MOST) continue;
    const apart = items.length <= FEW;
    grids.push(grid);
    widths.set(grid, `${origin.width}px`);
    for (const { el, from, to, was: stood } of changed) {
      const shown = seen.get(el) ?? WHOLE;
      const cell = old.at(to[0]!, to[1]!);
      // Whether another one stood where this one does now, and which one stands where it did.
      const comes = to[0]! >= old.columns || was[to[1]! * old.columns + to[0]!] === undefined;
      const on = from[0]! < cells.columns ? items[from[1]! * cells.columns + from[0]!] : undefined;
      if (stood !== undefined) {
        const left =
          on === undefined
            ? copy(el, stood, cells.at(from[0]!, from[1]!), now[0]!.width)
            : layer(el, on);
        copies.set(left, { of: el, on, comes, apart });
        fades.push({ el: left, from: shown.card, to: 0, begin: 1, end: apart ? THEN : LATE });
        shift(el, cell.x - stood.x, cell.y - stood.y);
      } else {
        // It was out of the window. Under a copy it has the size of what stood there.
        const { width, height } = comes ? now[items.indexOf(el)]! : was.find(Boolean)!;
        const at = { ...cell, width, height, text: null, reached: false };
        before.set(el, at);
        if (!comes) before.set(el.firstElementChild as HTMLElement, at);
      }
      const begin = apart ? THEN : EARLY;
      for (const part of comes ? [el] : apart ? wordsOf(el) : [])
        fades.push({ el: part, from: shown.copy, to: 1, begin, end: LATE });
    }
    // The line under the grid is gone before a card comes in its place, and comes after one has gone.
    const under = grid.nextElementSibling as HTMLElement | null;
    const stood = under === null ? undefined : before.get(under);
    if (under !== null && stood !== undefined && stood.text !== null) {
      const at = placeOf(under);
      if (at.text !== null && Math.abs(at.y - stood.y) > stood.height) {
        const shown = seen.get(under) ?? WHOLE;
        const left = copy(under, stood, { x: at.text - stood.text + stood.x, y: stood.y });
        copies.set(left, { of: under, on: undefined, comes: true, apart });
        fades.push({ el: left, from: shown.card, to: 0, begin: 1, end: EARLY });
        fades.push({ el: under, from: shown.copy, to: 1, begin: LATE, end: 0 });
        shift(under, 0, at.y - stood.y);
      }
    }
  }
  for (const [left, into] of made) into.append(left);
  const lay = () => {
    for (const [left, into] of layers) into.append(left);
    for (const [grid, width] of widths)
      Object.assign(grid.style, { minWidth: width, maxWidth: width, position: "relative" });
  };
  return { grids, copies: [...made.keys(), ...layers.keys()], fades, lay };
}

export function letGo(grids: readonly HTMLElement[], copies: readonly HTMLElement[]): void {
  for (const el of copies) el.remove();
  for (const grid of grids)
    for (const name of ["min-width", "max-width", "position"]) grid.style.removeProperty(name);
}
