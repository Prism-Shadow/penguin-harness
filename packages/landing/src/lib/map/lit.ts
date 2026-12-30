/** What belongs together on the world map: the components, and their entries in the four trees. */
import type { Legend, LegendEntry, LegendId, Reach } from "../../../../docs/map/src/types";

export interface Lit {
  /** Components, by id. */
  cities: ReadonlySet<string>;
  /** Entries of the trees, by id. */
  entries: ReadonlySet<string>;
  /** The component's own share of each tree's number. */
  share?: Record<LegendId, number>;
  /** A scenario's way from component to component. */
  route?: readonly string[];
}

type Walks = ReadonlyMap<string, readonly string[]>;

export interface Links {
  /** What holds an entry, by the entry's id; null at the top. */
  parents: ReadonlyMap<string, string | null>;
  lit(id: string): Lit | null;
}

/** `walks` has the components each scenario passes, by the scenario's id. */
export function linksOf(
  legends: readonly Legend[],
  reach: Readonly<Record<string, Reach>>,
  walks: Walks = new Map(),
): Links {
  const parents = new Map<string, string | null>();
  const add = (entries: readonly LegendEntry[], parent: string | null) => {
    for (const { id, children } of entries) {
      parents.set(id, parent);
      add(children ?? [], id);
    }
  };
  for (const { entries } of legends) add(entries, null);
  /** True when one of the two holds the other, or they are the same. */
  const touch = (a: string, b: string): boolean => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ])
      for (let at: string | null = from!; at; at = parents.get(at) ?? null)
        if (at === to) return true;
    return false;
  };
  const all = Object.entries(reach);
  return {
    parents,
    lit(id) {
      const own = reach[id];
      if (own) {
        const trees = Object.entries(own) as [LegendId, Reach[LegendId]][];
        return {
          cities: new Set([id]),
          entries: new Set(trees.flatMap(([, { entries }]) => entries)),
          share: Object.fromEntries(trees.map(([tree, { size }]) => [tree, size])) as Record<
            LegendId,
            number
          >,
        };
      }
      const route = walks.get(id);
      if (route) return { cities: new Set(route), entries: new Set(), route };
      if (!parents.has(id)) return null;
      const made = all.filter(([, trees]) =>
        Object.values(trees).some(({ entries }) => entries.some((entry) => touch(entry, id))),
      );
      return { cities: new Set(made.map(([city]) => city)), entries: new Set([id]) };
    },
  };
}
