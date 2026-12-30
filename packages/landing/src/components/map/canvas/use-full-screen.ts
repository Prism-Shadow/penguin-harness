/**
 * An element over the whole screen: laid over the page at once, and in the browser's own full
 * screen where it has one. Its Esc key is asked for, so that the page can use it first.
 */
import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";

/** Only some browsers have it. */
type Keyboard = { lock?(keys: string[]): Promise<void> };

export function useFullScreen(element: RefObject<HTMLElement | null>): [boolean, () => void] {
  const [full, setFull] = useState(false);
  const toggle = useCallback(() => {
    if (full) {
      if (document.fullscreenElement) void document.exitFullscreen();
      setFull(false);
      return;
    }
    setFull(true);
    const refused = () => undefined;
    element.current!.requestFullscreen?.().then(() => {
      const { keyboard } = navigator as Navigator & { keyboard?: Keyboard };
      keyboard?.lock?.(["Escape"]).catch(refused);
    }, refused);
  }, [element, full]);
  useEffect(() => {
    if (!full) return;
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    const { style } = document.documentElement;
    style.overflow = "hidden";
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      style.overflow = "";
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [full]);
  return [full, toggle];
}
