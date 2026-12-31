/**
 * The list page the Plugins, Benchmarks and Leaderboards pages share: a title, a line saying what
 * the list is and the source it is read from and, beside them, the search box and the order;
 * facets (a side column from 1024 px, rows above the list below it) and the cards. The query, the facets and the order live
 * in the URL, so a filtered list can be linked and Back restores it; the scroll is noted on every
 * click inside the page, so Back returns to it too (lib/hub/back.ts).
 *
 * A page may lay the shown items out in a list of
 * its own (`wrapList`, the Plugins page's cover grid); by default they are cards in two columns.
 * A page may also pick one field as a row of tabs beside the search (`tabs`, the Plugins page's
 * categories): one value at a time, «All» first, in the URL like a facet.
 */
import { Fragment, useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";
import { SearchIcon, SiteSegmented, XIcon } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { rememberScroll } from "../../lib/hub/back";
import { facetCounts, facetSplits, filterItems, readSelection } from "../../lib/hub/filter";
import type { Facet, Selection } from "../../lib/hub/filter";
import { ExternalLink, ExternalLinkScope } from "../external-link";

export interface HubFacet<T> extends Facet<T> {
  label: string;
  valueLabel: (value: string) => string;
  /** Display order of the values; by default the most common first. */
  order?: readonly string[];
}

/** One field shown as a tab row: «All», then each value the list holds, in `order`. */
export interface HubTabs<T> {
  /** The URL parameter. */
  id: string;
  /** The row's accessible name. */
  label: string;
  allLabel: string;
  value: (item: T) => string;
  valueLabel: (value: string) => string;
  order: readonly string[];
}

export interface HubSort<T> {
  id: string;
  label: string;
  compare: (a: T, b: T) => number;
}

export function HubList<T>({
  title,
  className,
  description,
  source,
  items,
  keyOf,
  texts,
  facets,
  tabs,
  sorts = [],
  renderItem,
  wrapList,
  controls,
}: {
  title: string;
  className?: string;
  /** One line under the title: what the list holds. */
  description?: string;
  source?: { href: string; label: string };
  items: readonly T[];
  keyOf: (item: T) => string;
  texts: (item: T) => readonly (string | undefined)[];
  facets: readonly HubFacet<T>[];
  /** One field as a tab row beside the search, instead of (or as well as) the facets. */
  tabs?: HubTabs<T>;
  /** The first is the default; one or none shows no control. */
  sorts?: readonly HubSort<T>[];
  renderItem: (item: T) => ReactNode;
  /** Lays the shown items out — `renderItem`'s, keyed, in order — in the page's own list. */
  wrapList?: (items: ReactNode[]) => ReactNode;
  /** Extra list controls beside the sort, when this catalogue has them. */
  controls?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const { key } = useLocation();
  useEffect(() => {
    // Capture phase: the click that leaves the page is noted before its navigation runs.
    const note = () => rememberScroll(key, window.scrollY);
    document.addEventListener("click", note, true);
    return () => document.removeEventListener("click", note, true);
  }, [key]);
  const query = params.get("q") ?? "";
  const offered = useMemo(
    () => facets.filter((facet) => facetSplits(items, facet)),
    [facets, items],
  );
  const selection = readSelection(
    params,
    offered.map((facet) => facet.id),
  );
  const sort = sorts.find((candidate) => candidate.id === params.get("sort")) ?? sorts[0];
  const tabValues = tabs
    ? [...new Set(items.map(tabs.value))].sort((a, b) => rank(tabs.order, a) - rank(tabs.order, b))
    : [];
  const requestedTab = tabs ? params.get(tabs.id) : null;
  const tab = requestedTab !== null && tabValues.includes(requestedTab) ? requestedTab : null;
  const tabbed = tabs && tab !== null ? items.filter((item) => tabs.value(item) === tab) : items;
  const options = { query, texts, facets: offered, selection };
  const shown = filterItems(tabbed, options);
  if (sort) shown.sort(sort.compare);
  const filtered =
    query !== "" || tab !== null || offered.some((facet) => (selection[facet.id] ?? []).length > 0);
  // A three-way order is wide: beside it the search keeps room for its placeholder, and on a
  // phone it takes a line of its own. A two-way order leaves the row as it was.
  const searchWidth =
    sorts.length > 2 ? "min-w-48 sm:w-80 sm:flex-none" : "min-w-0 sm:w-56 sm:flex-none";

  const update = (change: (next: URLSearchParams) => void) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  const setQuery = (value: string) =>
    update((next) => (value ? next.set("q", value) : next.delete("q")));
  const toggle = (facet: string, value: string, chosen: Selection) =>
    update((next) => {
      const current = chosen[facet] ?? [];
      const values = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      if (values.length > 0) next.set(facet, values.join(","));
      else next.delete(facet);
    });
  const clear = () =>
    update((next) => {
      next.delete("q");
      if (tabs) next.delete(tabs.id);
      for (const facet of offered) next.delete(facet.id);
    });

  const facetGroups = offered.map((facet) => {
    const counts = facetCounts(items, facet, options);
    const ordered = facet.order
      ? [...counts].sort((a, b) => rank(facet.order!, a.value) - rank(facet.order!, b.value))
      : [...counts].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    const chosen = selection[facet.id] ?? [];
    return (
      <div key={facet.id} role="group" aria-label={facet.label}>
        <p className="text-xs text-gray-500 dark:text-gray-400">{facet.label}</p>
        <div className="mt-2 flex flex-wrap gap-1.5 lg:flex-col lg:items-start lg:gap-0.5">
          {ordered.map(({ value, count }) => {
            const on = chosen.includes(value);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                disabled={count === 0 && !on}
                onClick={() => toggle(facet.id, value, selection)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm whitespace-nowrap transition-colors ${
                  on
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-200"
                    : "text-gray-700 hover:bg-gray-100 disabled:text-gray-400 disabled:hover:bg-transparent dark:text-gray-300 dark:hover:bg-gray-800 dark:disabled:text-gray-600"
                }`}
              >
                {facet.valueLabel(value)}
                <span className="text-xs text-gray-500 tabular-nums dark:text-gray-400">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  });

  return (
    <ExternalLinkScope>
      <div className={`mx-auto max-w-6xl px-4 pb-12 sm:px-6 ${className ?? "pt-12"}`}>
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          {description && source ? (
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight">
                {title}
                <span className="ml-2 text-base font-normal text-gray-500 tabular-nums dark:text-gray-400">
                  {items.length}
                </span>
              </h1>
              <p className="mt-1.5 text-sm text-gray-600 dark:text-gray-400">{description}</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {S.hub.source}{" "}
                <ExternalLink
                  href={source.href}
                  className="text-gray-900 underline decoration-gray-300 underline-offset-4 hover:decoration-gray-500 dark:text-gray-100 dark:decoration-gray-700"
                >
                  {source.label}
                </ExternalLink>
              </p>
            </div>
          ) : (
            <h1 className="sr-only">{title}</h1>
          )}
          {tabs && tabValues.length > 1 && (
            <div
              role="group"
              aria-label={tabs.label}
              className="flex min-w-0 flex-1 gap-5 overflow-x-auto"
            >
              {[null, ...tabValues].map((value) => {
                const on = value === tab;
                return (
                  <button
                    key={value ?? ""}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      update((next) =>
                        value === null ? next.delete(tabs.id) : next.set(tabs.id, value),
                      )
                    }
                    className={`shrink-0 border-b-2 py-1.5 text-sm whitespace-nowrap transition-colors ${
                      on
                        ? "border-brand-600 font-medium text-gray-900 dark:border-brand-400 dark:text-gray-100"
                        : "border-transparent text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                    }`}
                  >
                    {value === null ? tabs.allLabel : tabs.valueLabel(value)}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className={`relative flex-1 ${searchWidth}`}>
              <span className="sr-only">{S.hub.searchPlaceholder}</span>
              <SearchIcon
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={S.hub.searchPlaceholder}
                className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pr-8 pl-8 text-sm outline-none placeholder:text-gray-400 focus:border-brand-500 dark:border-gray-800 dark:bg-gray-900 dark:focus:border-brand-400 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query !== "" && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={S.hub.clearSearch}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                >
                  <XIcon aria-hidden className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
            {sorts.length > 1 && sort && (
              <SiteSegmented
                role="radiogroup"
                label={S.hub.sortLabel}
                options={sorts.map(({ id, label }) => ({ id, label }))}
                value={sort.id}
                onChange={(id) =>
                  update((next) =>
                    id === sorts[0]!.id ? next.delete("sort") : next.set("sort", id),
                  )
                }
              />
            )}
            {controls}
          </div>
        </header>

        <div className="mt-8 grid gap-x-8 gap-y-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
          {offered.length > 0 && <aside className="flex flex-col gap-5">{facetGroups}</aside>}
          <div className={`min-w-0 ${offered.length > 0 ? "" : "lg:col-span-2"}`}>
            {shown.length === 0 ? (
              <div className="py-16 text-center text-sm text-gray-600 dark:text-gray-400">
                <p>{S.hub.empty}</p>
                {filtered && (
                  <button
                    type="button"
                    onClick={clear}
                    className="mt-3 text-brand-700 hover:underline dark:text-brand-300"
                  >
                    {S.hub.clearFilters}
                  </button>
                )}
              </div>
            ) : wrapList ? (
              wrapList(
                shown.map((item) => <Fragment key={keyOf(item)}>{renderItem(item)}</Fragment>),
              )
            ) : (
              // One shrinkable column on a phone: a card's long title is cut, never widening the page.
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {shown.map((item) => (
                  <li key={keyOf(item)} className="flex">
                    {renderItem(item)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </ExternalLinkScope>
  );
}

const rank = (order: readonly string[], value: string) => {
  const index = order.indexOf(value);
  return index === -1 ? order.length : index;
};
