/**
 * The market's groups, in this order: what has an update, up to three picks, what can be installed,
 * what is, what is for another system, and what arrived since. A plugin stays in the group it was
 * first shown in until the tab, the search or a filter changes: installing one answers in its own
 * row.
 */
import { useShown } from "./stable-order";

export const MARKET_GROUPS = [
  "updates",
  "featured",
  "offers",
  "installed",
  "elsewhere",
  "later",
] as const;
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
  /** It is made for another operating system than this machine's. */
  elsewhere: boolean;
}

/** Each key's group, for `rows` in the market's order. */
export function marketGroups(
  rows: readonly (MarketGroupFacts & { key: string })[],
  { featured }: { featured: boolean },
): Map<string, MarketGroupId> {
  const offers = rows.filter((row) => !row.installed && !row.elsewhere);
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
        : row.elsewhere
          ? "elsewhere"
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

/** The groups as first shown; `reset` and `search` as for `useStableOrder`. */
export function useStableGroups(
  next: ReadonlyMap<string, MarketGroupId>,
  reset: string,
  search: string,
): ReadonlyMap<string, MarketGroupId> {
  return useShown(reset, search, (shown: ReadonlyMap<string, MarketGroupId> | null) =>
    stableGroups(shown, next),
  );
}
