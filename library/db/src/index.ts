/**
 * The server's SQLite database as a library package: the connection, the table-creation
 * SQL, the named migrations, and the `Db` capability the runtime publishes for the
 * booting platform to claim. One package, no server dependencies — packages/server
 * imports these; nothing here imports the server (and nothing here imports its repos:
 * they implement their own domains' contracts and move with those domains, L02+).
 *
 * Three subpaths:
 * - `.` — the connection: openDatabase (creating, migrating), openExistingDatabase
 *   (a narrow write against a live server), openDatabaseReadOnly (a reader that cannot
 *   reshape a server's schema), the per-column guard, and the Db capability class.
 * - `./schema` — the table-creation SQL (SCHEMA_SQL), importable without opening anything.
 * - `./migrations` — the ledger: MIGRATIONS, migrate, rollbackTo, the Migration shape.
 */
export {
  openBareDatabase,
  openDatabase,
  openDatabaseReadOnly,
  openExistingDatabase,
} from "./database.js";
export { ensureColumn } from "./migrations/migration.js";
export type { Migration } from "./migrations/migration.js";
export { withSavepoint } from "./savepoint.js";
export { Db, DbModule, PLATFORM_DB_RESOURCE_ID } from "./module.js";
export type { DbSlots } from "./module.js";
export { default } from "./plugin.js";
