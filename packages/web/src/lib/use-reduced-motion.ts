/**
 * Whether the reader asked their system to reduce motion, as live state.
 *
 * The stylesheets already disable CSS animations under that preference, so this hook is for what
 * CSS cannot reach on its own: motion driven frame by frame in JS. Its callers show the resting
 * state the animation would have ended on.
 *
 * One query and one listener for the whole app rather than one per component. Reading through `useSyncExternalStore` also closes the
 * window a useState/useEffect pair leaves open, in which a change landing between the first render
 * and the effect is never seen. The window guard keeps the module importable outside a browser,
 * since the query is opened at import time.
 */
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

const query =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(QUERY)
    : null;

const listeners = new Set<() => void>();

query?.addEventListener("change", () => {
  for (const notify of listeners) notify();
});

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function prefersReducedMotion(): boolean {
  return query?.matches ?? false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, prefersReducedMotion);
}
