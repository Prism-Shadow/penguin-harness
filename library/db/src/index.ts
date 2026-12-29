/**
 * The server's SQLite database as a library package: the connection, typed expand-only
 * schema primitives, nested savepoints, the forward-only named migration ledger, and the `Db`
 * capability. One package, no server or upper-domain dependencies — each L1+ domain library
 * owns its own tables and contributes them through `DbModule.schemas`.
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

import {
  appliedMigrations,
  migrate,
  queryDb,
  type MigrateResult,
  type Migration,
} from "./migrations.js";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  DropIndex,
  ExpandStep,
  SqlStatement,
  applySchemas,
  isSchemaStatement,
  type DbSchema,
  type SchemaStatement,
} from "./schema-sql.js";

export {
  openBareDatabase,
  openDatabase,
  openDatabaseReadOnly,
  openExistingDatabase,
} from "./database.js";
export { appliedMigrations, migrate };
export type { MigrateResult, Migration };
export { withSavepoint } from "./savepoint.js";
export { AddColumn, CreateIndex, CreateTable, DropIndex, ExpandStep, SqlStatement, applySchemas };
export type { DbSchema, SchemaStatement };

/** The SQLite handle (single-writer, one per process). Statements are host objects. */
@Interface()
export abstract class Db {
  abstract prepare(sql: string): Opaque<"StatementSync", ReturnType<DatabaseSync["prepare"]>>;
  abstract exec(sql: string): void;
}

export interface DbSlots {
  /** Typed expand-only schema statements applied before `Db` is published. */
  schemas: Slot<{}, Opaque<"DbSchema", DbSchema>>;
}

function isDbSchema(value: unknown): value is DbSchema {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    if (!isSchemaStatement(value[i])) return false;
  }
  return true;
}

/** Contribute schemas to the host connection before publishing its query capability. */
@Module()
export class DbModule {
  @Provide() db!: Db;
  constructor(private readonly raw: DatabaseSync) {}

  setup(ctx: ClassCtx) {
    const schemas: DbSchema[] = [];
    for (const { id, code } of ctx.contributions.schemas ?? []) {
      if (!isDbSchema(code)) {
        throw new TypeError(`Expected DbSchema (SchemaStatement[]) for schema '${id}'`);
      }
      schemas.push(code);
    }
    if (schemas.length > 0) applySchemas(this.raw, schemas);
    this.db = queryDb(this.raw);
  }
}
