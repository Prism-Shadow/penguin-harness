/**
 * How far a section has come as it passes the screen: 0 to 1, a pure function of where its box is,
 * so scrolling back plays it back.
 */
import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "../reduced-motion";
import { onScrollFrame } from "./ticker";

/** A box in the viewport, and the viewport's height. */
export type Progress = (box: { top: number; height: number }, screen: number) => number;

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
