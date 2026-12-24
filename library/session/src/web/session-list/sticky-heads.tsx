/**
 * The list's pinned heads. The section headings (the first holding the list's search, options
 * and create button) stick to the top of the sidebar's scroller, and each group's row sticks
 * under them, so a long list never scrolls its "which machine, which folder" away.
 *
 * Sticking is CSS (`position: sticky`, the classes below). What CSS cannot say is whether a head
 * is pinned right now, and the rule under a pinned head belongs to the lowest one only: a rule
 * under each of two stacked heads would box the upper one in. `StickyHeads` watches the scroller
 * and marks the lowest pinned head `data-stuck-edge`, which draws the hairline over the rows
 * passing beneath.
 *
 * An opaque head hides those rows by its fill. Over the macOS material (`data-vibrancy` on the
 * root) a head has none: any fill there would show as a patch on a column that lets the desktop
 * through. A group's rows, and its own row once the next group pushes it under the heading, are
 * wrapped in `HeadCut` instead, which cuts them off at the head's lower edge. The cut is CSS on the
 * scroller's own timeline (web: window-chrome.css) and needs no script: the list scrolls off the
 * main thread, so a cut set from a scroll handler comes a frame late, or many when the page is
 * busy, and the rows print over the head meanwhile.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";

import { groupsMove } from "./gliding-groups";
import { holdPlace, type HeldPlace } from "./hold-place";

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
export const GROUP_HEAD_STICKY = `sticky top-8 pointer-coarse:top-11 z-sticky -mx-2 bg-sidebar px-2 ${EDGE}`;

/**
 * What passes under a pinned head, in a `data-session-group`: the group's conversations (`rows`)
 * under its row, and that row (`head`) under the section's heading. Over the window material the
 * middle box moves down with the head, cut at its top, and the inner one moves up by as much, so
 * the contents stay where they scroll to and end at the head's edge. Elsewhere the boxes do nothing.
 */
export function HeadCut({
  of,
  rows = 0,
  children,
}: {
  of: "rows" | "head";
  /** How many rows there are, which is how far the boxes move. */
  rows?: number;
  children: ReactNode;
}) {
  // Never fewer than there were: rows on their way out are still there.
  const [most, setMost] = useState(rows);
  if (rows > most) setMost(rows);
  return (
    <div data-head-cut={of} style={{ "--rows": Math.max(rows, most) } as CSSProperties}>
      <div data-moved-by-scroll="">
        <div data-moved-by-scroll="">{children}</div>
      </div>
    </div>
  );
}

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

/**
 * Marks the lowest pinned head of the list it is rendered in, and keeps the list's place as it
 * changes (hold-place.ts). Draws nothing. `heldRef` is given that place, for what knows when the
 * reader's hand is gone from the list (main-sidebar-settled-rows.tsx) and what scrolls the list
 * (main-sidebar-show-open.tsx).
 */
export function StickyHeads({ heldRef }: { heldRef: RefObject<HeldPlace | null> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const held = useRef<HeldPlace | null>(null);
  // It stands ahead of the rows, so its effect runs before theirs: they measure how far they are to
  // glide (list-motion.tsx), and would take the scrolling for a move of their own.
  useLayoutEffect(() => held.current?.settle(groupsMove()));
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('[data-slot="sidebar-content"]');
    const list = ref.current?.parentElement;
    if (!scroller || !list) return;
    let frame = 0;
    let edge: HTMLElement | null = null;
    const mark = (next: HTMLElement | null) => {
      if (next === edge) return;
      edge?.removeAttribute("data-stuck-edge");
      next?.setAttribute("data-stuck-edge", "");
      edge = next;
    };
    const update = () => {
      frame = 0;
      if (scroller.scrollTop <= 0) {
        mark(null);
        return;
      }
      // Every read comes before the first write.
      const scrollerTop = scroller.getBoundingClientRect().top;
      let next: HTMLElement | null = null;
      let edgeBottom = -Infinity;
      for (const head of scroller.querySelectorAll<HTMLElement>(HEADS)) {
        const box = head.getBoundingClientRect();
        // Moved down from where it would sit: pinned, or being pushed out by the end of its box.
        if (box.height === 0 || box.top - naturalTop(head) <= 0.5) continue;
        if (box.top >= scrollerTop + stickyTop(head) - 0.5 && box.bottom > edgeBottom) {
          next = head;
          edgeBottom = box.bottom;
        }
      }
      mark(next);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    schedule();
    scroller.addEventListener("scroll", schedule, { passive: true });
    // Rows arriving, a group folding or the column resizing moves heads without a scroll. The page is
    // laid out by then, so it is read here: in the next frame that would have it laid out once more.
    const resize =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            update();
          });
    resize?.observe(scroller);
    resize?.observe(list);
    // Under the lowest place a head sticks at, whichever is pinned now: a group's row, at its line.
    held.current = holdPlace(scroller, list, () => {
      const row = list.querySelector<HTMLElement>("[data-session-group-head]");
      return row === null ? 0 : stickyTop(row) + row.offsetHeight;
    });
    heldRef.current = held.current;
    return () => {
      heldRef.current = null;
      scroller.removeEventListener("scroll", schedule);
      resize?.disconnect();
      held.current?.stop();
      held.current = null;
      if (frame !== 0) cancelAnimationFrame(frame);
      mark(null);
    };
  }, [heldRef]);
  return <span ref={ref} hidden />;
}
