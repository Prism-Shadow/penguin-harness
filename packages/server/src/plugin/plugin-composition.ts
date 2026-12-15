/**
 * Shared required+optional plugin composition helpers for both harness boot graphs
 * (standalone L1 and full host).
 *
 * Keeps real composition differences (root module def, bare kernel without runtime caps,
 * pre-boot migrations, required plugin set, and post-boot error recording) explicit at each
 * caller while sharing the rules that must match across compositions:
 * - combining required platform plugin modules (with optional user named replacements) and
 *   optional user modules into one boot graph
 * - merging host, required platform plugin, and optional user plugin `IfaceTable`s
 * - booting optional user plugins under push-slip refusal vs leave-out policy
 * - logging unsatisfied optional user plugins
 * - committing plugin resources and push status only after boot succeeds
 */
import type {
  IfaceTable,
  ModuleDef,
  ModuleTree,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import { PLUGINS_RESOURCE_ID, type PluginHost } from "@prismshadow/penguin-library-plugin/host";
import {
  bootWithoutUnsatisfied,
  UnsatisfiedPluginsError,
  type PluginSelection,
} from "@prismshadow/penguin-library-plugin/unsatisfied";
import type { UnsatisfiedPlugin } from "../api/types.js";
import type { PushSlip } from "../hmr/push-plugins.js";
import { applyModuleReplacements, type LoadedPlatformPlugins } from "./platform-plugins.js";

/** Extra modules entering one boot graph: required platform modules (with user replacements) plus optional user modules. */
export function composedPluginModules(
  platformPlugins: LoadedPlatformPlugins | null,
  selection: PluginSelection,
): ModuleDef[] {
  if (platformPlugins === null) return [...selection.modules];
  return [
    ...applyModuleReplacements(platformPlugins.modules(), selection.replacements),
    ...selection.modules,
  ];
}

/** Merged interface table for one boot graph: host declarations -> required platform plugins -> optional user plugins. */
export function composedPluginIfaces(
  hostIfaces: IfaceTable,
  platformPlugins: LoadedPlatformPlugins | null,
  plugins: PluginHost,
): IfaceTable {
  const base = platformPlugins === null ? hostIfaces : platformPlugins.ifaces(hostIfaces);
  return plugins.ifaces(base);
}

/**
 * Boots a module tree against optional user plugins under the push-slip policy:
 * interactive pushes without `leaveOut` refuse unsatisfied optional plugins (recording them on
 * `push`), while cold starts, re-assemblies, and accepted pushes leave them out.
 * Required platform plugin failures fail fast before this helper is called.
 */
export async function bootWithComposedPlugins(
  plugins: PluginHost,
  push: PushSlip | null,
  boot: (selection: PluginSelection) => Promise<ModuleTree>,
): Promise<{ tree: ModuleTree; unsatisfied: UnsatisfiedPlugin[] }> {
  const loaded = [...plugins.entries().values()];
  try {
    return await bootWithoutUnsatisfied(
      loaded,
      boot,
      push !== null && !push.leaveOut ? "refuse" : "leave-out",
    );
  } catch (err) {
    if (push !== null && err instanceof UnsatisfiedPluginsError) {
      push.refused = true;
      push.unsatisfied = err.plugins;
    }
    throw err;
  }
}

/** Logs each unsatisfied optional user plugin with the caller's tag (`l1` or `platform`). */
export function logUnsatisfiedPlugins(
  tag: string,
  unsatisfied: readonly UnsatisfiedPlugin[],
): void {
  for (const { specifier, disabled, reason } of unsatisfied) {
    const what = disabled
      ? `left out of this generation: ${reason}`
      : `runs without the contributions this platform has no slot for: ${reason}`;
    if (disabled) console.error(`[${tag}] plugin '${specifier}' ${what}`);
    else console.log(`[${tag}] plugin '${specifier}' ${what}`);
  }
}

/**
 * Commit point for composed plugins: publishes required platform plugin reuse entries, optional
 * user plugin host, unsatisfied report, and push slip outcome only after boot succeeds.
 */
export function commitComposedPlugins(
  resources: Resources,
  platformPlugins: LoadedPlatformPlugins | null,
  plugins: PluginHost,
  unsatisfied: readonly UnsatisfiedPlugin[],
  push: PushSlip | null,
): void {
  // Older-generation hosts kept across a bare-kernel fallback may predate `setUnsatisfied`.
  if (typeof plugins.setUnsatisfied === "function") {
    plugins.setUnsatisfied([...unsatisfied]);
  }
  platformPlugins?.commit(resources);
  resources.register(PLUGINS_RESOURCE_ID, plugins);
  if (push !== null) push.unsatisfied = [...unsatisfied];
}
