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
 * Each category's colour. The kit's chart palette has five slots (`--chart-1…5`), one hue in five
 * lightnesses, so the five parts every Project's and Agent's bar holds (Traces to caches) take
 * them in turn, the two admin-only parts (logs, plugins) take the midpoints between two slots that
 * sit apart in the bar, and `other` — the rest, not a kind of its own — the muted ink. The legend
 * names every part and its size beside its swatch, so colour is never read alone.
 */
const CATEGORY_COLORS: Readonly<Record<StorageCategory, string>> = {
  traces: "var(--chart-1)",
  agentState: "var(--chart-2)",
  workspaces: "var(--chart-3)",
  scratchpads: "var(--chart-4)",
  caches: "var(--chart-5)",
  logs: "color-mix(in oklch, var(--chart-1) 50%, var(--chart-5))",
  plugins: "color-mix(in oklch, var(--chart-4) 50%, var(--chart-2))",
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
