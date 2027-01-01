/**
 * The stage of the first screen and the RSI Loop: one field of points behind both, held at the
 * screen's size while the page scrolls over it. Light on black in the dark theme, ink on paper in
 * the light one.
 */
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useSiteTheme } from "@prismshadow/penguin-ui/site";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { onScrollFrame } from "../../lib/scroll/ticker";
import { Director } from "./director";
import "./stage.css";

const StageContext = createContext<Director | null>(null);

/** The stage's director; null until its canvas is there, and where there is no stage. */
export const useStage = () => useContext(StageContext);

export function Stage({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const still = usePrefersReducedMotion();
  const { dark } = useSiteTheme();
  const [director, setDirector] = useState<Director | null>(null);
  const [takes, setTakes] = useState(0);

  useEffect(() => {
    // A canvas gives one context for its whole life: every director gets a fresh one.
    const [host, surface] = [sky.current!, document.createElement("canvas")];
    host.replaceChildren(surface);
    const made = new Director(host, surface, still);
    setDirector(made);
    // A phone short of memory takes the context back. Asked for again, but not for ever.
    const lost = () => setTakes((n) => Math.min(n + 1, 3));
    surface.addEventListener("webglcontextlost", lost);
    const size = new ResizeObserver(() => made.resize());
    size.observe(host);
    let seen = false;
    const play = () => (seen && !document.hidden ? made.start() : made.stop());
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry?.isIntersecting === true;
      play();
    });
    watch.observe(stage.current!);
    document.addEventListener("visibilitychange", play);
    const scrolled = still ? onScrollFrame(() => made.redraw()) : undefined;
    return () => {
      surface.removeEventListener("webglcontextlost", lost);
      scrolled?.();
      document.removeEventListener("visibilitychange", play);
      watch.disconnect();
      size.disconnect();
      made.dispose();
      setDirector(null);
    };
  }, [still, takes]);

  useEffect(() => director?.setPaper(!dark), [director, dark]);

  return (
    <StageContext value={director}>
      <div ref={stage} className="stage">
        <div className="stage-sky" aria-hidden="true">
          <div ref={sky} className="stage-view" />
        </div>
        <div className="stage-set">{children}</div>
      </div>
    </StageContext>
  );
}
