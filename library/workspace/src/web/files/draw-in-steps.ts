/**
 * Draws a panel that has all it shows from its first render in steps, while a conversation arrives
 * (page-workspace/page-switch.ts), so that a long file or list does not hold up the click: first
 * its frame and the rows in view, and once the page has been seen the file, then all rows.
 */
import { startTransition, useLayoutEffect, useState, type RefObject } from "react";
import { pageWaits, subscribePageWaits } from "../page-waits";

const FILE = 1;
const WHOLE = 2;

/** Whether the file, and all rows, of a panel in `root` are to be drawn. `on`: it has them already. */
export function useDrawnInSteps(root: RefObject<HTMLElement | null>, on: boolean) {
  const [drawn, setDrawn] = useState(on ? 0 : WHOLE);
  useLayoutEffect(() => {
    if (drawn === WHOLE) return;
    if (drawn === 0 && !root.current?.closest('[data-page-switch="conversation"]'))
      return setDrawn(WHOLE);
    let frame = 0;
    const next = () => {
      if (pageWaits()) return;
      stop();
      // The page is seen in the coming frame, or in this one: by the second it is painted.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => startTransition(() => setDrawn(drawn + 1)));
      });
    };
    const stop = subscribePageWaits(next);
    next();
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [root, drawn]);
  return { file: drawn >= FILE, whole: drawn >= WHOLE };
}
