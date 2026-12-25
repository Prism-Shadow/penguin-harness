/**
 * The Plugins page's rows, and how they are grouped and searched (pure decisions, unit tested).
 *
 * Every plugin is one row and one card, whatever it carries: a library plugin (Skills, a hook
 * package and/or MCP servers, installed per Agent), a server module (installed on the server,
 * listed per Project), or a package that is both — a library plugin `x` and the module
 * `@penguinharness/x` are one row.
 *
 * Groups default to the plugin's category; the page can group by status or by what a plugin
 * carries instead, or not group at all, and the search box narrows the rows. The market shows
 * each group as a tab (plugin-market.ts). The grouping is remembered per browser
 * (`penguin.pluginsGroupBy`); the search is not.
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
import { pickIndexEntry } from "@prismshadow/penguin-server/api";
import { S, localizedText } from "@prismshadow/penguin-web/internal";
import { PLUGIN_STATUSES, type ModuleState, type PluginStatus } from "./plugin-status";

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
  /** The version actually resolved by the machine in view. */
  version?: string;
  otherPlatform?: string[];
  registry?: "loading" | "failed" | "answered";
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

/**
 * Filters plugin rows by `compatible.penguin` against the originating server's version when
 * `compatibleOnly` is on. Rows from remote machines (`row.origin !== undefined`) are left
 * unfiltered unless that remote machine's version is supplied — never evaluated against the local
 * server's version. Display filter only: turning off `compatibleOnly` reveals every row.
 */
export function filterCompatibleRows(
  rows: readonly PluginRow[],
  localPenguinVersion: string | undefined,
  compatibleOnly: boolean,
  remoteVersionOf?: (machineId: string) => string | undefined,
): { rows: PluginRow[]; hiddenCount: number } {
  const compatible = rows.filter((row) => {
    const hostVersion =
      row.origin === undefined ? localPenguinVersion : remoteVersionOf?.(row.origin.machineId);
    return isRowCompatible(row, hostVersion);
  });
  const hiddenCount = rows.length - compatible.length;
  return {
    rows: compatibleOnly ? compatible : [...rows],
    hiddenCount,
  };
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
export function indexEntryOf(
  index: readonly PluginIndexEntry[],
  name: string,
): PluginIndexEntry | undefined {
  const pick = pickIndexEntry(index, name, {});
  return "refused" in pick ? index.find((e) => e.name === name) : pick;
}

/**
 * The version of the copy the machine in view has on disk: that machine's own answer for
 * another machine, this server's otherwise — what it resolves there, which is not
 * necessarily what the registry lists (a machine can hold an older copy than the index).
 */
function versionIn(
  listed: InstalledPluginsResponse["plugins"][number],
  view: PluginView | undefined,
  selfId: string | undefined,
): string | undefined {
  if (view === undefined || view.machineId === selfId) return listed.version;
  return view.remote?.machineId === view.machineId
    ? view.remote.plugins.find((p) => p.specifier === listed.specifier)?.version
    : undefined;
}

/**
 * The platforms an entry runs on when the machine in view is none of them, else undefined.
 * Unknown either way — no `os` on the entry, or a server too old to say its platform — reads
 * as applicable: the backend itself still declines to load where it cannot run.
 */
function otherPlatformOf(
  entry: PluginIndexEntry | undefined,
  platform: string | undefined,
): string[] | undefined {
  const os = entry?.os;
  if (os === undefined || os.length === 0 || platform === undefined) return undefined;
  return os.includes(platform) ? undefined : os;
}

/** A `process.platform` word as people name the OS; the same in every UI language. */
export function platformName(platform: string): string {
  return platform === "darwin"
    ? "macOS"
    : platform === "win32"
      ? "Windows"
      : platform === "linux"
        ? "Linux"
        : platform;
}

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
    const version = versionIn(listed, view, deployment?.machineId);
    parts.push({
      specifier: listed.specifier,
      entry: indexEntryOf(index, listed.specifier),
      ...stateIn(listed, view, deployment?.machineId),
      ...(version === undefined ? {} : { version }),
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
  const answer =
    view === undefined || view.machineId === deployment?.machineId
      ? deployment
      : view.remote?.machineId === view.machineId
        ? view.remote
        : null;
  const shippedList = (view?.remote ?? deployment)?.shipped ?? [];
  const seen = new Set(parts.map((p) => p.specifier));
  for (const { name } of index) {
    if (listed.has(name) || seen.has(name)) continue;
    seen.add(name);
    const entry = indexEntryOf(index, name)!;
    const otherPlatform = otherPlatformOf(entry, answer?.platform);
    parts.push({
      specifier: entry.name,
      entry,
      state: "none",
      shipped: shippedList.includes(entry.name),
      ...(otherPlatform === undefined ? {} : { otherPlatform }),
    });
  }
  for (const name of shippedList) {
    if (listed.has(name) || seen.has(name)) continue;
    seen.add(name);
    parts.push({ specifier: name, entry: undefined, state: "none", shipped: true });
  }
  return [
    ...parts.filter((p) => p.otherPlatform === undefined),
    ...parts.filter((p) => p.otherPlatform !== undefined),
  ];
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
      title: localizedText(locale, category.title, category.titleZh),
    })),
    {
      id: OTHER_CATEGORY,
      title: other ? localizedText(locale, other.title, other.titleZh) : S.plugins.otherCategory,
    },
  ];
}

