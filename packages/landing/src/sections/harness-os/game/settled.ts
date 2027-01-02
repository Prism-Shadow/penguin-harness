/**
 * When a heavy picture may start and go on: it is mostly on screen, and the visitor is not
 * scrolling. A scroll never waits for it. Once it runs, `light` says whether the machine draws it
 * with ease; then a scroll does not stop it either.
 */
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/** Share of the picture that has to be on screen for a start, and that keeps it going, */
const ENTER = 0.6;
const STAY = 0.15;
/** and how long the page has to have been still, ms. */
const STILL_MS = 180;

export function useSettled(ref: RefObject<Element | null>, light: () => boolean) {
  const [here, setHere] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const isLight = useRef(light);
  useEffect(() => {
    isLight.current = light;
  });

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        const share = entry!.intersectionRatio;
        setHere((was) => share >= (was ? STAY : ENTER));
      },
      { threshold: [0, STAY, ENTER] },
    );
    observer.observe(ref.current!);
    let timer = 0;
    const onScroll = () => {
      if (!isLight.current()) setScrolling(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setScrolling(false), STILL_MS);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, [ref]);

  return here && !scrolling;
}
