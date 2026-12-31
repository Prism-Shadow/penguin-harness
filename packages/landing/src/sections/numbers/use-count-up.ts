/**
 * Counts the figures up once, when they first come into view. React always renders the final
 * readings; the count only writes over them, so they stand complete without it: before it is
 * armed, under reduced motion, in print, and when the reader arrives from further down.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { onScrollFrame } from "../../lib/flight/ticker";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { COUNT_MS, readingAt } from "./count";
import type { Figure } from "./count";

/** The count starts once the figures stand this far up from the bottom of the screen. */
const START_AT = 0.88;

export function useCountUp<T extends HTMLElement>(figures: readonly Figure[]) {
  const ref = useRef<T | null>(null);
  const reduced = usePrefersReducedMotion();
  const progress = useRef(1);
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
    if (!element || reduced || element.getBoundingClientRect().top < 0) return;
    let started: number | null = null;
    let stop = () => {};
    const to = (value: number) => {
      progress.current = value;
      write();
    };
    const finish = () => {
      stop();
      to(1);
    };
    to(0);
    stop = onScrollFrame((now) => {
      const { top, bottom } = element.getBoundingClientRect();
      if (bottom < 0) return finish();
      if (started === null) {
        if (top > window.innerHeight * START_AT) return;
        started = now;
      }
      if (now - started >= COUNT_MS) return finish();
      to((now - started) / COUNT_MS);
      return true;
    });
    window.addEventListener("beforeprint", finish);
    return () => {
      window.removeEventListener("beforeprint", finish);
      finish();
    };
  }, [reduced, write]);

  return ref;
}
