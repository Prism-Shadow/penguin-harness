/**
 * Keeps what the reader looks at in its place while the list changes: the row they clicked stays
 * under the pointer, so that a second click undoes the first; otherwise the conversations on screen
 * stay, made up for by scrolling. Nothing is made up for while something is in the hand: the others
 * have made room for it by then. The browser's own scroll anchoring is off: it does not know what
 * was clicked, passes over pinned heads, and cannot follow a row inside a box that a scroll-driven
 * transform moves (`HeadCut`, sticky-heads.tsx).
 */
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

const GROUPS = "[data-session-group]";
const PANEL = ':scope > [data-slot="collapsible-content"]';
const ROWS = '[data-sidebar="menu-item"]';

/** What a click can make the list shorter from: a group's row, the "show less" under its rows. */
const PRESSED = "[data-session-group-head], [data-list-more]";
/** The change a click makes starts within this; one that comes later is not the click's. */
const ANSWER_MS = 1000;
/** A folder that has not moved for this long is closed. */
const CLOSED_MS = 150;

/** Where each group, and each row that shows, stands in the list's length. */
type Places = Map<HTMLElement, number>;

/** How far down its group a box stands, whatever moves it on its way there. */
function within(box: HTMLElement, group: Element | null): number {
  let place = 0;
  for (
    let at: Element | null = box;
    at instanceof HTMLElement && at !== group;
    at = at.offsetParent
  )
    place += at.offsetTop;
  return place;
}

/** The way most of what is on screen went: the least that any of it moved. */
export function leastMove(moves: readonly number[]): number {
  return moves.reduce((least, by) => (Math.abs(by) < Math.abs(least) ? by : least), moves[0] ?? 0);
}

export interface HeldPlace {
  /**
   * Makes up for a change to the list now, before anything measures where the rows went.
   * `rowsChange` tells of a row that has given up its place and is still in the list, fading.
   */
  settle: (rowsChange: boolean) => void;
  /** The same for heights too: before the list is scrolled elsewhere, while its old place is known. */
  hold: () => void;
  /** The reader's hand is gone from the list: it has nothing to keep in place for a second click. */
  letGo: (isGone: () => boolean) => void;
  stop: () => void;
}

