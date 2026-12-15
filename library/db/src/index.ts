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
import type { DatabaseSync } from "node:sqlite";
import {
  Interface,
  Module,
  Opaque,
  Provide,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/kernel";
import { L1_SCHEMA_SQL } from "./schema.js";
import type { MigrationPack } from "./migrations/migration.js";
import { runMigrationPacks } from "./migrations/runner.js";

export {
  openBareDatabase,
  openDatabase,
  openDatabaseReadOnly,
  openExistingDatabase,
} from "./database.js";
export { ensureColumn } from "./migrations/migration.js";
export type { Migration, MigrationPack } from "./migrations/migration.js";
export { runMigrationPacks } from "./migrations/runner.js";
export { withSavepoint } from "./savepoint.js";

/** The SQLite handle (single-writer, one per process). Statements are host objects. */
@Interface()
export abstract class Db {
  abstract prepare(sql: string): Opaque<"StatementSync", ReturnType<DatabaseSync["prepare"]>>;
  abstract exec(sql: string): void;
}

export interface DbSlots {
  migrations: Slot<{ namespace: string; order?: number }, Opaque<"MigrationPack", MigrationPack>>;
}

/** Contribute schemas to the host connection before publishing its query capability. */
@Module()
export class DbModule {
  @Provide() db!: Db;
  constructor(private readonly raw: DatabaseSync) {}

  setup(ctx: ClassCtx) {
    const packs: MigrationPack[] = (ctx.contributions.migrations ?? []).map((c) => {
      const pack = c.code as MigrationPack;
      const namespace =
        typeof c.data.namespace === "string" && c.data.namespace.length > 0
          ? c.data.namespace
          : pack.namespace;
      const order = typeof c.data.order === "number" ? c.data.order : pack.order;
      return { ...pack, namespace, order };
    });
    runMigrationPacks(
      this.raw,
      [{ namespace: "foundation", order: 0, schemaSql: L1_SCHEMA_SQL, migrations: [] }, ...packs],
      { allowContract: false },
    );
    this.db = {
      prepare: this.raw.prepare.bind(this.raw),
      exec: this.raw.exec.bind(this.raw),
    };
  }
}
