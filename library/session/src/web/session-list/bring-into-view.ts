/** The most the list's fade takes at its bottom edge, in root ems (the kit's scroll fade). */
const FADE_REM = 2.5;
/** What stays between a pinned heading, with the rule under it, and the row it was scrolled to. */
const UNDER_HEAD_REM = 0.25;
/** A folder that opens has its height by then. */
const LONGEST_MS = 1000;

/**
 * How far a list has to scroll to show `row` between `top` and `bottom`: the least, 0 when it is
 * there. A row scrolled down to the top keeps `gap` from it.
 */
export function leastScroll(
  row: { top: number; bottom: number },
  view: { top: number; bottom: number; gap: number },
): number {
  const toTop = row.top - view.top - view.gap;
  if (row.top < view.top) return toTop;
  return row.bottom > view.bottom ? Math.min(row.bottom - view.bottom, toTop) : 0;
}

/**
 * Scrolls the sidebar's list the least that shows a row whole, clear of the headings pinned over
 * the list's top and of the fade at its bottom. The row may take a moment to be drawn, and in a
 * folder that is opening the list follows as the folder grows. Only the list itself is scrolled:
 * `scrollIntoView` would also move what holds it, such as the phone's drawer on its way in.
 *
 * `arriving`: the list is new, or folded away as this begins: it is seen in its place from its first
 * frame on the screen, be it this one or a later one.
 */
export function bringIntoView(
  find: () => HTMLElement | null,
  stop: () => boolean,
  arriving = false,
): void {
  const until = performance.now() + LONGEST_MS;
  const step = () => {
    if (stop()) return;
    const row = find();
    // A list that is not shown (the desktop's, on a phone) has no box to scroll in.
    const list = row?.getClientRects().length
      ? row.closest<HTMLElement>('[data-slot="sidebar-content"]')
      : null;
    if (row && list && !follow(row, list)) return;
    if (performance.now() < until) requestAnimationFrame(step);
  };
  // Otherwise not in this frame: the rows are measuring where they stood before the change, and
  // would take the scroll for a move of their own and glide.
  const row = arriving ? find() : null;
  if (!arriving) requestAnimationFrame(step);
  else if (row?.checkVisibility?.() === false) {
    // Still folded away it has nowhere to scroll. The box its rows stand in has its size in the
    // list's first frame; the row itself is skipped for one more (`content-visibility`).
    const back = new ResizeObserver(() => {
      back.disconnect();
      step();
    });
    back.observe(row.closest("[data-session-rows]") ?? row);
  } else step();
}

/** One step of it. Returns whether the row's folder is still opening. */
function follow(row: HTMLElement, list: HTMLElement): boolean {
  const group = row.closest<HTMLElement>("[data-group-key]");
  const head = group?.querySelector<HTMLElement>("[data-session-group-head]");
  const box = list.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const pinned = head ? parseFloat(getComputedStyle(head).top) + head.offsetHeight : 0;
  const by = leastScroll(row.getBoundingClientRect(), {
    top: box.top + pinned,
    bottom: box.bottom - FADE_REM * rem,
    gap: UNDER_HEAD_REM * rem,
  });
  if (by !== 0) {
    list.scrollTop += by;
    // The browser says so only with the next frame. What keeps the list's view in place as the
    // folder grows would take the scroll for one it has to undo.
    list.dispatchEvent(new Event("scroll"));
  }
  return (
    group
      ?.getAnimations?.({ subtree: true })
      .some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity) ===
    true
  );
}
