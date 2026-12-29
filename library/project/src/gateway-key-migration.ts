/**
 * The one-time repair of a gateway whose key reaches none of its models.
 *
 * A key typed for a built-in group that a Project had neither rows nor a table of was written as
 * a table with the key alone. The built-in models added next then stored the gateway's address
 * themselves, and a key counts only for models on its group's endpoint (core's groupKeyReaches):
 * the page said connected and every model said "No key". Such a table takes the catalog's
 * connection, as it would have started today, and the rows follow it.
 *
 * Only a group whose every row is on the gateway's host: with one row elsewhere, or without an
 * address, the group is left alone. A row on another path of the host, as some of the catalog's
 * are, keeps its address. The protocol goes to the table when every row stores one, and leaves the
 * rows that hold the catalog's. Once per Project, recorded in the server's
 * `project_data_migrations` ledger, so a base URL cleared later stays cleared. Run by
 * ProjectConfigService.migrateStoredConfigs as the App starts.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its call in
 * ProjectConfigService.migrateStoredConfigs and test/gateway-key-migration.test.ts.
 */
import {
  groupKeyReaches,
  sameClientType,
  sameEndpoint,
} from "@prismshadow/penguin-core/model-connection";
import { catalogGroupConnection } from "@prismshadow/penguin-library-model/model-catalog/seed";
import { systemClock } from "@prismshadow/penguin-library-sys";
import type { ImageInputMigrationDeps } from "./image-input-migration.js";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const GATEWAY_KEY_MIGRATION = "2026-12-30-gateway-key-alone";

const isTable = (value: unknown): value is RawTable =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const present = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/** Repairs `table` (a parsed `.project_config.toml`) in place; returns how many groups it changed. */
export function migrateGatewayKeys(table: RawTable): number {
  if (!isTable(table.providers)) return 0;
  const models = Array.isArray(table.models) ? table.models : [];
  let changed = 0;
  for (const [id, group] of Object.entries(table.providers)) {
    if (!isTable(group) || !present(group.api_key) || present(group.base_url)) continue;
    const catalog = catalogGroupConnection(id);
    if (catalog?.base_url === undefined) continue;
    const rows = models.filter((row): row is RawTable => isTable(row) && row.provider === id);
    const address = catalog.base_url;
    if (!rows.every((row) => present(row.base_url) && groupKeyReaches(row.base_url, address)))
      continue;
    group.base_url = address;
    for (const row of rows) if (sameEndpoint(row.base_url as string, address)) delete row.base_url;
    const type = catalog.client_type;
    if (
      type !== undefined &&
      !present(group.client_type) &&
      rows.every((row) => present(row.client_type))
    ) {
      group.client_type = type;
      for (const row of rows) {
        if (sameClientType(row.client_type as string, type)) delete row.client_type;
      }
    }
    changed++;
  }
  return changed;
}

/** Repairs one Project unless the ledger records it finished; a failed write is tried again at the next start. */
export async function migrateGatewayKeysOnce(deps: ImageInputMigrationDeps): Promise<void> {
  const { ledger, projectId } = deps;
  const now = () => (deps.clock ?? systemClock).now().toISOString();
  if ((ledger.get(GATEWAY_KEY_MIGRATION, projectId)?.finishedAt ?? null) !== null) return;
  if (deps.table !== null) {
    const next = structuredClone(deps.table);
    if (migrateGatewayKeys(next) > 0) {
      ledger.begin(GATEWAY_KEY_MIGRATION, projectId, now());
      await deps.write(next);
    }
  }
  ledger.finish(GATEWAY_KEY_MIGRATION, projectId, now());
}
