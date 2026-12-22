/**
 * Keeps the conversations being read where they are while the list changes above them: a new one
 * arriving, a folder folding or moving up. Browsers do this themselves (scroll anchoring), but not
 * for a row inside a box that a scroll-driven transform moves, and over the macOS material every
 * row is in one (`HeadCut`, sticky-heads.tsx). There this stands in for the browser's own
 * anchoring, which is off for the list meanwhile: the two would correct each other.
 *
 * The cut has to hold without script because scrolling runs without it. A change to the list
 * cannot: it is made by script, so this one is never late.
 */
const PANELS = '[data-session-group] > [data-slot="collapsible-content"]';
const ROWS = '[data-sidebar="menu-item"]';

/** Where a row stands in the list's length: no scrolling, and no motion on its way, counted in. */
function placeOf(row: HTMLElement, scroller: HTMLElement): number {
  let place = 0;
  let box: Element | null = row;
  while (box instanceof HTMLElement && box !== scroller && scroller.contains(box)) {
    place += box.offsetTop;
    box = box.offsetParent;
  }
  return place;
}

/** The rows on screen or a scroll away, in order: a closing folder's leave as its panel shrinks. */
function rowPlaces(list: HTMLElement, scroller: HTMLElement): [HTMLElement, number][] {
  return Array.from(list.querySelectorAll<HTMLElement>(PANELS)).flatMap((panel) => {
    const end = placeOf(panel, scroller) + panel.offsetHeight;
    return Array.from(panel.querySelectorAll<HTMLElement>(ROWS))
      .map((row): [HTMLElement, number] => [row, placeOf(row, scroller)])
      .filter(([, place]) => place < end);
  });
}

/** A row that changes place by itself turns its scroll anchoring off, as it would for a browser. */
function mayHold(row: HTMLElement): boolean {
  return row.isConnected && row.style.overflowAnchor !== "none";
}

/** Holds the first row under the pinned heads in its place; returns how to stop. */
export function holdPlace(
  scroller: HTMLElement,
  list: HTMLElement,
  /** How far the pinned heads reach below the scroller's top edge. */
  headsEnd: () => number,
): () => void {
  let top = scroller.scrollTop;
  let places: [HTMLElement, number][] = [];
  const hold = () => {
    const needed = document.documentElement.hasAttribute("data-vibrancy");
    scroller.style.overflowAnchor = needed ? "none" : "";
    if (!needed) {
      places = [];
      return;
    }
    // By the places before the change, and the scrolling before it: a list that got shorter has
    // been moved to its new end by now. At its top a list shows what arrives.
    if (top > 0) {
      const from = top + headsEnd();
      const held = places.find(([row, place]) => place >= from && mayHold(row));
      const by = held === undefined ? 0 : placeOf(held[0], scroller) - held[1];
      if (by !== 0 || scroller.scrollTop !== top) scroller.scrollTop = top + by;
    }
    top = scroller.scrollTop;
    places = rowPlaces(list, scroller);
  };
  const scrolled = () => {
    top = scroller.scrollTop;
  };
  hold();
  scroller.addEventListener("scroll", scrolled, { passive: true });
  // Before the frame is drawn: rows added, removed or moved, then heights changing over frames.
  const changes = new MutationObserver(hold);
  changes.observe(list, { childList: true, subtree: true });
  const material = new MutationObserver(hold);
  material.observe(document.documentElement, { attributeFilter: ["data-vibrancy"] });
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(hold);
  sizes?.observe(list);
  return () => {
    scroller.removeEventListener("scroll", scrolled);
    changes.disconnect();
    material.disconnect();
    sizes?.disconnect();
    scroller.style.overflowAnchor = "";
  };
}
