/**
 * Holds a surface back until the pictures in it have arrived, so its icons paint with it rather
 * than a beat later: the App Center's grid and the dock's start page, whose app icons are image
 * files fetched the first time they are drawn (the kit's `AppIcon`).
 *
 * While `armed`, the hook looks at the `<img>`s under `ref` before the first paint: when every one
 * is already loaded (the cache, a warm-up) it settles at once, in the same frame; otherwise it
 * settles when the last one loads or fails, or after `capMs`, whichever is first, so a slow or a
 * broken file never holds the surface for long. Once settled it stays settled: images that come
 * later (a new app, a search) draw as they arrive, over their tile's own colour.
 */
import { useLayoutEffect, useState, type RefObject } from "react";

export function useImagesSettled(
  ref: RefObject<HTMLElement | null>,
  armed: boolean,
  capMs = 400,
): boolean {
  const [settled, setSettled] = useState(false);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!armed || settled || root === null) return;
    const pending = [...root.querySelectorAll("img")].filter((img) => !img.complete);
    if (pending.length === 0) {
      setSettled(true);
      return;
    }
    let left = pending.length;
    const done = () => {
      left -= 1;
      if (left === 0) setSettled(true);
    };
    for (const img of pending) {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
    const timer = setTimeout(() => setSettled(true), capMs);
    return () => {
      clearTimeout(timer);
      for (const img of pending) {
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
      }
    };
  }, [ref, armed, settled, capMs]);
  return settled;
}
