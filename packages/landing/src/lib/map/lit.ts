/**
 * What belongs together on the Harness Map: the modules, and their entries in the
 * four trees. What holds an entry of a module is lit with it, so that a folded tree shows it too.
 */
import type { Legend, LegendEntry, LegendId, Reach } from "../../../../docs/map/src/types";

export interface Lit {
  /** By id. */
  modules: ReadonlySet<string>;
  /** Entries of the trees, by id. */
  entries: ReadonlySet<string>;
  /** Of a module: its own share of each tree's number. */
  share?: Record<LegendId, number>;
}

export interface Links {
  /** What holds an entry, by the entry's id. One that is in two trees is held in both. */
  holders: ReadonlyMap<string, readonly string[]>;
  lit(id: string): Lit | null;
}

/** `entry` as a module of its own: it lights itself, and nothing in the other trees. */
export function reachOf(legends: readonly Legend[], entry: string): Reach {
  const sizeIn = (entries: readonly LegendEntry[]): number | undefined => {
    for (const { id, size, children } of entries) {
      const found = id === entry ? size : sizeIn(children ?? []);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return Object.fromEntries(
    legends.map(({ id, entries }) => {
      const size = sizeIn(entries);
      return [id, { size: size ?? 0, entries: size === undefined ? [] : [entry] }];
    }),
  ) as Reach;
}

/** `plugins`: what each has in the trees, by its id. */
export function linksOf(
  legends: readonly Legend[],
  reach: Readonly<Record<string, Reach>>,
  plugins: Readonly<Record<string, readonly string[]>> = {},
): Links {
  const holders = new Map<string, string[]>();
  const inside = new Map<string, string[]>();
  const add = (entries: readonly LegendEntry[], holder?: string) => {
    for (const { id, children = [] } of entries) {
      holders.set(id, [...(holders.get(id) ?? []), ...(holder === undefined ? [] : [holder])]);
      inside.set(id, [...(inside.get(id) ?? []), ...children.map((child) => child.id)]);
      add(children, id);
    }
  };
  for (const { entries } of legends) add(entries);
  /** The entry and all that `next` leads to from it. */
  const along = (next: ReadonlyMap<string, readonly string[]>, id: string): string[] => [
    id,
    ...(next.get(id) ?? []).flatMap((other) => along(next, other)),
  ];
  const entriesOf = new Map(
    Object.entries(reach).map(([module, trees]) => {
      const entries = new Set<string>();
      for (const own of Object.values(trees))
        for (const id of own.entries) for (const at of along(holders, id)) entries.add(at);
      return [module, entries];
    }),
  );
  const usersOf = (ids: readonly string[]) =>
    new Set(
      [...entriesOf].filter(([, own]) => ids.some((id) => own.has(id))).map(([module]) => module),
    );
  return {
    holders,
    lit(id) {
      const entries = entriesOf.get(id);
      if (entries) {
        const share = Object.fromEntries(
          Object.entries(reach[id]!).map(([tree, { size }]) => [tree, size]),
        ) as Record<LegendId, number>;
        return { modules: new Set([id]), entries, share };
      }
      const own = plugins[id];
      if (own) {
        const lit = own.flatMap((entry) => [...along(holders, entry), ...along(inside, entry)]);
        return { modules: usersOf(own), entries: new Set(lit) };
      }
      return holders.has(id) ? { modules: usersOf([id]), entries: new Set([id]) } : null;
    },
  };
}
