/**
 * A list that keeps its order while it is read: rows that arrive later join at its end. The
 * reader's own choice orders it anew, and a cleared search brings back the list from before it.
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

/** A new `reset` forgets it; what stood there without a search is kept during one. */
export function useShown<T>(reset: string, search: string, decide: (shown: T | null) => T): T {
  const last = useRef<{ reset: string; whole: T | null; found: { search: string; of: T } | null }>({
    reset,
    whole: null,
    found: null,
  });
  const { whole, found } =
    last.current.reset === reset ? last.current : { whole: null, found: null };
  if (search === "") {
    const next = decide(whole);
    last.current = { reset, whole: next, found: null };
    return next;
  }
  const next = decide(found?.search === search ? found.of : null);
  last.current = { reset, whole, found: { search, of: next } };
  return next;
}

/** `keyOf` must name an item the same before and after it is installed. */
export function useStableOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  reset: string,
  search = "",
): T[] {
  // Two items of one key stay two: the second and later take their rank among namesakes.
  const seen = new Map<string, number>();
  const keyed = items.map((item) => {
    const key = keyOf(item);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return [n === 0 ? key : `${key}#${n}`, item] as const;
  });
  const order = useShown(reset, search, (shown: readonly string[] | null) =>
    stableOrder(
      shown,
      keyed.map(([key]) => key),
    ),
  );
  const byKey = new Map(keyed);
  return order.flatMap((key) => {
    const item = byKey.get(key);
    return item === undefined ? [] : [item];
  });
}
