/**
 * An element's own width, for a layout that follows the room it was given rather than the
 * viewport: a panel in a dock, a reader in a dialog. Measured in a layout effect, so the first
 * paint already has it, and again on every resize. 0 means "not measured yet" (and stays so where
 * the engine has no ResizeObserver): a caller treats 0 as unknown, not as zero room.
 *
 * The element may mount after the component does — a page that draws a skeleton until its data
 * arrives, and its measured box only then — so every commit checks which element the ref holds,
 * and a new one is measured and observed from then on.
 *
 * `useMeasuredWidth` renders with every pixel. A component that draws one of a few layouts takes
 * `useElementWidth` and asks it with `useLiveSize`: it renders when its layout changes, not on
 * every frame of a drag.
 */
import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";
import { hasNativeRO } from "../../../lib/native-env";
import { LiveSize, useLiveSize } from "./live-size";

export function useMeasuredWidth(ref: RefObject<HTMLElement | null>): number {
  return useLiveSize(useElementWidth(ref), (width) => width ?? 0);
}

/** The element's width, live: null until measured, then a whole number of pixels. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): LiveSize {
  const [width] = useState(() => new LiveSize());
  const [element, setElement] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (ref.current !== element) setElement(ref.current);
  });

  useLayoutEffect(() => {
    if (element === null) return;
    const measure = () => width.set(Math.round(element.getBoundingClientRect().width));
    if (!hasNativeRO()) measure();
    if (typeof ResizeObserver === "undefined") return;
    let first = true;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const w = entry?.borderBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width;
      const apply = () => (w !== undefined ? width.set(Math.round(w)) : measure());
      // The first size lands before the first paint, so nothing paints at width 0.
      if (first) flushSync(apply);
      else apply();
      first = false;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, width]);

  return width;
}
