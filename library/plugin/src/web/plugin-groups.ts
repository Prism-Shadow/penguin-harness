/**
 * The Plugins page's rows, and how they are grouped and searched (pure decisions, unit tested).
 *
 * Every plugin is one row and one card, whatever it carries: a library plugin (Skills, a hook
 * package and/or MCP servers, installed per Agent), a server module (installed on the server,
 * listed per Project), or a package that is both — a library plugin `x` and the module
 * `@penguinharness/x` are one row.
 *
 * Each category is a tab of the market (plugin-market.ts), and the search box narrows the rows.
 */
import {
  PLUGIN_CATEGORIES,
  type PluginCategory,
} from "@prismshadow/penguin-core/plugin-categories";
import {
  isCompatibleWithPenguin,
  type PenguinCompatibility,
} from "@prismshadow/penguin-core/plugin-index";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type {
  PluginGroupItem,
  PluginIndexEntry,
  PluginItem,
} from "@prismshadow/penguin-library-plugin/types";
import { S, localizedText } from "@prismshadow/penguin-web/internal";
import type { ModuleState } from "./plugin-status";

/** The server-module side of a row: the package a Project lists, or could. */
export interface ModulePart {
  /** The package specifier a Project's `[plugins]` table names. */
  specifier: string;
  /** Its registry entry, when an index lists it. */
  entry: PluginIndexEntry | undefined;
  state: ModuleState;
  /** Why the process could not load it, when `state` is `failed`. */
  error?: string;
  /** What the current build cannot run, wholly or in part. */
  unsatisfied?: string;
  /** The build ships it: installing it downloads nothing. */
  shipped: boolean;
  /**
   * The prefix resolves this name through a link `penguin plugin link` parked: the package is
   * the author's directory, read fresh from disk every time.
   */
  linked?: true;
  /** The author directory the link points at (when `linked`). */
  linkPath?: string;
  /** Listed in the shared table, which this page never edits. */
  shared?: true;
  /** Why Remove is unavailable in this view, when it is. */
  removeBlocked?: string;
}

/** One plugin of the page. */
export interface PluginRow {
  origin?: { machineId: string; label: string; live: boolean };
  /** Identity on the page: `library:<name>`, or `module:<specifier>` for a module-only row. */
  key: string;
  /**
   * The plugin's name: the library name, or the unscoped package name. The card and the dialog
   * call it this unless the package gives a display name (`rowTitle`).
   */
  name: string;
  /** The category the row is grouped by: a library category id, `sandbox` or `other`. */
  category: string;
  library?: PluginItem;
  module?: ModulePart;
}

/** The declared host compatibility ranges of a row (library wins; index fallback only for matching version). */
export function rowCompatible(row: PluginRow): PenguinCompatibility | undefined {
  if (row.library !== undefined) {
    if (row.library.compatible !== undefined) return row.library.compatible;
    return row.module?.entry?.version === row.library.version
      ? row.module.entry.compatible
      : undefined;
  }
  return row.module?.entry?.compatible;
}

/** Whether a row declares compatibility with `penguinVersion` (unrestricted rows always return true). */
export function isRowCompatible(row: PluginRow, penguinVersion: string | undefined): boolean {
  return isCompatibleWithPenguin(rowCompatible(row), penguinVersion);
}

