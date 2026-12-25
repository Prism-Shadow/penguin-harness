/**
 * Carries what a page shows from where it stood to where it stands, while the sidebar folds.
 *
 * The page takes its final width in the fold's first frame, so a long transcript is laid out once.
 * Whatever that puts somewhere else would jump there: a column, the buttons at a row's end, the
 * second card of a row. `snapshot` reads where every part on screen stands, `carry` compares after
 * the commit and gives each part that stands elsewhere the way back as a `translate`, on the fold's
 * own timing. It starts at the page and stops at every box that is as large as it was, so a part
 * moves with the box it is in and only what moved differently is animated.
 *
 * A box one sees (a border, a fill) whose width changed keeps its old width too, and grows or
 * shrinks to the new one: a message box beside a dock, the cards of a row. So does its height,
 * where its lines wrap to more or fewer. What it holds is laid out with it, so only small boxes do
 * that, and none in a transcript.
 */
import { fitPageHeaders, fitPromptInputDetails } from "@prismshadow/penguin-kit";
import { panelMinWidth } from "@prismshadow/penguin-library-session/web/dock/use-panel-width";
import { run, type Edge, type Path } from "./fold-edge";
import { readSeen, type Fade, type Place, type Seen } from "./fold-copy";
import { WHOLE_FORM, readForms, reform, type Forms } from "./fold-forms";
import { letGo, readColumns, regrid } from "./fold-grid";
import { holdLines } from "./fold-place";
import { rerow } from "./fold-rows";

/** Where every part stood. */
export class Snapshot extends Map<HTMLElement, Place> {
  /** What was out of the window, and where: nothing in it is told. */
  readonly away = new Map<HTMLElement, Place>();
  /** Puts the transcripts back at their end, or on the line they were read at. */
  holdPlace: () => void = () => undefined;
  /** The titles that find their place by the fold's rules, and where their room ended. */
  readonly titles = new Map<HTMLElement, number>();
  /** How many columns each grid of cards had. */
  columns: ReadonlyMap<HTMLElement, number> = new Map();
  /** What there was of the parts a page has only at some widths. */
  forms: Forms = new Map();
  /** What was turning into something else. */
  seen: ReadonlyMap<HTMLElement, Seen> = new Map();
}
const PAGE = '[data-slot="page-bar-content"], [data-shell-notices]';
/** What finds its place by itself: by the fold's rules (window-chrome.css), or by measuring. */
const OWN =
  '[data-top-row] > :first-child, .pk-dock[data-side="right"] [data-fullscreen] [data-slot="dock-header"], [data-slot="floating-ball-wrapper"]';
const TITLES = "[data-fold-title]";
/** Where the find bar opens in a page's top row: beside the title, or on a line of its own. */
const FIND = "[data-find-slot]";
/** A page's top row. It rests where the stylesheet says, and its rule goes a way of its own (fold-parts.ts). */
const ROW = "[data-top-row]";
const TRANSCRIPT = '[data-slot="message-scroller-content"]';
const TRANSCRIPT_SCROLLER = '[data-slot="message-scroller-viewport"]';
/** Goes to its end with every line that comes in (message-stream.tsx). */
const FOLLOWS = "[data-following]";
/** A conversation, and its right dock beside it. */
const COLUMN = "[data-session-column]";
const DOCK = '.pk-dock[data-side="right"]';
const BESIDE = `${DOCK}[data-state="open"]`;
/** The dock under it, which ends where the one beside it starts. */
const BELOW = '.pk-dock[data-side="bottom"][data-state="open"]';
/** Shown while a new turn is held at the top: the transcript is then where it is on purpose. */
const HELD = "[data-message-scroller-spacer]:not([hidden])";
/** A dock in full screen: its box covers the page and is one of its frames. */
export const GROWN = '[data-fullscreen="full"] > [data-dock-content]';
/** Moves nothing, and only the page can animate it: what has it beside its `translate` is moved by the
 * page as well, not by the compositor. It has to change on the way: one that stays is passed over. */
