/**
 * The plugin host: the plugins this process loaded, as module definitions the
 * platform boots as children of its tree. Kept out of ./index.ts so the published
 * `@prismshadow/penguin-server/plugin` subpath stays types only.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { readPackageCard } from "@prismshadow/penguin-core/plugin-host";
import type { IconImage } from "@prismshadow/penguin-core/plugin-host";
import type { IfaceTable, ModuleDef, Resources } from "@prismshadow/penguin-core/kernel";
import type { UnsatisfiedPlugin } from "./types.js";

/** One loaded plugin: the package, its modules and stand-ins with manifests paired to code, and its generated table. */
export interface LoadedPlugin {
  specifier: string;
  /**
   * The entry file this was imported from, when there was one to resolve. It is what makes a
   * REUSE safe: the specifier alone does not say which bytes are behind it, and a hot push
   * moves the builtin plugins to a new assets directory — so an entry held from before the
   * push resolves to a different file, and must be imported again rather than kept. Absent on
   * an entry from a generation older than this field (re-imported, which is correct for it)
   * and on a bare specifier the installation itself resolves.
   */
  file?: string | null;
  /**
   * The entry file's modification time when it was imported. A file rewritten in place keeps
   * its path, so the path alone would reuse the old code; absent on an older generation's
   * entry, which is then imported again.
   */
  stamp?: number | null;
  /** Built-in archive dependency spec active when this entry was imported (guarding coarse mtimes). */
  builtinSpec?: string | null;
  /** Nodes the plugin adds under the root. */
  modules: ModuleDef[];
  /** Nodes the plugin stands in for, by the replaced node's name. */
  replaces: ModuleDef[];
  /** The interfaces and types the package's `ifaces.json` carries; absent for a module built in code. */
  ifaces?: IfaceTable;
  /** The `name` read from the package's `package.json`, if any. */
  packageName?: string | null;
}

const MAX_MERGED_IFACES_CACHE = 32;
const mergedIfacesCache: Array<{
  host: IfaceTable;
  pluginIfaces: readonly IfaceTable[];
  merged: IfaceTable;
}> = [];

/** One host per platform generation; load order is the order the modules join the tree. */
export class PluginHost {
  private readonly plugins: LoadedPlugin[] = [];
  /** specifier → why a listed plugin is not here; what a surface reports beside its row. */
  private readonly failures = new Map<string, string>();
  /** specifier → a loaded plugin the generation holding this host could not fully run. */
  private unmet = new Map<string, UnsatisfiedPlugin>();

  // Required status belongs to this generation, not to an entry reused by the next one.
  constructor(private readonly required: ReadonlySet<string> = new Set()) {}

  /** Registers a plugin; a module name already taken within the same policy group is refused. */
  use(plugin: LoadedPlugin): void {
    const isReq = this.required.has(plugin.specifier);
    const sameGroup = this.plugins.filter((p) => this.required.has(p.specifier) === isReq);
    const taken = new Set(sameGroup.flatMap((p) => p.modules).map((m) => m.manifest.name));
    for (const m of plugin.modules) {
      if (taken.has(m.manifest.name)) {
        throw new Error(
          `plugin '${plugin.specifier}': module '${m.manifest.name}' is already loaded by another plugin`,
        );
      }
    }
    const replaced = this.replacements();
    for (const m of plugin.replaces) {
      if (replaced.has(m.manifest.name)) {
        throw new Error(
          `plugin '${plugin.specifier}': '${m.manifest.name}' is already replaced by another plugin`,
        );
      }
    }
    this.plugins.push(plugin);
  }

  /** Every plugin module, in load order — what the platform adds to its tree. */
  modules(): readonly ModuleDef[] {
    return this.plugins.flatMap((e) => e.modules);
  }

  /** Required platform library modules, in load order. */
  requiredModules(): readonly ModuleDef[] {
    return this.plugins.filter((e) => this.required.has(e.specifier)).flatMap((e) => e.modules);
  }

  /** The nodes plugins stand in for, by name — what the platform builds instead of its own. */
  replacements(): ReadonlyMap<string, ModuleDef> {
    return new Map(this.plugins.flatMap((e) => e.replaces.map((m) => [m.manifest.name, m])));
  }

