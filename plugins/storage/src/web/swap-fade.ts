/**
 * Presence for a swap inside boxes that stay (DESIGN.md §Motion): when `key` changes, each box's
 * new contents fade in on the kit's `fadeIn` (effects.default; effects.fast under
 * `prefers-reduced-motion`, where it never moves anything), and what left them goes at once under
 * that fade, so nothing is drawn twice. The first render never animates.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { fadeIn } from "@prismshadow/penguin-kit";

/** Fades the boxes' new contents in whenever `key` changes (never on the first render). */
export function useSwapFade(
  boxes: ReadonlyArray<RefObject<HTMLElement | null> | HTMLElement | null>,
  key: unknown,
): void {
  const last = useRef(key);
  const running = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    for (const a of running.current) a.cancel();
    running.current = [];
    for (const box of boxes) {
      const el = box instanceof HTMLElement || box === null ? box : box.current;
      if (!el || typeof el.animate !== "function") continue;
      const a = fadeIn(el);
      if (a) running.current.push(a);
    }
  });
}