/** What a plugin carries: the payloads the grouping by content names. */
export const PLUGIN_KINDS = ["skills", "hooks", "mcp", "workbenches", "modules"] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];

/**
 * The index keywords that say what a package carries before it is on the server, in the order
 * a row takes the first it has: an index row lists no contributions, so these are how a
 * workbench plugin listed by the index shows under Workbenches before anyone installs it.
 */
const KEYWORD_KINDS = ["workbenches", "skills", "hooks", "mcp"] as const;

/**
 * The one kind a row is grouped under: a server module first — unless it has no library part
 * and its index keywords name what it carries — then workbenches, Skills, hooks, MCP servers.
 */
export function primaryKind(row: PluginRow): PluginKind {
  if (row.module !== undefined) {
    const keywords = row.library === undefined ? (row.module.entry?.keywords ?? []) : [];
    return KEYWORD_KINDS.find((kind) => keywords.includes(kind)) ?? "modules";
  }
  const plugin = row.library;
  if ((plugin?.workbenches?.length ?? 0) > 0) return "workbenches";
  if ((plugin?.skills.length ?? 0) > 0) return "skills";
  if ((plugin?.hooks.length ?? 0) > 0) return "hooks";
  return (plugin?.mcpServers.length ?? 0) > 0 ? "mcp" : "hooks";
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

/** How the rows are grouped. */
export const PLUGIN_GROUP_BYS = ["category", "status", "kind", "none"] as const;
export type PluginGroupBy = (typeof PLUGIN_GROUP_BYS)[number];

/** One section of the page; `none` makes one untitled group of everything. */
export interface PluginGroup {
  id: string;
  title: string;
  rows: PluginRow[];
}

/**
 * The rows in sections: by category in the categories' order, by status in PLUGIN_STATUSES
 * order (what wants a look first), by what a plugin carries (Skills, hooks, MCP servers, server
 * modules), or one untitled section. A section with no rows is left out; rows are in name order.
 */
export function groupRows(
  rows: readonly PluginRow[],
  statusOf: (row: PluginRow) => PluginStatus,
  by: PluginGroupBy,
  categories: readonly { id: string; title: string }[],
): PluginGroup[] {
  const sorted = [...rows].sort(
    (a, b) =>
      Number(a.module?.otherPlatform !== undefined) -
        Number(b.module?.otherPlatform !== undefined) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  const sections: { id: string; title: string; keep: (row: PluginRow) => boolean }[] =
    by === "category"
      ? categories.map((c) => ({ ...c, keep: (row) => row.category === c.id }))
      : by === "status"
        ? PLUGIN_STATUSES.map((s) => ({
            id: s,
            title: S.plugins.status[s],
            keep: (row) => statusOf(row) === s,
          }))
        : by === "kind"
          ? PLUGIN_KINDS.map((k) => ({
              id: k,
              title: S.plugins.kindLabel[k],
              keep: (row) => primaryKind(row) === k,
            }))
          : [{ id: "all", title: "", keep: () => true }];
  return sections
    .map(({ id, title, keep }) => ({ id, title, rows: sorted.filter(keep) }))
    .filter((group) => group.rows.length > 0);
}

/** Minimal storage interface (the subset of localStorage used here); tests inject an in-memory one. */
export interface PluginsPageStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PLUGINS_GROUP_BY_KEY = "penguin.pluginsGroupBy";

/**
 * The grouping this browser last chose; category when nothing usable is stored, or storage
 * throws (it does where site data is blocked — `localStorage` is touched inside the try).
 */
export function initialPluginsGroupBy(storage?: PluginsPageStorage): PluginGroupBy {
  try {
    const stored = (storage ?? localStorage).getItem(PLUGINS_GROUP_BY_KEY);
    return PLUGIN_GROUP_BYS.find((by) => by === stored) ?? "category";
  } catch {
    return "category";
  }
}

/** Remembers the grouping (best-effort: quota limits / private browsing fail silently). */
export function storePluginsGroupBy(by: PluginGroupBy, storage?: PluginsPageStorage): void {
  try {
    (storage ?? localStorage).setItem(PLUGINS_GROUP_BY_KEY, by);
  } catch {
    /* best-effort persistence */
  }
}
