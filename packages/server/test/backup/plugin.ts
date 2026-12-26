/**
 * The backup plugin, for the Backup & move suites that boot the real App: its server module as the
 * runtime loads it, and the client half of a restore. The one file in the host's tests that reaches
 * into the plugin's sources.
 *
 * The module class comes from the plugin's sources, paired with the manifests of the table the
 * plugin's build generates (`plugins/backup/ifaces.json`) — the pairing the loader does for the
 * built package.
 */
import path from "node:path";
import { readPluginTable } from "@prismshadow/penguin-core";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { BackupModule } from "../../../../plugins/backup/src/server/module.js";

export type * from "../../../../plugins/backup/src/types.js";
// The restore the page and the CLI make, replayed here against the App's routes.
export { readTarGz } from "../../../../plugins/backup/src/format/tar-read.js";
export { restoreApi } from "../../../../plugins/backup/src/restore-api.js";
export type { RestoreApi } from "../../../../plugins/backup/src/restore-api.js";
export {
  planRestore,
  runRestore,
  scanBackup,
} from "../../../../plugins/backup/src/restore-driver.js";

const PLUGIN_DIR = path.resolve(import.meta.dirname, "../../../../plugins/backup");

/** A plugin host holding the backup plugin's server module, for `createTestApp({ plugins })`. */
export function backupPlugin(): PluginHost {
  const table = readPluginTable(PLUGIN_DIR);
  if (table === null) throw new Error(`${PLUGIN_DIR} has no ifaces.json: build the plugin first`);
  const host = new PluginHost();
  host.use({
    specifier: "@penguinharness/backup",
    modules: [moduleDefOf(BackupModule, { manifests: table.manifests, plugin: "backup" })],
    replaces: [],
    ifaces: table.ifaces,
  });
  return host;
}
