/**
 * How far a section has come as it passes the screen: 0 to 1, a pure function of where its box is,
 * so scrolling back plays it back.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "../reduced-motion";
import { onScrollFrame } from "./ticker";

/** A box in the viewport, and the viewport's height. */
export type Progress = (box: { top: number; height: number }, screen: number) => number;

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** From the box's first line entering at the bottom to its last line leaving at the top. */
export const passing: Progress = ({ top, height }, screen) =>
  clamp01((screen - top) / (screen + height));

/** From the box's top entering at the bottom until it stands at `until` of the screen's height. */
export const entering =
  (until = 0.35): Progress =>
  ({ top }, screen) =>
    clamp01((screen - top) / (screen * (1 - until)));

/**
 * For a tall track with a sticky stage one screen high in it: 0 when the stage begins to hold, 1
 * when it lets go. The ref goes on the track.
 */
export const pinned: Progress = ({ top, height }, screen) =>
  height <= screen ? Number(top <= 0) : clamp01(-top / (height - screen));

/**
 * Calls `onChange` with the progress of the element the returned ref is put on, whenever it has
 * changed. For styles written straight to the DOM: it renders nothing. Under reduced motion it is
 * called once, with 1.
 */
export function useSectionProgress<T extends HTMLElement>(
  progress: Progress,
  onChange: (value: number, element: T) => void,
) {
  const ref = useRef<T | null>(null);
  const reduced = usePrefersReducedMotion();
  const latest = useRef({ progress, onChange });
  useEffect(() => {
    latest.current = { progress, onChange };
  });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (reduced) {
      latest.current.onChange(1, element);
      return;
    }
    let last = -1;
    return onScrollFrame(() => {
      const now = latest.current;
      const value = now.progress(element.getBoundingClientRect(), window.innerHeight);
      if (value === last) return;
      last = value;
      now.onChange(value, element);
    });
  }, [reduced]);
  return ref;
}

/**
 * The same progress as one of `count` steps, 0 to `count - 1`: it renders only when the step
 * changes. Under reduced motion it is the last step, so the finished picture stands.
 */
export function useSectionStep<T extends HTMLElement>(progress: Progress, count: number) {
  const [step, setStep] = useState(0);
  const onChange = useCallback(
    (value: number) => setStep(Math.min(count - 1, Math.floor(value * count))),
    [count],
  );
  const ref = useSectionProgress<T>(progress, onChange);
  return { ref, step };
}
