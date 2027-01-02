import type { DatabaseSync } from "node:sqlite";
import {
  Interface,
  Module,
  Opaque,
  Provide,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/kernel";
import { queryDb } from "./migrations.js";
import { applySchemas, isSchemaStatement, type DbSchema } from "./schema-sql.js";

/** Resource registry key where the host publishes the single authoritative SQLite connection. */
export const PLATFORM_DB_RESOURCE_ID = "platform.db";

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
  constructor(private readonly raw?: DatabaseSync) {}

  setup(ctx: ClassCtx) {
    const raw = this.raw ?? ctx.resources.claim<DatabaseSync>(PLATFORM_DB_RESOURCE_ID);
    if (raw === undefined) {
      throw new Error(
        `DbModule requires a DatabaseSync instance or '${PLATFORM_DB_RESOURCE_ID}' host resource`,
      );
    }
    const schemas: DbSchema[] = [];
    for (const { id, code } of ctx.contributions.schemas ?? []) {
      if (!isDbSchema(code)) {
        throw new TypeError(`Expected DbSchema (SchemaStatement[]) for schema '${id}'`);
      }
      schemas.push(code);
    }
    if (schemas.length > 0) applySchemas(raw, schemas);
    this.db = queryDb(raw);
  }
}
