/**
 * Lists packages in this server's own `[plugins.<machineId>]` table of one Project through
 * the shared {@link ConfigFileCoordinator}, for the steps that run at boot before the tree
 * exists (the one-time listing of preinstalled modules, and the re-listing of the modules
 * behind system apps).
 */
import {
  effectivePluginTable,
  migrateProjectConfigTable,
  parsePluginTables,
  pluginTablesToToml,
} from "@prismshadow/penguin-core";
import {
  ConfigCorruptError,
  sharedConfigFileCoordinator,
} from "@prismshadow/penguin-library-setting/config-file-coordinator";
import { withOwnListing } from "./plugin-tables.js";
import { migratePenguinGoRoutes } from "@prismshadow/penguin-library-project/project-config-migrations";

/** A Project config that is not TOML, unlike a file that cannot be read or written. */
export class UnparseableConfig extends Error {}

/**
 * Adds `packages` to this server's own table of one Project, where it does not list them
 * already; answers the ones it added. Coordinated through `ConfigFileCoordinator` so
 * concurrent updates to `.project_config.toml` serialize cleanly and preserve every key
 * other than `plugins`. No file, nothing to add. Throws UnparseableConfig for a file that
 * is not TOML, and the I/O error itself for one that cannot be read or written.
 */
export async function listInOwnTable(
  root: string,
  projectId: string,
  machineId: string,
  packages: readonly string[],
): Promise<string[]> {
  if (packages.length === 0) return [];
  const coordinator = sharedConfigFileCoordinator(root);
  try {
    return await coordinator.updateTable(
      { kind: "project", projectId },
      (parsed) => {
        if (parsed === null) {
          return { table: {}, result: [], changed: false };
        }
        const table: Record<string, unknown> = { ...parsed };
        const tables = parsePluginTables(table.plugins) ?? { all: {}, machines: {} };
        const listed = effectivePluginTable(tables, machineId);
        const added = packages.filter((pkg) => !(pkg in listed));
        if (added.length === 0) {
          return { table, result: [], changed: false };
        }
        // The two migrations every read of the service applies (ProjectConfigService.readTable), so
        // that rendering the file cannot hide what they look for — a rendered file always carries a
        // `[providers]` table, which is what tells the key hoist a file is already current.
        migrateProjectConfigTable(table);
        migratePenguinGoRoutes(table);
        table.plugins = pluginTablesToToml(withOwnListing(tables, machineId, added));
        return { table, result: added, changed: true };
      },
      { createIfMissing: false, section: "plugins" },
    );
  } catch (err) {
    if (err instanceof ConfigCorruptError) {
      throw new UnparseableConfig(err.message);
    }
    throw err;
  }
}
