/**
 * The server's SQLite database as a library package: the connection, typed expand-only
 * schema primitives, nested savepoints, the forward-only named migration ledger, and the `Db`
 * capability. One package, no server or upper-domain dependencies — each L1+ domain library
 * owns its own tables and contributes them through `DbModule.schemas`.
 */
export {
  openBareDatabase,
  openDatabase,
  openDatabaseReadOnly,
  openExistingDatabase,
} from "./database.js";
export { appliedMigrations, migrate } from "./migrations.js";
export type { MigrateResult, Migration } from "./migrations.js";
export { withSavepoint } from "./savepoint.js";
export {
  AddColumn,
  CreateIndex,
  CreateTable,
  DropIndex,
  ExpandStep,
  SqlStatement,
  applySchemas,
} from "./schema-sql.js";
export type { DbSchema, SchemaStatement } from "./schema-sql.js";
export { Db, DbModule, PLATFORM_DB_RESOURCE_ID } from "./module.js";
export type { DbSlots } from "./module.js";
export { default } from "./plugin.js";
