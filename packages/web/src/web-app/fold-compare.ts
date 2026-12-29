/**
 * What puts a page back where it stood: it starts at the page and stops at every box that is as
 * large as it was, so a part moves with the box it is in and only what moved differently is told.
 */
import type { Place } from "./fold-copy";
import { WHOLE_FORM } from "./fold-forms";
import {
  COLUMN,
  DOCK,
  OWN,
  PAGE,
  STILL,
  TRANSCRIPT,
  besideFind,
  findOf,
  outside,
  ownText,
  partsOf,
  placeOf,
  unseen,
  type Snapshot,
} from "./fold-snapshot";

/** A page's top row. It rests where the stylesheet says, and its rule goes a way of its own (fold-parts.ts). */
const ROW = "[data-top-row]";
const BESIDE = `${DOCK}[data-state="open"]`;
/** The dock under it, which ends where the one beside it starts. */
const BELOW = '.pk-dock[data-side="bottom"][data-state="open"]';
/** A dock in full screen: its box covers the page and is one of its frames. */
export const GROWN = '[data-fullscreen="full"] > [data-dock-content]';
/** Boxes that place themselves by measuring the page, some frames late; what holds one is not moved. */
export const PLACED = '[data-pane="right"]';
/** What stands in a row that says less as it gets narrower. The row takes its final words at once,
 * and an item that got longer or shorter by them opens or closes with the edge, as a box one sees. */
export const WORDS = '[data-slot="prompt-input-details"] > *';
/** What draws itself anew for every width it is given, however few elements it holds. A document has
 * its outline beside it or behind a button by its width: at one on the way it would change its mind. */
const DRAWN = 'iframe, canvas, .recharts-wrapper, [data-slot="document-reader"]';
/** Holds a chart at the width it was drawn for and draws it anew once: it is given its final width at
 * once, and the card around it can be laid out on every frame. */
export const SETTLES = "[data-settled-width]";
/** The most elements a box may hold to be laid out on every frame. */
const SMALL = 900;
/** The browser paints all of what it moves, off screen too: what is taller than this many windows (a
 * transcript, a turn with all its steps) stays, and what it holds on screen is moved. */
export const TALL = 1.5;

/** Whether a box can be laid out on every frame. */
function light(el: HTMLElement): boolean {
  let parts = el.getElementsByTagName("*").length;
  for (const chart of el.querySelectorAll(SETTLES)) parts -= chart.getElementsByTagName("*").length;
  return (
    parts <= SMALL &&
    [...el.querySelectorAll(DRAWN)].every((drawn) => drawn.closest(SETTLES) !== null)
  );
}

export interface Move {
  el: HTMLElement;
  x: number;
  y: number;
  /** How much taller it is now: what is under it still stands there. */
  more?: number;
  /** The corners of its ground, if that is what is taller. Otherwise its lines are. */
  round?: string;
}

/** How far from their final places the first and the last carried part of a box begin. */
interface Ends {
  first: { x: number; y: number };
  last: { x: number; y: number };
}

/** A box that spans the page and stays, in a page that starts elsewhere now. */
interface Frame {
  el: HTMLElement;
  /** How far left of where the page starts now it did start. */
  back: number;
}

interface Resize {
  el: HTMLElement;
  was: Place;
  now: Place;
}

/** How a transcript goes, for what joins it on the way. */
export interface Going {
  transcript: HTMLElement;
  /** Its parts on their way, in tree order, and how far from their final places they began. */
  parts: { el: HTMLElement; x: number; y: number; more?: number }[];
  /** Its column now, and how far from there its two sides began: not as far at both if it got wider
   * or narrower. */
  column: { left: number; right: number };
  start: number;
  end: number;
}

/** The way an element is moved by its own style. */
export function ownWay(el: HTMLElement): readonly [string, string] {
  const { translate } = getComputedStyle(el);
  const [x = "0px", y = "0px"] = translate === "none" ? [] : translate.split(" ");
  return [x, y];
}

const painted = (style: CSSStyleDeclaration) =>
  !/(, 0|\/ 0)\)$/.test(style.backgroundColor) ||
  style.boxShadow !== "none" ||
  [style.borderTopWidth, style.borderBottomWidth, style.borderLeftWidth].some((w) => w !== "0px");

/**
 * What puts everything in `roots` back where it stood in `before`: the parts to move, each on top
 * of its parent's move, the boxes to give their old width (those in `resized` have it already),
 * the ones that must not cut what they hold meanwhile, the frames a moved part would be cut by, and
 * the frames one sees by their line or their ground.
 * The cards of a grid in `grids` are in other cells, though it may be as large as it was.
 */
