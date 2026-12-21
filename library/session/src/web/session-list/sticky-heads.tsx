/**
 * The list's pinned heads. The section headings (the first holding the list's search, options
 * and create button) stick to the top of the sidebar's scroller, and each group's row sticks
 * under them, so a long list never scrolls its "which machine, which folder" away.
 *
 * Sticking is CSS (`position: sticky`, the classes below). What CSS cannot say is whether a head
 * is pinned right now, and the rule under a pinned head belongs to the lowest one only: a rule
 * under each of two stacked heads would box the upper one in. `StickyHeads` watches the scroller
 * and marks every pinned head `data-stuck` and the lowest of them `data-stuck-edge`, which draws
 * the hairline over the rows passing beneath.
 */
import { useEffect, useRef } from "react";

/** The rule under the lowest pinned head: the sidebar's width, shown only while it is the edge. */
const EDGE =
  "after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-px after:bg-sidebar-border after:opacity-0 after:transition-opacity data-stuck-edge:after:opacity-100";

/**
 * A section heading's sticking: at the scroller's top, on the sidebar's fill, bled to the
 * sidebar's edges (the scroller pads its sides by 2) so the rule under it runs the column's width.
 * The heading is a compact row plus the ring's room (`h-8 pt-1`), so a focused search field's ring is
 * never clipped by the scroller's top edge, at rest or stuck. Each heading sticks within its own
 * section's box, so a later machine's heading pushes the one before it out.
 */
export const LIST_HEAD_STICKY = `sticky top-0 z-sticky-head -mx-2 bg-sidebar px-2 ${EDGE}`;

/**
 * A group's row sticking: under the section heading (`h-8`), bled past the scroller's side padding
 * (2) for the same full-width rule.
 */
export const GROUP_HEAD_STICKY = `sticky top-8 z-sticky -mx-2 bg-sidebar px-2 ${EDGE}`;

const HEADS = "[data-session-list-head], [data-session-group-head]";

const parentInsetCache = new WeakMap<HTMLElement, number>();

/** Where the head would sit if nothing pinned it: its parent's content edge. */
function naturalTop(head: HTMLElement): number {
  const parent = head.parentElement;
  if (parent === null) return head.getBoundingClientRect().top;
  let inset = parentInsetCache.get(parent);
  if (inset === undefined) {
    const style = getComputedStyle(parent);
    inset =
      (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.paddingTop) || 0);
    parentInsetCache.set(parent, inset);
  }
  return parent.getBoundingClientRect().top + inset;
}

/** The line a head sticks at, below the scroller's top edge (its `top`, which follows the text size). */
function stickyTop(head: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(head).top) || 0;
}

/** Marks the pinned heads of the list it is rendered in. Draws nothing. */
export function StickyHeads() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('[data-slot="sidebar-content"]');
    const list = ref.current?.parentElement;
    if (!scroller || !list) return;
    let frame = 0;
    let anyStuck = false;
    const update = () => {
      frame = 0;
      if (scroller.scrollTop <= 0) {
        if (!anyStuck) return;
        anyStuck = false;
        const heads = scroller.querySelectorAll<HTMLElement>(HEADS);
        for (const head of heads) {
          if (head.hasAttribute("data-stuck")) head.removeAttribute("data-stuck");
          if (head.hasAttribute("data-stuck-edge")) head.removeAttribute("data-stuck-edge");
        }
        return;
      }
      const heads = scroller.querySelectorAll<HTMLElement>(HEADS);
      // Read phase: batch all geometry reads before any DOM attribute writes to prevent layout thrash.
      const results: { head: HTMLElement; stuck: boolean; bottom: number }[] = [];
      let edge: HTMLElement | null = null;
      let edgeBottom = -Infinity;
      const scrollerTop = scroller.getBoundingClientRect().top;
      for (const head of heads) {
        const box = head.getBoundingClientRect();
        // Pinned: moved down from where it would sit, and still at its sticky line. A head its
        // section box is pushing out has left that line: it paints clear as it goes, or its fill
        // over the window material would flash as a light band under the nav.
        const pinnedAt = scrollerTop + stickyTop(head);
        const stuck =
          box.height > 0 && box.top - naturalTop(head) > 0.5 && box.top >= pinnedAt - 0.5;
        results.push({ head, stuck, bottom: box.bottom });
        if (stuck && box.bottom > edgeBottom) {
          edge = head;
          edgeBottom = box.bottom;
        }
      }
      anyStuck = edge !== null;
      // Write phase: mutate attributes only when state changed.
      for (const { head, stuck } of results) {
        if (stuck !== head.hasAttribute("data-stuck")) {
          head.toggleAttribute("data-stuck", stuck);
        }
        const isEdge = head === edge;
        if (isEdge !== head.hasAttribute("data-stuck-edge")) {
          head.toggleAttribute("data-stuck-edge", isEdge);
        }
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    schedule();
    scroller.addEventListener("scroll", schedule, { passive: true });
    // Rows arriving, a group folding or the column resizing moves heads without a scroll.
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(scroller);
    resize?.observe(list);
    return () => {
      scroller.removeEventListener("scroll", schedule);
      resize?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);
  return <span ref={ref} hidden />;
}
