/**
 * Keeps a control where it is on the screen while a change it makes resizes the page: the hand
 * that pressed one of its options still rests on that option, and can press the next one.
 *
 * The page's own scroller takes up what it can, in the frame of the change. What it cannot (a page
 * at its top has nothing above to scroll back to, and none scrolls sideways) is held as an offset
 * of the page's column, which glides home once the pointer has left the control.
 */
import { useCallback, useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

/** The scroller of the page the control is on, and the column in it that is offset. */
const FRAME = "[data-slot=page-frame]";
const HOME = "translate var(--duration-spring-spatial-default) var(--ease-spring-spatial-default)";

/** The column's offset as it is drawn now, which is between two values while it glides. */
function offsetOf(column: HTMLElement): [number, number] {
  const [x = 0, y = 0] = getComputedStyle(column).translate.split(" ").map(parseFloat);
  return [x || 0, y || 0];
}

/** Where the control's middle is: its options grow and shrink about it, under the pointer. */
const middle = (box: DOMRect): number => box.top + box.height / 2;

export function useHoldInPlace(
  control: RefObject<HTMLElement | null>,
): (change: () => void) => void {
  /** Lets the page go; set while it is held. */
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);
  return useCallback(
    (change) => {
      const el = control.current;
      const frame = el?.closest<HTMLElement>(FRAME);
      const column = frame?.firstElementChild;
      if (!el || !frame || !(column instanceof HTMLElement)) return change();
      const [x, y] = offsetOf(column);
      const before = el.getBoundingClientRect();
      flushSync(change);
      column.style.transition = "none";
      column.style.translate = `${x}px ${y}px`;
      const after = el.getBoundingClientRect();
      const top = frame.scrollTop - y + middle(after) - middle(before);
      frame.scrollTop = Math.max(0, top);
      if (!el.matches(":hover")) {
        column.style.translate = "";
        return;
      }
      column.style.translate = `${x + before.right - after.right}px ${frame.scrollTop - top}px`;
      if (release.current !== null) return;
      const go = () => {
        el.removeEventListener("pointerleave", go);
        release.current = null;
        column.style.transition = HOME;
        column.style.translate = "";
      };
      el.addEventListener("pointerleave", go);
      release.current = go;
    },
    [control],
  );
}
