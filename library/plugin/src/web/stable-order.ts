/**
 * A list that keeps its order while it is being read (06 「插件库页」, 2026-12-09): the market's
 * order is decided when the list first shows, and again when the reader changes the category,
 * the search or a filter. Rows that arrive later — a slow index source, a machine's catalogue, a
 * re-read that brings a new plugin, the curation's own late answer — join after the rows already
 * on screen (in the market's order among themselves); a row on screen keeps its place.
 */
import { useRef } from "react";

/**
 * `next` (the keys in the market's order) laid out against the order last shown: the keys still
 * there in their old places, then the new ones in `next`'s order. With nothing shown yet, `next`.
 */
export function stableOrder(shown: readonly string[] | null, next: readonly string[]): string[] {
  if (shown === null) return [...next];
  const present = new Set(next);
  const kept = shown.filter((key) => present.has(key));
  const known = new Set(kept);
  return [...kept, ...next.filter((key) => !known.has(key))];
}

/**
 * The items in a stable order: `reset` names the reader's choices (category, search, filters);
 * a new value lets the market's order decide again. `keyOf` must name an item the same way across
 * reads — a plugin's name, not a key that changes once it is installed.
 */
export function useStableOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  reset: string,
): T[] {
  const last = useRef<{ reset: string; order: readonly string[] } | null>(null);
  const shown = last.current !== null && last.current.reset === reset ? last.current.order : null;
  // Two items of one key stay two: the second and later take their rank among namesakes.
  const seen = new Map<string, number>();
  const keyed = items.map((item) => {
    const key = keyOf(item);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return [n === 0 ? key : `${key}#${n}`, item] as const;
  });
  const order = stableOrder(
    shown,
    keyed.map(([key]) => key),
  );
  last.current = { reset, order };
  const byKey = new Map(keyed);
  return order.flatMap((key) => {
    const item = byKey.get(key);
    return item === undefined ? [] : [item];
  });
}
