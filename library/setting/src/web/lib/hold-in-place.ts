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

/** What stays free between the control and the page's edge. */
const EDGE = 16;

/** How far the column may pass the page's edge: less than the margin its cards stand in. */
const MARGIN = 8;

/**
 * The middle of what the pointer rests on, where it comes to rest: a knob that still glides to the
 * place just pressed is measured at the end of that way, not on it.
 */
function middle(el: Element): [number, number] {
  const ways = el.getAnimations().map((way) => ({ way, at: way.currentTime }));
  for (const { way } of ways) {
    const end = Number(way.effect?.getComputedTiming().endTime);
    // Just short of the end, which would finish it.
    if (Number.isFinite(end)) way.currentTime = end - 0.01;
  }
  const box = el.getBoundingClientRect();
  for (const { way, at } of ways) way.currentTime = at;
  return [box.left + box.width / 2, box.top + box.height / 2];
}

export function useHoldInPlace(
  control: RefObject<HTMLElement | null>,
  /** The part the hand is on, by its selector (a slider's knob); the pressed option when left out. */
  part?: string,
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
      const pressed =
        part === undefined
          ? ([...el.children].find((option) => option.matches(":hover")) ?? el)
          : (el.querySelector(part) ?? el);
      let [x, y] = offsetOf(column);
      const [left, top] = middle(pressed);
      flushSync(change);
      column.style.transition = "none";
      column.style.translate = `${x}px ${y}px`;
      const hold = () => {
        const [nowLeft, nowTop] = middle(pressed);
        const scroll = frame.scrollTop - y + nowTop - top;
        frame.scrollTop = Math.max(0, scroll);
        // As far as the whole control stays on the page, its other options are to be pressed too, and
        // no further than the column's own margin: nothing on the page is cut for it.
        const [box, all, page] = [el, column, frame].map((part) => part.getBoundingClientRect());
        if (!box || !all || !page) return;
        const back = Math.max(page.left + EDGE - box.left, page.left - MARGIN - all.left);
        const on = Math.min(page.right - EDGE - box.right, page.right + MARGIN - all.right);
        if (back <= on) x += Math.min(Math.max(left - nowLeft, back), on);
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
      // A page that moves under a hand at rest sends `pointerleave` too: only a hand that moves
      // off the control, or presses beside it, lets go. A new press on the control keeps the page
      // where it is: a knob that is dragged again must not pull the page along.
      const away = (event: PointerEvent) => {
        if (!(event.target instanceof Node && el.contains(event.target))) go();
        else if (event.type === "pointerdown") cancelAnimationFrame(next.current);
      };
      const go = () => {
        cancelAnimationFrame(next.current);
        window.removeEventListener("pointermove", away);
        window.removeEventListener("pointerdown", away);
        document.documentElement.removeEventListener("pointerleave", go);
        release.current = null;
        column.style.transition = HOME;
        column.style.translate = "";
      };
      window.addEventListener("pointermove", away);
      window.addEventListener("pointerdown", away);
      document.documentElement.addEventListener("pointerleave", go);
      release.current = go;
    },
    [control, part],
  );
}
