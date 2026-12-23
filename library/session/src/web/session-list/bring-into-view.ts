/** The most the list's fade takes at its bottom edge, in root ems (the kit's scroll fade). */
const FADE_REM = 2.5;
/** What stays between a pinned heading, with the rule under it, and the row it was scrolled to. */
const UNDER_HEAD_REM = 0.25;
/** A row that is not drawn by then does not come. */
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
 * the list's top and of the fade at its bottom: in one step where its folder stands open, else as
 * far as the folder is open. Only the list itself is scrolled: `scrollIntoView` would also move what
 * holds it, such as the phone's drawer on its way in.
 *
 * `arriving`: the list is new, or folded away as this begins: it is seen in its place from its first
 * frame on the screen, be it this one or a later one. `keep` makes up for what the list has grown by
 * (hold-place.ts). It comes before each scroll: a folder that opens in one frame, as without motion,
 * would else be made up for from the place the list was scrolled to, and pull it past the row.
 */
export function bringIntoView(
  find: () => HTMLElement | null,
  stop: () => boolean,
  { arriving = false, keep }: { arriving?: boolean; keep?: () => void } = {},
): void {
  const until = performance.now() + LONGEST_MS;
  /** The share of the way that is behind the list. */
  let behind = 0;
  /** Whether the row comes down from above the list's top. */
  let down = false;
  const step = () => {
    if (stop()) return;
    const row = find();
    // A list that is not shown (the desktop's, on a phone) has no box to scroll in.
    const list = row?.getClientRects().length
      ? row.closest<HTMLElement>('[data-slot="sidebar-content"]')
      : null;
    if (row && list) {
      const open = openShare(row);
      // Closed again on the way: the reader does not want to see it.
      if (open === null) return;
      if (open > behind) {
        keep?.();
        // Of what is left: the folder may be too short yet for the list to have come all the way.
        down = show(row, list, (open - behind) / (1 - behind), down) < 0 || down;
      }
      behind = Math.max(behind, open);
      if (behind === 1) return;
    }
    // How long a folder takes to open is not for the clock to say: on a busy machine its first
    // frame alone can come after a second.
    if (list || performance.now() < until) requestAnimationFrame(step);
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

/**
 * How far the row's folder is open, 1 when it stands, null when it closes. By the folder's own
 * height: over the window's material a row's box also has an animation that runs with the scrolling
 * and never ends.
 */
function openShare(row: HTMLElement): number | null {
  const panel = row.closest<HTMLElement>('[data-slot="collapsible-content"]');
  if (panel?.hasAttribute("data-closed")) return null;
  if (panel?.hasAttribute("data-starting-style")) return 0;
  const opening = panel
    ?.getAnimations?.()
    .find((a) => a.playState === "running" && (a as CSSTransition).transitionProperty === "height");
  return opening ? Math.min(opening.effect?.getComputedTiming().progress ?? 0, 1) : 1;
}

/**
 * Scrolls the list a `share` of the way to where the row shows, and says how long the way is. A row
 * on its way `down` from above is there only with its gap under the heads: the last frames would
 * leave out what is still missing of it once the row's top is past the edge.
 */
function show(row: HTMLElement, list: HTMLElement, share: number, down: boolean): number {
  const head = row
    .closest("[data-group-key]")
    ?.querySelector<HTMLElement>("[data-session-group-head]");
  const box = list.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const pinned = head ? parseFloat(getComputedStyle(head).top) + head.offsetHeight : 0;
  const gap = UNDER_HEAD_REM * rem;
  const by = leastScroll(row.getBoundingClientRect(), {
    top: box.top + pinned + (down ? gap : 0),
    bottom: box.bottom - FADE_REM * rem,
    gap: down ? 0 : gap,
  });
  if (by === 0) return 0;
  list.scrollTop += by * share;
  // The browser says so only with the next frame. What keeps the list's view in place would take
  // the scroll for one it has to undo.
  list.dispatchEvent(new Event("scroll"));
  return by;
}