export function compare(
  before: Snapshot,
  roots: HTMLElement[],
  resized: ReadonlySet<HTMLElement>,
  grids: readonly HTMLElement[],
  tables: ReadonlySet<Element>,
) {
  const moves: Move[] = [];
  const resizes: Resize[] = [];
  const spills: HTMLElement[] = [];
  const cutters: Frame[] = [];
  const drawn: Frame[] = [];
  /** What came to a transcript since the press. */
  const joined: HTMLElement[] = [];
  const above = (el: Element, all: Set<Element>) => {
    for (let at: Element | null = el; at !== null && !all.has(at); at = at.parentElement)
      all.add(at);
  };
  const changed = new Set<Element>();
  for (const grid of grids) above(grid, changed);
  const holding = new Set<Element>();
  const hold = (el: Element) => above(el, holding);
  for (const el of before.keys()) if (el.matches(PLACED) && !roots.includes(el)) hold(el);
  // A box that is `fixed` would go by whatever is moved around it.
  const grown = [...before.keys()].find((el) => el.matches(GROWN));
  if (grown) hold(grown.parentElement!);
  for (const root of roots) for (const el of root.querySelectorAll(OWN)) hold(el);
  /** The find bars the page's rows lay out beside their titles. */
  const laid = new Set(
    [...before.titles.keys()].filter((title) => besideFind(before, title)).map(findOf),
  );
  // Where the page starts, as it was and as it is. A box that starts there is the page's frame (its
  // scroller, a row's ground): it stays, so its scrollbar does, and what is in it is carried. A
  // column that starts there (a list beside what it opens) has its far side move along: it is no frame.
  let [startWas, startNow] = [NaN, NaN];
  // A list that takes its other form as one goes as one, however long it is.
  const tall = (el: HTMLElement, { height }: Place) =>
    height > innerHeight * TALL &&
    !resized.has(el) &&
    !el.matches(WHOLE_FORM) &&
    !painted(getComputedStyle(el));
  // Lines that wrap to fewer bring in what was past the window's edge: it comes along with the part
  // over or under it. `parts` is told nearest first, `up` if they stand above that part.
  const bring = (
    parts: HTMLElement[],
    by: HTMLElement,
    x: number,
    y: number,
    up: boolean,
    live: boolean,
  ) => {
    if (parts.length === 0) return;
    const beside = placeOf(by);
    for (const el of parts) {
      const now = placeOf(el);
      // Not the next card of a grid: that one goes a way of its own.
      if (outside(now) || Math.abs(now.x - beside.x) > beside.width / 2) return;
      if (tall(el, now)) {
        const inside = [...partsOf(el)];
        bring(up ? inside.reverse() : inside, by, x, y, up, live);
        continue;
      }
      // Its far side comes with the edge, as that of the card over it does.
      const was = before.away.get(el);
      if (live && was !== undefined && !resized.has(el) && Math.abs(now.width - was.width) >= STILL)
        if (!el.matches(DRAWN) && painted(getComputedStyle(el)) && light(el))
          resizes.push({ el, was: { ...was, height: now.height }, now });
      if (Math.abs(x) >= STILL || Math.abs(y) >= STILL) moves.push({ el, x, y });
    }
  };
  // A text field takes the room its row leaves it: in a box that has its old width it goes with that
  // box, and a width of its own would hold back the buttons after it.
  const follows = (el: HTMLElement) =>
    el.matches("input") && [...resized].some((box) => box.contains(el));
  const visit = (el: HTMLElement, x: number, y: number, live: boolean): Ends | null => {
    const was = before.get(el);
    if (was === undefined || !el.isConnected) return null;
    const now = placeOf(el);
    if (unseen(now)) return null;
    const wider = Math.abs(now.width - was.width) >= STILL;
    let dx = was.x - now.x - x;
    let dy = was.y - now.y - y;
    let inside =
      wider || resized.has(el) || changed.has(el) || Math.abs(now.height - was.height) >= STILL;
    const farSide = now.x + now.width - was.x - was.width;
    const frame =
      was.text === null &&
      Math.abs(was.x - startWas) < 1 &&
      Math.abs(now.x - startNow) < 1 &&
      (Math.abs(farSide) < Math.abs(startNow - startWas) / 2 || el.matches(BELOW));
    const cuts = !laid.has(el) && (was.reached || (wider && frame));
    const moved = moves.length;
    let more = 0;
    let round: string | undefined;
    let stays = false;
    if (laid.has(el)) {
      [dx, dy, inside] = [-x, -y, false];
    } else if (cuts) {
      [dx, dy, inside] = [-x, -y, true];
      // It stays as the page's frame does. Where it ends sooner now its far side goes with the dock
      // beside it; where it ends later the conversation's own cut is over it.
      if (live && !resized.has(el) && farSide <= -STILL && el.matches(BELOW) && light(el))
        resizes.push({ el, was: { ...was, width: was.x + was.width - now.x }, now });
    } else if (holding.has(el) || (now.width === 0 && now.height === 0)) {
      [dx, dy, inside] = [0, 0, true];
    } else if (wider && !resized.has(el)) {
      const style = getComputedStyle(el);
      const clips = style.overflowX !== "visible";
      if (
        live &&
        !el.matches(DRAWN) &&
        !tables.has(el) &&
        !follows(el) &&
        // A dock beside a conversation is cut by a path and has no ground of its own.
        (clips ||
          painted(style) ||
          style.display === "table" ||
          el.matches(WORDS) ||
          el.matches(BESIDE)) &&
        light(el)
      ) {
        resizes.push({ el, was, now });
        inside = false;
      } else if (was.text !== null && now.text !== null) {
        dx = was.text - now.text - x;
        more = now.height - was.height;
        inside = false;
      } else if (!live && now.height - was.height >= STILL && painted(style)) {
        more = now.height - was.height;
        round = style.borderRadius;
      } else if (live && clips && painted(style)) {
        // A card with too much in it to be laid out on every frame (the list of all plugins) has its
        // final width: what stood at its far side is still on its way there.
        spills.push(el);
      } else if (live && clips && Math.abs(farSide) < 1) {
        // A scroller that ends where it did (a document beside its list) would cut off what stands
        // there: it stays as the page's own does.
        [dx, dy, stays] = [-x, -y, true];
      }
    }
    if (Math.abs(dx) < STILL && Math.abs(dy) < STILL && more < STILL) [dx, dy] = [0, 0];
    else if (was.text === null && tall(el, now)) [dx, dy, inside] = [0, 0, true];
    else moves.push({ el, x: dx, y: dy, more, round });
    x += dx;
    y += dy;
    let ends = null as Ends | null;
    if (inside) {
      let away: HTMLElement[] = [];
      let last = el;
      // A dock in full screen can hold as much as a page does: it is laid out once.
      const within = live && el !== grown && !el.matches(TRANSCRIPT) && !tables.has(el);
      for (const part of partsOf(el)) {
        const found = visit(part, x, y, within);
        if (found !== null) {
          bring(away.reverse(), part, found.first.x - x, found.first.y - y, true, within);
          away = [];
          last = part;
          ends = { first: ends?.first ?? found.first, last: found.last };
        } else if (before.away.has(part)) away.push(part);
        else if (!live || el.matches(TRANSCRIPT)) {
          if (el.closest(TRANSCRIPT) !== null) joined.push(part);
        }
      }
      if (ends !== null) bring(away, last, ends.last.x - x, ends.last.y - y, false, within);
    }
    if ((cuts || stays) && !el.matches(ROW)) {
      const back = stays ? now.x - was.x : startNow - startWas;
      const style = getComputedStyle(el);
      const seen = Math.abs(back) >= STILL && painted(style);
      if (seen) drawn.push({ el, back });
      if (back > 0 && (seen || (moves.length > moved && style.overflowX !== "visible")))
        cutters.push({ el, back });
    }
    return ends ?? { first: { x, y }, last: { x, y } };
  };
  for (const root of roots) {
    if (root.matches(PAGE))
      [startWas, startNow] = [before.get(root)!.x, root.getBoundingClientRect().x];
    visit(root, 0, 0, true);
  }
  return { moves, resizes, spills, cutters, drawn, joined };
}