export function holdPlace(
  scroller: HTMLElement,
  list: HTMLElement,
  /** How far the pinned heads reach below the scroller's top edge. */
  headsEnd: () => number,
): HeldPlace {
  let top = scroller.scrollTop;
  let places: Places = new Map();
  /**
   * Each group's rows and how far down it they stand, until its rows or height change: a few
   * hundred rows are too many to measure in every frame of a fold.
   */
  const inside = new WeakMap<Element, { height: number; rows: [HTMLElement, number][] }>();
  /** What the last scrolling was short of: it takes whole pixels of the screen. */
  let owed = 0;
  let clicked: { row: HTMLElement; y: number; at: number } | null = null;

  const answering = () => clicked !== null && performance.now() - clicked.at <= ANSWER_MS;
  /** The list on its way up, and how far it still has to go: its rows are at their places already. */
  let gliding: Animation | undefined;
  const ahead = () =>
    gliding === undefined ? 0 : new DOMMatrix(getComputedStyle(list).transform).m42;
  const onScreen = (row: HTMLElement) =>
    row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - ahead();
  const animate = (frames: PropertyIndexedKeyframes): Animation | undefined => {
    const { duration } = timingOf(list, "spatial-default");
    if (!duration || prefersReducedMotion(list) || !list.animate) return undefined;
    return list.animate(frames, { ...timingOf(list, "effects-default"), duration });
  };

  /**
   * Keeps the list as long as the view needs, or its end would pull a clicked row down as the rows
   * under it go. The room goes as the reader scrolls away, or once their hand is gone.
   */
  const keepRoom = () => {
    const around = scroller.scrollHeight - list.offsetHeight;
    const needed = scroller.scrollTop > 0 ? scroller.scrollTop + scroller.clientHeight - around : 0;
    const end = list.lastElementChild?.getBoundingClientRect().bottom ?? 0;
    const filled = !answering() && end - list.getBoundingClientRect().top >= needed;
    list.style.minHeight = needed === 0 || filled ? "" : `${needed}px`;
  };

  /** The room on its way out. */
  let leaving: Animation | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  /**
   * Closes that room over some frames: the browser keeps the list's end at the end of the view, so
   * all of it comes down in one go.
   */
  const letGo = (isGone: () => boolean) => {
    if (list.style.minHeight === "" || !isGone()) return;
    // Where the list ends is known once the folder is closed.
    const closing = clicked === null ? 0 : clicked.at + CLOSED_MS - performance.now();
    if (closing > 0) {
      clearTimeout(later);
      later = setTimeout(letGo, closing, isGone);
      return;
    }
    const from = list.offsetHeight;
    const end = list.lastElementChild?.getBoundingClientRect().bottom ?? 0;
    const to = end - list.getBoundingClientRect().top;
    // Before the room goes: in between, the browser would cut the scrolling to what is left.
    if (from > to) leaving = animate({ minHeight: [`${from}px`, `${to}px`] });
    clicked = null;
    list.style.minHeight = "";
  };

  const click = (event: MouseEvent) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSED) : null;
    const y = row === null ? -1 : onScreen(row);
    // Clicked by script it may be out of sight, and then it is not what the reader looks at.
    const seen = row !== null && y >= 0 && y < scroller.clientHeight;
    clicked = seen ? { row, y, at: performance.now() } : null;
    if (seen) keepRoom();
    leaving?.cancel();
    gliding?.cancel();
    atOnce = false;
  };
  /** Whether the clicked row says where the list is to be: not once more came in above it. */
  const holdClicked = (): boolean => {
    if (clicked === null || !answering() || !clicked.row.isConnected) return false;
    const by = onScreen(clicked.row) - clicked.y;
    if (by > 0.5) return false;
    if (by < -0.5) scroller.scrollTop += by;
    // A folder closes over many frames.
    clicked.at = performance.now();
    return true;
  };

  /** Whether rows came or went at once since the sizes last changed, and not over frames. */
  let atOnce = false;
  /**
   * "Show less" can leave too few rows above it to stay where it was clicked: the list goes up from
   * there in one glide.
   */
  const glideUp = () => {
    if (clicked === null || !answering() || !clicked.row.isConnected) return;
    const by = clicked.y - onScreen(clicked.row);
    if (by < 1) return;
    clicked = null;
    gliding = animate({ transform: [`translateY(${by}px)`, "none"] });
    const over = () => (gliding = undefined);
    gliding?.finished.then(over, over);
  };

  const measure = (): Places => {
    const found: Places = new Map();
    // A group's place is exact: an offset is rounded, and over a folder's frames that would add up.
    const start = scroller.getBoundingClientRect().top - scroller.scrollTop + ahead();
    for (const group of list.querySelectorAll<HTMLElement>(GROUPS)) {
      const top = group.getBoundingClientRect().top - start;
      found.set(group, top);
      const panel = group.querySelector<HTMLElement>(PANEL);
      if (panel === null) continue;
      const height = panel.scrollHeight;
      let known = inside.get(group);
      if (known?.height !== height) {
        const rows = Array.from(panel.querySelectorAll<HTMLElement>(ROWS));
        known = { height, rows: rows.map((row) => [row, within(row, group)]) };
        inside.set(group, known);
      }
      // A closing folder's rows leave as its panel shrinks.
      const end = within(panel, group) + panel.offsetHeight;
      for (const [row, at] of known.rows) if (at < end) found.set(row, top + at);
    }
    return found;
  };

  const watched = new WeakSet<Element>();
  const sizes =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          hold();
          if (atOnce) glideUp();
          atOnce = false;
        });
  /** When the list last changed with something of it in the hand: heights are told of a little later. */
  let inHand = -Infinity;
  const hold = () => {
    const time = performance.now();
    const lifted = list.querySelector("[data-lifted]") !== null;
    if (lifted) inHand = time;
    if (time - inHand < 100) {
      top = scroller.scrollTop;
      places = measure();
      owed = 0;
      return;
    }
    // By the scrolling before the change: a list that got shorter has been moved to its new end.
    if (scroller.scrollTop !== top) scroller.scrollTop = top;
    const now = measure();
    // At its top a list shows what arrives.
    if (!holdClicked() && top > 0) {
      const from = top + headsEnd();
      const to = top + scroller.clientHeight;
      const moves: number[] = [];
      for (const [box, at] of places) {
        const place = now.get(box);
        if (at >= from && at < to && place !== undefined) moves.push(place - at);
      }
      const by = leastMove(moves);
      // What stayed is told from what moved a little by the exact places.
      if (Math.abs(by) > 0.01) {
        const wanted = top + by + owed;
        scroller.scrollTop = wanted;
        const short = wanted - scroller.scrollTop;
        // More than a rounding is the list's end.
        owed = Math.abs(short) < 1 ? short : 0;
      }
    }
    top = scroller.scrollTop;
    places = now;
    // The sections and not the list: the room kept at its end would hide their getting shorter.
    for (const section of Array.from(list.children)) {
      if (watched.has(section)) continue;
      watched.add(section);
      sizes?.observe(section);
    }
  };
  const scrolled = () => {
    const end = scroller.scrollHeight - scroller.clientHeight;
    // The list got shorter, and the browser moved the view to its new end before this could make up
    // for it: `top` is still where the view was, or the change would be made up for twice.
    if (end < top - 0.5 && scroller.scrollTop > end - 1) return hold();
    // By the reader, not by the lines above.
    if (scroller.scrollTop !== top) {
      clicked = null;
      owed = 0;
    }
    top = scroller.scrollTop;
    if (list.style.minHeight !== "") keepRoom();
  };

  scroller.style.overflowAnchor = "none";
  // Room given to a flex item takes away its content as its least length: the list would get shorter
  // than its rows once a folder opens in the room, and the next room would be measured from that.
  list.style.flexShrink = "0";
  hold();
  list.addEventListener("click", click, { capture: true });
  scroller.addEventListener("scroll", scrolled, { passive: true });
  // Before the frame is drawn: rows added, removed or moved, then heights changing over frames.
  const changed = (records: readonly MutationRecord[]) => {
    for (const { target } of records) {
      const group = target instanceof Element ? target.closest(GROUPS) : null;
      if (group !== null) inside.delete(group);
    }
    atOnce = true;
    hold();
  };
  const changes = new MutationObserver(changed);
  changes.observe(list, { childList: true, subtree: true });
  return {
    settle: (rowsChange) => {
      const records = changes.takeRecords();
      if (records.length > 0) changed(records);
      else if (rowsChange) hold();
    },
    hold,
    letGo,
    stop: () => {
      clearTimeout(later);
      leaving?.cancel();
      gliding?.cancel();
      list.removeEventListener("click", click, { capture: true });
      scroller.removeEventListener("scroll", scrolled);
      changes.disconnect();
      sizes?.disconnect();
      scroller.style.overflowAnchor = "";
      list.style.flexShrink = "";
      list.style.minHeight = "";
    },
  };
}
