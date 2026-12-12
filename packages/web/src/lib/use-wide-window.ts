/**
 * "The window is wide enough for a docked column": 1024px and up, the breakpoint below which the
 * conversation's two docks merge into one bottom surface (library/session dock-state.ts). Below
 * it, a panel the app docks on the window's right edge (the download panel) docks at the bottom
 * of the page instead. Live, so narrowing the window moves the panel without a reload.
 */
import { useEffect, useState } from "react";

export const WIDE_WINDOW_QUERY = "(min-width: 1024px)";

function matches(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(WIDE_WINDOW_QUERY).matches;
}

export function useWideWindow(): boolean {
  const [wide, setWide] = useState(matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(WIDE_WINDOW_QUERY);
    setWide(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setWide(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return wide;
}
