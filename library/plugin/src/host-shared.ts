/**
 * Host-shared runtime module bridge for opt-in slim library plugins (`"penguinHostShared": true`).
 *
 * Built-in library plugins (`@prismshadow/penguin-library-*`) externalize a closed set of
 * host-shared runtime specifiers (`HOST_SHARED_SPECIFIERS`) on ESM import edges instead of
 * bundling 21 private copies of core/MMSP/AMSP/Hono/etc.
 *
 * Scope & generation safety:
 * - Only entry URLs explicitly enrolled by `loader.ts` via `enrollHostSharedUrl(url, gen)` (when
 *   `package.json` declares `"penguinHostShared": true`) and their relative descendants enter the
 *   host-shared bridge. Untagged operator plugins and legacy graphs — even if they append arbitrary
 *   query parameters like `?g=1` — stay strictly on native Node module resolution.
 * - Each platform generation's module table is stored under its own generation id (`generations`),
 *   and `resolve` uses that generation's own registered table as the allowlist — so later pushed
 *   platforms can introduce new host-shared specifiers without being gated by an earlier hook,
 *   lazy imports from generation A stay on A after B activates, and rollback restores A cleanly.
 */
import { existsSync, realpathSync } from "node:fs";
import { findPackageJSON, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Exact closed set of bare specifiers externalized by `tsup.library.ts` (slim `app-plugin.js`)
 * and provided by `packages/server/src/hmr/host-shared.ts`.
 */
export const HOST_SHARED_SPECIFIERS: readonly string[] = [
  "@prismshadow/penguin-core",
  "@prismshadow/penguin-core/atomic-write",
  "@prismshadow/penguin-core/cli",
  "@prismshadow/penguin-core/context-limits",
  "@prismshadow/penguin-core/interfaces",
  "@prismshadow/penguin-core/kernel",
  "@prismshadow/penguin-core/model-connection",
  "@prismshadow/penguin-core/model-registry",
  "@prismshadow/penguin-core/plugin",
  "@prismshadow/penguin-core/plugin-categories",
  "@prismshadow/penguin-core/plugin-host",
  "@prismshadow/penguin-core/plugin-index",
  "@prismshadow/penguin-core/pricing-table",
  "@prismshadow/penguin-core/runtime-env",
  "@prismshadow/penguin-core/state",
  "@prismshadow/penguin-core/usage-cost",
  "@prismshadow/penguin-core/version",
  "@prismshadow/amsp",
  "@prismshadow/amsp/markers",
  "@prismshadow/amsp/records",
  "@prismshadow/mmsp",
  "@prismshadow/mmsp/credentials",
  "hono",
  "hono/cookie",
  "hono/streaming",
  "hono/utils/cookie",
  "yaml",
  "ws",
  "tar",
  "fflate",
  "smol-toml",
  "@xterm/headless",
];

const HOST_SHARED_SET: ReadonlySet<string> = new Set(HOST_SHARED_SPECIFIERS);

/** Whether `specifier` belongs to the closed host-shared runtime set. */
export function isHostSharedSpecifier(specifier: string): boolean {
  return HOST_SHARED_SET.has(specifier);
}

const HOST_SHARED_SCHEME = "penguin-host-shared:";
const STATE_KEY = Symbol.for("penguin.plugin.moduleHooksState");

interface ModuleHooksState {
  hooked: boolean;
  gen: number;
  nextGen: number;
  owner: object | null;
  ownerToGen: WeakMap<object, number>;
  generations: Map<number, Map<string, Record<string, unknown>>>;
  /** Loader-enrolled entry URLs (and their relative descendants) -> pinned host-shared generation. */
  enrolled: Map<string, number>;
  /** Specifiers eligible for standalone (`g === 0`) host-anchor fallback. */
  fallbackSpecifiers: Set<string>;
  fallbackAnchors: string[];
}

function packageRootDirFor(entryFile: string): string {
  const start = path.dirname(entryFile);
  for (let dir = start; ;) {
    if (existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

function defaultFallbackAnchors(): string[] {
  const anchors: string[] = [import.meta.url];
  const pushFile = (file: string | undefined) => {
    if (!file || !existsSync(file)) return;
    const url = pathToFileURL(file).href;
    if (!anchors.includes(url)) anchors.push(url);
  };
  try {
    pushFile(findPackageJSON("@prismshadow/penguin-core", import.meta.url));
  } catch {
    // Running inside a standalone bundle without sibling node_modules.
  }
  try {
    const here = fileURLToPath(import.meta.url);
    const pkgDir = packageRootDirFor(here);
    pushFile(path.resolve(pkgDir, "..", "..", "packages", "server", "package.json"));
  } catch {
    // Ignore non-file URLs.
  }
  if (typeof process.argv[1] === "string" && process.argv[1].length > 0) {
    pushFile(process.argv[1]);
  }
  return anchors;
}

function getState(): ModuleHooksState {
  const g = globalThis as Record<symbol, ModuleHooksState | undefined>;
  let state = g[STATE_KEY];
  if (state === undefined) {
    state = {
      hooked: false,
      gen: 0,
      nextGen: 0,
      owner: null,
      ownerToGen: new WeakMap(),
      generations: new Map(),
      enrolled: new Map(),
      fallbackSpecifiers: new Set(HOST_SHARED_SPECIFIERS),
      fallbackAnchors: defaultFallbackAnchors(),
    };
    g[STATE_KEY] = state;
  } else {
    state.enrolled ??= new Map();
    state.fallbackSpecifiers ??= new Set(HOST_SHARED_SPECIFIERS);
  }
  return state;
}

/**
 * Enrolls a loader-verified opt-in slim plugin entry URL (`"penguinHostShared": true`) into the
 * host-shared runtime bridge for `gen`. Only enrolled URLs and their relative descendants may
 * resolve bare specifiers against `generations.get(gen)`.
 */
export function enrollHostSharedUrl(url: string, gen: number): void {
  const state = getState();
  ensurePluginModuleHooks();
  state.enrolled.set(url, gen);
  // Node reports canonicalized realpath URLs as `context.parentURL` when the data root or prefix
  // crosses a symlink (e.g. `/var` -> `/private/var`), so enroll the canonical URL alongside the
  // lexical URL to keep enrollment lookup consistent.
  if (url.startsWith("file://")) {
    try {
      const parsed = new URL(url);
      const canonical = pathToFileURL(realpathSync(fileURLToPath(parsed)));
      canonical.search = parsed.search;
      canonical.hash = parsed.hash;
      state.enrolled.set(canonical.href, gen);
    } catch {
      // Ignore if file cannot be realpath'd yet; the lexical entry remains enrolled.
    }
  }
}

/** Current host-shared module registration generation (`0` when running standalone without a platform). */
export function hostSharedGeneration(): number {
  return getState().gen;
}

/**
 * Publishes the active platform generation's shared runtime module namespaces for opt-in slim
 * plugins. Idempotent for the same `modules` object (intra-generation `reassemble()` keeps `gen`
 * unchanged so plugins stay reused). Rolling back to a previously registered generation restores
 * its original generation id and table cleanly while keeping every generation's table isolated.
 */
export function registerHostSharedModules(
  modules: Readonly<Record<string, Record<string, unknown>>>,
  options: { fallbackAnchor?: string } = {},
): number {
  const state = getState();
  if (options.fallbackAnchor !== undefined) {
    if (!state.fallbackAnchors.includes(options.fallbackAnchor)) {
      state.fallbackAnchors.unshift(options.fallbackAnchor);
    }
  }
  if (state.owner === modules) {
    ensurePluginModuleHooks();
    return state.gen;
  }
  const existingGen = state.ownerToGen.get(modules);
  if (existingGen !== undefined && state.generations.has(existingGen)) {
    state.owner = modules;
    state.gen = existingGen;
    ensurePluginModuleHooks();
    return state.gen;
  }
  const next = ++state.nextGen;
  state.owner = modules;
  state.gen = next;
  state.ownerToGen.set(modules, next);
  state.generations.set(next, new Map(Object.entries(modules)));
  ensurePluginModuleHooks();
  return state.gen;
}

function parseGenParam(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Emits an ES2022 synthetic ESM source re-exporting every enumerable binding of a host-shared
 * module namespace from the exact generation `gen` encoded in the synthetic URL.
 */
function buildSyntheticEsmSource(
  gen: number,
  specifier: string,
  mod: Record<string, unknown>,
): string {
  const lines: string[] = [
    `const __m = globalThis[Symbol.for("penguin.plugin.moduleHooksState")].generations.get(${gen})?.get(${JSON.stringify(specifier)});`,
    `if (!__m) throw new Error(${JSON.stringify(`Host-shared module '${specifier}' (gen ${gen}) is not registered`)});`,
  ];
  let idx = 0;
  for (const key of Object.keys(mod)) {
    if (key === "default" || key === "__esModule") continue;
    const local = `__e${idx++}`;
    lines.push(`const ${local} = __m[${JSON.stringify(key)}];`);
    lines.push(`export { ${local} as ${JSON.stringify(key)} };`);
  }
  if ("default" in mod) {
    lines.push("export default __m.default;");
  }
  return lines.join("\n");
}

function isBareSpecifier(specifier: string): boolean {
  return (
    specifier.length > 0 &&
    !specifier.startsWith("./") &&
    !specifier.startsWith("../") &&
    !specifier.startsWith("/") &&
    !specifier.startsWith("node:") &&
    !specifier.startsWith("file:") &&
    !specifier.startsWith("data:") &&
    !specifier.startsWith(HOST_SHARED_SCHEME)
  );
}

/**
 * Installs the process-wide Node 24 `registerHooks` bridge (idempotent):
 * 1. Propagates `v` (mtime stamp) and `b` (built-in archive tag) across relative `./` and `../`
 *    ESM imports; for loader-enrolled slim plugins (`state.enrolled`), also propagates `g` and
 *    enrolls each resolved relative descendant under the same generation.
 * 2. Resolves bare specifiers for loader-enrolled graphs ONLY: `gen > 0` checks that generation's
 *    own registered module table (`generations.get(gen)`), while `gen === 0` (standalone load
 *    without a booted platform) falls back to host disk anchors for `fallbackSpecifiers`.
 *    Untagged operator plugins and legacy graphs always use native Node resolution.
 */
export function ensurePluginModuleHooks(): void {
  const state = getState();
  for (const spec of HOST_SHARED_SPECIFIERS) state.fallbackSpecifiers.add(spec);
  if (state.hooked) return;
  state.hooked = true;
  if (typeof registerHooks !== "function") return;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(HOST_SHARED_SCHEME)) {
        throw new Error(`Direct import of internal scheme '${HOST_SHARED_SCHEME}' is forbidden`);
      }
      const parentUrl = context.parentURL;
      const parentGen = parentUrl !== undefined ? state.enrolled.get(parentUrl) : undefined;

      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        parentUrl?.startsWith("file://")
      ) {
        const resolved = nextResolve(specifier, context);
        if (resolved.url.startsWith("file://")) {
          const parentParams = new URL(parentUrl).searchParams;
          const url = new URL(resolved.url);
          let changed = false;
          const keys = parentGen !== undefined ? ["v", "b", "g"] : ["v", "b"];
          for (const key of keys) {
            const val = parentParams.get(key);
            if (val !== null && !url.searchParams.has(key)) {
              url.searchParams.set(key, val);
              changed = true;
            }
          }
          const finalUrl = changed ? url.href : resolved.url;
          if (parentGen !== undefined) state.enrolled.set(finalUrl, parentGen);
          if (changed) return { ...resolved, url: finalUrl };
        }
        return resolved;
      }

      if (parentGen !== undefined && isBareSpecifier(specifier)) {
        if (parentGen > 0) {
          const table = state.generations.get(parentGen);
          if (table?.has(specifier)) {
            return {
              url: `${HOST_SHARED_SCHEME}${encodeURIComponent(specifier)}?g=${parentGen}`,
              shortCircuit: true,
            };
          }
          return nextResolve(specifier, context);
        }
        // Standalone load (`gen === 0`): resolve known host-shared specifiers via host anchors.
        if (!state.fallbackSpecifiers.has(specifier)) {
          return nextResolve(specifier, context);
        }
        let lastErr: unknown;
        try {
          return nextResolve(specifier, context);
        } catch (err) {
          if ((err as { code?: unknown })?.code !== "ERR_MODULE_NOT_FOUND") throw err;
          lastErr = err;
        }
        for (const anchor of state.fallbackAnchors) {
          try {
            return nextResolve(specifier, { ...context, parentURL: anchor });
          } catch (err) {
            if ((err as { code?: unknown })?.code !== "ERR_MODULE_NOT_FOUND") throw err;
            lastErr = err;
          }
        }
        throw lastErr;
      }

      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith(HOST_SHARED_SCHEME)) {
        const parsed = new URL(url);
        const specifier = decodeURIComponent(parsed.pathname);
        const gen = parseGenParam(parsed.searchParams.get("g"));
        const mod = gen !== null ? state.generations.get(gen)?.get(specifier) : undefined;
        if (gen === null || mod === undefined) {
          throw new Error(
            `Host-shared module '${specifier}' (gen ${gen ?? "none"}) is not registered`,
          );
        }
        return {
          format: "module",
          source: buildSyntheticEsmSource(gen, specifier, mod),
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
}
