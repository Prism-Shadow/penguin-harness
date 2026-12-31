/**
 * How far the page has scrolled through a tall element whose picture stays in place: `enter` from
 * 0, its top at the bottom of the window, to 1, its picture in place; `through` from 0 there to 1,
 * the picture let go again. The scroll is only read, once a frame and only near the element.
 */
import { useEffect, useRef } from "react";

/** The navigation bar the picture stays under. */
const NAV = 57;

export function useScrollThrough<T extends HTMLElement>(
  onScroll: (enter: number, through: number) => void,
  on: boolean,
) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || !on) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const { top, height } = element.getBoundingClientRect();
      const view = window.innerHeight;
      const within = (value: number) => Math.min(1, Math.max(0, value));
      onScroll(
        within((view - top) / Math.max(1, view - NAV)),
        within((NAV - top) / Math.max(1, height - (view - NAV))),
      );
    };
    const ask = () => {
      frame ||= requestAnimationFrame(read);
    };
    const near = new IntersectionObserver(([entry]) => {
      window.removeEventListener("scroll", ask);
      if (entry?.isIntersecting) window.addEventListener("scroll", ask, { passive: true });
      // Once more on the way out, so a fast scroll leaves the picture at its end.
      ask();
    });
    near.observe(element);
    window.addEventListener("resize", ask);
    ask();
    return () => {
      near.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [onScroll, on]);
  return ref;
}
