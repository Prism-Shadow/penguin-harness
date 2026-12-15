/**
 * Reloading an open page, the way a browser tab's Reload does: `reloadPage(id)` counts one more
 * reload of the page with that workspace id, and the hosts that draw pages key what they draw on
 * the count (`usePageReloads`), so the page's content mounts afresh — a workbench's iframe loads
 * its document again, a native page starts over. The page keeps its place, its pane and its
 * window; only what it shows starts again.
 *
 * A module-level store, because the surface that asks (the sidebar's app row) and the hosts that
 * draw pages (the page area, the running apps' windows) live apart. Nothing here is saved: a
 * reload of the app starts every count at zero, which is a fresh mount anyway.
 */
import { useSyncExternalStore } from "react";

let counts: ReadonlyMap<string, number> = new Map();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => counts;

/** Reloads the open page with workspace id `id` (`app:<key>` for a running app's window). */
export function reloadPage(id: string): void {
  const next = new Map(counts);
  next.set(id, (counts.get(id) ?? 0) + 1);
  counts = next;
  for (const listener of [...listeners]) listener();
}

/** How many times each page was reloaded, by workspace id: a page never reloaded is absent. */
export function usePageReloads(): ReadonlyMap<string, number> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
