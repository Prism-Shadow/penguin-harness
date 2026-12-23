/**
 * The Task Manager plugin's server module, for suites that boot the real App with it: the module
 * class from the plugin's sources, paired with the table its build generates
 * (`plugins/task-manager/ifaces.json`), as the loader pairs them for the built package.
 */
import path from "node:path";
import { readPluginTable } from "@prismshadow/penguin-core";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { TaskManagerModule } from "../../../../plugins/task-manager/src/server/module.js";

const PLUGIN_DIR = path.resolve(import.meta.dirname, "../../../../plugins/task-manager");

/** A plugin host holding the Task Manager's server module, for `createTestApp({ plugins })`. */
export function taskManagerPlugin(): PluginHost {
  const table = readPluginTable(PLUGIN_DIR);
  if (table === null) throw new Error(`${PLUGIN_DIR} has no ifaces.json: build the plugin first`);
  const host = new PluginHost();
  host.use({
    specifier: "@penguinharness/task-manager",
    modules: [moduleDefOf(TaskManagerModule, { manifests: table.manifests })],
    replaces: [],
    ifaces: table.ifaces,
  });
  return host;
}
