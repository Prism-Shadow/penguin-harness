/**
 * Keeps what the reader looks at in its place while the list changes. The row they clicked stays
 * under the pointer as its folder closes or gives its rows back, so that a second click undoes the
 * first. Otherwise the conversations on screen stay: a folder that closes or moves above them, or
 * one that gains a conversation, is made up for by scrolling. Where any of them is still in its
 * place, nothing is made up for: a conversation that rises from the middle of the view only passes
 * the ones above it.
 *
 * The browser's own scroll anchoring is off for the list: the two would correct each other. It
 * does not know what was clicked, passes over pinned heads, and cannot follow a row inside a box
 * that a scroll-driven transform moves, as every row is over the macOS material (`HeadCut`,
 * sticky-heads.tsx).
 *
 * The cut has to hold without script because scrolling runs without it. A change to the list
 * cannot: it is made by script, so this one is never late.
 */
const GROUPS = "[data-session-group]";
const PANELS = `${GROUPS} > [data-slot="collapsible-content"]`;
const ROWS = '[data-sidebar="menu-item"]';

/** What a click can make the list shorter from: a group's row, the "show less" under its rows. */
const PRESSED = "[data-session-group-head], [data-list-more]";
/** The change a click makes starts within this; one that comes later is not the click's. */
const ANSWER_MS = 1000;

type Places = [HTMLElement, number][];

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

/**
 * Says where a group or a row stands in the list's length, as laid out now. The group's part is
 * exact: an offset is rounded, and over the frames a folder takes to close that would add up.
 */
function ruler(scroller: HTMLElement): (box: HTMLElement) => number {
  const start = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const tops = new Map<Element, number>();
  return (box) => {
    const group = box.closest(GROUPS) ?? box;
    const top = tops.get(group) ?? group.getBoundingClientRect().top - start;
    tops.set(group, top);
    return top + within(box, group);
  };
}

/** The groups, and the rows that show: a closing folder's leave as its panel shrinks. */
function placesIn(list: HTMLElement, scroller: HTMLElement): Places {
  const placeOf = ruler(scroller);
  const at = (box: HTMLElement): Places[number] => [box, placeOf(box)];
  const rows = Array.from(list.querySelectorAll<HTMLElement>(PANELS)).flatMap((panel) => {
    const end = placeOf(panel) + panel.offsetHeight;
    return Array.from(panel.querySelectorAll<HTMLElement>(ROWS), at).filter(
      ([, place]) => place < end,
    );
  });
  return [...Array.from(list.querySelectorAll<HTMLElement>(GROUPS), at), ...rows];
}

/** The way most of what is on screen went: the least that any of it moved. */
export function leastMove(moves: readonly number[]): number {
  return moves.reduce((least, by) => (Math.abs(by) < Math.abs(least) ? by : least), moves[0] ?? 0);
}

export interface HeldPlace {
  /** Makes up for a change to the list now, before anything measures where the rows went. */
  settle: () => void;
  stop: () => void;
}

export function holdPlace(
  scroller: HTMLElement,
  list: HTMLElement,
  /** How far the pinned heads reach below the scroller's top edge. */
  headsEnd: () => number,
): HeldPlace {
  let top = scroller.scrollTop;
  let places: Places = [];
  /** What the last scrolling was short of: it takes whole pixels of the screen. */
  let owed = 0;
  let clicked: { row: HTMLElement; y: number; at: number } | null = null;

  const answering = () => clicked !== null && performance.now() - clicked.at <= ANSWER_MS;
  const onScreen = (row: HTMLElement) =>
    row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

  /**
   * Keeps the list as long as the view needs, or its end would pull a clicked row down as the rows
   * under it go. The room goes as the reader scrolls away from it.
   */
  const keepRoom = () => {
    const around = scroller.scrollHeight - list.offsetHeight;
    const needed = scroller.scrollTop > 0 ? scroller.scrollTop + scroller.clientHeight - around : 0;
    const end = list.lastElementChild?.getBoundingClientRect().bottom ?? 0;
    const filled = !answering() && end - list.getBoundingClientRect().top >= needed;
    list.style.minHeight = needed === 0 || filled ? "" : `${needed}px`;
  };

  const click = (event: MouseEvent) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSED) : null;
    const y = row === null ? -1 : onScreen(row);
    // Clicked by script it may be out of sight, and then it is not what the reader looks at.
    const seen = row !== null && y >= 0 && y < scroller.clientHeight;
    clicked = seen ? { row, y, at: performance.now() } : null;
    if (seen) keepRoom();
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

  const watched = new WeakSet<Element>();
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => hold());
  const hold = () => {
    // By the scrolling before the change: a list that got shorter has been moved to its new end.
    if (scroller.scrollTop !== top) scroller.scrollTop = top;
    // At its top a list shows what arrives.
    if (!holdClicked() && top > 0) {
      const from = top + headsEnd();
      const to = top + scroller.clientHeight;
      const seen = places.filter(([box, at]) => at >= from && at < to && box.isConnected);
      const placeOf = ruler(scroller);
      const by = leastMove(seen.map(([box, at]) => placeOf(box) - at));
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
    places = placesIn(list, scroller);
    // The sections and not the list: the room kept at its end would hide their getting shorter.
    for (const section of Array.from(list.children)) {
      if (watched.has(section)) continue;
      watched.add(section);
      sizes?.observe(section);
    }
  };
  const scrolled = () => {
    // By the reader, not by the lines above.
    if (scroller.scrollTop !== top) {
      clicked = null;
      owed = 0;
    }
    top = scroller.scrollTop;
    if (list.style.minHeight !== "") keepRoom();
  };

  scroller.style.overflowAnchor = "none";
  hold();
  list.addEventListener("click", click, { capture: true });
  scroller.addEventListener("scroll", scrolled, { passive: true });
  // Before the frame is drawn: rows added, removed or moved, then heights changing over frames.
  const changes = new MutationObserver(hold);
  changes.observe(list, { childList: true, subtree: true });
  return {
    settle: () => {
      if (changes.takeRecords().length > 0) hold();
    },
    stop: () => {
      list.removeEventListener("click", click, { capture: true });
      scroller.removeEventListener("scroll", scrolled);
      changes.disconnect();
      sizes?.disconnect();
      scroller.style.overflowAnchor = "";
      list.style.minHeight = "";
    },
  };
}
