/**
 * The job told by the clock, for a screen where the picture is not held for the scroll: once, when
 * the cards come into view. A picture that is on screen from the start, or under reduced motion,
 * stays finished, as it is in the page's first paint.
 */
import { useEffect, useRef, useState } from "react";
import { ALL_BEATS, BEATS } from "../../lib/loop-story";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";

/** How long each beat is looked at, in ms; marks come quickly one after the other. */
const LOOK = { try: 1100, score: 320, improve: 1500, retest: 1000, marks: 320, better: 0 };

export function useBeats(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [beats, setBeats] = useState<number>(ALL_BEATS);
  const playing = on && !reduced;
  useEffect(() => {
    const element = ref.current;
    if (!playing || !element || !("IntersectionObserver" in window)) return;
    if (element.getBoundingClientRect().top < window.innerHeight) return;
    let timer = 0;
    setBeats(0);
    const play = (beat: number) => {
      setBeats(beat);
      const name = BEATS[beat - 1];
      const next = beat === 0 ? 600 : LOOK[name!] + (BEATS[beat] === name ? 0 : 500);
      if (beat < ALL_BEATS) timer = window.setTimeout(() => play(beat + 1), next);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Also when it is already past: a jump down the page leaves no half-told story behind.
        if (!entry || (!entry.isIntersecting && entry.boundingClientRect.top > 0)) return;
        observer.disconnect();
        play(0);
      },
      { threshold: 0.4 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      setBeats(ALL_BEATS);
    };
  }, [playing]);
  return { ref, beats };
}
