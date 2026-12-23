/**
 * Holds a surface back until the pictures in it that are still fetched have arrived, so they paint
 * with it rather than a beat later: the App Center's grid and the dock's start page. Our own apps'
 * icons are inlined (lib/app-icons-inline.ts) and never held for; a plugin's drawing or a third
 * party's picture is a file fetched the first time it is drawn (the kit's `AppIcon`).
 *
 * While `armed`, the hook looks at the `<img>`s under `ref` before the first paint: when every one
 * is already loaded (the cache, a warm-up) the surface stays as it was drawn, and is not drawn a
 * second time; otherwise it is held until the last one loads or fails, or for `capMs`, whichever
 * is first, so a slow or a broken file never holds the surface for long. Once settled it stays settled: images that come
 * later (a new app, a search) draw as they arrive, over their tile's own colour.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export function useImagesSettled(
  ref: RefObject<HTMLElement | null>,
  armed: boolean,
  capMs = 400,
): boolean {
  const [held, setHeld] = useState(false);
  const settled = useRef(false);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!armed || settled.current || root === null) return;
    // An inlined picture (a `data:` URL, our own apps' icons) is in the page already: it paints
    // with the surface and is never waited for.
    const pending = [...root.querySelectorAll("img")].filter(
      (img) => !img.complete && !img.src.startsWith("data:"),
    );
    const settle = () => {
      settled.current = true;
      setHeld(false);
    };
    if (pending.length === 0) return settle();
    setHeld(true);
    let left = pending.length;
    const done = () => {
      left -= 1;
      if (left === 0) settle();
    };
    for (const img of pending) {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
    const timer = setTimeout(settle, capMs);
    return () => {
      clearTimeout(timer);
      for (const img of pending) {
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
      }
    };
  }, [ref, armed, capMs]);
  return !held;
}
