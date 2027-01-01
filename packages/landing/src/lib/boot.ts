/**
 * The loading picture (scripts/boot.html) lies over the page from the first paint. A page takes it
 * away as soon as it can be shown whole; what must be seen from its beginning waits until it has
 * gone. Gone is the normal state: a page reached by a link never had it.
 */
import { useEffect, useSyncExternalStore } from "react";

const FADE_MS = 280;

let leaving = false;
const waiting = new Set<() => void>();
const picture = () => document.getElementById("boot");

/** Takes the picture away: at once if its mark has not been seen yet, in a short fade otherwise. */
export function leaveBoot(): void {
  const boot = picture();
  if (!boot || leaving) return;
  leaving = true;
  const gone = () => {
    boot.remove();
    for (const tell of waiting) tell();
  };
  const mark = boot.firstElementChild;
  if (mark && Number(getComputedStyle(mark).opacity) < 0.05) return gone();
  boot.toggleAttribute("data-leaving", true);
  window.setTimeout(gone, FADE_MS);
}

const subscribe = (tell: () => void) => {
  waiting.add(tell);
  return () => void waiting.delete(tell);
};

/** Whether nothing lies over the page any more. */
export const useBootGone = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => picture() === null,
    () => true,
  );

/** In a page that is whole as soon as it is there. */
export function BootLeaves(): null {
  useEffect(leaveBoot, []);
  return null;
}
