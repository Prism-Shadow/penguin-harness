/**
 * Lazy synchronous loader for `arktype`.
 *
 * The hot-update kernel handles all standard structural definitions (manifests, `ifaces.json`
 * slot schemas, primitive/literal/union assignability, and platform context schemas) in pure TS
 * without touching `arktype`. Loading `arktype` eagerly at module import costs ~100ms on Node
 * startup and adds ~200KB to browser bundles even when no arktype DSL expression is ever used.
 *
 * Uses `process.getBuiltinModule("node:module")` (Node 22.3+ / Node 24) rather than a static
 * `import "node:module"` so browser bundlers (Vite / esbuild) stay 100% Node-free.
 */
import type * as ArktypeModule from "arktype";

let cached: typeof ArktypeModule | null = null;

export function loadArktype(): typeof ArktypeModule {
  if (cached !== null) return cached;
  const proc =
    typeof process !== "undefined"
      ? (process as typeof process & {
          getBuiltinModule?: (
            id: string,
          ) => { createRequire(url: string): NodeRequire } | undefined;
        })
      : undefined;
  const nodeModule = proc?.getBuiltinModule?.("node:module");
  if (nodeModule === undefined) {
    throw new Error(
      "arktype dynamic fallback is unavailable in this runtime; use structural definitions or import arktype directly",
    );
  }
  const req = nodeModule.createRequire(import.meta.url);
  cached = req("arktype") as typeof ArktypeModule;
  return cached;
}
