/**
 * A step that joins an open group fades in at its place. While the run goes, or the transcript
 * stands at its end, the list takes its new height at once: the step lands at the edge the view
 * follows, and a glide would lay out all of the transcript in every frame. Only in a settled group
 * that is read further up what follows glides down.
 * Not the kit's MotionList: its items measure themselves in every render, and a running group
 * renders with every chunk. A group that mounts, opens or changes while folded shows its steps
 * settled.
 */
import { useEffect, useLayoutEffect, useRef, type Key, type RefObject } from "react";
import { fadeIn, holdClip, prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

/** How near its end a transcript counts as at the bottom (stream-follow.ts resumes there). */
const NEAR_BOTTOM_PX = 80;

/** Whether the transcript around `el` was at its bottom before `el` grew by `grown`. */
function wasAtBottom(el: HTMLElement, grown: number): boolean {
  const view = el.closest<HTMLElement>('[data-slot="message-scroller-viewport"]');
  if (view === null) return false;
  return view.scrollHeight - grown - view.scrollTop - view.clientHeight < NEAR_BOTTOM_PX;
}

export function useRowArrivals(
  ref: RefObject<HTMLElement | null>,
  keys: readonly Key[] | undefined,
  open: boolean,
  /** Whether the group's run is live. */
  live: boolean,
): void {
  // The keys the list last drew while open, and its height as last laid out (kept by a resize
  // observer while no glide runs, so reading it costs no layout).
  const drawn = useRef<ReadonlySet<Key> | null>(null);
  const height = useRef(0);
  const gliding = useRef<Animation | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!open || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      if (gliding.current) return;
      const box = entries[0]?.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height;
      if (box > 0) height.current = box;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, open]);
  const latest = useRef({ keys, live });
  latest.current = { keys, live };
  const signature = keys?.join("\u0000");
  useLayoutEffect(() => {
    const el = ref.current;
    const before = drawn.current;
    const { keys, live } = latest.current;
    if (!el || !open || keys === undefined) {
      drawn.current = null;
      return;
    }
    drawn.current = new Set(keys);
    if (before === null || typeof el.animate !== "function") return;
    const added = new Set(keys.filter((key) => !before.has(key)).map(String));
    if (added.size === 0) return;
    for (const row of el.children) {
      if (row instanceof HTMLElement && added.has(row.dataset.rowKey ?? "")) fadeIn(row);
    }
    if (live || prefersReducedMotion(el)) {
      // A glide begun before the run came back ends here, and its clip with it.
      gliding.current?.cancel();
      return;
    }
    const timing = timingOf(el, "spatial-default");
    if (!timing.duration) return;
    // Mid-glide, from the height drawn now; at rest, from the last one laid out.
    const from = gliding.current ? el.getBoundingClientRect().height : height.current;
    gliding.current?.cancel();
    const to = el.getBoundingClientRect().height;
    if (!from || Math.abs(to - from) <= 0.5 || wasAtBottom(el, to - from)) return;
    const release = holdClip(el);
    const glide = el.animate({ height: [`${from}px`, `${to}px`] }, timing);
    gliding.current = glide;
    const done = () => {
      release();
      // Cancelled for the glide that replaced it: that one keeps the height.
      if (gliding.current !== glide) return;
      gliding.current = null;
      height.current = el.getBoundingClientRect().height;
    };
    glide.addEventListener("finish", done);
    glide.addEventListener("cancel", done);
    // `signature` stands for the keys (read through `latest`): a new array of the same rows is no
    // change.
  }, [ref, signature, open]);
}
