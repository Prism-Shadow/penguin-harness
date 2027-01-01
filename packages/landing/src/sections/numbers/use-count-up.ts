/**
 * Counts the figures up from 1 each time the page is loaded, once they can be seen: when they are
 * on the screen and the loading picture has gone. The count is measured in frames that were shown,
 * not by the clock, so a page that is still busy does not swallow its beginning.
 *
 * React always renders the final readings; the count only writes over them. They stand complete
 * under reduced motion and in print.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { useBootGone } from "../../lib/boot";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { COUNT_MS, readingAt } from "./count";
import type { Figure } from "./count";

/** The most one frame moves the count on, however late it comes. */
const LONGEST_FRAME_MS = 50;

export function useCountUp<T extends HTMLElement>(figures: readonly Figure[]) {
  const ref = useRef<T | null>(null);
  const still = usePrefersReducedMotion();
  const clear = useBootGone();
  const progress = useRef(0);
  const shown = useRef(figures);

  const write = useCallback(() => {
    ref.current?.querySelectorAll("[data-count]").forEach((node, index) => {
      const figure = shown.current[index];
      if (!figure) return;
      const reading = readingAt(figure, progress.current);
      if (node.textContent !== reading) node.textContent = reading;
    });
  }, []);

  // A figure that changes under way (the live stars) is counted to its new value.
  useLayoutEffect(() => {
    shown.current = figures;
    write();
  });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (still) progress.current = 1;
    write();
    if (!clear || progress.current === 1) return;
    let frame = 0;
    let last: number | null = null;
    const count = (now: number) => {
      const passed = last === null ? 0 : Math.min(now - last, LONGEST_FRAME_MS);
      last = now;
      progress.current = Math.min(1, progress.current + passed / COUNT_MS);
      write();
      if (progress.current < 1) frame = requestAnimationFrame(count);
    };
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      frame = requestAnimationFrame(count);
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [still, clear, write]);

  return ref;
}
