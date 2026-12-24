/**
 * The market's groups, in the order a reader needs them (pure decisions, unit tested):
 *
 * - **updates**: installed, with a newer copy to take. First, because it is about what the reader
 *   already uses, and there only while there is one.
 * - **featured**: up to three the curation selects that are not installed yet, while the reader is
 *   not looking for something (All, no search) and there are more offers than those.
 * - **offers**: what can be installed, the ones that cannot run here last.
 * - **installed**: everything else that is here.
 * - **later**: what is offered since a slow source answered, or was just imported. At the end, since
 *   nothing may push down what the reader looks at; with the reader's next choice it is an offer.
 *
 * A plugin keeps the group it was first shown in until the reader changes the tab, the search or a
 * filter: installing one answers in its own row, and the install dialog over it stays open
 * (`useStableGroups`).
 */
import { useRef } from "react";

export const MARKET_GROUPS = ["updates", "featured", "offers", "installed", "later"] as const;
export type MarketGroupId = (typeof MARKET_GROUPS)[number];

/** How many the featured group shows: one line of cards. */
export const FEATURED_MAX = 3;

/** What the groups read off a row, supplied by the page. */
export interface MarketGroupFacts {
  /** Some Agent carries it, or its server module is listed for this Project. */
  installed: boolean;
  /** An Agent's copy is behind, or the server's package is. */
  updatable: boolean;
  /** The curation selects it. */
  selected: boolean;
  /** This build cannot run it, or it failed. */
  troubled: boolean;
}

/** Each key's group, for `rows` in the market's order. */
export function marketGroups(
  rows: readonly (MarketGroupFacts & { key: string })[],
  { featured }: { featured: boolean },
): Map<string, MarketGroupId> {
  const offers = rows.filter((row) => !row.installed);
  const picks = featured
    ? offers.filter((row) => row.selected && !row.troubled).slice(0, FEATURED_MAX)
    : [];
  // Three offers of which three are picks would be a heading with nothing under it.
  const picked = new Set(picks.length < offers.length ? picks.map((row) => row.key) : []);
  return new Map(
    rows.map((row) => [
      row.key,
      row.installed
        ? row.updatable
          ? "updates"
          : "installed"
        : picked.has(row.key)
          ? "featured"
          : "offers",
    ]),
  );
}

/** The offers with what can't run here at their end; every other order stays the market's. */
export function offersLast<T>(rows: readonly T[], troubled: (row: T) => boolean): T[] {
  return [...rows.filter((row) => !troubled(row)), ...rows.filter(troubled)];
}

/** `next`, with every key of `shown` still in the group it was shown in. */
export function stableGroups(
  shown: ReadonlyMap<string, MarketGroupId> | null,
  next: ReadonlyMap<string, MarketGroupId>,
): Map<string, MarketGroupId> {
  return new Map(
    [...next].map(([key, group]) => {
      const held = shown?.get(key);
      if (held !== undefined) return [key, held];
      return [
        key,
        shown !== null && (group === "featured" || group === "offers") ? "later" : group,
      ];
    }),
  );
}

/** The groups as first shown; a new `reset` (the reader's choices) lets them be decided again. */
export function useStableGroups(
  next: ReadonlyMap<string, MarketGroupId>,
  reset: string,
): ReadonlyMap<string, MarketGroupId> {
  const last = useRef<{ reset: string; groups: ReadonlyMap<string, MarketGroupId> } | null>(null);
  const shown = last.current !== null && last.current.reset === reset ? last.current.groups : null;
  const groups = stableGroups(shown, next);
  last.current = { reset, groups };
  return groups;
}
