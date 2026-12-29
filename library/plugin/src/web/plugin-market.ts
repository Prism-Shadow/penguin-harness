/**
 * What the plugin market reads off its curation (GET /api/plugins/market) and the page's rows
 * (pure decisions, unit tested). The curation names plugins by npm package, never by the bare
 * plugin name, since two scopes may share one.
 */
import type { PluginArt, PluginMarketResponse } from "@prismshadow/penguin-library-plugin/types";
import { rowMatches, type PluginGroup, type PluginRow } from "./plugin-groups";
import { rowIcon, rowColorIcon } from "./plugin-marks";

/**
 * The npm package a row is: a server module's specifier, else the library plugin's package —
 * what the market's curation names it by.
 */
export function rowPackage(row: PluginRow): string | undefined {
  return row.module?.specifier ?? row.library?.package;
}

/** The curation's art for a row's package; null without a curation answer or without art. */
export function artOf(market: PluginMarketResponse | null, row: PluginRow): PluginArt | null {
  const name = rowPackage(row);
  return market === null || name === undefined ? null : (market.art[name] ?? null);
}

/** Whether the curation selects a row's package. */
export function isSelected(market: PluginMarketResponse | null, row: PluginRow): boolean {
  const name = rowPackage(row);
  return market !== null && name !== undefined && market.selected.includes(name);
}

/** One set of sources for the result, cover, detail and install flow. A curated raster
 * fills a tile only when neither the package nor its registry has an icon. */
export function marketIcons(row: PluginRow, art?: PluginArt | null) {
  const icon = rowIcon(row);
  const colorIcon =
    rowColorIcon(row) ?? (!icon && art?.icon ? { url: art.icon.url, tint: false } : undefined);
  return { ...(icon && { icon }), ...(colorIcon && { colorIcon }) };
}

/** The market's order: the selected plugins first, in the curation's order, the rest by title. */
export function sortRows(
  rows: readonly PluginRow[],
  title: (row: PluginRow) => string,
  selected: readonly string[],
): PluginRow[] {
  const rank = (row: PluginRow) => {
    const at = selected.indexOf(rowPackage(row) ?? "");
    return at < 0 ? selected.length : at;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || title(a).localeCompare(title(b)));
}

/** The "All" tab's key: no section of any grouping is called that. */
export const ALL_TAB = "*";

/** What the grid shows for a tab under a search. */
export interface TabView {
  /** The tab on show: the one asked for when the grouping has it, else All. */
  active: string;
  /** Its rows the search keeps, in the sections' order (the page sorts them). */
  rows: PluginRow[];
  /**
   * How many rows the search finds across every plugin when it finds none in this tab (0
   * otherwise, and always on All): the empty line offers those.
   */
  elsewhere: number;
}

/**
 * The rows of the tab `tab` names (`null` or a section the grouping does not have: All, every
 * listed row) that the search keeps.
 */
export function tabRows(
  sections: readonly PluginGroup[],
  tab: string | null,
  listed: readonly PluginRow[],
  query: string,
): TabView {
  const section = sections.find((s) => s.id === tab);
  const rows = (section?.rows ?? listed).filter((row) => rowMatches(row, query));
  const elsewhere =
    section !== undefined && rows.length === 0 && query.trim() !== ""
      ? listed.filter((row) => rowMatches(row, query)).length
      : 0;
  return { active: section?.id ?? ALL_TAB, rows, elsewhere };
}