/** The display name of a package: its name without the scope. */
export function unscopedName(specifier: string): string {
  return specifier.replace(/^@[^/]+\//, "");
}

/** The page always views one machine; an omitted view means this server. */
export interface PluginView {
  machineId: string;
  remote: InstalledPluginsResponse | null;
}

function runsOn(
  listed: InstalledPluginsResponse["plugins"][number],
  machineId: string | undefined,
): boolean {
  return (
    listed.everywhere !== false ||
    (machineId !== undefined && (listed.machines ?? []).includes(machineId))
  );
}

/** A listed plugin's state as the machine in view has it. */
function stateIn(
  listed: InstalledPluginsResponse["plugins"][number],
  view: PluginView | undefined,
  selfId: string | undefined,
): { state: ModuleState; error?: string; unsatisfied?: string } {
  const local = (row: InstalledPluginsResponse["plugins"][number]) => {
    const unsatisfied =
      row.unsatisfied !== undefined ? { unsatisfied: row.unsatisfied.reason } : {};
    return row.active
      ? { state: "active" as const, ...unsatisfied }
      : row.unsatisfied?.disabled === true
        ? { state: "disabled" as const, ...unsatisfied }
        : row.error !== undefined
          ? { state: "failed" as const, error: row.error }
          : { state: "pending" as const };
  };
  if (view === undefined || view.machineId === selfId) return local(listed);
  const there =
    view.remote?.machineId === view.machineId
      ? view.remote.plugins.find((p) => p.specifier === listed.specifier)
      : undefined;
  return there === undefined ? { state: "unsynced" } : local(there);
}

/**
 * The server modules of the page, as the machine in view has them: first what this Project
 * lists (each with its registry entry when an index has one), then what it could ask for — the
 * registry's entries it does not list, and what the build ships that no index knows (offered
 * without a description: the build has it, so it installs without a download).
 */
export function moduleParts(
  deployment: InstalledPluginsResponse | null,
  index: readonly PluginIndexEntry[],
  view?: PluginView,
): ModulePart[] {
  const machineId = view?.machineId ?? deployment?.machineId;
  const parts: ModulePart[] = [];
  for (const listed of deployment?.plugins ?? []) {
    if (!runsOn(listed, machineId)) continue;
    const shared = listed.everywhere !== false;
    parts.push({
      specifier: listed.specifier,
      entry: index.find((e) => e.name === listed.specifier),
      ...stateIn(listed, view, deployment?.machineId),
      shipped:
        listed.builtin || (view?.remote ?? deployment)?.shipped.includes(listed.specifier) === true,
      ...(listed.linked === true ? { linked: true, linkPath: listed.linkPath } : {}),
      ...(shared ? { shared: true as const, removeBlocked: S.plugins.sharedHint } : {}),
    });
  }
  // Anything outside this machine's own and shared tables can be installed here.
  const listed = new Set(
    (deployment?.plugins ?? []).filter((p) => runsOn(p, machineId)).map((p) => p.specifier),
  );
  const shippedList = (view?.remote ?? deployment)?.shipped ?? [];
  const seen = new Set(parts.map((p) => p.specifier));
  for (const entry of index) {
    if (listed.has(entry.name) || seen.has(entry.name)) continue;
    seen.add(entry.name);
    parts.push({
      specifier: entry.name,
      entry,
      state: "none",
      shipped: shippedList.includes(entry.name),
    });
  }
  for (const name of shippedList) {
    if (listed.has(name) || seen.has(name)) continue;
    seen.add(name);
    parts.push({ specifier: name, entry: undefined, state: "none", shipped: true });
  }
  return parts;
}

/**
 * Every row of the page: the library's plugins under the category their group gave them, and
 * the server modules under the first category of their index entry the page knows (else
 * `other`). A module whose package is a library plugin's (its `package`) joins that plugin's row.
 */
export function pluginRows(
  groups: readonly PluginGroupItem[],
  modules: readonly ModulePart[],
): PluginRow[] {
  const rows: PluginRow[] = [];
  const byPackage = new Map<string, PluginRow>();
  for (const group of groups) {
    for (const plugin of group.plugins) {
      const row: PluginRow = {
        key: `library:${plugin.name}`,
        name: plugin.name,
        category: group.id,
        library: plugin,
      };
      rows.push(row);
      byPackage.set(plugin.package, row);
    }
  }
  const known = new Set([...PLUGIN_CATEGORIES, ...groups].map((category) => category.id));
  for (const part of modules) {
    const both = byPackage.get(part.specifier);
    if (both !== undefined) {
      both.module = part;
      continue;
    }
    rows.push({
      key: `module:${part.specifier}`,
      name: unscopedName(part.specifier),
      category: (part.entry?.categories ?? []).find((c) => known.has(c)) ?? OTHER_CATEGORY,
      module: part,
    });
  }
  return rows;
}

const OTHER_CATEGORY = "other";

/** Official market order, including categories that only remote packages fill. A newer library
 * can supply additional categories or localized titles. Other stays last. */
export function pluginCategories(
  groups: readonly PluginGroupItem[],
  locale: "zh" | "en",
): { id: string; title: string }[] {
  const categories = new Map<string, PluginCategory>();
  for (const category of [...PLUGIN_CATEGORIES, ...groups]) categories.set(category.id, category);
  const other = categories.get(OTHER_CATEGORY);
  categories.delete(OTHER_CATEGORY);
  return [
    ...Array.from(categories.values(), (category) => ({
      id: category.id,
      title: sentenceCase(localizedText(locale, category.title, category.titleZh)),
    })),
    {
      id: OTHER_CATEGORY,
      title: other
        ? sentenceCase(localizedText(locale, other.title, other.titleZh))
        : S.plugins.otherCategory,
    },
  ];
}

/** Words that keep their capital inside a sentence-cased label (glossary terms kept in English). */
const KEPT_CAPITALS = new Set(["Agent", "Agents", "Project", "Projects", "PenguinHarness"]);

/**
 * A category title from data in sentence case, as every label is drawn ("Office Productivity" →
 * "Office productivity"): after the first word, a capitalised word is lowered unless it is an
 * acronym or mixed case ("AI", "macOS") or a kept term ("Agent"). Text without Latin capitals
 * (Chinese) passes unchanged.
 */
export function sentenceCase(title: string): string {
  let first = true;
  return title.replace(/[A-Za-z][A-Za-z'’]*/g, (word) => {
    if (first) {
      first = false;
      return word;
    }
    if (KEPT_CAPITALS.has(word) || !/^[A-Z][a-z'’]*$/.test(word)) return word;
    return word.toLowerCase();
  });
}

/** One machine's rows on the page across machines: this server's first (`machineId` null). */
export interface MachineSection {
  machineId: string | null;
  label: string | null;
  rows: PluginRow[];
}

/**
 * Rows split by the machine they come from, in the rows' order within each: this server's
 * section first, then each machine in order of its first row. Empty sections are left out.
 */
export function machineSections(rows: readonly PluginRow[]): MachineSection[] {
  const here: MachineSection = { machineId: null, label: null, rows: [] };
  const out: MachineSection[] = [here];
  for (const row of rows) {
    if (row.origin === undefined) {
      here.rows.push(row);
      continue;
    }
    let section = out.find((s) => s.machineId === row.origin!.machineId);
    if (section === undefined) {
      section = { machineId: row.origin.machineId, label: row.origin.label, rows: [] };
      out.push(section);
    }
    section.rows.push(row);
  }
  return out.filter((section) => section.rows.length > 0);
}

/** Whether a row passes the search box: its names, display names, descriptions, keywords and MCP servers (name and target) hold the query. */
export function rowMatches(row: PluginRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  const plugin = row.library;
  const entry = row.module?.entry;
  const text = [
    row.name,
    plugin?.title,
    plugin?.titleZh,
    plugin?.description,
    plugin?.descriptionZh,
    plugin?.shortDescription,
    plugin?.shortDescriptionZh,
    row.module?.specifier,
    entry?.title,
    entry?.titleZh,
    entry?.description,
    entry?.descriptionZh,
    entry?.shortDescription,
    entry?.shortDescriptionZh,
    ...(entry?.keywords ?? []),
    ...(plugin?.mcpServers ?? []).flatMap((server) => [server.name, server.target]),
  ]
    .filter((t): t is string => t !== undefined)
    .join(" ");
  return text.toLowerCase().includes(q);
}

/** One category with its rows. */
export interface PluginGroup {
  id: string;
  title: string;
  rows: PluginRow[];
}

/** The rows by category, in the categories' order, by name in each. One with no row is left out. */
export function groupRows(
  rows: readonly PluginRow[],
  categories: readonly { id: string; title: string }[],
): PluginGroup[] {
  const sorted = [...rows].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return categories
    .map((c) => ({ ...c, rows: sorted.filter((row) => row.category === c.id) }))
    .filter((group) => group.rows.length > 0);
}
