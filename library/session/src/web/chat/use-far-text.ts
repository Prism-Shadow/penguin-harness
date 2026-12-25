/**
 * Lays out only the part of the conversation that is near the view while its width changes (an edge
 * dragged, the sidebar folding, the window pulled). The rest keeps the height it had until the
 * width rests; packages/ui has the rules (far-blocks.ts), as the open file goes by them too.
 *
 * What is left out is a block inside a reply: a paragraph, a list, a table. A reply's first and last
 * blocks never are: their margins reach out of the reply, and set how far the next row is from it.
 *
 * The text in view stays put without anything done here. A conversation that is followed is put at
 * its end by whoever hears its height change, and in one that is read further up the browser holds
 * the text. Where a browser can't, all of it is laid out at every width.
 */
import { leaveFarTextOut } from "@prismshadow/penguin-web/internal";
import { useLayoutEffect, type RefObject } from "react";

const BLOCKS = '[data-stream-block] [data-slot="markdown"] > :not(:first-child):not(:last-child)';

export function useFarText(scrollRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box === null || typeof ResizeObserver === "undefined") return;
    if (!globalThis.CSS?.supports("overflow-anchor", "auto")) return;
    const far = leaveFarTextOut(box, () => box.querySelectorAll(BLOCKS));
    let width = 0;
    const observer = new ResizeObserver(() => {
      const now = box.clientWidth;
      // A hidden page has no width, and comes back to the one it had.
      if (now === 0 || now === width) return;
      width = now;
      far.sized();
    });
    observer.observe(box);
    box.addEventListener("scroll", far.scrolled, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", far.scrolled);
      far.release();
    };
  }, [scrollRef]);
}
