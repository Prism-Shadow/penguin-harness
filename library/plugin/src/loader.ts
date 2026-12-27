/**
 * Plugin loading: WHICH plugins a deployment runs is CONFIGURATION, not capability
 * baked into the platform.
 *
 * The configuration is per PROJECT (the `[plugins]` table in `.project_config.toml`), because machines
 * are lent to Projects and that is what says which machines a plugin has to reach. Loading
 * is per PROCESS, though — there is one module tree — so what a deployment runs is the
 * CLOSURE: the union over its Projects. A plugin any Project asks for is in the tree, and
 * what it contributes is visible to all of them.
 *
 * The closure is read from the FILES, without the database: this runs at boot, before the
 * platform exists, and a Project is a folder of `<root>/projects/` holding a `.project_config.toml`.
 *
 * Resolution is anchored at `process.argv[1]`, for the same reason the packaged
 * bundle's own resolver is: a bundle running from `hmr/store` has no node_modules of
 * its own, so anchoring at the bundle would find nothing.
 *
 * Failure is per-entry and non-fatal: an unresolvable or malformed plugin is reported
 * and skipped, leaving its capability unavailable rather than failing the boot. A
 * plugin is a set of modules (core plugin/index.ts): decorated classes, named by the
 * default export, whose manifests the package's generated `ifaces.json` carries.
 */
import fs from "node:fs/promises";
import { parse as parseToml } from "smol-toml";
import {
  effectivePluginTable,
  IFACES_FILE,
  listProjectDirs,
  packageEntry,
  parsePluginTables,
  projectConfigPath,
  readPluginTable,
} from "@prismshadow/penguin-core/plugin-host";
import type { PluginDeclaration } from "@prismshadow/penguin-core/plugin-host";
import { findPackageJSON } from "node:module";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  IfaceTable,
  ManifestTable,
  ModuleClass,
  ModuleDef,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { isBuiltinArchiveSpec } from "./install.js";
import { pluginsPrefix, workspacePrefixManifest } from "./workspace-prefix.js";
import { readManifest } from "@prismshadow/penguin-hmr/manifest";
import { pluginPlatformPorts } from "@prismshadow/penguin-library-http/plugin-ports";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { LoadedPlugin } from "./host.js";
import { PluginHost, pluginHostFrom } from "./host.js";
import {
  enrollHostSharedUrl,
  ensurePluginModuleHooks,
  hostSharedGeneration,
} from "./host-shared.js";
import {
  checkIfaces,
  ifaceQuestions,
  packageOf,
} from "@prismshadow/penguin-library-http/iface-check";
import { isInsideRoot, resolveConfinedPackageEntry } from "./vet.js";
import {
  loadTypeScript,
  TypeScriptUnavailable,
  type TypeScript,
} from "@prismshadow/penguin-library-http/typescript";

function builtinArchiveSpecInManifest(manifestFile: string, name: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(manifestFile, "utf8")) as {
      dependencies?: Record<string, unknown>;
    };
    const spec = raw.dependencies?.[name];
    return typeof spec === "string" && isBuiltinArchiveSpec(spec) ? spec : null;
  } catch {
    return null;
  }
}

function isBuiltinStagedInManifest(manifestFile: string, name: string): boolean {
  return builtinArchiveSpecInManifest(manifestFile, name) !== null;
}

/**
 * Where a Project's list lives, for a surface that has to name the file. The data root's
 * old `plugins.json` is NOT read any more: the list moved into Project config, deliberately
 * without a migration (PRFC-0010), so a deployment that had one starts with no plugins
 * until each Project asks again.
 */
export const PLUGINS_FILE = ".project_config.toml";

export type { LoadedPlugin } from "./host.js";

export interface PluginLoadResult {
  loaded: LoadedPlugin[];
  /** specifier → why it was skipped. */
  failed: Map<string, string>;
}
/**
 * The Project ids of a data root: every folder of `projects/` holding a `.project_config.toml`,
 * links skipped (core's listProjectDirs).
 */
export async function listProjectIds(root: string): Promise<string[]> {
  return (await listProjectDirs(root)).map((project) => project.id);
}

/**
 * What one Project asks `machineId` to run, in the order it wrote them; empty when it asks
 * for none. `machineId` is the machine's own id — this server's, for what it loads itself —
 * and null reads the shared table alone.
 */
