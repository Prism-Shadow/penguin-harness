/**
 * What belongs together on the world map: the components, and their entries in the four trees. What
 * holds an entry of a component is lit with it, so that a folded tree shows it too.
 */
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
  const entriesOf = new Map(
    Object.entries(reach).map(([city, trees]) => {
      const entries = new Set<string>();
      for (const own of Object.values(trees))
        for (const id of own.entries)
          for (let at: string | null = id; at; at = parents.get(at) ?? null) entries.add(at);
      return [city, entries];
    }),
  );
  return {
    parents,
    lit(id) {
      const entries = entriesOf.get(id);
      if (entries) {
        const share = Object.fromEntries(
          Object.entries(reach[id]!).map(([tree, { size }]) => [tree, size]),
        ) as Record<LegendId, number>;
        return { cities: new Set([id]), entries, share };
      }
      const route = walks.get(id);
      if (route) return { cities: new Set(route), entries: new Set(), route };
      if (!parents.has(id)) return null;
      const made = [...entriesOf].filter(([, own]) => own.has(id));
      return { cities: new Set(made.map(([city]) => city)), entries: new Set([id]) };
    },
  };
}