/** How the transcripts in `roots` go, by the parts of them that are carried. */
export function goingOf(before: Snapshot, roots: HTMLElement[], moves: readonly Move[]): Going[] {
  const own = new Map(moves.map((move) => [move.el, move]));
  return roots
    .flatMap((root) => [...root.querySelectorAll<HTMLElement>(TRANSCRIPT)])
    .flatMap((transcript) => {
      const parts = moves
        .filter(({ el }) => transcript.contains(el))
        .map(({ el, more }) => {
          let [x, y] = [0, 0];
          for (let at = el; at !== transcript; at = at.parentElement!) {
            x += own.get(at)?.x ?? 0;
            y += own.get(at)?.y ?? 0;
          }
          return { el, x, y, more };
        });
      // The turns are as wide as the column. One that is there says where it was and is.
      const turn = [...transcript.children].findLast(
        (el): el is HTMLElement => el instanceof HTMLElement && before.has(el),
      );
      if (turn === undefined || parts.length === 0) return [];
      const [was, now] = [before.get(turn)!, turn.getBoundingClientRect()];
      const lead = parts.findLast(({ el }) => el.getBoundingClientRect().x - now.x < 1);
      const start = lead?.x ?? was.x - now.x;
      return [{ transcript, parts, column: now, start, end: start + was.width - now.width }];
    });
}