export async function readProjectPluginList(
  root: string,
  projectId: string,
  machineId: string | null = null,
): Promise<string[]> {
  let text: string;
  try {
    text = await fs.readFile(projectConfigPath(root, projectId), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    // A Project whose config cannot be read (permissions, a directory in its place) is a
    // configuration fault, but not this one's to fail the boot over: its models are just as
    // unreadable, and the deployment must still come up for every other Project. The list
    // view reports the fault on that Project (routes/plugins-installed.ts).
    console.error(
      `[plugins] ${projectId}: .project_config.toml could not be read, its plugins are skipped: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
  let parsed: unknown;
  try {
    parsed = parseToml(text);
  } catch (err) {
    // The same for one that does not parse.
    console.error(
      `[plugins] ${projectId}: .project_config.toml is not valid TOML, its plugins are skipped: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
  const tables = parsePluginTables((parsed as { plugins?: unknown }).plugins);
  return tables === undefined ? [] : Object.keys(effectivePluginTable(tables, machineId));
}

/**
 * The closure a machine runs: the union over this root's Projects of what each asks THAT
 * machine for, first-asked order. One process, one module tree — so with this server's own
 * id it is what `loadPlugins` loads, whoever asked for it; a plugin every Project lists only
 * for other machines is neither loaded nor installed here.
 */
export async function readPluginClosure(
  root: string,
  machineId: string | null = null,
): Promise<string[]> {
  const out: string[] = [];
  for (const projectId of await listProjectIds(root)) {
    for (const specifier of await readProjectPluginList(root, projectId, machineId)) {
      if (!out.includes(specifier)) out.push(specifier);
    }
  }
  return out;
}

/**
 * Where plugins are looked for, in order. Each is an npm prefix (`<dir>/package.json` +
 * `<dir>/node_modules/…`) except the installation entry, which resolves as the running
 * program does:
 *
 *   1. `<root>/plugins` — what the Plugins page installs; the operator's explicit choice.
 *   2. `<assets>/plugins` — the BUILTIN plugins the committed hot push carried
 *      (scripts/build-plugins.mjs), i.e. the plugins of the revision that is running.
 *   3. `<installation>/plugins` — the builtin plugins the build shipped (the desktop app
 *      stages them beside `skills/`), for a deployment nothing was ever pushed to; in a
 *      workspace checkout, then its one staged prefix (plugin/workspace-prefix.ts).
 *   4. the installation entry — a plugin installed globally beside the program.
 *
 * A prefix marked `builtin` is one the harness ships, not one the operator installed.
 */
export interface PluginBase {
  file: string;
  builtin: boolean;
  /**
   * The running program's entry rather than an npm prefix: a specifier resolves from it the
   * way the program's own imports do, `node_modules` upward. A prefix answers only for what
   * is under its OWN `node_modules` — the walk upward would otherwise find a package beside
   * the program from the builtin prefix and label it built in.
   */
  program?: true;
  /**
   * Flat directory layout (`<dir>/package.json` with `dependencies` + `<dir>/<pkg>/`, no nested
   * `node_modules`) used where npm tarballs cannot ship nested `node_modules`. Requires exact
   * declared package name, realpath containment, and an entry inside the package directory.
   */
  flat?: true;
  /**
   * Restrict discovery and resolution to package names with this prefix and a code entry
   * (used for an installed `@prismshadow/penguin-server` host's own `package.json`, reusing its
   * deployed `node_modules/` once without a second `plugins/` copy).
   */
  packagePrefix?: string;
}

const HOST_SERVER_PACKAGE = "@prismshadow/penguin-server";
const HOST_PLUGIN_PREFIX = "@penguinharness/";

function hostPluginsBase(entry: string): PluginBase | null {
  const manifest = path.join(path.dirname(entry), "..", "package.json");
  try {
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { name?: unknown };
    if (pkg.name !== HOST_SERVER_PACKAGE) return null;
  } catch {
    return null;
  }
  return { file: manifest, builtin: true, packagePrefix: HOST_PLUGIN_PREFIX };
}

/** A bare package name, scoped or not — never a subpath, a path, a URL or a version range. */
export const PACKAGE_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/** Why a specifier cannot name a plugin, or null when it is a package name or a path. */
export function specifierFault(specifier: string): string | null {
  if (path.isAbsolute(specifier) || PACKAGE_NAME.test(specifier)) return null;
  return `'${specifier}' is not a package name: a plugin is named by its package, never by a subpath, a URL or a version range`;
}

export function pluginBases(root: string | undefined, assetsDir: string | null): PluginBase[] {
  const bases: PluginBase[] = [];
  if (root !== undefined && root !== "") {
    bases.push({ file: path.join(pluginsPrefix(root), "package.json"), builtin: false });
  }
  if (assetsDir !== null) {
    // A push carries the prefix as archives; they are unpacked before anything resolves.
    bases.push({
      file: path.join(
        pluginPlatformPorts().unpackedAssetsDir(assetsDir),
        "plugins",
        "package.json",
      ),
      builtin: true,
    });
  }
  const entry = process.argv[1];
  if (typeof entry === "string" && entry.length > 0) {
    const installation = path.join(path.dirname(entry), "..", "plugins", "package.json");
    bases.push({ file: installation, builtin: true });
    // A checkout's entries share one staged prefix (plugin/workspace-prefix.ts).
    const workspace = workspacePrefixManifest(entry);
    if (workspace !== null && path.resolve(workspace) !== path.resolve(installation)) {
      bases.push({ file: workspace, builtin: true });
    }
    if (!existsSync(installation) && workspace === null) {
      const host = hostPluginsBase(entry);
      if (host !== null) bases.push(host);
    }
    bases.push({ file: entry, builtin: false, program: true });
  }
  return bases;
}

/** The assets directory of the committed version, read from harness.json without a host. */
export async function committedAssetsDir(root: string): Promise<string | null> {
  const manifest = await readManifest(root);
  const dir = manifest?.assets?.dir;
  return typeof dir === "string" ? path.join(root, "hmr", dir) : null;
}

/**
 * The package a bare specifier names, looked up from a base the way Node looks up any
 * package (`node_modules` upward from the base): its directory, its manifest, and the base
 * that found it — or null. Nothing about the package is assumed: it is whatever npm put there.
 */
function resolveFlatPackage(
  specifier: string,
  base: PluginBase,
): { dir: string; manifest: string; base: PluginBase } | null {
  if (!PACKAGE_NAME.test(specifier)) return null;
  let declared: unknown;
  try {
    declared = (JSON.parse(readFileSync(base.file, "utf8")) as { dependencies?: unknown })
      .dependencies;
  } catch {
    return null;
  }
  if (
    typeof declared !== "object" ||
    declared === null ||
    Array.isArray(declared) ||
    typeof (declared as Record<string, unknown>)[specifier] !== "string"
  ) {
    return null;
  }
  const rootDir = path.dirname(base.file);
  const pkgDir = path.resolve(rootDir, ...specifier.split("/"));
  if (!existsSync(path.join(pkgDir, "package.json"))) return null;
  let realRoot: string;
  let realPkg: string;
  try {
    realRoot = realpathSync(rootDir);
    realPkg = realpathSync(pkgDir);
  } catch {
    return null;
  }
  if (!isInsideRoot(realRoot, realPkg)) return null;
  const manifest = path.join(realPkg, "package.json");
  if (packageNameOf(manifest) !== specifier) return null;
  return { dir: realPkg, manifest, base };
}

export function resolvePluginPackage(
  specifier: string,
  bases: readonly PluginBase[],
): { dir: string; manifest: string; base: PluginBase } | null {
  // A path names a file, not a package: the nearest package.json above it is the
  // package (a dev checkout's plugin, written beside its manifest). As a URL, so that a
  // Windows drive letter is not read as a URL scheme.
  const lookup = path.isAbsolute(specifier) ? pathToFileURL(specifier).href : specifier;
  for (const base of bases) {
    if (base.packagePrefix !== undefined && !specifier.startsWith(base.packagePrefix)) continue;
    if (base.flat === true) {
      const hit = resolveFlatPackage(specifier, base);
      if (hit !== null) return hit;
      continue;
    }
    let manifest: string | undefined;
    try {
      manifest = findPackageJSON(lookup, base.file);
    } catch {
      manifest = undefined;
    }
    if (manifest === undefined) continue;
    // findPackageJSON walks `node_modules` upward from the base; a prefix speaks only for
    // its own (see PluginBase.program).
    if (base.program !== true) {
      const own = path.join(path.dirname(base.file), "node_modules") + path.sep;
      if (!manifest.startsWith(own)) continue;
    }
    return { dir: path.dirname(manifest), manifest, base };
  }
  return null;
}

/** Where a specifier resolves from — the entry file and the base that found it — or an entry error / null. */
function resolvePlugin(
  specifier: string,
  bases: readonly PluginBase[],
): { file: string; base: PluginBase } | { error: string } | null {
  // A path IS the entry: what the operator named is the file to import, whatever the
  // package above it declares (the dev-checkout path).
  if (path.isAbsolute(specifier)) {
    return existsSync(specifier)
      ? { file: specifier, base: { file: specifier, builtin: false } }
      : null;
  }
  // A subpath would resolve to the PACKAGE (findPackageJSON finds its manifest) and load its
  // root entry — the wrong module, silently. Refused up front, by name.
  if (!PACKAGE_NAME.test(specifier)) return null;
  const found = resolvePluginPackage(specifier, bases);
  if (found === null) return null;
  if (found.base.flat === true) {
    const confined = resolveConfinedPackageEntry(found.dir, {
      rootReal: found.dir,
      explicitEntry: true,
      rejectNodeModules: true,
    });
    if (confined.status !== "ok") {
      return { error: `'${specifier}' declares an invalid or missing entry` };
    }
    return { file: confined.path, base: found.base };
  }
  const file = packageEntry(found.dir);
  if (file === null) return null;
  return { file, base: found.base };
}

/**
 * The plugins a set of bases SHIPS: every package under a builtin prefix's node_modules
 * (scoped or not) whose package.json declares `penguin`. Being shipped means installing one
 * needs no download — it does not mean it is installed. Nothing here loads; the list is what
 * marks a catalogue row as available offline and lets an install skip npm.
 */
export async function discoverBuiltinPlugins(bases: readonly PluginBase[]): Promise<string[]> {
  const names: string[] = [];
  for (const base of bases) {
    if (!base.builtin) continue;
    // The prefix's own manifest names what the build shipped; what npm installed beside
    // them (their dependencies) is not offered.
    let manifest: { dependencies?: unknown };
    try {
      manifest = JSON.parse(await fs.readFile(base.file, "utf8")) as { dependencies?: unknown };
    } catch {
      continue;
    }
    const deps = manifest.dependencies;
    if (typeof deps !== "object" || deps === null) continue;
    for (const name of Object.keys(deps)) {
      if (base.packagePrefix !== undefined) {
        if (!name.startsWith(base.packagePrefix)) continue;
        const found = resolvePluginPackage(name, [base]);
        const codeEntry = found === null ? null : packageEntry(found.dir);
        if (codeEntry === null || !existsSync(codeEntry)) continue;
      }
      if (!names.includes(name)) names.push(name);
    }
  }
  return names.sort();
}

/**
 * The entry file's modification time, the part of its identity a path alone misses: a
 * package updated in place keeps its path, and Node's module cache would keep serving the
 * code it loaded first. Null when the file cannot be stat'ed (the import then says why).
 */
function entryStamp(file: string): number | null {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

/** Whether a resolved plugin's `package.json` explicitly opts into the host-shared runtime bridge. */
function packageOptsIntoHostShared(entryFile: string): boolean {
  for (let dir = path.dirname(entryFile); ;) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, "utf8")) as {
          penguinHostShared?: unknown;
        };
        return parsed.penguinHostShared === true;
      } catch {
        return false;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

/**
 * Process-local module cache for content-addressed built-in archive installs
 * (`file:archives/builtin-<slug>-<digest>.tgz`). Keyed by archive spec and host-shared generation
 * so separate data roots running the exact same immutable built-in build on the same platform
 * generation share one evaluated ESM module graph, while any archive digest or platform generation
 * change misses and evaluates fresh.
 */
const builtinModuleCache = new Map<
  string,
  { spec: string; gen: number | undefined; module: unknown }
>();

/** Tracks the last platform interface table a `LoadedPlugin` was verified compatible against. */
const checkedPlatformIfaces = new WeakMap<LoadedPlugin, IfaceTable>();

function currentPlatformIfaceTable(): IfaceTable | null {
  try {
    return pluginPlatformPorts().platformIfaceTable;
  } catch {
    return null;
  }
}

function packageManifestAbove(entryFile: string): string | null {
  for (let dir = path.dirname(entryFile); ;) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest)) return manifest;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Resolved against the data root and the installation, never the bundle's location.
 * Only plugins whose `package.json` explicitly sets `"penguinHostShared": true` are enrolled
 * in the host-shared runtime bridge for `targetGen`; operator plugins stay on native resolution.
 */
async function importPlugin(
  specifier: string,
  bases: readonly PluginBase[],
  strict = false,
  targetGen?: number,
): Promise<{
  module: unknown;
  file: string | null;
  stamp: number | null;
  hostSharedGen?: number;
  builtinSpec: string | null;
}> {
  const resolved = resolvePlugin(specifier, bases);
  if (resolved !== null) {
    if ("error" in resolved) {
      throw new Error(resolved.error);
    }
    if (!existsSync(resolved.file)) {
      throw new Error(`the package's entry file does not exist: ${resolved.file}`);
    }
    const stamp = entryStamp(resolved.file);
    const hostShared = packageOptsIntoHostShared(resolved.file);
    const gen = hostShared ? (targetGen ?? hostSharedGeneration()) : undefined;
    const builtinSpec =
      resolved.base.flat === true || resolved.base.program === true
        ? null
        : builtinArchiveSpecInManifest(resolved.base.file, specifier);
    if (builtinSpec !== null) {
      const cached = builtinModuleCache.get(specifier);
      if (cached !== undefined && cached.spec === builtinSpec && cached.gen === gen) {
        return {
          module: cached.module,
          file: resolved.file,
          stamp,
          ...(gen !== undefined ? { hostSharedGen: gen } : {}),
          builtinSpec,
        };
      }
    }
    if (hostShared || stamp !== null || builtinSpec !== null) ensurePluginModuleHooks();
    const params = new URLSearchParams();
    if (stamp !== null) params.set("v", String(stamp));
    if (builtinSpec !== null) params.set("b", builtinSpec);
    if (gen !== undefined) params.set("g", String(gen));
    const query = params.toString();
    const url = pathToFileURL(resolved.file).href + (query === "" ? "" : `?${query}`);
    if (gen !== undefined) enrollHostSharedUrl(url, gen);
    const module = await import(url);
    if (builtinSpec !== null) {
      builtinModuleCache.set(specifier, { spec: builtinSpec, gen, module });
    }
    return {
      module,
      file: resolved.file,
      stamp,
      ...(gen !== undefined ? { hostSharedGen: gen } : {}),
      builtinSpec,
    };
  }
  if (strict) {
    throw new Error(`cannot resolve '${specifier}' from the selected plugin base`);
  }
  return { module: await import(specifier), file: null, stamp: null, builtinSpec: null };
}

/** The generated table a plugin package ships beside its package.json (core plugin/table.ts reads it). */
export { IFACES_FILE };
export type { PluginDeclaration };

/**
 * What a listed specifier DECLARES, read from its generated table alone — the package is never
 * imported. Lets a surface say which plugin a loaded module came from, and why a listed one is
 * not there, without the runtime having to publish its load report.
 */
/** What a listed specifier declares, plus how it came to be in the prefix. */
export interface PluginDeclarationRead {
  modules: string[];
  replaces: string[];
  builtin: boolean;
  /** The prefix resolves this name through a link the `penguin plugin link` command parked. */
  linked?: true;
  /** The author directory the link points at (when `linked`). */
  linkPath?: string;
}

export async function readPluginDeclaration(
  specifier: string,
  bases: readonly PluginBase[],
): Promise<PluginDeclarationRead | { error: string }> {
  const fault = specifierFault(specifier);
  if (fault !== null) return { error: fault };
  const resolved = resolvePlugin(specifier, bases);
  if (resolved === null) {
    return {
      error: `'${specifier}' is not installed on this machine (nothing under <root>/plugins, the shipped plugins or the installation resolves it)`,
    };
  }
  if ("error" in resolved) {
    return { error: resolved.error };
  }
  if (!existsSync(resolved.file)) {
    return { error: `the package's entry file does not exist: ${resolved.file}` };
  }
  let read: Awaited<ReturnType<typeof readPackageTable>>;
  try {
    read = await readPackageTable(resolved.file);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  if (read === null) return { error: `no package.json above ${resolved.file}` };
  return {
    modules: [...read.plugin.modules],
    replaces: [...read.plugin.replaces],
    builtin: resolved.base.builtin || isBuiltinStagedInManifest(resolved.base.file, specifier),
  };
}

/**
 * The package's generated table (`ifaces.json` beside its `package.json`, the nearest one
 * above the resolved entry file), read by core's reader (plugin/table.ts): the manifest of every
 * decorated class, the signature of every interface they name. A package is a plugin by being
 * listed; the table is its MODULE payload, and a package without one ships no modules
 * (`manifests` empty). Null only when no `package.json` is above the file at all.
 */
async function readPackageTable(file: string | null): Promise<{
  where: string;
  ifaces: IfaceTable;
  manifests: ManifestTable;
  /** What the default export names, as the generator read it: the modules added and the nodes stood in for. */
  plugin: PluginDeclaration;
} | null> {
  if (file === null) return null;
  for (let dir = path.dirname(file); ;) {
    const where = path.join(dir, "package.json");
    if (existsSync(where)) {
      const table = readPluginTable(dir);
      return table === null
        ? {
            where,
            ifaces: { ifaces: {}, types: {} },
            manifests: {},
            plugin: { modules: [], replaces: [] },
          }
        : { where, ifaces: table.ifaces, manifests: table.manifests, plugin: table.plugin };
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Whether the host interfaces this package compiled against — its own table copies them —
 * still fit this platform's, both for what its modules require and for what they provide.
 * The tree check cannot say: it looks a key up in one merged table, where the host's entry
 * stands, so it would compare the platform's declaration with itself.
 *
 * Two things can leave an interface uncompared, and neither fails the load — a pushed
 * platform must not take plugins away from a machine for something the plugin did not do:
 * a table that carries no copy of a host interface (the generator copies them only for a
 * package built against the host's sources, with `--sources`; one built against the published
 * declarations carries none), and an installation whose program predates the compiler being a
 * dependency. Both are logged; an interface the table does carry, and that no longer fits,
 * fails the load. An interface the package declares itself is not a host interface and is not
 * asked about.
 */
let compilerMissingLogged = false;
async function interfaceMisfits(
  specifier: string,
  own: IfaceTable,
  defs: readonly ModuleDef[],
  assets: string | null,
  /** The package's own name: an interface it declares itself is no host interface to compare. */
  ownPackage: string | null,
): Promise<string[]> {
  const questions = ifaceQuestions(defs.map((d) => d.manifest)).filter(
    (q) => ownPackage === null || packageOf(q.key) !== ownPackage,
  );
  if (questions.length === 0) return [];
  let ts: TypeScript;
  try {
    ts = await loadTypeScript(assets);
  } catch (err) {
    if (!(err instanceof TypeScriptUnavailable)) throw err;
    if (!compilerMissingLogged) console.log(`[plugins] interfaces not compared: ${err.message}`);
    compilerMissingLogged = true;
    return [];
  }
  const fit = checkIfaces(ts, pluginPlatformPorts().platformIfaceTable, own, questions);
  if (fit.uncompared.length > 0) {
    console.log(
      `[plugins] ${specifier}: ${fit.uncompared.length} interface(s) not compared — its table carries no copy of them`,
    );
  }
  return fit.problems;
}

/** The `name` in a package.json, or null when it has none or cannot be read. */
function packageNameOf(manifest: string): string | null {
  try {
    const name = (JSON.parse(readFileSync(manifest, "utf8")) as { name?: unknown }).name;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

/** The package's default export as a Plugin, or null when it is not one. */
function asPlugin(module: unknown): Plugin | null {
  const def = (module as { default?: unknown }).default;
  const d = def as { modules?: unknown; replaces?: unknown } | null;
  const classes = (v: unknown) => Array.isArray(v) && v.every((m) => typeof m === "function");
  if (d === null || typeof d !== "object") return null;
  if (d.modules === undefined && d.replaces === undefined) return null;
  if (
    (d.modules !== undefined && !classes(d.modules)) ||
    (d.replaces !== undefined && !classes(d.replaces))
  )
    return null;
  return def as Plugin;
}

/**
 * Loads every configured plugin.
 *
 * Every failure is per entry, collected and skipped: an unresolvable specifier, a missing
 * table, a throw at import — that capability is unavailable, which a deployment can recover
 * from, and the reason is kept on the host for the list view. A Project whose config cannot
 * be read or parsed contributes nothing (readProjectPluginList): the deployment comes up for
 * every other Project, and that one's list view reports the fault.
 */
/**
 * Loads an explicit list of plugin specifiers against `bases`, reusing unchanged entries from
 * `reuse` and checking each plugin's generated `ifaces.json` and interface compatibility.
 *
 * Pure loading primitive shared by the optional Project-closure loader (`loadPlugins`) and the
 * application root's explicit plugin list: caller controls which specifiers are requested,
 * which bases are searched, and whether failures are skipped or fatal.
 */
export async function loadPluginSpecifiers(
  specifiers: readonly string[],
  bases: readonly PluginBase[],
  options: {
    assetsDir?: string | null;
    reuse?: ReadonlyMap<string, LoadedPlugin>;
    /** When true, refuse ambient `import(specifier)` fallback if `bases` does not resolve it. */
    strict?: boolean;
    /** Pinned host-shared generation for this platform load (prevents cross-generation mixing). */
    hostSharedGen?: number;
  } = {},
): Promise<PluginLoadResult> {
  const failed = new Map<string, string>();
  const pushedAssets = options.assetsDir ?? null;
  const reuse = options.reuse ?? new Map<string, LoadedPlugin>();
  const strict = options.strict === true;
  const pinnedGen = options.hostSharedGen ?? hostSharedGeneration();
  const currentTable = currentPlatformIfaceTable();
  const loaded: LoadedPlugin[] = [];
  for (const specifier of specifiers) {
    // Reused only when the SAME FILE is behind the name. A push writes the builtin plugins to
    // a new assets directory, so keeping an entry by specifier alone would run the previous
    // build's plugin code forever — the push would land everywhere except the plugins.
    const fault = specifierFault(specifier);
    if (fault !== null) {
      failed.set(specifier, fault);
      continue;
    }
    const held = reuse.get(specifier);
    const heldFile = held?.file;
    const resolved =
      held !== undefined && heldFile != null ? resolvePlugin(specifier, bases) : null;
    const currentBuiltinSpec =
      resolved !== null &&
      "file" in resolved &&
      resolved.base.flat !== true &&
      resolved.base.program !== true
        ? builtinArchiveSpecInManifest(resolved.base.file, specifier)
        : null;
    const expectedGen =
      resolved !== null && "file" in resolved && packageOptsIntoHostShared(resolved.file)
        ? pinnedGen
        : undefined;
    if (
      held !== undefined &&
      heldFile != null &&
      resolved !== null &&
      "file" in resolved &&
      heldFile === resolved.file &&
      held.stamp === entryStamp(heldFile) &&
      (held.builtinSpec ?? null) === currentBuiltinSpec &&
      held.hostSharedGen === expectedGen
    ) {
      if (
        held.ifaces !== undefined &&
        currentTable !== null &&
        checkedPlatformIfaces.get(held) !== currentTable
      ) {
        try {
          const manifest = packageManifestAbove(heldFile);
          const misfits = await interfaceMisfits(
            specifier,
            held.ifaces,
            [...held.modules, ...held.replaces],
            pushedAssets,
            manifest !== null ? packageNameOf(manifest) : null,
          );
          if (misfits.length > 0) {
            failed.set(specifier, misfits.join("\n"));
            continue;
          }
          checkedPlatformIfaces.set(held, currentTable);
        } catch (err) {
          failed.set(specifier, err instanceof Error ? err.message : String(err));
          continue;
        }
      }
      loaded.push(held);
      continue;
    }
    try {
      const { module, file, stamp, hostSharedGen, builtinSpec } = await importPlugin(
        specifier,
        bases,
        strict,
        pinnedGen,
      );
      const read = await readPackageTable(file);
      if (read === null) {
        failed.set(specifier, `no package.json above ${file}`);
        continue;
      }
      const plugin = asPlugin(module);
      if (plugin === null) {
        failed.set(
          specifier,
          "the default export is not a Plugin ({ modules?: [<@Component or @Module class>, …], replaces?: [<class>, …] })",
        );
        continue;
      }
      const named = (plugin.modules?.length ?? 0) + (plugin.replaces?.length ?? 0);
      if (named > 0 && Object.keys(read.manifests).length === 0) {
        // Classes named, no table: the package was not built (gen-ifaces runs in its build).
        throw new Error(
          `the default export names module classes, but ${path.join(path.dirname(read.where), IFACES_FILE)} is missing — build the package`,
        );
      }
      // Each class is checked against its generated manifest here (a stale table is a
      // named error); the manifest is checked against the tree at boot.
      const seen = new Set<string>();
      const pair = (classes: readonly ModuleClass[] | undefined): ModuleDef[] =>
        (classes ?? []).map((cls) => {
          const def = moduleDefOf(cls, { manifests: read.manifests });
          if (seen.has(def.manifest.name)) {
            throw new Error(`the default export lists '${def.manifest.name}' twice`);
          }
          seen.add(def.manifest.name);
          return def;
        });
      const modules = pair(plugin.modules);
      const replaces = pair(plugin.replaces);
      const misfits = await interfaceMisfits(
        specifier,
        read.ifaces,
        [...modules, ...replaces],
        pushedAssets,
        packageNameOf(read.where),
      );
      if (misfits.length > 0) throw new Error(misfits.join("\n"));
      const entry: LoadedPlugin = {
        specifier,
        file,
        stamp,
        ...(hostSharedGen !== undefined ? { hostSharedGen } : {}),
        builtinSpec,
        modules,
        replaces,
        ifaces: read.ifaces,
      };
      if (currentTable !== null) checkedPlatformIfaces.set(entry, currentTable);
      loaded.push(entry);
    } catch (err) {
      failed.set(specifier, err instanceof Error ? err.message : String(err));
    }
  }
  return { loaded, failed };
}

export async function loadPlugins(
  root: string,
  /**
   * The assets of the version being booted, or undefined to read the COMMITTED one.
   *
   * The distinction is the difference between loading this push's plugins and the previous
   * one's. A hot upgrade materializes its assets and publishes them BEFORE the new platform's
   * create() runs, but commits `harness.json` only after that boot succeeds — so a create()
   * that reads the committed pointer is reading the version it is replacing, and every push
   * would ship plugins one version stale. Seen exactly that way: a corrected plugin arrived
   * on a machine and the previous build's copy kept running until the NEXT push.
   */
  assetsDir?: string | null,
  /**
   * Entries an earlier App already imported, by specifier. Reused when the specifier still
   * resolves to the FILE that entry came from, unchanged since — the objects then keep their
   * identity across a swap, which is what the plugin host is parked for. A different file
   * (a push moves the builtin plugins to a new assets directory) or a file rewritten in
   * place (a package updated under `<root>/plugins`) means different code, and that is imported.
   */
  reuse: ReadonlyMap<string, LoadedPlugin> = new Map(),
  /** This server's own machine id, which selects its `[plugins.<id>]` tables; null reads the shared tables alone. */
  machineId: string | null = null,
): Promise<PluginLoadResult> {
  const pushedAssets = assetsDir === undefined ? await committedAssetsDir(root) : assetsDir;
  const bases = pluginBases(root, pushedAssets);
  // The closure over this root's Projects, and nothing else. A plugin the BUILD ships is
  // available without a download — that is what `builtin` means — but availability is not
  // consent: it loads when a Project asks for it, like every other plugin.
  const specifiers = await readPluginClosure(root, machineId);
  return loadPluginSpecifiers(specifiers, bases, { assetsDir: pushedAssets, reuse });
}

/**
 * The plugin host THIS App runs — built by the PLATFORM, at its own boot (hmr/platform.ts).
 *
 * This is the point of the whole file living below the seam: which plugins a deployment runs
 * is configuration, and how that configuration is read is policy. Both therefore travel by
 * push. A machine whose program predates a new rule — the Project closure replacing the data
 * root's plugins.json, say — learns it from the pushed platform, instead of being unable to
 * act on a list it has already been given until someone restarts it.
 *
 * What the registry keeps is the imported objects, claimed here and handed back at the
 * commit: state, not a capability. An entry the closure no longer asks for is simply not in
 * the new host; its modules leave the tree with the App that had them.
 */
function reuseMapFrom(resources: Resources): ReadonlyMap<string, LoadedPlugin> {
  const inherited = pluginHostFrom(resources);
  if (typeof inherited.allEntries === "function") return inherited.allEntries();
  return typeof inherited.entries === "function"
    ? inherited.entries()
    : new Map<string, LoadedPlugin>();
}

export async function loadPluginHost(
  resources: Resources,
  root: string,
  /** The booting version's assets (hmr.assetsDir()), not the committed ones — see loadPlugins. */
  assetsDir?: string | null,
  /** This server's own machine id (see loadPlugins). */
  machineId: string | null = null,
): Promise<PluginHost> {
  const result = await loadPlugins(root, assetsDir, reuseMapFrom(resources), machineId);
  return populatePluginHost(new PluginHost(), result);
}

/**
 * Loads required platform library plugins and optional active plugins into ONE unified
 * `PluginHost` strictly from `<root>/plugins/node_modules/`, sharing one cross-generation `reuse`
 * map from `resources`. Required and optional plugins differ by policy only: required plugins
 * fail closed on any load error, may not declare `replaces`, and are marked `required: true`.
 */
export async function loadRootPluginHost(
  resources: Resources,
  root: string,
  specifiers: readonly string[],
  assetsDir?: string | null,
  options: { required?: readonly string[]; hostSharedGen?: number } = {},
): Promise<PluginHost> {
  const reuse = reuseMapFrom(resources);
  const pushedAssets = assetsDir === undefined ? await committedAssetsDir(root) : assetsDir;
  const hostSharedGen = options.hostSharedGen ?? hostSharedGeneration();
  const rootBase: PluginBase = {
    file: path.join(pluginsPrefix(root), "package.json"),
    builtin: false,
  };
  const host = new PluginHost();
  const required = options.required ?? [];
  if (required.length > 0) {
    const requiredResult = await loadPluginSpecifiers(required, [rootBase], {
      assetsDir: pushedAssets,
      reuse,
      strict: true,
      hostSharedGen,
    });
    if (requiredResult.failed.size > 0) {
      const details = [...requiredResult.failed.entries()]
        .map(([s, r]) => `'${s}': ${r}`)
        .join("; ");
      throw new Error(`App plugin failed to load: ${details}`);
    }
    for (const entry of requiredResult.loaded) {
      if (entry.replaces.length > 0) {
        throw new Error(
          `App plugin '${entry.specifier}' must provide modules directly, not replacements`,
        );
      }
      const reqEntry: LoadedPlugin = entry.required === true ? entry : { ...entry, required: true };
      const checked = checkedPlatformIfaces.get(entry);
      if (checked !== undefined && reqEntry !== entry) checkedPlatformIfaces.set(reqEntry, checked);
      host.use(reqEntry);
    }
  }
  const requiredSet = new Set(required);
  const optionalSpecifiers = specifiers.filter((s) => !requiredSet.has(s));
  const optionalResult = await loadPluginSpecifiers(optionalSpecifiers, [rootBase], {
    assetsDir: pushedAssets,
    reuse,
    strict: true,
    hostSharedGen,
  });
  return populatePluginHost(host, optionalResult);
}

function populatePluginHost(host: PluginHost, result: PluginLoadResult): PluginHost {
  for (const entry of result.loaded) {
    // Strip any carried `required` policy flag when reusing an entry on the optional path,
    // while keeping object identity when already optional.
    let optionalEntry = entry;
    if (entry.required === true) {
      const { required: _drop, ...rest } = entry;
      optionalEntry = rest;
      const checked = checkedPlatformIfaces.get(entry);
      if (checked !== undefined) checkedPlatformIfaces.set(optionalEntry, checked);
    }
    // A module name clash is a LOAD failure, isolated per entry like an import failure.
    try {
      host.use(optionalEntry);
    } catch (err) {
      result.failed.set(entry.specifier, err instanceof Error ? err.message : String(err));
    }
  }
  // The reason stays on the host, not only in the log: the installed-plugins page reads it
  // there, so a plugin that failed to load is shown with why rather than as a restart that
  // would not help.
  for (const [specifier, reason] of result.failed) {
    host.skip(specifier, reason);
    console.error(`[plugins] skipped ${specifier}: ${reason}`);
  }
  return host;
}
