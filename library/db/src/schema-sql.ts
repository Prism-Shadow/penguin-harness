/**
 * Typed expand-only SQL schema markers and runner for `DbModule.schemas`.
 *
 * `SqlStatement` is the concrete base class for all SQL DDL statements (no runtime regex
 * parsing). Subclasses (`CreateTable`, `AddColumn`, `CreateIndex`, `DropIndex`) enable
 * deterministic phase staging; direct `new SqlStatement(sql)` acts as an untyped escape
 * hatch (e.g. views or triggers) executed after tables, columns, and indexes exist.
 * `ExpandStep` declares a one-time forward-only data migration recorded in `schema_migrations`.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Db } from "./index.js";
import { migrate, validateMigrations, type Migration } from "./migrations.js";
import { withSavepoint } from "./savepoint.js";

/** Concrete base class for SQL DDL markers; instantiable directly as untyped SQL. */
export class SqlStatement {
  readonly kind: string = "sql";
  constructor(readonly sql: string) {}
}

/** Idempotent `CREATE TABLE IF NOT EXISTS ...` DDL statement. */
export class CreateTable extends SqlStatement {
  override readonly kind = "create-table" as const;
}

/** Idempotent `CREATE INDEX IF NOT EXISTS ...` DDL statement. */
export class CreateIndex extends SqlStatement {
  override readonly kind = "create-index" as const;
}

/**
 * Single `ALTER TABLE ... ADD COLUMN ...` statement, treated as idempotent when SQLite
 * reports `duplicate column name:` (one column per `AddColumn`).
 * New columns must be nullable or carry a `DEFAULT` so hot-swap rollbacks keep writing.
 */
export class AddColumn extends SqlStatement {
  override readonly kind = "add-column" as const;
}

/** Idempotent `DROP INDEX IF EXISTS ...` for superseded derived indexes (never data). */
export class DropIndex extends SqlStatement {
  override readonly kind = "drop-index" as const;
}

/**
 * One-time forward-only data migration or backfill recorded by immutable `name` in the
 * shared `schema_migrations` ledger.
 */
export class ExpandStep {
  readonly kind = "expand-step" as const;
  constructor(
    readonly name: string,
    readonly up: (db: Db) => void,
  ) {}
}

/** Statement accepted by `DbModule.schemas`: any `SqlStatement` (typed or untyped) or `ExpandStep`. */
export type SchemaStatement = SqlStatement | ExpandStep;

/** A domain module's schema contribution to `DbModule.schemas`. */
export type DbSchema = readonly SchemaStatement[];

/** Structural runtime guard for `SchemaStatement` (survives cross-bundle class copies). */
export function isSchemaStatement(value: unknown): value is SchemaStatement {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  const v = value as Record<string, unknown>;
  if (v.kind === "expand-step") {
    return typeof v.name === "string" && v.name.length > 0 && typeof v.up === "function";
  }
  return typeof v.kind === "string" && typeof v.sql === "string";
}

function execAddColumn(db: DatabaseSync, sql: string): void {
  try {
    db.exec(sql);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("duplicate column name:")) return;
    throw err;
  }
}

/**
 * Applies schema contributions to `db` in deterministic safety order:
 * 1. Declarative DDL inside one savepoint:
 *    `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> other `SqlStatement`s.
 * 2. One-time forward-only `ExpandStep`s via the `schema_migrations` ledger (rejecting
 *    duplicate names or async callbacks before any DDL executes).
 */
export function applySchemas(db: DatabaseSync, schemas: readonly DbSchema[]): void {
  const tables: SqlStatement[] = [];
  const columns: SqlStatement[] = [];
  const indexes: SqlStatement[] = [];
  const dropIndexes: SqlStatement[] = [];
  const otherSql: SqlStatement[] = [];
  const rawSteps: ExpandStep[] = [];

  for (const schema of schemas) {
    for (const stmt of schema) {
      if (stmt.kind === "expand-step") {
        rawSteps.push(stmt as ExpandStep);
        continue;
      }
      const sqlStmt = stmt as SqlStatement;
      switch (sqlStmt.kind) {
        case "create-table":
          tables.push(sqlStmt);
          break;
        case "add-column":
          columns.push(sqlStmt);
          break;
        case "create-index":
          indexes.push(sqlStmt);
          break;
        case "drop-index":
          dropIndexes.push(sqlStmt);
          break;
        default:
          otherSql.push(sqlStmt);
          break;
      }
    }
  }

  validateMigrations(rawSteps, "ExpandStep");
  const steps: Migration[] = rawSteps.map((step) => ({
    name: step.name,
    swapSafe: true,
    up: (conn) => step.up(conn),
  }));

  if (
    tables.length > 0 ||
    columns.length > 0 ||
    indexes.length > 0 ||
    dropIndexes.length > 0 ||
    otherSql.length > 0
  ) {
    withSavepoint(db, () => {
      for (const s of tables) db.exec(s.sql);
      for (const s of columns) execAddColumn(db, s.sql);
      for (const s of indexes) db.exec(s.sql);
      for (const s of dropIndexes) db.exec(s.sql);
      for (const s of otherSql) db.exec(s.sql);
    });
  }

  if (steps.length > 0) {
    migrate(db, steps, { swapPath: true });
  }
}
