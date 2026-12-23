/**
 * How the Storage page (Settings › Storage) prints what the server measured: the categories in
 * the order the bar stacks them, each one's name and paint, and a size in spaced units.
 *
 * The categories are identities, not judgements: each takes a colour of the kit's chart palette,
 * and `other` the muted ink.
 */
import { formatBytes } from "@prismshadow/penguin-web-plugin";
import type { StorageBytes, StorageCategory } from "../types";
import { S } from "./strings";

/** The order the bar stacks the categories in, and the legend lists them. */
export const STORAGE_CATEGORIES: readonly StorageCategory[] = [
  "traces",
  "agentState",
  "workspaces",
  "scratchpads",
  "caches",
  "logs",
  "plugins",
  "other",
];

/**
 * Each category's colour: a hue each from the kit's palette for kinds, and the muted ink for
 * `other`, which is the rest and not a kind of its own. An empty part takes no room, so parts meet
 * that are not next to each other here: green (`kind-7`) stands apart from blue, violet and pink
 * alone, so violet and pink come before it. Olive, the dullest, goes to the scratchpads, which are
 * nearly always small. The legend names every part and its size beside its swatch, so colour is
 * never read alone.
 */
const CATEGORY_COLORS: Readonly<Record<StorageCategory, string>> = {
  traces: "var(--kind-1)",
  agentState: "var(--kind-2)",
  workspaces: "var(--kind-3)",
  scratchpads: "var(--kind-5)",
  caches: "var(--kind-4)",
  logs: "var(--kind-6)",
  plugins: "var(--kind-7)",
  other: "var(--muted-foreground)",
};

/** A category's colour, as a CSS value. */
export function categoryColor(category: StorageCategory): string {
  return CATEGORY_COLORS[category];
}

/** A byte count with a space before its unit, as a sentence prints it: `812 B`, `4.9 GB`. */
export function formatSize(bytes: number): string {
  const n = Number.isFinite(bytes) ? Math.max(0, Math.round(bytes)) : 0;
  return formatBytes(n).replace(/^([\d.]+)([KMG]?B)$/, "$1 $2");
}

/** One part of a usage bar (the kit's UsageBar `items`). */
export interface CategorySegment {
  key: StorageCategory;
  label: string;
  value: number;
  display: string;
  color: string;
}

/** The bar's parts for a breakdown by category, in stacking order (a zero part takes no room). */
export function categorySegments(categories: StorageBytes): CategorySegment[] {
  return STORAGE_CATEGORIES.map((category) => ({
    key: category,
    label: S.storage.categories[category],
    value: categories[category] ?? 0,
    color: categoryColor(category),
    display: formatSize(categories[category] ?? 0),
  }));
}

/**
 * Every category at the widest size `formatSize` prints: the legend that takes the most room. A
 * line breaks later with fewer or shorter parts, so the legend of any measurement fits in it.
 */
export function widestSegments(): CategorySegment[] {
  return STORAGE_CATEGORIES.map((category) => ({
    key: category,
    label: S.storage.categories[category],
    value: 1,
    color: categoryColor(category),
    display: "1000.5 MB",
  }));
}