const byPage = (fold: number) => ({ scrollMarginTop: `${fold}px` });
/** Boxes that place themselves by measuring the page, some frames late; what holds one is not moved. */
const PLACED = '[data-pane="right"]';
const LATE_FRAMES = 6;
/** A dock may take its width by measuring the page, once that is laid out. */
const MEASURES = '.pk-dock[data-state="open"]';
/** And a document its table of contents, once the pane it is in has measured itself; and a dock in
 * full screen the place of the app that lies over it (session-app-dock.tsx). */
const MEASURES_LAST = '[data-slot="document-reader"], [data-fullscreen="full"] [aria-owns]';
/** What stands in a row that says less as it gets narrower. The row takes its final words at once,
 * and an item that got longer or shorter by them opens or closes with the edge, as a box one sees. */
const WORDS = '[data-slot="prompt-input-details"] > *';
/** What draws itself anew for every width it is given, however few elements it holds. A document has
 * its outline beside it or behind a button by its width: at one on the way it would change its mind. */
const DRAWN = 'iframe, canvas, .recharts-wrapper, [data-slot="document-reader"]';
/** Holds a chart at the width it was drawn for and draws it anew once: it is given its final width at
 * once, and the card around it can be laid out on every frame. */
const SETTLES = "[data-settled-width]";
/** The most elements a box may hold to be laid out on every frame. */
const SMALL = 900;
/** How many boxes deep the ones that keep their old width may stand. */
const ROUNDS = 3;
const STILL = 0.5;
/** A line comes in when no more than this many px of its room are missing: the last one of a spring
 * takes many frames. */
const LINE_IN = 1;
/** The browser paints all of what it moves, off screen too: what is taller than this many windows (a
 * transcript, a turn with all its steps) stays, and what it holds on screen is moved. */
const TALL = 1.5;

function ownText(el: Element): boolean {
  for (let node = el.firstChild; node !== null; node = node.nextSibling)
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) return true;
  return false;
}

/** Where a box can be cut between two of its lines: how much of its bottom is cut off then, the
 * least first. */
function lineEnds(el: HTMLElement): number[] {
  const { bottom } = el.getBoundingClientRect();
  // A list in an item is told line by line, not as the one box it is as well.
  const oneLine = 1.5 * parseFloat(getComputedStyle(el).lineHeight);
  const range = document.createRange();
  range.selectNodeContents(el);
  const ends: number[] = [];
  let end = Infinity;
  for (const line of [...range.getClientRects()].sort((a, b) => a.top - b.top)) {
    if (line.width === 0 || line.height > oneLine) continue;
    if (line.top > end - 0.3 * line.height) {
      ends.unshift(bottom - (end + line.top) / 2);
      end = line.bottom;
    } else end = end === Infinity ? line.bottom : Math.max(end, line.bottom);
  }
  return ends;
}

function placeOf(el: HTMLElement): Place {
  const { left, top, width, height } = el.getBoundingClientRect();
  let text = null;
  if (ownText(el)) {
    const range = document.createRange();
    range.selectNodeContents(el);
    text = range.getBoundingClientRect().left;
  }
  return { x: left, y: top, width, height, text, reached: el.hasAttribute("data-fold-reach") };
}

/** How many columns a table shows. */
const columnsOf = (table: HTMLTableElement) =>
  [...(table.rows[0]?.cells ?? [])].filter((cell) => cell.getClientRects().length > 0).length;

/** Only for a screen reader (a word its row has no room for): it stands nowhere. */
const unseen = ({ width, height }: Place) => width === 1 && height === 1;

const outside = ({ x, y, width, height }: Place) =>
  x > innerWidth || y > innerHeight || x + width < 0 || y + height < 0;

