/**
 * "The primary pointer is a finger" — the one condition every touch-only affordance in the
 * app hangs off.
 *
 * It is a pointer question, not a width question: a phone in landscape is wider than a
 * small desktop window, and a desktop window narrowed to phone width still has a mouse and
 * a full keyboard. `(pointer: coarse)` asks about the primary input device, so a touchscreen
 * laptop — primary pointer still fine — keeps the desktop affordances it can actually use.
 *
 * Live, not a mount-time snapshot: a tablet switching to a paired keyboard and trackpad
 * changes the answer without reloading the page.
 */
import { useSyncExternalStore } from "react";

export const COARSE_POINTER_QUERY = "(pointer: coarse)";

let coarseMatchMedia: typeof window.matchMedia | null = null;
let coarseMql: MediaQueryList | null = null;
const coarseListeners = new Set<() => void>();

function onCoarseChange() {
  for (const fn of coarseListeners) fn();
}

function getCoarseMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  if (coarseMatchMedia !== window.matchMedia) {
    coarseMql?.removeEventListener("change", onCoarseChange);
    coarseMatchMedia = window.matchMedia;
    coarseMql = window.matchMedia(COARSE_POINTER_QUERY);
    if (coarseListeners.size > 0) coarseMql.addEventListener("change", onCoarseChange);
  }
  return coarseMql;
}

function subscribeCoarse(onChange: () => void): () => void {
  const mq = getCoarseMql();
  if (!mq) return () => {};
  if (coarseListeners.size === 0) mq.addEventListener("change", onCoarseChange);
  coarseListeners.add(onChange);
  return () => {
    coarseListeners.delete(onChange);
    if (coarseListeners.size === 0) coarseMql?.removeEventListener("change", onCoarseChange);
  };
}

function matches(): boolean {
  return getCoarseMql()?.matches ?? false;
}

export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, matches, () => false);
}
