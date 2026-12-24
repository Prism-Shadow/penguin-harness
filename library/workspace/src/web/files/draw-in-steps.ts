/**
 * Draws a panel that has all it shows from its first render in three commits, while a conversation
 * arrives behind the one that still stands (page-workspace/page-switch.ts):
 *
 * - With the page: the panel's frame, its head, and the rows of its list that are in view.
 * - Once the page has been seen: the open file, then the rows out of view.
 *
 * A click is answered by the page, and neither a long file nor a long list must hold it up.
 * Anywhere else the panel is there whole before the next paint.
 */
import { startTransition, useLayoutEffect, useState, type RefObject } from "react";
import { pageWaits, subscribePageWaits } from "../page-waits";

const FILE = 1;
const WHOLE = 2;

/**
 * Whether the file, and all rows of the list, of a panel in `root` are to be drawn. `on`: the panel
 * has what it shows from its first render.
 */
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
