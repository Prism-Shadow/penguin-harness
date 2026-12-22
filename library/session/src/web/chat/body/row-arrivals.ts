/**
 * Rows appended to an open work group (a "Thinking", then a "Read src/rag.ts" under "Running")
 * arrive as the kit's list rows do (MotionList's enter, DESIGN.md §Motion): the new row fades in
 * on effects.default while the list opens to its new height on spatial.default, so the group and
 * what follows it in the transcript glide down instead of jumping. The row is laid out at its
 * place from the first frame; only the list's box moves, its overflow clipped meanwhile.
 *
 * It runs on the kit's Web Animations primitives rather than a `MotionList` of `MotionItem`s: a
 * running group re-renders its rows on every streamed chunk, and a motion layout item measures
 * itself on every one of those renders, where this measures once per appended row.
 *
 * Only a row added while the list is open and was already drawn arrives: a group that mounts (a
 * conversation loaded, a switch back), opens, or changes rows while folded shows them settled.
 * Under reduced motion the list takes its height at once and the row keeps a plain fade
 * (effects.fast, the kit's `fadeIn`). Content growing inside a row (a streaming thought) is not
 * an arrival and does not animate.
 */
import { useEffect, useLayoutEffect, useRef, type Key, type RefObject } from "react";
import { fadeIn, holdClip, prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

export function useRowArrivals(
  ref: RefObject<HTMLElement | null>,
  keys: readonly Key[] | undefined,
  open: boolean,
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
  const latest = useRef(keys);
  latest.current = keys;
  const signature = keys?.join("\u0000");
  useLayoutEffect(() => {
    const el = ref.current;
    const before = drawn.current;
    const keys = latest.current;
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
    if (prefersReducedMotion(el)) return;
    const timing = timingOf(el, "spatial-default");
    if (!timing.duration) return;
    // Mid-glide, from the height drawn now; at rest, from the last one laid out.
    const from = gliding.current ? el.getBoundingClientRect().height : height.current;
    gliding.current?.cancel();
    const to = el.getBoundingClientRect().height;
    if (!from || Math.abs(to - from) <= 0.5) return;
    const release = holdClip(el);
    const glide = el.animate({ height: [`${from}px`, `${to}px`] }, timing);
    gliding.current = glide;
    const done = () => {
      release();
      if (gliding.current === glide) gliding.current = null;
      height.current = el.getBoundingClientRect().height;
    };
    glide.addEventListener("finish", done);
    glide.addEventListener("cancel", done);
    // `signature` stands for the keys (read through `latest`): a new array of the same rows is no
    // change.
  }, [ref, signature, open]);
}
