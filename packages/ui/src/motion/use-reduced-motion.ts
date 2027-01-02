/**
 * Whether the reader asked their system to reduce motion, as live state.
 *
 * The stylesheets already disable CSS animations under that preference, so this hook is for what
 * CSS cannot reach on its own: motion driven frame by frame in JS, and the one disclosure that
 * has to know whether the keyframes are running at all (the app's truncated-text reveal). Its
 * callers replace the animation with the resting state it would have ended on — the Sheet snaps to
 * its target, the dock launcher's ball jumps home and its fan opens and folds without one.
 *
 * One query and one listener for the whole app rather than one per component: the truncated-text
 * reveal reads this from every truncating row, and per-row media-query subscriptions are exactly
 * what that reveal was built to avoid. Reading through `useSyncExternalStore` also closes the
 * window a useState/useEffect pair leaves open, in which a change landing between the first render
 * and the effect is never seen. The window guard keeps the module importable outside a browser;
 * resolving the query lazily (and refreshing only if `window.matchMedia` itself changes) keeps
 * the singleton valid when tests replace `window.matchMedia` across non-isolated suites.
 */
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

let cachedMatchMedia: typeof window.matchMedia | undefined;
let query: MediaQueryList | null = null;
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const listener of listeners) listener();
};

function getQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  if (query === null || cachedMatchMedia !== window.matchMedia) {
    query?.removeEventListener?.("change", notify);
    cachedMatchMedia = window.matchMedia;
    query = window.matchMedia(QUERY);
    query?.addEventListener?.("change", notify);
  }
  return query;
}

function subscribe(onStoreChange: () => void): () => void {
  getQuery();
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function prefersReducedMotion(): boolean {
  return getQuery()?.matches ?? false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, prefersReducedMotion);
}
