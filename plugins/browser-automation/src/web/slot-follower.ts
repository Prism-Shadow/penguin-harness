/**
 * Tells the browser layer when the slot on screen may have moved, so it lays the page over it
 * again. The layer cannot look in every frame for as long as a page is on screen: an app that asks
 * for frames never comes to rest.
 *
 * What moves a slot is announced in one of these ways, and each of them places the page in the
 * frame it happens in:
 *
 * - its size, or that of a box that clips it, changes (a dock's edge dragged, a window resized);
 * - a box around it scrolls, or the window is resized;
 * - a transition or an animation starts on a box around it (a dock sliding open);
 * - a box around it becomes inert, or stops being so (a cover over the dock's panels).
 *
 * Whatever else moves it is seen by an observer of its place, in the frame after. From the first
 * sign on, the page is placed in every frame until the slot has stood still for `REST_MS` and
 * nothing around it is in motion any more; then no frame is asked for.
 */

/** How long a slot has to stand still before frames are no longer asked for (ms). */
export const REST_MS = 300;
/** How much of the slot is watched around a corner of it, at most (px each way). */
const CORNER_PX = 100;

export interface FollowedSlot {
  element: HTMLElement;
  /** The boxes that clip it (slot-registry.ts). */
  clips: readonly HTMLElement[];
  /** Surfaces that may lie over it: their motion changes what of the slot is in view. */
  covers: () => readonly Element[];
}

/** Whether an animation or a transition runs on one of these boxes. */
function inMotion(boxes: readonly Element[]): boolean {
  return boxes.some((box) =>
    box.getAnimations().some((animation) => animation.playState === "running"),
  );
}

function ancestorsOf(element: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    found.push(node);
  }
  return found;
}

/**
 * Watches one slot and calls `place` when it may have moved; `place` says whether anything on
 * screen changed by it. The returned function stops watching.
 */
export function followSlot(slot: FollowedSlot, place: () => boolean): () => void {
  const around = ancestorsOf(slot.element);
  let frame = 0;
  let stillSince = 0;
  /** At rest: one for each corner that is watched. */
  let watches: IntersectionObserver[] = [];
  const stopWatching = () => {
    for (const watch of watches) watch.disconnect();
    watches = [];
  };

  const tick = (now: number) => {
    frame = 0;
    if (place()) stillSince = now;
    if (now - stillSince < REST_MS || inMotion(around) || inMotion(slot.covers())) {
      frame = requestAnimationFrame(tick);
    } else {
      watchPlace();
    }
  };

  /** Places the page in each frame from now on, until the slot rests. */
  const wake = () => {
    stillSince = performance.now();
    if (frame !== 0) return;
    stopWatching();
    frame = requestAnimationFrame(tick);
  };
  /** The same for a change that arrives after this frame's callbacks have run. */
  const wakeNow = () => {
    place();
    wake();
  };

  /**
   * Reports the slot as soon as its corner is not at (`x`, `y`) any more. What is observed is a
   * square around that point, a quarter of it covered by the slot: any step of the corner changes
   * how much. `share` is what the slot has of itself in there, once that is known.
   */
  const watchCorner = (box: DOMRect, x: number, y: number, share?: number) => {
    const { clientWidth, clientHeight } = document.documentElement;
    const reach = Math.min(CORNER_PX, box.width / 2, box.height / 2);
    const margins = [y - reach, clientWidth - x - reach, clientHeight - y - reach, x - reach];
    let first = true;
    const watch = new IntersectionObserver(
      (entries) => {
        const seen = entries.at(-1);
        // A report may still be on its way when the watch is over.
        if (seen === undefined || !watches.includes(watch)) return;
        const { left, top } = seen.boundingClientRect;
        const there = Math.abs(left - box.left) < 1 && Math.abs(top - box.top) < 1;
        if (!there || !first || (share !== undefined && seen.intersectionRatio !== share)) {
          wake();
          return;
        }
        first = false;
        if (share !== undefined) return;
        watch.disconnect();
        watches = watches.filter((one) => one !== watch);
        watchCorner(box, x, y, seen.intersectionRatio);
      },
      {
        rootMargin: margins.map((margin) => `${-Math.round(margin)}px`).join(" "),
        // Less than that share, or more.
        threshold: share === undefined ? 0 : [share * 0.999, Math.min(1, share * 1.001 + 1e-6)],
      },
    );
    watch.observe(slot.element);
    watches.push(watch);
  };
  /** Two corners, as a box around the slot may cut one of them off. */
  const watchPlace = () => {
    const box = slot.element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    watchCorner(box, box.left, box.top);
    watchCorner(box, box.right, box.bottom);
  };

  const sizes = new ResizeObserver(wakeNow);
  sizes.observe(slot.element);
  for (const clip of slot.clips) sizes.observe(clip);

  const covered = new MutationObserver(wakeNow);
  for (const box of around) covered.observe(box, { attributeFilter: ["inert"] });

  const onAround = (event: Event) => {
    if (event.target === document || around.includes(event.target as HTMLElement)) wake();
  };
  const events = ["scroll", "transitionrun", "animationstart"] as const;
  for (const name of events) {
    document.addEventListener(name, onAround, { capture: true, passive: true });
  }
  window.addEventListener("resize", wake);
  wake();

  return () => {
    cancelAnimationFrame(frame);
    stopWatching();
    sizes.disconnect();
    covered.disconnect();
    for (const name of events) document.removeEventListener(name, onAround, { capture: true });
    window.removeEventListener("resize", wake);
  };
}
