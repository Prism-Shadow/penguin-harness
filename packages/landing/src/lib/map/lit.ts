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
  /** What holds an entry, by the entry's id; null at the top. */
  parents: ReadonlyMap<string, string | null>;
  lit(id: string): Lit | null;
  /** The nearest that can be lit of the places an id names, from itself to the ones above it. */
  near(id: string): string | null;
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

export function linksOf(legends: readonly Legend[], reach: Readonly<Record<string, Reach>>): Links {
  const parents = new Map<string, string | null>();
  const add = (entries: readonly LegendEntry[], parent: string | null) => {
    for (const { id, children } of entries) {
      parents.set(id, parent);
      add(children ?? [], id);
    }
  };
  for (const { entries } of legends) add(entries, null);
  const entriesOf = new Map(
    Object.entries(reach).map(([module, trees]) => {
      const entries = new Set<string>();
      for (const own of Object.values(trees))
        for (const id of own.entries)
          for (let at: string | null = id; at; at = parents.get(at) ?? null) entries.add(at);
      return [module, entries];
    }),
  );
  const isLit = (id: string) => entriesOf.has(id) || parents.has(id);
  return {
    parents,
    near(id) {
      let at = id;
      while (!isLit(at) && at.includes("/")) at = at.slice(0, at.lastIndexOf("/"));
      return isLit(at) ? at : null;
    },
    lit(id) {
      const entries = entriesOf.get(id);
      if (entries) {
        const share = Object.fromEntries(
          Object.entries(reach[id]!).map(([tree, { size }]) => [tree, size]),
        ) as Record<LegendId, number>;
        return { modules: new Set([id]), entries, share };
      }
      if (!parents.has(id)) return null;
      const users = [...entriesOf].filter(([, own]) => own.has(id));
      return { modules: new Set(users.map(([module]) => module)), entries: new Set([id]) };
    },
  };
}
