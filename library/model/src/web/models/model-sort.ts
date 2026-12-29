/**
 * The order of a provider's models, a preference of this browser by provider.
 * Newest first is the default. No release date is stored: the catalog's order gives the order of
 * the lines, and the version in the name the order within one. A model the catalog lacks joins its
 * line by its version; a line it lacks comes last. By price, `cache read × 85% + cache write × 10%
 * + output × 5%` at the rate billed now; one without a price ends the list both ways.
 */
import { MODEL_CATALOG } from "../../model-catalog/index";
import {
  billedPrice,
  cardPriceSlot,
  type ModelRowLike,
  type PricingBucketsLike,
  type ProviderGroup,
} from "@prismshadow/penguin-web/internal";

/** How one group orders its models. */
export type ModelGroupSort = "newest" | "price-asc" | "price-desc" | "name";

/** Every sort, in the order the gear menu offers them. */
export const MODEL_GROUP_SORTS: readonly ModelGroupSort[] = [
  "newest",
  "price-asc",
  "price-desc",
  "name",
];

/** Every group starts here, and choosing it again is how a group goes back. */
export const DEFAULT_MODEL_GROUP_SORT: ModelGroupSort = "newest";

/** At `now`, in USD per million Tokens; undefined without a price. */
export function blendedPrice(
  row: ModelRowLike & PricingBucketsLike,
  now: Date = new Date(),
): number | undefined {
  const billed = billedPrice(row, now);
  return billed === undefined
    ? undefined
    : cardPriceSlot(billed, "cacheRead").usd * 0.85 +
        cardPriceSlot(billed, "cacheWrite").usd * 0.1 +
        cardPriceSlot(billed, "output").usd * 0.05;
}

/** What a row is called on its card: its display name, or its model id when it has none. */
const rowName = (row: ModelRowLike): string => row.displayName?.trim() || row.modelId;

/** A model's place in the catalog, by its pair; the retired rows have theirs too. */
const CATALOG_PLACE = new Map(MODEL_CATALOG.map((m, i) => [`${m.provider}\u0000${m.modelId}`, i]));

/**
 * "Claude Opus 4.8" and `claude-opus-4-8` are both `claude opus`, [4, 8]. A date, a build and a
 * size are none of it.
 */
export function modelLine(name: string): { line: string; version: number[] } {
  const own = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
  const at = /\d+(?:[.-]\d{1,2}(?![\da-z]))*/.exec(own);
  const line = (at ? own.slice(0, at.index) : own).replace(/[^\p{L}]+/gu, " ").trim();
  return { line, version: at ? at[0].split(/[.-]/).map(Number) : [] };
}

function byVersion(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const step = (b[i] ?? 0) - (a[i] ?? 0);
    if (step !== 0) return step;
  }
  return 0;
}

function newestFirst<T extends ModelRowLike>(rows: readonly T[]): T[] {
  const placed = rows.map((row, i) => ({
    row,
    ...modelLine(rowName(row)),
    place: CATALOG_PLACE.get(`${row.provider}\u0000${row.modelId}`) ?? MODEL_CATALOG.length + i,
  }));
  const lines = new Map<string, number>();
  for (const { line, place } of placed) {
    lines.set(line, Math.min(place, lines.get(line) ?? Infinity));
  }
  return placed
    .sort(
      (a, b) =>
        lines.get(a.line)! - lines.get(b.line)! ||
        byVersion(a.version, b.version) ||
        a.place - b.place,
    )
    .map(({ row }) => row);
}

/** A new array. Only the name's comparison reads `locale`. */
export function sortGroupRows<T extends ModelRowLike & PricingBucketsLike>(
  rows: readonly T[],
  sort: ModelGroupSort,
  now: Date,
  locale: string,
): T[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const byName = (a: T, b: T): number => collator.compare(rowName(a), rowName(b));
  if (sort === "newest") return newestFirst(rows);
  if (sort === "name") return [...rows].sort(byName);
  const direction = sort === "price-desc" ? -1 : 1;
  return rows
    .map((row) => ({ row, price: blendedPrice(row, now) }))
    .sort((a, b) => {
      if (a.price === undefined || b.price === undefined) {
        if (a.price !== b.price) return a.price === undefined ? 1 : -1;
        return byName(a.row, b.row);
      }
      return (a.price - b.price) * direction || byName(a.row, b.row);
    })
    .map(({ row }) => row);
}

/** The sorts users chose, by group id: only those that differ from the default. */
export type ModelGroupSorts = Readonly<Record<string, ModelGroupSort>>;

/** Own keys only: a provider may be called `constructor`. */
export function modelGroupSortOf(sorts: ModelGroupSorts, id: string): ModelGroupSort {
  return Object.hasOwn(sorts, id) ? sorts[id]! : DEFAULT_MODEL_GROUP_SORT;
}

/** The same `sorts` when nothing changes; the default is not stored. */
export function withModelGroupSort(
  sorts: ModelGroupSorts,
  id: string,
  sort: ModelGroupSort,
): ModelGroupSorts {
  if (modelGroupSortOf(sorts, id) === sort) return sorts;
  if (sort !== DEFAULT_MODEL_GROUP_SORT) return { ...sorts, [id]: sort };
  const next: Record<string, ModelGroupSort> = { ...sorts };
  delete next[id];
  return next;
}

/** The groups themselves stay in the order they came in. */
export function sortModelGroups<T extends ModelRowLike & PricingBucketsLike>(
  groups: readonly ProviderGroup<T>[],
  sorts: ModelGroupSorts,
  now: Date,
  locale: string,
): ProviderGroup<T>[] {
  return groups.map((group) => ({
    ...group,
    rows: sortGroupRows(group.rows, modelGroupSortOf(sorts, group.provider.id), now, locale),
  }));
}

/** Minimal storage interface (the subset of localStorage used here); tests inject an in-memory implementation. */
export interface ModelGroupSortStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The sorts' single global key; holds ModelGroupSorts as a JSON object. */
export const MODEL_GROUP_SORTS_KEY = "penguin.modelsGroupSort";

const isSort = (value: unknown): value is ModelGroupSort =>
  MODEL_GROUP_SORTS.includes(value as ModelGroupSort);

/** `localStorage` is touched inside the try: it throws where site data is blocked. */
export function initialModelGroupSorts(storage?: ModelGroupSortStorage): ModelGroupSorts {
  try {
    const raw = (storage ?? localStorage).getItem(MODEL_GROUP_SORTS_KEY);
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    // fromEntries defines own properties, so no stored id can reach the object's prototype.
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([id, sort]) => id !== "" && isSort(sort) && sort !== DEFAULT_MODEL_GROUP_SORT,
      ),
    );
  } catch {
    return {};
  }
}

/** Writes the sorts on every change (best-effort: quota limits / private browsing fail silently). */
export function storeModelGroupSorts(
  sorts: ModelGroupSorts,
  storage?: ModelGroupSortStorage,
): void {
  try {
    (storage ?? localStorage).setItem(MODEL_GROUP_SORTS_KEY, JSON.stringify(sorts));
  } catch {
    /* best-effort persistence */
  }
}
