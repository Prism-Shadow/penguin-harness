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
 * through. So `StickyHeads` cuts what follows a pinned head off at the head's lower edge instead.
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

/** Marks the pinned heads of the list it is rendered in, and cuts off what they cover. Draws nothing. */
export function StickyHeads() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('[data-slot="sidebar-content"]');
    const list = ref.current?.parentElement;
    if (!scroller || !list) return;
    const root = document.documentElement;
    let frame = 0;
    let edge: HTMLElement | null = null;
    /** What is cut off now, and by how many pixels from its top. */
    let cuts = new Map<HTMLElement, number>();
    const apply = (nextEdge: HTMLElement | null, nextCuts: Map<HTMLElement, number>) => {
      if (nextEdge !== edge) {
        edge?.removeAttribute("data-stuck-edge");
        nextEdge?.setAttribute("data-stuck-edge", "");
        edge = nextEdge;
      }
      for (const box of cuts.keys()) if (!nextCuts.has(box)) box.style.clipPath = "";
      for (const [box, cut] of nextCuts) {
        // Only the top is cut: a focus ring or a drop mark may still reach past the other sides.
        if (cuts.get(box) !== cut) box.style.clipPath = `inset(${cut}px -100vw -100vh)`;
      }
      cuts = nextCuts;
    };
    const update = () => {
      frame = 0;
      const nextCuts = new Map<HTMLElement, number>();
      if (scroller.scrollTop <= 0) {
        apply(null, nextCuts);
        return;
      }
      // Every read comes before the first write.
      const seeThrough = root.hasAttribute("data-vibrancy");
      const scrollerTop = scroller.getBoundingClientRect().top;
      let nextEdge: HTMLElement | null = null;
      let edgeBottom = -Infinity;
      for (const head of scroller.querySelectorAll<HTMLElement>(HEADS)) {
        const box = head.getBoundingClientRect();
        // Moved down from where it would sit: pinned, or being pushed out by the end of its box.
        if (box.height === 0 || box.top - naturalTop(head) <= 0.5) continue;
        if (box.top >= scrollerTop + stickyTop(head) - 0.5 && box.bottom > edgeBottom) {
          nextEdge = head;
          edgeBottom = box.bottom;
        }
        if (!seeThrough) continue;
        for (let next = head.nextElementSibling; next !== null; next = next.nextElementSibling) {
          const under = box.bottom - next.getBoundingClientRect().top;
          if (under <= 0) break;
          if (next instanceof HTMLElement) nextCuts.set(next, under);
        }
      }
      apply(nextEdge, nextCuts);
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
    // The material comes and goes with the theme, the wallpaper and "Reduce transparency".
    const material = new MutationObserver(schedule);
    material.observe(root, { attributes: true, attributeFilter: ["data-vibrancy"] });
    return () => {
      scroller.removeEventListener("scroll", schedule);
      resize?.disconnect();
      material.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
      apply(null, new Map());
    };
  }, []);
  return <span ref={ref} hidden />;
}
