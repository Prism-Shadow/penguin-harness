/**
 * Whether a picture has come into view, for the one motion it makes on arriving. It counts as
 * arrived from the start unless it is still below the screen: without the observer, under reduced
 * motion, in print and for a reader who comes from further down, it stands finished.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./reduced-motion";

export function useArrival<T extends HTMLElement>(share = 0.3) {
  const ref = useRef<T | null>(null);
  const still = usePrefersReducedMotion();
  const [arrived, setArrived] = useState(true);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || still || !("IntersectionObserver" in window)) return;
    if (element.getBoundingClientRect().top < window.innerHeight) return;
    setArrived(false);
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setArrived(true);
        watch.disconnect();
      },
      { threshold: share },
    );
    watch.observe(element);
    return () => {
      watch.disconnect();
      setArrived(true);
    };
  }, [still, share]);
  return { ref, arrived };
}
