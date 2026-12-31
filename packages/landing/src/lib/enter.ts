/**
 * Lets a picture enter once, by itself, when it comes into view (`.look-enter`, `.look-draw` in
 * look.css). What is on the screen when the page opens is simply there, a jump past it leaves
 * nothing hidden, and without scripts or under reduced motion nothing ever waits.
 */
import { useEffect, useRef } from "react";

export function useEnter<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.dataset.enter = "waiting";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry || (!entry.isIntersecting && entry.boundingClientRect.top > 0)) return;
        el.dataset.enter = "in";
        observer.disconnect();
      },
      // The box waits 20 px lower than it lands, so its own offset cannot hide it for good.
      { rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      delete el.dataset.enter;
    };
  }, []);
  return ref;
}
