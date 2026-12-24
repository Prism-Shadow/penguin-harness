/**
 * Draws a panel that has all it shows from its first render in a few commits, so that no single
 * frame carries the whole of it. That is only while a conversation arrives behind the one that
 * still stands (page-workspace/page-switch.ts):
 *
 * - The panel's frame comes with the page and its list in the next frame, both unseen: the switch
 *   waits for them by `UNDRAWN`, no longer than for the messages.
 * - The file comes once the page has been seen. A click is answered by the page, and a long file
 *   must not hold it up.
 *
 * Anywhere else the panel is there whole before the next paint.
 */
import { startTransition, useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { pageWaits, subscribePageWaits, UNDRAWN } from "../page-waits";

const LIST = 1;
const FILE = 2;

/**
 * Whether the list and the file of a panel in `root` are to be drawn, and the mark for its element
 * until the list is. `on`: the panel has what it shows from its first render.
 */
export function useDrawnInSteps(root: RefObject<HTMLElement | null>, on: boolean) {
  const [drawn, setDrawn] = useState(on ? 0 : FILE);
  useLayoutEffect(() => {
    if (drawn === FILE) return;
    if (!root.current?.closest('[data-page-switch="conversation"]')) return setDrawn(FILE);
    let frame = 0;
    if (drawn === LIST) {
      const file = () => {
        // The frame after the one the page is seen in: that one is painted by then.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => startTransition(() => setDrawn(FILE)));
        });
      };
      const stop = subscribePageWaits(() => {
        if (pageWaits()) return;
        stop();
        file();
      });
      if (!pageWaits()) {
        stop();
        file();
      }
      return () => {
        stop();
        cancelAnimationFrame(frame);
      };
    }
    const list = () => setDrawn(LIST);
    // The wait ends inside an effect or at the start of a frame: a microtask is before its paint.
    const stop = subscribePageWaits(() => {
      if (!pageWaits()) queueMicrotask(() => flushSync(list));
    });
    frame = requestAnimationFrame(() => {
      if (pageWaits()) startTransition(list);
      else flushSync(list);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [root, drawn]);
  return {
    list: drawn >= LIST,
    file: drawn >= FILE,
    mark: drawn < LIST ? { [UNDRAWN]: "" } : null,
  };
}
