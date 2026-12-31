/** Lines measured from the cards they join, and measured again whenever the sheet changes. */
import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/** Keep `draw` stable: it is run again when it changes. The svg stands on the sheet itself. */
export function useDrawn<T>(
  draw: (sheet: HTMLElement) => T,
  nothing: T,
): [RefObject<SVGSVGElement | null>, T] {
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState(nothing);
  useLayoutEffect(() => {
    const sheet = svg.current!.parentElement!;
    const show = () => setDrawn(draw(sheet));
    show();
    const observer = new ResizeObserver(show);
    // A tree that unfolds makes the sheet higher; a language makes only a card so.
    for (const at of [sheet, ...sheet.querySelectorAll<HTMLElement>(".cv-card, .bd-tree")])
      observer.observe(at);
    return () => observer.disconnect();
  }, [draw]);
  return [svg, drawn];
}