  /**
   * The host's table with every plugin's folded in — what the tree is checked against. On
   * a key both carry (a plugin's table copies the host interfaces it compiled against) the
   * host's entry stands: it is what is provided, and what a hand-written manifest was
   * always looked up in.
   */
  ifaces(host: IfaceTable): IfaceTable {
    const pluginIfaces: IfaceTable[] = [];
    for (const plugin of this.plugins) {
      if (plugin.ifaces !== undefined) pluginIfaces.push(plugin.ifaces);
    }
    for (let i = mergedIfacesCache.length - 1; i >= 0; i--) {
      const entry = mergedIfacesCache[i]!;
      if (
        entry.host === host &&
        entry.pluginIfaces.length === pluginIfaces.length &&
        entry.pluginIfaces.every((t, idx) => t === pluginIfaces[idx])
      ) {
        if (i !== mergedIfacesCache.length - 1) {
          mergedIfacesCache.splice(i, 1);
          mergedIfacesCache.push(entry);
        }
        return entry.merged;
      }
    }
    const ifaces = { ...host.ifaces };
    const types = { ...host.types };
    for (const table of pluginIfaces) {
      for (const [key, decl] of Object.entries(table.ifaces)) ifaces[key] ??= decl;
      for (const [key, decl] of Object.entries(table.types)) types[key] ??= decl;
    }
    const merged: IfaceTable = { ifaces, types };
    if (mergedIfacesCache.length >= MAX_MERGED_IFACES_CACHE) mergedIfacesCache.shift();
    mergedIfacesCache.push({ host, pluginIfaces, merged });
    return merged;
  }

  /** Optional/operator-loaded plugins, by specifier — what Plugins UI and contribution routes read. */
  entries(): ReadonlyMap<string, LoadedPlugin> {
    const entries = this.allEntries();
    for (const name of this.required) entries.delete(name);
    return entries;
  }

  /** Every loaded plugin (required and optional), by specifier — the shared cross-generation reuse map. */
  allEntries(): Map<string, LoadedPlugin> {
    return new Map(this.plugins.map((e) => [e.specifier, e]));
  }

  /** Records why a listed plugin could not be loaded into this host. */
  skip(specifier: string, reason: string): void {
    this.failures.set(specifier, reason);
  }

  /** The listed plugins this host could not load, each with its reason. */
  skipped(): ReadonlyMap<string, string> {
    return this.failures;
  }

  /**
   * Records what the booted tree runs without (plugin/unsatisfied.ts). Replaced whole at every
   * boot: it is a fact about one generation, and a host that outlives its generation (a bare
   * kernel keeps the one it was handed) must not carry the last one's.
   */
  setUnsatisfied(plugins: readonly UnsatisfiedPlugin[]): void {
    this.unmet = new Map(plugins.map((p) => [p.specifier, p]));
  }

  /** The loaded plugins this generation could not fully run, each with what became of it. */
  unsatisfied(): ReadonlyMap<string, UnsatisfiedPlugin> {
    return this.unmet;
  }

  /** Nothing to release at process exit: modules dispose with the App that created them. */
  dispose(): void {}
}

/**
 * The names of the server modules plugins add to the generation `host` belongs to: every loaded
 * plugin's modules and stand-ins, except those of a plugin this build left out
 * (plugin/unsatisfied.ts). What `GET /api/contributions` lists as `modules`, so the Web App draws a
 * plugin's web half only while its server half runs. Read when asked, not at boot: the host
 * learns what was left out once the tree has booted.
 */
export function runningPluginModules(host: PluginHost): string[] {
  // A host registered by a generation older than the record has none to give.
  const unmet = typeof host.unsatisfied === "function" ? host.unsatisfied() : new Map();
  return [...host.entries().values()]
    .filter((plugin) => unmet.get(plugin.specifier)?.disabled !== true)
    .flatMap((plugin) => [...plugin.modules, ...plugin.replaces].map((m) => m.manifest.name));
}

/**
 * The package (its specifier) of the loaded plugin that adds `module` to the tree — one of its
 * modules or stand-ins, or a child of one — or undefined for a module of the host's own. What a
 * settings group declared by that module is said to belong to (the Settings dialog draws it on
 * the plugin's page).
 */
export function pluginPackageOf(host: PluginHost, module: string): string | undefined {
  const unmet = typeof host.unsatisfied === "function" ? host.unsatisfied() : new Map();
  const declares = (def: ModuleDef): boolean =>
    def.manifest.name === module || (def.children ?? []).some(declares);
  for (const plugin of host.entries().values()) {
    if (unmet.get(plugin.specifier)?.disabled === true) continue;
    if ([...plugin.modules, ...plugin.replaces].some(declares)) return plugin.specifier;
  }
  return undefined;
}

