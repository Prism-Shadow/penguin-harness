/** The items by key, in the order they came. */
export function grouped<K, T>(all: Iterable<T>, keyOf: (one: T) => K): Map<K, T[]> {
  const by = new Map<K, T[]>();
  for (const one of all) {
    const own = by.get(keyOf(one));
    if (own === undefined) by.set(keyOf(one), [one]);
    else own.push(one);
  }
  return by;
}
