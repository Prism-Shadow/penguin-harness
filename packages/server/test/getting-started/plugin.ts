/**
 * The getting-started plugin, for the new-user guide suites that boot the real App: its server module as the
 * runtime loads it. The one file in the host's tests that reaches into the plugin's sources.
 *
 * The module class comes from the plugin's sources, paired with the manifests of the table the
 * plugin's build generates (`plugins/getting-started/ifaces.json`) — the pairing the loader does for the
 * built package.
 */
import path from "node:path";
import { readPluginTable } from "@prismshadow/penguin-core";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { GettingStartedModule } from "../../../../plugins/getting-started/src/server/module.js";

export type * from "../../../../plugins/getting-started/src/types.js";

const PLUGIN_DIR = path.resolve(import.meta.dirname, "../../../../plugins/getting-started");

/** A plugin host holding the getting-started plugin's server module, for `createTestApp({ plugins })`. */
export function gettingStartedPlugin(): PluginHost {
  const table = readPluginTable(PLUGIN_DIR);
  if (table === null) throw new Error(`${PLUGIN_DIR} has no ifaces.json: build the plugin first`);
  const host = new PluginHost();
  host.use({
    specifier: "@penguinharness/getting-started",
    modules: [moduleDefOf(GettingStartedModule, { manifests: table.manifests })],
    replaces: [],
    ifaces: table.ifaces,
  });
  return host;
}
