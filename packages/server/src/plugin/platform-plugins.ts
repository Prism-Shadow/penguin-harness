/**
 * Shared selection and loading of required platform code plugins for both harness compositions
 * (standalone L1 and full host).
 *
 * Required platform plugins are distinct from optional user plugins:
 * - They are selected explicitly by the host composition, never from Project `.project_config.toml`
 *   and never by default-enabling arbitrary packages in `<root>/plugins`.
 * - They resolve strictly from staged builtin prefixes (pushed assets, installation prefix, or
 *   workspace checkout prefix) through the existing `loadPluginSpecifiers` loader and compiler-
 *   generated `ifaces.json` verification.
 * - Missing, malformed, or interface-mismatched required platform plugins fail startup immediately
 *   rather than being skipped or left out by `bootWithoutUnsatisfied`.
 * - They are NOT registered in the optional user `PluginHost` (`PLUGINS_RESOURCE_ID`), so they do
 *   not appear as optional user plugins in `GET /api/contributions` or `GET /api/plugins/installed`.
 * - Optional user plugins may still replace any node inside a required platform plugin's module
 *   subtree by name (`applyModuleReplacements`), preserving existing named replacement semantics.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packageEntry } from "@prismshadow/penguin-core/plugin-host";
import {
  ModuleBootError,
  type IfaceTable,
  type ModuleDef,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import {
  PACKAGE_NAME,
  loadPluginSpecifiers,
  resolvePluginPackage,
  type LoadedPlugin,
  type PluginBase,
} from "@prismshadow/penguin-library-plugin/loader";
import { pluginPlatformPorts } from "@prismshadow/penguin-library-plugin/ports";
import { workspacePrefixManifest } from "@prismshadow/penguin-library-plugin/workspace-prefix";
import { serverPackageDir } from "./library-host.js";

/** Settings plugin package providing `SettingsModule` (`ServerSettingsRepo` + `UiPrefsRepo`). */
export const SETTING_PLATFORM_PLUGIN = "@prismshadow/penguin-plugin-setting";

/** L2 SDK Agent acquisition plugin package providing `SdkAgentModule` (`SdkAgentAcquisition`). */
export const SDK_AGENT_PLATFORM_PLUGIN = "@prismshadow/penguin-plugin-sdk-agent";

/** Subdirectory under a published server's `dist/` holding required platform plugin packages. */
export const PLATFORM_PLUGIN_PAYLOAD_DIR = "platform-plugins";

/** Trusted manifest inside `PLATFORM_PLUGIN_PAYLOAD_DIR` enumerating staged platform plugins. */
export const PLATFORM_PLUGIN_PAYLOAD_MANIFEST = "manifest.json";

/**
 * Required platform code plugins selected by standalone L1.
 * Standalone L1 stays independent of L2 SDK Agent acquisition.
 */
export const REQUIRED_PLATFORM_PLUGINS: readonly string[] = [SETTING_PLATFORM_PLUGIN];

/**
 * Required platform code plugins selected by the full host composition in one boot graph.
 */
export const FULL_HOST_PLATFORM_PLUGINS: readonly string[] = [
  SETTING_PLATFORM_PLUGIN,
  SDK_AGENT_PLATFORM_PLUGIN,
];

/** Resource id caching previously loaded platform plugin entries for unchanged-file reuse across swaps. */
export const PLATFORM_PLUGINS_RESOURCE_ID = "penguin.platform-plugins";

/**
 * Optional resource id naming the staged prefix or host payload directory holding platform plugins.
 * Host entrypoints (`startL1`, `bootAppDeps`) register the server package's own packaged payload
 * (`dist/platform-plugins`) when executing from `dist/`, or its checkout `plugins/` prefix when
 * executing from `src/`; tests can register an isolated disposable prefix (`isolated: true`) to
 * verify detection, removal, and replacement without touching the checkout's own staged directory.
 */
export const PLATFORM_PLUGINS_PREFIX_RESOURCE_ID = "penguin.platform-plugins-prefix";