/** The children to look at; an icon is one part, not its paths. */
function* partsOf(el: HTMLElement): Generator<HTMLElement> {
  if (el instanceof HTMLElement)
    for (const child of el.children)
      if (child instanceof HTMLElement || child instanceof SVGSVGElement)
        if (!child.matches(OWN)) yield child as HTMLElement;
}

/** A line that has just come in may not be scrolled to yet: its reader is at the end all the same. */
const atEnd = (el: HTMLElement) =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= 1 || el.matches(FOLLOWS);

/** Keeps the reader's place in the transcripts over a change of width: call the answer after it. */
export function holdReading(shell: HTMLElement, shown: (el: HTMLElement) => boolean): () => void {
  const ended: HTMLElement[] = [];
  const between: HTMLElement[] = [];
  for (const el of shell.querySelectorAll<HTMLElement>(TRANSCRIPT_SCROLLER))
    if (shown(el) && el.querySelector(HELD) === null) (atEnd(el) ? ended : between).push(el);
  const lines = holdLines(between);
  return () => {
    for (const el of ended) el.scrollTop = el.scrollHeight;
    lines();
  };
}

/** Where every part of the pages on screen stands, in tree order. */
export function snapshot(shell: HTMLElement): Snapshot {
  const places = new Snapshot();
  const read = (el: HTMLElement) => {
    // Under a dock in full screen nobody sees it move.
    if (el.matches(COLUMN) && !el.checkVisibility({ visibilityProperty: true })) return;
    const at = placeOf(el);
    if (unseen(at)) return;
    if (at.width > 0 || at.height > 0) {
      // A dock that has gone for the sidebar stands at the window's edge, a hair past it while the
      // fold's spring is: it comes back from there.
      if (outside(at) && !el.matches(DOCK)) return void places.away.set(el, at);
    } else if (getComputedStyle(el).display !== "contents") return;
    places.set(el, at);
    for (const part of partsOf(el)) read(part);
  };
  const pages = [...shell.querySelectorAll<HTMLElement>(PAGE)].filter((page) =>
    page.checkVisibility({ visibilityProperty: true }),
  );
  for (const page of pages)
    for (const el of page.querySelectorAll<HTMLElement>(TRANSCRIPT_SCROLLER))
      if (el.matches(FOLLOWS) && el.querySelector(HELD) === null) el.scrollTop = el.scrollHeight;
  for (const page of pages) read(page);
  for (const el of shell.querySelectorAll<HTMLElement>(TITLES))
    if (el.checkVisibility()) places.titles.set(el, roomEnd(el));
  places.holdPlace = holdReading(shell, (el) => places.has(el));
  places.columns = readColumns(shell);
  places.forms = readForms(pages, places);
  places.seen = readSeen(shell);
  return places;
}

/** Where a title's room ends: at the first of what stands after it on its line. The find bar's place
 * comes first there; it is empty while the bar is closed, and can be a line of its own. */
function roomEnd(title: HTMLElement): number {
  const { top, bottom, right } = title.getBoundingClientRect();
  const after: number[] = [];
  for (let next = title.nextElementSibling; next !== null; next = next.nextElementSibling)
    for (const el of next.children) {
      const at = el.getBoundingClientRect();
      if (at.width > 0 && at.top < bottom && at.bottom > top) after.push(at.left);
    }
  return after.length > 0 ? Math.min(...after) : right;
}

/** The find bar's place in a title's row. */
const findOf = (title: HTMLElement) =>
  title.parentElement?.querySelector<HTMLElement>(`:scope > ${FIND}`) ?? null;

/**
 * Whether an open find bar stood beside this title and stands there now. The two share the row's
 * room: the title goes by the fold's rules, and the row lays out the bar beside it in every frame.
 * Read a frame apart they stand elsewhere, and that is no way to carry them: the bar would go twice
 * as far as the title, at the width it had on the way.
 */