/**
 * A loaded plugin's display name, from its card (`PluginLibraryModule.cards`, which any of its
 * modules may contribute): what a page that names another plugin calls it. Undefined when the
 * package is not loaded or carries no titled card.
 */
export function pluginTitleOf(
  host: PluginHost,
  specifier: string,
): { title: string; titleZh?: string } | undefined {
  const plugin = host.entries().get(specifier);
  if (plugin === undefined) return undefined;
  const walk = (def: ModuleDef): { title: string; titleZh?: string } | undefined => {
    for (const card of def.manifest.contributes["PluginLibraryModule.cards"] ?? []) {
      if (typeof card.title === "string") {
        return {
          title: card.title,
          ...(typeof card.titleZh === "string" ? { titleZh: card.titleZh } : {}),
        };
      }
    }
    for (const child of def.children ?? []) {
      const found = walk(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (const def of [...plugin.modules, ...plugin.replaces]) {
    const found = walk(def);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** What a loaded plugin's package says of itself on this machine: its npm version and its icon. */
export interface PluginPackageDisplay {
  version?: string;
  icon?: IconImage;
}

const packageDisplays = new WeakMap<LoadedPlugin, PluginPackageDisplay>();

/**
 * A loaded plugin's package as this machine holds it: the version its package.json carries and its
 * icon (the card's `icon`, else `icon.<ext>` at the package root; one that will not do is left
 * out), read from the package its entry file was imported from — the nearest package.json above
 * it — once per loaded plugin. What names the page of a plugin the plugin library does not list (a
 * sandbox backend's) beside its card title. Empty when the package is not loaded, its entry file
 * is not known, or nothing there reads.
 */
export function pluginPackageDisplayOf(host: PluginHost, specifier: string): PluginPackageDisplay {
  const plugin = host.entries().get(specifier);
  if (plugin === undefined) return {};
  const known = packageDisplays.get(plugin);
  if (known !== undefined) return known;
  const display: PluginPackageDisplay = {};
  const dir = plugin.file ? packageDirAbove(plugin.file) : null;
  if (dir !== null) {
    try {
      const { version } = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
        version?: unknown;
      };
      if (typeof version === "string" && version !== "") display.version = version;
    } catch {
      // A package.json that will not parse names no version.
    }
    const { icon } = readPackageCard(dir);
    if (icon !== undefined) display.icon = icon;
  }
  packageDisplays.set(plugin, display);
  return display;
}

/** The directory of the nearest package.json above `file`, or null when there is none. */
function packageDirAbove(file: string): string | null {
  for (let dir = path.dirname(file); ;) {
    if (existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Registry key for the loaded plugin host.
 *
 * Nothing about the host is the runtime's business: which plugins a deployment runs is
 * configuration the platform reads, the modules go into the platform's tree, and a platform
 * route writes this very entry when the list changes (http/routes/plugins-installed.ts). It
 * is parked only because the imported objects must survive a swap — a re-import would give
 * the successor different module instances.
 *
 * The platform builds it, at its own boot (plugin/loader.ts's loadPluginHost). The runtime
 * keeps a load of its own only as a shim for platforms older than that move.
 */
export const PLUGINS_RESOURCE_ID = "platform.plugins";

/**
 * The host the runtime loaded (see ./loader.ts), or an empty one — the honest reading
 * of "this runtime knows nothing about plugins".
 *
 * CLAIMED, not imported: a pushed bundle is compiled standalone, so a module-level host
 * inside it would be a second, empty one and every configured plugin would go missing
 * on the first hot push.
 */
export function pluginHostFrom(resources: Resources): PluginHost {
  const claimed = resources.claim<Partial<PluginHost> | null>(PLUGINS_RESOURCE_ID);
  // A runtime older than this contract publishes a host of another shape (the activate-era
  // one, or one without replacements). A pushed platform must still boot on it, so an
  // unrecognized host reads as "no plugins": what it registered belongs to a generation this
  // platform cannot honor, and the seam says so rather than crashing.
  if (claimed === null || claimed === undefined || typeof claimed.modules !== "function") {
    return new PluginHost();
  }
  if (typeof claimed.replacements !== "function") {
    const host = new PluginHost();
    for (const m of claimed.modules()) {
      host.use({ specifier: m.manifest.name, modules: [m], replaces: [] });
    }
    return host;
  }
  return claimed as PluginHost;
}