export interface PlatformPluginsPrefix {
  dir: string;
  /** When true, only `assetsDir` (if any) and `dir` are searched — no ambient checkout fallback. */
  isolated?: boolean;
}

export interface LoadedPlatformPlugins {
  readonly loaded: readonly LoadedPlugin[];
  modules(): ModuleDef[];
  ifaces(host: IfaceTable): IfaceTable;
  commit(resources: Resources): void;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/** True when this module executes from `@prismshadow/penguin-server/dist/` rather than checkout `src/`. */
function isPackagedDist(serverDir: string | null): boolean {
  if (serverDir === null) return false;
  const rel = path.relative(path.resolve(serverDir), path.resolve(MODULE_DIR));
  return rel === "dist" || rel.startsWith(`dist${path.sep}`);
}

function isInsideDir(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function readJsonRecord(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function manifestDeclaresPlatformPlugin(manifestFile: string, specifier: string): boolean {
  const manifest = readJsonRecord(manifestFile);
  if (manifest === null) return false;
  const declared = manifest.platformPlugins;
  if (typeof declared !== "object" || declared === null || Array.isArray(declared)) return false;
  return typeof (declared as Record<string, unknown>)[specifier] === "string";
}

function validatedPackageEntry(rootDir: string, pkgDir: string, specifier: string): string | null {
  if (!fs.existsSync(path.join(pkgDir, "package.json"))) return null;
  let realRoot: string;
  let realPkg: string;
  try {
    realRoot = fs.realpathSync(rootDir);
    realPkg = fs.realpathSync(pkgDir);
  } catch {
    return null;
  }
  if (!isInsideDir(realRoot, realPkg)) return null;
  const pkg = readJsonRecord(path.join(realPkg, "package.json"));
  if (pkg === null || pkg.name !== specifier) return null;
  const entry = packageEntry(realPkg);
  if (entry === null || !fs.existsSync(entry)) return null;
  let realEntry: string;
  try {
    realEntry = fs.realpathSync(entry);
  } catch {
    return null;
  }
  if (!isInsideDir(realPkg, realEntry)) return null;
  return realEntry;
}

function resolveFromPayloadDir(specifier: string, payloadDir: string): string | null {
  const manifestFile = path.join(payloadDir, PLATFORM_PLUGIN_PAYLOAD_MANIFEST);
  if (!fs.existsSync(manifestFile)) return null;
  if (!manifestDeclaresPlatformPlugin(manifestFile, specifier)) return null;
  const pkgDir = path.resolve(payloadDir, ...specifier.split("/"));
  if (!isInsideDir(path.resolve(payloadDir), pkgDir)) return null;
  return validatedPackageEntry(payloadDir, pkgDir, specifier);
}

function resolveFromPrefixDir(specifier: string, prefixDir: string): string | null {
  const manifestFile = path.join(prefixDir, "package.json");
  if (!fs.existsSync(manifestFile)) return null;
  if (!manifestDeclaresPlatformPlugin(manifestFile, specifier)) return null;
  const found = resolvePluginPackage(specifier, [{ file: manifestFile, builtin: true }]);
  if (found === null) return null;
  return validatedPackageEntry(path.join(prefixDir, "node_modules"), found.dir, specifier);
}

type PlatformPluginSource = { dir: string; kind: "prefix" | "payload" | "auto" };

function platformPluginSources(
  assetsDir: string | null,
  prefix?: PlatformPluginsPrefix | null,
): PlatformPluginSource[] {
  const sources: PlatformPluginSource[] = [];
  const seen = new Set<string>();
  const add = (dir: string, kind: PlatformPluginSource["kind"]) => {
    const key = `${kind}:${path.resolve(dir)}`;
    if (seen.has(key)) return;
    seen.add(key);
    sources.push({ dir, kind });
  };
  // 1. Pushed generation always takes precedence over any installed/checkout copy.
  if (assetsDir !== null) {
    add(path.join(pluginPlatformPorts().unpackedAssetsDir(assetsDir), "plugins"), "prefix");
  }
  // 2. Explicit host-registered or test-isolated directory (accepts either payload or prefix layout).
  if (prefix != null && prefix.dir !== "") {
    add(prefix.dir, "auto");
  }
  if (prefix?.isolated === true) return sources;
  const serverDir = serverPackageDir();
  if (serverDir !== null) {
    if (isPackagedDist(serverDir)) {
      // Packaged `dist/` executes strictly against its own trusted host payload — never workspace fallback.
      add(path.join(serverDir, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR), "payload");
      return sources;
    }
    // Checkout `src/` prefers the dev-staged prefix, then falls back to a local dist payload.
    add(path.join(serverDir, "plugins"), "prefix");
    add(path.join(serverDir, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR), "payload");
  }
  const entry = process.argv[1];
  if (typeof entry === "string" && entry.length > 0) {
    add(path.join(path.dirname(entry), PLATFORM_PLUGIN_PAYLOAD_DIR), "payload");
    add(path.join(path.dirname(entry), "..", "plugins"), "prefix");
    const workspace = workspacePrefixManifest(entry);
    if (workspace !== null) add(path.dirname(workspace), "prefix");
  }
  return sources;
}

function resolvePlatformPluginEntry(
  specifier: string,
  sources: readonly PlatformPluginSource[],
): string | null {
  for (const source of sources) {
    if (source.kind === "payload") {
      const hit = resolveFromPayloadDir(specifier, source.dir);
      if (hit !== null) return hit;
    } else if (source.kind === "prefix") {
      const hit = resolveFromPrefixDir(specifier, source.dir);
      if (hit !== null) return hit;
    } else {
      const hit =
        resolveFromPayloadDir(specifier, source.dir) ?? resolveFromPrefixDir(specifier, source.dir);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/**
 * Records the host installation's platform-plugin location on `resources` unless one is already
 * pinned: packaged `dist/` pins its own trusted `dist/platform-plugins` payload (`isolated: true`),
 * while checkout `src/` registers `packages/server/plugins`.
 */
export function registerDefaultPlatformPluginsPrefix(resources: Resources): void {
  if (resources.claim<PlatformPluginsPrefix>(PLATFORM_PLUGINS_PREFIX_RESOURCE_ID) !== undefined) {
    return;
  }
  const serverDir = serverPackageDir();
  if (serverDir === null) return;
  if (isPackagedDist(serverDir)) {
    resources.register(PLATFORM_PLUGINS_PREFIX_RESOURCE_ID, {
      dir: path.join(serverDir, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR),
      isolated: true,
    });
    return;
  }
  resources.register(PLATFORM_PLUGINS_PREFIX_RESOURCE_ID, {
    dir: path.join(serverDir, "plugins"),
  });
}

/** Staged builtin plugin bases for required platform plugins (never `<root>/plugins` or ambient `program`). */
export function platformPluginBases(
  assetsDir: string | null,
  prefix?: PlatformPluginsPrefix | null,
): PluginBase[] {
  const bases: PluginBase[] = [];
  const seen = new Set<string>();
  for (const source of platformPluginSources(assetsDir, prefix)) {
    if (source.kind === "payload") continue;
    const manifestFile = path.join(source.dir, "package.json");
    const resolved = path.resolve(manifestFile);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    bases.push({ file: manifestFile, builtin: true });
  }
  return bases;
}

/**
 * Loads every required platform plugin from trusted staged prefixes or the host-owned packaged
 * payload; throws immediately on any missing, unlisted, malformed, or interface-mismatched plugin.
 */
export async function loadPlatformPlugins(
  resources: Resources,
  specifiers: readonly string[],
  assetsDir: string | null,
): Promise<LoadedPlatformPlugins> {
  const prefix = resources.claim<PlatformPluginsPrefix>(PLATFORM_PLUGINS_PREFIX_RESOURCE_ID);
  const sources = platformPluginSources(assetsDir, prefix);
  const inherited = resources.claim<ReadonlyMap<string, LoadedPlugin>>(
    PLATFORM_PLUGINS_RESOURCE_ID,
  );
  const reuse = inherited instanceof Map ? inherited : new Map<string, LoadedPlugin>();

  const loadedEntries: LoadedPlugin[] = [];
  const failed = new Map<string, string>();
  for (const specifier of specifiers) {
    if (!PACKAGE_NAME.test(specifier)) {
      failed.set(
        specifier,
        `'${specifier}' is not a valid package name for a required platform plugin`,
      );
      continue;
    }
    const entryFile = resolvePlatformPluginEntry(specifier, sources);
    if (entryFile === null) {
      failed.set(
        specifier,
        `cannot find '${specifier}' in any trusted platform plugin payload or staged prefix`,
      );
      continue;
    }
    const reuseByEntry = new Map<string, LoadedPlugin>();
    const held = reuse.get(specifier);
    if (held !== undefined && held.file === entryFile) {
      reuseByEntry.set(entryFile, held);
    }
    const result = await loadPluginSpecifiers([entryFile], [], { assetsDir, reuse: reuseByEntry });
    const reason = result.failed.get(entryFile);
    if (reason !== undefined) {
      failed.set(specifier, reason);
      continue;
    }
    const entry = result.loaded[0];
    if (entry === undefined) {
      failed.set(specifier, `plugin '${specifier}' was not loaded`);
      continue;
    }
    loadedEntries.push(entry.specifier === specifier ? entry : { ...entry, specifier });
  }

  if (failed.size > 0) {
    const details = [...failed.entries()]
      .map(([specifier, reason]) => `'${specifier}': ${reason}`)
      .join("; ");
    throw new Error(`Required platform plugin failed to load: ${details}`);
  }
  const seenModules = new Set<string>();
  for (const entry of loadedEntries) {
    if (entry.replaces.length > 0) {
      throw new Error(
        `Required platform plugin '${entry.specifier}' must provide modules directly, not replacements`,
      );
    }
    for (const def of entry.modules) {
      if (seenModules.has(def.manifest.name)) {
        throw new Error(
          `Required platform plugin '${entry.specifier}': module '${def.manifest.name}' is already provided by another platform plugin`,
        );
      }
      seenModules.add(def.manifest.name);
    }
  }

  return {
    loaded: loadedEntries,
    modules: () => loadedEntries.flatMap((entry) => entry.modules),
    ifaces(host: IfaceTable): IfaceTable {
      const ifaces = { ...host.ifaces };
      const types = { ...host.types };
      for (const entry of loadedEntries) {
        if (entry.ifaces === undefined) continue;
        for (const [key, decl] of Object.entries(entry.ifaces.ifaces)) ifaces[key] ??= decl;
        for (const [key, decl] of Object.entries(entry.ifaces.types)) types[key] ??= decl;
      }
      return { ifaces, types };
    },
    commit(target: Resources): void {
      target.register(
        PLATFORM_PLUGINS_RESOURCE_ID,
        new Map(loadedEntries.map((entry) => [entry.specifier, entry])),
      );
    },
  };
}

/**
 * Applies optional user-plugin named replacements across platform-plugin `ModuleDef` subtrees so
 * replacing a group (`SettingsModule`) or an inner component (`ServerSettingsRepo`, `UiPrefsRepo`)
 * follows the exact same semantics as replacing a host-declared node.
 */
export function applyModuleReplacements(
  defs: readonly ModuleDef[],
  replace: ReadonlyMap<string, ModuleDef>,
): ModuleDef[] {
  if (replace.size === 0) return [...defs];
  return defs.map((def) => {
    const replacement = replace.get(def.manifest.name);
    if (replacement !== undefined) {
      if (replacement.manifest.name !== def.manifest.name) {
        throw new ModuleBootError(
          `replacement for '${def.manifest.name}' is named '${replacement.manifest.name}' — a replacement keeps the name of the node it stands in for`,
        );
      }
      return replacement;
    }
    if (def.children === undefined || def.children.length === 0) return def;
    return { ...def, children: applyModuleReplacements(def.children, replace) };
  });
}
