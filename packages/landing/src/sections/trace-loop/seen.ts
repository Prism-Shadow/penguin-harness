import { useEffect, useRef, useState } from "react";

/**
 * True from the moment the element is well in view, and from then on: what it starts plays once.
 * Before the scripts run, and where there is no observer, it is true, so the end state is shown.
 */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.7) return;
    setSeen(false);
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Also when it is already past: a jump down the page leaves nothing unfinished behind.
        if (!entry || (!entry.isIntersecting && entry.boundingClientRect.top > 0)) return;
        setSeen(true);
        observer.disconnect();
      },
      { rootMargin: "0px 0px -30% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, seen };
}
