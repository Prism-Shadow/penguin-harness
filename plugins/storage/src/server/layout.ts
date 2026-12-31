/**
 * Which storage category each part of the data root falls in, and where the caches are.
 *
 * Every byte the Storage page counts falls in exactly one category (../types.ts StorageCategory).
 * Every place inside a Project is built by the host's layout (`DataLayout`, which the plugin face
 * hands over: `agentDir`, `tracesDir`, `scratchpadDir`, `workspacesDir`, …), never joined here by
 * name, so a folder that moves (Projects under a `projects/` level, say) moves for the Storage page
 * with the host's helper and no edit here. The server's own top-level folders are the root's
 * entries by name. Anything under a measured unit that no entry names is `other`.
 *
 * {@link CACHE_LOCATIONS} is the one list of folders whose contents can be regenerated, and so
 * cleaned: each is measured as `caches`, and each entry in it is a cleanup item of its own, with
 * the check that says when it may go. A new cache folder joins the Storage page by being added
 * here through its own helper. A workbench's other folders, `app/data/` and the server's `run/`,
 * are `other`.
 *
 * What takes room has a name a person knows: `other` is the small rest (the database, the
 * organizations). PenguinHarness's own files stand with the plugins, for the bar has no colour left
 * for a kind of their own.
 */
import path from "node:path";
import type { DataLayout } from "@prismshadow/penguin-server/plugin";
import type {
  StorageBytes,
  StorageCategory,
  StorageCleanupItem,
  StorageCleanupKind,
} from "../types.js";

/** The categories, in the order the page lists them. */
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

/** No bytes in any category. */
export function emptyBytes(): StorageBytes {
  return {
    traces: 0,
    agentState: 0,
    workspaces: 0,
    scratchpads: 0,
    caches: 0,
    logs: 0,
    plugins: 0,
    other: 0,
  };
}

/** Adds `b` into `a`, category by category. */
export function addBytes(a: StorageBytes, b: StorageBytes): void {
  for (const category of STORAGE_CATEGORIES) a[category] += b[category];
}

/** The folders of one Agent that hold one category whole, by absolute path. */
export function agentParts(
  layout: DataLayout,
  projectId: string,
  agentId: string,
): Map<string, StorageCategory> {
  return new Map<string, StorageCategory>([
    [layout.tracesDir(projectId, agentId), "traces"],
    [layout.agentStateDir(projectId, agentId), "agentState"],
    [layout.agentStateRepoDir(projectId, agentId), "agentState"],
    [layout.snapshotsDir(projectId, agentId), "agentState"],
  ]);
}

/** The server's own top-level folders with a category of their own, by absolute path. */
export function serverParts(layout: DataLayout): Map<string, StorageCategory> {
  return new Map<string, StorageCategory>([
    [path.join(layout.root(), "logs"), "logs"],
    [layout.pluginsDir(), "plugins"],
    // PenguinHarness itself: the versions it was updated to, their history, and its docs.
    [path.join(layout.root(), "hmr"), "plugins"],
    [path.join(layout.root(), "harness-history"), "plugins"],
    [path.join(layout.root(), "docs"), "plugins"],
  ]);
}

/** One Agent's folders whose entries a cleanup offers one by one: Session scratchpads, Workspaces. */
export function agentItemized(
  layout: DataLayout,
  projectId: string,
  agentId: string,
): { scratchpads: string; workspaces: string } {
  return {
    scratchpads: layout.scratchpadDir(projectId, agentId),
    workspaces: layout.workspacesDir(projectId, agentId),
  };
}

/** What a cache location's check may ask. */
export interface CacheGuards {
  /** Whether any Session of the Agent is in use (the session runtime's SessionActivity). */
  agentInUse(projectId: string, agentId: string): boolean;
  /** Whether another machine, or a job on one, needs the unpacked program (MachineImages). */
  installImageInUse(): boolean;
}

/** Where a cache entry is: its Agent (agent locations), and its own name. */
export interface CacheEntryRef {
  projectId?: string;
  agentId?: string;
  name: string;
}

/** A folder whose entries can be regenerated. */
export interface CacheLocation {
  /** Names the location in a cleanup item's id; stable however the folder's path changes. */
  key: string;
  scope: "agent" | "server";
  kind: Extract<StorageCleanupKind, "agentCache" | "serverCache">;
  /** The folder: an Agent's (`agent`, with its Project and Agent) or the data root's (`server`). */
  dir(layout: DataLayout, projectId?: string, agentId?: string): string;
  /** What its entries are, where their own names say nothing to a person. */
  is?: StorageCleanupItem["is"];
  /** Whether the review ticks its entries to begin with. */
  selected: boolean;
  /** Whether an entry may not go right now. */
  inUse(guards: CacheGuards, entry: CacheEntryRef): boolean;
}

/** An unpacked program's folder: 16 hex digits, as library/machine names it. */
const INSTALL_IMAGE = /^[0-9a-f]{16}$/;

/**
 * The program as it is installed on other machines, unpacked from what the running one ships or a
 * checkout has built: about 110 MB. The server unpacks it again when a machine needs it, so it may
 * go while none does. Beside the folders lie a pointer and half-made ones: never offered.
 */
const installImages = (folder: string): CacheLocation => ({
  key: `machines/${folder}`,
  scope: "server",
  kind: "serverCache",
  dir: (layout) => path.join(layout.root(), "machines", folder),
  is: "installImage",
  selected: true,
  inUse: (guards, entry) => !INSTALL_IMAGE.test(entry.name) || guards.installImageInUse(),
});

export const CACHE_LOCATIONS: readonly CacheLocation[] = [
  {
    // An Agent's reusable tool environments (the system prompt's `shared_env/<name>/`: virtual
    // environments, model and package caches). Any of the Agent's Sessions may be running a
    // command out of one, so an environment waits until none of them is in use. Not ticked to
    // begin with: the Agent reinstalls what it needs, which costs it time on its next run.
    key: "shared_env",
    scope: "agent",
    kind: "agentCache",
    dir: (layout, projectId, agentId) => layout.sharedEnvDir(projectId!, agentId!),
    selected: false,
    inUse: (guards, entry) =>
      entry.projectId !== undefined &&
      entry.agentId !== undefined &&
      guards.agentInUse(entry.projectId, entry.agentId),
  },
  {
    // The disposable files of the Agent's workbenches, one folder per workbench
    // (`app/cache/<id>/`, PRFC-0028): anything a workbench can make again. Like a tool
    // environment, a folder waits until none of the Agent's Sessions is in use, and is not ticked
    // to begin with: a download a workbench's page has not fetched yet may wait in it.
    key: "app/cache",
    scope: "agent",
    kind: "agentCache",
    dir: (layout, projectId, agentId) => layout.workbenchCachesDir(projectId!, agentId!),
    selected: false,
    inUse: (guards, entry) =>
      entry.projectId !== undefined &&
      entry.agentId !== undefined &&
      guards.agentInUse(entry.projectId, entry.agentId),
  },
  {
    // The server's cache root: a dot-name no Project id can take, holding only what the server
    // fetches again when it is missing (the plugin market's pictures, PRFC-0027).
    key: ".cache",
    scope: "server",
    kind: "serverCache",
    dir: (layout) => path.join(layout.root(), ".cache"),
    selected: true,
    inUse: () => false,
  },
  installImages("release-image"),
  installImages("checkout-image"),
];

/** The locations of one scope. */
export function cacheLocations(scope: CacheLocation["scope"]): CacheLocation[] {
  return CACHE_LOCATIONS.filter((location) => location.scope === scope);
}