function besideFind(before: Snapshot, title: HTMLElement): boolean {
  const find = findOf(title);
  if (find === null || find.childElementCount === 0) return false;
  const was = before.get(find);
  if (was === undefined || !before.titles.has(title) || !title.checkVisibility()) return false;
  const { top, bottom, height } = find.getBoundingClientRect();
  const line = title.getBoundingClientRect();
  return (
    Math.abs(top - was.y) < STILL &&
    Math.abs(height - was.height) < STILL &&
    top < line.bottom &&
    bottom > line.top
  );
}

/** Whether a box can be laid out on every frame. */
function light(el: HTMLElement): boolean {
  let parts = el.getElementsByTagName("*").length;
  for (const chart of el.querySelectorAll(SETTLES)) parts -= chart.getElementsByTagName("*").length;
  return (
    parts <= SMALL &&
    [...el.querySelectorAll(DRAWN)].every((drawn) => drawn.closest(SETTLES) !== null)
  );
}

interface Move {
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
interface Going {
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
function ownWay(el: HTMLElement): readonly [string, string] {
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
function compare(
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
function goingOf(before: Snapshot, roots: HTMLElement[], moves: readonly Move[]): Going[] {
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

/** A part on its way. */
interface Part {
  el: HTMLElement;
  path: Path;
  running: Animation;
}

/** What `carry` has under way. */
export interface Carried {
  /** The card has turned back: every part turns with it, in the page as it is laid out now. */
  turn(edge: Edge): void;
  /** The card has turned back before the page, which is late, was there. Every part goes on, and stays
   * at the end of its way until the page is carried anew: let go of, a dock that comes back would
   * stand in its place at once. */
  hold(): void;
  /** Lets go of every part. */
  end(): void;
}

/**
 * Moves everything in `before` from where it stood to where it stands now, with the card's running
 * fold. Called once the page has its new width, in the same frame.
 */
export function carry(before: Snapshot, edge: Edge): Carried {
  const { to: rest, now } = edge;
  let parts: Part[] = [];
  /** The card's fold as it runs now: it may have turned. */
  let under = edge;
  let held = false;
  // The page draws the edge, and the compositor is a frame ahead of the page. What a dock in full
  // screen shows begins right at the edge: it would slip under it, or leave a strip beside it.
  const besideEdge = [...before.keys()].some((el) => el.matches(GROWN));
  const go = (el: HTMLElement, way: Path["at"], { bends = [], jumps }: Omit<Path, "at"> = {}) => {
    const at = besideEdge ? (fold: number) => ({ ...way(fold), ...byPage(fold) }) : way;
    const path = { at, bends: [...bends, now], jumps };
    const running = run(el, path, under);
    if (held) running.effect!.updateTiming({ fill: "forwards" });
    parts.push({ el, path, running });
  };
  const reaching = new Set<HTMLElement>();
  const grids: HTMLElement[] = [];
  const copies: HTMLElement[] = [];
  const holders: HTMLElement[] = [];
  let goings: Going[] = [];
  /** With other columns than before, which have no room in the old width: such a table is laid out
   * once, with all its cells, and they are moved. */
  const tables = new Set<Element>();
  /** How far off a part is with the edge at `fold`, if it is `off` now. The edge was on its way
   * before the page: turned back, it goes on past where the parts began, and they wait there. */
  const aside = (off: number, fold: number) => off * Math.min(1, (fold - rest) / (now - rest));
  const fadeOn = ({ el, from, to, begin, end }: Fade) => {
    const at = (fold: number) => {
      const left = (fold - rest) / (now - rest);
      const done = Math.min(1, Math.max(0, (begin - left) / (begin - end)));
      return { opacity: from + (to - from) * done };
    };
    const bends = [begin, end].map((left) => rest + (now - rest) * left);
    go(el, at, { bends });
  };
  const slide =
    (x: number, y: number, [ownX, ownY]: readonly [string, string]) =>
    (fold: number) => ({
      translate: `calc(${ownX} + ${aside(x, fold)}px) calc(${ownY} + ${aside(y, fold)}px)`,
    });
  /** Takes along what has come to a transcript since: a paragraph being written, a tool's row, a new
   * turn. It goes with the part before it, at the side of the column it stands at. */
  const join = (els: Iterable<HTMLElement>) => {
    const ways: { el: HTMLElement; x: number; y: number }[] = [];
    const visit = (el: HTMLElement, going: Going) => {
      const { parts, column, start, end } = going;
      const { left, right, width, height } = el.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      const inside = [...partsOf(el)];
      const whole = left - column.left < 1 && column.right - right < 1;
      if (inside.length > 0 && !ownText(el))
        if (height > innerHeight * TALL || (whole && Math.abs(start - end) >= STILL)) {
          for (const part of inside) visit(part, going);
          return;
        }
      const before = parts.findLast(
        ({ el: part }) =>
          part.isConnected && part.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      const x = !whole && column.right - right < 1 ? end : start;
      // One that is taller now shows only the lines it had room for: this stands under those.
      const y = before === undefined ? parts[0]!.y : before.y - Math.max(0, before.more ?? 0);
      ways.push({ el, x, y });
    };
    for (const el of els) {
      const going = goings.find(({ transcript }) => transcript.contains(el));
      if (going === undefined) continue;
      // What a part on its way holds goes with it.
      const goes = [...going.parts, ...ways].some((part) => part.el.contains(el));
      if (!goes) visit(el, going);
    }
    for (const { el, x, y } of ways)
      if (Math.abs(x) >= STILL || Math.abs(y) >= STILL) go(el, slide(x, y, ownWay(el)));
    for (const going of goings)
      for (const way of ways) if (going.transcript.contains(way.el)) going.parts.push(way);
  };
  const joins = new MutationObserver((records) =>
    join(
      records
        .flatMap(({ addedNodes }) => [...addedNodes])
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.isConnected),
    ),
  );
  const apply = (roots: HTMLElement[]) => {
    // Not from the rows' own observers, which have their turn after this: the page, or a dock beside
    // it, has just taken its width.
    for (const root of roots) {
      fitPromptInputDetails(root);
      fitPageHeaders(root);
    }
    const changed = roots.map((root) => regrid(root, before, placeOf, before.columns, before.seen));
    for (const change of changed) {
      grids.push(...change.grids);
      copies.push(...change.copies);
    }
    const cuts = roots.flatMap((root) => {
      const rows = rerow(root, before, placeOf, before.seen);
      grids.push(...rows.grids);
      copies.push(...rows.copies);
      rows.fades.forEach(fadeOn);
      return rows.cuts;
    });
    for (const root of roots.filter((el) => el.matches(PAGE))) {
      const forms = reform(root, before, placeOf, before.forms, before.seen);
      copies.push(...forms.copies);
      holders.push(...forms.holders);
      for (const table of forms.tables) tables.add(table);
      forms.fades.forEach(fadeOn);
    }
    /** What the grids change that moves nothing, once: with the first boxes that keep their width, or
     * after all has been read. */
    const lay = () => {
      for (const { lay, fades } of changed.splice(0)) {
        lay();
        for (const fade of fades) fadeOn(fade);
      }
    };
    // The conversation ends where the dock beside it starts, which goes from where it stood to where
    // it is now, also on its way out for the sidebar. Read before anything is carried.
    const columns = roots
      .flatMap((root) => [...root.querySelectorAll<HTMLElement>(COLUMN)])
      .flatMap((el) => {
        const dock = el.parentElement!.querySelector<HTMLElement>(DOCK);
        const was = dock && before.get(dock);
        return was ? [{ el, over: placeOf(dock).x - was.x }] : [];
      });
    const resized = new Set<HTMLElement>();
    // A transcript stays at its end when its box or its lines change, as its scroller sees to a
    // frame later, and elsewhere on the line being read: what is on screen is compared where it
    // will stand.
    const look = () => {
      before.holdPlace();
      return compare(before, roots, resized, grids, tables);
    };
    let found = look();
    const charts = roots
      .flatMap((root) => [...root.querySelectorAll<HTMLElement>(SETTLES)])
      .map((el) => ({ el, width: `${el.getBoundingClientRect().width}px` }));
    // Columns that come with the new width have no room in the old one: the table has its final
    // width at once, and its box, which clips, opens over it. Not one that goes by its box's width:
    // in the old one it has its old columns again.
    let opening = [...tables].flatMap((table) => {
      const el = table as HTMLTableElement;
      const [was, { width }] = [before.get(el), el.getBoundingClientRect()];
      return was !== undefined && width - was.width >= STILL
        ? [{ el, width: `${width}px`, columns: columnsOf(el) }]
        : [];
    });
    // Again after each round: a box inside may have a width of its own, which has changed too.
    for (let round = 0; found.resizes.length > 0 && round < ROUNDS; round++) {
      const ends = found.resizes.map(({ el }) => {
        const { marginInlineEnd, marginBlockEnd, display } = getComputedStyle(el);
        return { marginInlineEnd, marginBlockEnd, table: display === "table" };
      });
      lay();
      found.resizes.forEach(({ el, was, now }, i) => {
        const { marginInlineEnd, marginBlockEnd, table } = ends[i]!;
        const taller = was.height - now.height;
        const words = el.matches(WORDS);
        // A dock that comes or goes slides whole past the page's end, which cuts it.
        const whole = Math.max(was.width, now.width);
        const slides = el.matches(DOCK) && Math.min(was.width, now.width) < panelMinWidth() - 1;
        // Its place in the layout stays the final one: what the box lacks or has over is margin.
        const at = (fold: number): ReturnType<Path["at"]> => {
          // The fold's spring goes a little past its end, and a size under nothing is no size: the
          // browser would leave it out, and the box would have its final one at once.
          const wider = slides
            ? whole - now.width
            : Math.max(-now.width, aside(was.width - now.width, fold));
          // An item of a row has its final words, which show as far as it has opened.
          if (words) return { clipPath: `inset(-4px ${-wider}px -4px -4px)` };
          const width = `${now.width + wider}px`;
          const across = {
            minWidth: width,
            maxWidth: width,
            marginInlineEnd: `calc(${marginInlineEnd} - ${wider}px)`,
          };
          if (Math.abs(taller) < STILL || table) return across;
          const higher = Math.max(-now.height, aside(taller, fold));
          return {
            ...across,
            height: `${now.height + higher}px`,
            marginBlockEnd: `calc(${marginBlockEnd} - ${higher}px)`,
            overflow: "clip",
          };
        };
        go(el, at);
        resized.add(el);
      });
      opening = opening.filter(({ el, width, columns }) => {
        if (![...resized].some((box) => box.contains(el))) return true;
        if (columnsOf(el) !== columns) return false;
        go(el, () => ({ minWidth: width, maxWidth: width }));
        // It has nothing to scroll to: no bar, and no fade at its end.
        go(el.parentElement!, () => ({ overflow: "clip", maskImage: "none" }));
        return false;
      });
      found = look();
    }
    for (const el of found.spills) go(el, () => ({ overflow: "visible" }));
    // Shown as far as its card, which clips, has closed over it.
    for (const { el, width } of charts)
      if ([...resized].some((box) => box.contains(el)))
        go(el, () => ({ minWidth: width, maxWidth: width, overflow: "visible" }));
    const boxes = found.cutters.map(({ el }) => {
      const { paddingInlineStart, marginInlineStart, marginInlineEnd } = getComputedStyle(el);
      const margins = parseFloat(marginInlineStart) + parseFloat(marginInlineEnd);
      // A dock in full screen has its width inline, which the stylesheet's would not change.
      const wide = el.matches(GROWN) ? el.getBoundingClientRect().width : null;
      return { inset: paddingInlineStart, margin: marginInlineStart, over: `${-margins}px`, wide };
    });
    const own = found.moves.map(({ el, more = 0, round }) => ({
      way: ownWay(el),
      cuts: more >= STILL && round === undefined ? [0, ...lineEnds(el)] : [],
    }));
    const going = goingOf(before, roots, found.moves);
    // All has been read: from here on the page is only written to.
    lay();
    found.moves.forEach(({ el, x, y, more = 0, round }, i) => {
      const { way, cuts } = own[i]!;
      const to = slide(x, y, way);
      // What is taller than before shows as far as what is under it has made room: a ground bit by
      // bit, its lines each as a whole.
      const clip = (lacks: number) => {
        // A square one, like a table's cell, has no corners to keep: what it holds may still be on its
        // way beside it.
        if (round === "0px") return `inset(0 -100vw ${lacks}px)`;
        if (round !== undefined) return `inset(0 0 ${lacks}px round ${round})`;
        const cut = cuts.find((end) => end >= lacks - LINE_IN) ?? cuts.at(-1)!;
        return `inset(-4px -100vw ${cut}px)`;
      };
      const at = (fold: number) => ({
        ...to(fold),
        ...(more >= STILL && { clipPath: clip(aside(more, fold)) }),
      });
      // Turned back, the fold can go on past where this one began.
      const most = Math.max(aside(more, 0), aside(more, 1));
      const jumps = cuts
        .filter((cut) => cut + LINE_IN < most)
        .map((cut) => rest + ((now - rest) * (cut + LINE_IN)) / more);
      go(el, at, { jumps });
    });
    for (const { el, side, foot, round } of cuts) {
      const ways = [foot, side];
      const cut = (way: (typeof ways)[number], fold: number) => {
        const lacks = way === null ? 0 : way[1] + aside(way[0] - way[1], fold);
        return lacks > 0 ? lacks : -4;
      };
      // Where a side comes free, or begins to be covered.
      const bends = ways
        .filter((way) => way !== null && way[0] * way[1] < 0)
        .map((way) => rest + ((now - rest) * way![1]) / (way![1] - way![0]));
      const clipPath = (fold: number) =>
        `inset(-4px ${cut(side, fold)}px ${cut(foot, fold)}px -4px round ${round})`;
      go(el, (fold) => ({ clipPath: clipPath(fold) }), { bends });
    }
    for (const { el, over } of columns)
      if (Math.abs(over) >= STILL)
        go(el, (fold) => ({ clipPath: `inset(-100vh ${aside(over, fold)}px -100vh -100vw)` }));
    // A frame one sees starts at the card's edge all the way, not over the sidebar nor short of it:
    // its box starts where the page does with the sidebar hidden.
    for (const { el, back } of found.drawn)
      go(el, (fold) => ({
        clipPath: `inset(-100vh -100vw -100vh ${Math.abs(back) * fold}px)`,
      }));
    found.cutters.forEach(({ el, back }, i) => {
      const { inset, margin, over, wide } = boxes[i]!;
      if (wide !== null) el.style.minWidth = `${wide + back}px`;
      el.style.setProperty("--fold-inset", inset);
      // A box that runs over its page's gutter goes on doing so.
      el.style.setProperty("--fold-margin", margin);
      el.style.setProperty("--fold-over", over);
      el.style.setProperty("--fold-back", `${back}px`);
      el.setAttribute("data-fold-reach", "");
      reaching.add(el);
    });
    if (going.length > 0) {
      goings = [...goings, ...going];
      join(found.joined);
      for (const { transcript } of going)
        joins.observe(transcript, { childList: true, subtree: true });
    }
    return found.moves.length + resized.size > 0;
  };
  const roots = [...before.keys()].filter((el) => !before.has(el.parentElement!));
  // What stands after a title is laid out where it ends up, and carried there: the title's room
  // ends with it. Given up at once, its last words would be gone and back a few frames later; taken
  // at once, they would lie under the buttons on their way.
  const keepTitles = () => {
    const titles = [...before.titles]
      .filter(([el]) => !besideFind(before, el))
      .map(([el, end]) => ({ el, lost: end - roomEnd(el) }))
      .filter(({ el, lost }) => el.checkVisibility() && Math.abs(lost) >= STILL)
      .map((title) => ({ ...title, own: getComputedStyle(title.el).marginInlineEnd }));
    for (const { el, lost, own } of titles)
      go(el, (fold) => ({ marginInlineEnd: `calc(${own} - ${aside(lost, fold)}px)` }));
    // Beside the open sidebar an open find bar can have the title's place. The title is back once
    // that bar is out of it, which is so for the last 60th of its way.
    const come = [rest + (now - rest) / 60];
    for (const root of roots)
      for (const el of root.querySelectorAll<HTMLElement>(TITLES))
        if (!before.titles.has(el) && el.checkVisibility())
          go(el, (fold) => ({ opacity: Math.max(0, 1 - aside(60, fold)) }), { bends: come });
  };
  /** The boxes that place themselves, as long as they have not. */
  let late = [...before.keys()].filter((el) => el.matches(PLACED));
  const start = () => {
    keepTitles();
    // One that has its width with the page is carried with it: a turn of its own would do it twice.
    late = late.filter((el) => {
      const [was, now] = [before.get(el)!, placeOf(el)];
      return (["x", "y", "width", "height"] as const).every(
        (side) => Math.abs(was[side] - now[side]) < STILL,
      );
    });
    apply(roots);
  };
  // Where something measures the page: after every other observer's turn in this frame, when it has
  // its width. Otherwise at once, which spares the browser a second round of the frame's work.
  const holds = (what: string) =>
    roots.map((root) => root.querySelector(what)).find((el) => el !== null);
  const last = holds(MEASURES_LAST);
  let first = true;
  const settled = new ResizeObserver(() => {
    settled.disconnect();
    // What lies deeper than what was measured has its turn after that, still in this frame. It has
    // none if it is not shown.
    const measured = first ? last : undefined;
    first = false;
    if (measured !== undefined && measured.getBoundingClientRect().width > 0)
      settled.observe(measured);
    else start();
  });
  if (last !== undefined || holds(MEASURES) !== undefined) settled.observe(roots[0]!);
  else start();

  let frames = LATE_FRAMES;
  let waiting = 0;
  const wait = () => {
    late = late.filter((el) => !apply([el]));
    if (late.length > 0 && frames-- > 0) waiting = requestAnimationFrame(wait);
  };
  if (late.length > 0) waiting = requestAnimationFrame(wait);
  const stop = () => {
    settled.disconnect();
    cancelAnimationFrame(waiting);
  };

  /** Keeps every part at the end of its way until it is let go of. */
  const stay = () => {
    held = true;
    for (const { running } of parts) running.effect!.updateTiming({ fill: "forwards" });
  };

  return {
    turn(back) {
      stop();
      under = back;
      const turned = parts.map((part) => ({ ...part, running: run(part.el, part.path, back) }));
      for (const { running } of parts) running.cancel();
      parts = turned;
      // A short way back can be over before a busy page has its turn.
      stay();
    },
    hold: stay,
    end() {
      stop();
      joins.disconnect();
      for (const { running } of parts) running.cancel();
      letGo([...grids, ...holders], copies);
      for (const el of reaching) {
        el.removeAttribute("data-fold-reach");
        el.style.removeProperty("--fold-inset");
        el.style.removeProperty("--fold-margin");
        el.style.removeProperty("--fold-over");
        el.style.removeProperty("--fold-back");
        if (el.matches("[data-dock-content]")) el.style.removeProperty("min-width");
      }
    },
  };
}
