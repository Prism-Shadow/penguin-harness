/**
 * Keeps a control where it is on the screen while a change it makes resizes the page: the hand
 * that pressed one of its options still rests on that option, and can press the next one.
 *
 * The page's own scroller takes up what it can, in the frame of the change and in those that
 * follow: the sidebar beside the page takes a moment to reach its new width. What it cannot (a page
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

/** How long the page around the control may take to reach its new size. */
const SETTLES = 1000;

/** The middle of what the pointer rests on. */
function middle(el: Element): [number, number] {
  const box = el.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

export function useHoldInPlace(
  control: RefObject<HTMLElement | null>,
): (change: () => void) => void {
  /** Lets the page go; set while it is held. */
  const release = useRef<(() => void) | null>(null);
  /** The next frame's correction. */
  const next = useRef(0);
  useEffect(() => () => release.current?.(), []);
  return useCallback(
    (change) => {
      const el = control.current;
      const frame = el?.closest<HTMLElement>(FRAME);
      const column = frame?.firstElementChild;
      if (!el || !frame || !(column instanceof HTMLElement)) return change();
      cancelAnimationFrame(next.current);
      // The option that was pressed: the control's own width may change around it.
      const pressed = [...el.children].find((option) => option.matches(":hover")) ?? el;
      let [x, y] = offsetOf(column);
      const [left, top] = middle(pressed);
      flushSync(change);
      column.style.transition = "none";
      column.style.translate = `${x}px ${y}px`;
      const hold = () => {
        const [nowLeft, nowTop] = middle(pressed);
        const scroll = frame.scrollTop - y + nowTop - top;
        frame.scrollTop = Math.max(0, scroll);
        x += left - nowLeft;
        y = frame.scrollTop - scroll;
        column.style.translate = `${x}px ${y}px`;
      };
      hold();
      if (!el.matches(":hover")) {
        column.style.translate = "";
        return;
      }
      const until = performance.now() + SETTLES;
      const follow = () => {
        hold();
        if (performance.now() < until) next.current = requestAnimationFrame(follow);
      };
      next.current = requestAnimationFrame(follow);
      if (release.current !== null) return;
      const go = () => {
        cancelAnimationFrame(next.current);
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
