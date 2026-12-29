/**
 * Where every part of a page stands, for the way it is carried (fold-carry.ts).
 */
import { HOLD_PLACE } from "../lib/reader-jump";
import { readSeen, type Place, type Seen } from "./fold-copy";
import { readForms, type Forms } from "./fold-forms";
import { readColumns } from "./fold-grid";
import { holdLines } from "./fold-place";

export const PAGE = '[data-slot="page-bar-content"], [data-shell-notices]';
/** What finds its place by itself: by the fold's rules (window-chrome.css), or by measuring. */
export const OWN =
  '[data-top-row] > :first-child, .pk-dock[data-side="right"] [data-fullscreen] [data-slot="dock-header"], [data-slot="floating-ball-wrapper"]';
export const TITLES = "[data-fold-title]";
/** Where the find bar opens in a page's top row: beside the title, or on a line of its own. */
const FIND = "[data-find-slot]";
export const TRANSCRIPT = '[data-slot="message-scroller-content"]';
const TRANSCRIPT_SCROLLER = '[data-slot="message-scroller-viewport"]';
/** A conversation's own, which puts its view where its reader is when it is told to (reader-jump.ts). */
const HOLDS_PLACE = "[data-holds-place]";
/** One of those that goes to its end with every line that comes in (message-stream.tsx). */
const FOLLOWS = "[data-following]";
/** A conversation, and its right dock beside it. */
export const COLUMN = "[data-session-column]";
export const DOCK = '.pk-dock[data-side="right"]';
/** Shown while a new turn is held at the top: the transcript is then where it is on purpose. */
const HELD = "[data-message-scroller-spacer]:not([hidden])";
export const STILL = 0.5;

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

export function ownText(el: Element): boolean {
  for (let node = el.firstChild; node !== null; node = node.nextSibling)
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) return true;
  return false;
}

export function placeOf(el: HTMLElement): Place {
  const { left, top, width, height } = el.getBoundingClientRect();
  let text = null;
  if (ownText(el)) {
    const range = document.createRange();
    range.selectNodeContents(el);
    text = range.getBoundingClientRect().left;
  }
  return { x: left, y: top, width, height, text, reached: el.hasAttribute("data-fold-reach") };
}

/** Only for a screen reader (a word its row has no room for): it stands nowhere. */
export const unseen = ({ width, height }: Place) => width === 1 && height === 1;

export const outside = ({ x, y, width, height }: Place) =>
  x > innerWidth || y > innerHeight || x + width < 0 || y + height < 0;

/** The children to look at; an icon is one part, not its paths. */
export function* partsOf(el: HTMLElement): Generator<HTMLElement> {
  if (el instanceof HTMLElement)
    for (const child of el.children)
      if (child instanceof HTMLElement || child instanceof SVGSVGElement)
        if (!child.matches(OWN)) yield child as HTMLElement;
}

const atEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight <= 1;

/** Has the conversations on screen put their view where their reader is. */
export function holdPlaces(shell: HTMLElement): void {
  for (const el of shell.querySelectorAll<HTMLElement>(HOLDS_PLACE))
    if (el.checkVisibility({ visibilityProperty: true })) el.dispatchEvent(new Event(HOLD_PLACE));
}

/** Keeps the reader's place in the transcripts over a change of width: call the answer after it. */
export function holdReading(shell: HTMLElement, shown: (el: HTMLElement) => boolean): () => void {
  const others = [...shell.querySelectorAll<HTMLElement>(TRANSCRIPT_SCROLLER)].filter(
    (el) => !el.matches(HOLDS_PLACE) && shown(el) && el.querySelector(HELD) === null,
  );
  const ended = others.filter(atEnd);
  const lines = holdLines(others.filter((el) => !ended.includes(el)));
  return () => {
    holdPlaces(shell);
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
  // A line that has just come in may not be scrolled to yet.
  for (const page of pages)
    for (const el of page.querySelectorAll<HTMLElement>(FOLLOWS)) el.scrollTop = el.scrollHeight;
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
export function roomEnd(title: HTMLElement): number {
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
export const findOf = (title: HTMLElement) =>
  title.parentElement?.querySelector<HTMLElement>(`:scope > ${FIND}`) ?? null;

/**
 * Whether an open find bar stood beside this title and stands there now. The two share the row's
 * room: the title goes by the fold's rules, and the row lays out the bar beside it in every frame.
 * Read a frame apart they stand elsewhere, and that is no way to carry them: the bar would go twice
 * as far as the title, at the width it had on the way.
 */
export function besideFind(before: Snapshot, title: HTMLElement): boolean {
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
