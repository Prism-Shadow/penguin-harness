import { useLayoutEffect, useState, type RefObject } from "react";

/** Below this the bar has no room for a long hint beside the model's name; root ems, so the reader's text size counts. */
const NARROW_REM = 36;

/** Whether the composer (its stack) is narrow, measured on itself: a phone, or a chat beside a wide dock. */
export function useNarrowComposer(stackRef: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useLayoutEffect(() => {
    const stack = stackRef.current;
    if (stack === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      // A hidden page measures nothing; it keeps what it had.
      if (width > 0) {
        setNarrow(width < NARROW_REM * parseFloat(getComputedStyle(document.documentElement).fontSize));
      }
    });
    observer.observe(stack);
    return () => observer.disconnect();
  }, [stackRef]);
  return narrow;
}
