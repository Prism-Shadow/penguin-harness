/**
 * A list read again, with the rows that have not changed: what a server answers is new objects
 * throughout, and a row drawn from its object would be drawn again for every one of them.
 */

type Fields = Record<string, unknown>;

/** Whether two values as JSON has them say the same: every key of both, nested ones included. */
export function saysTheSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const kind: unknown = Object.getPrototypeOf(a);
  // A Map, a Date and their like keep what they say out of their keys.
  if (kind !== Object.prototype && kind !== Array.prototype) return false;
  if (Object.getPrototypeOf(b) !== kind) return false;
  // The whole list goes through here for one row that changed: a walk over its keys is slow.
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => saysTheSame(value, b[i]));
  let more = 0;
  for (const key in a) {
    if (!(key in b) || !saysTheSame((a as Fields)[key], (b as Fields)[key])) return false;
    more += 1;
  }
  for (const _ in b) more -= 1;
  return more === 0;
}

/** `next`, or `held` where the two say the same: a list made anew that is still the old one. */
export function keepSame<T>(held: T, next: T): T {
  return saysTheSame(held, next) ? held : next;
}

/** `rows`, each as the object `held` has for it where the two say the same in every field. */
export function keepRows<T>(held: readonly T[], rows: readonly T[], idOf: (row: T) => string): T[] {
  const before = new Map(held.map((row) => [idOf(row), row]));
  return rows.map((row) => {
    const old = before.get(idOf(row));
    return old === undefined ? row : keepSame(old, row);
  });
}

/** `next`, or `held` where both have the same keys with values that say the same. */
export function keepMap<K, V>(held: ReadonlyMap<K, V>, next: ReadonlyMap<K, V>): ReadonlyMap<K, V> {
  if (held === next) return held;
  if (held.size !== next.size) return next;
  for (const [key, value] of next)
    if (!held.has(key) || !saysTheSame(held.get(key), value)) return next;
  return held;
}
