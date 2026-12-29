/**
 * While the conversation's width changes, only what is near the view is laid out; the rest keeps
 * its height until the width rests (far-blocks.ts in packages/ui). A reply's first and last blocks
 * always are: their margins reach out of it. The browser keeps the text in view where it is.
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
