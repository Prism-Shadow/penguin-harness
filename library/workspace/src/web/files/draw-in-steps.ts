/**
 * Draws a panel that has all it shows from its first render in a few commits, unseen, so that no
 * single frame carries the whole of it. That is only while a conversation arrives behind the one
 * that still stands (page-workspace/page-switch.ts), which waits for the panel by `UNDRAWN`.
 * Anywhere else, and when that wait ends early, the panel is there whole before the next paint.
 */
import { startTransition, useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { pageWaits, subscribePageWaits, UNDRAWN } from "../page-workspace/page-switch";

/** How many of `steps` parts to draw, and the mark for the panel's element, `root`, until then. */
export function useDrawnInSteps(root: RefObject<HTMLElement | null>, steps: number, on: boolean) {
  const [drawn, setDrawn] = useState(on ? 0 : steps);
  useLayoutEffect(() => {
    if (drawn === steps) return;
    const whole = () => setDrawn(steps);
    if (!root.current?.closest('[data-page-switch="conversation"]')) return whole();
    // The wait ends inside an effect or at the start of a frame: a microtask is before its paint.
    const stop = subscribePageWaits(() => {
      if (!pageWaits()) queueMicrotask(() => flushSync(whole));
    });
    const frame = requestAnimationFrame(() => {
      if (pageWaits()) startTransition(() => setDrawn(drawn + 1));
      else flushSync(whole);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [root, steps, drawn]);
  return { drawn, mark: drawn < steps ? { [UNDRAWN]: "" } : null };
}
