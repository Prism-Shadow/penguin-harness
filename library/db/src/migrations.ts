/**
 * Forward-only named migration ledger (`schema_migrations`).
 *
 * Every migration is identified by an immutable unique `name` and runs a synchronous `up(db)`
 * body committed atomically with its ledger row inside a savepoint. Unknown ledger rows
 * (written by plugins, newer builds, or legacy 0.2.x releases) are left untouched; there is
 * no destructive `down` / `rollbackTo` path (SQLite recovery uses backups and expand-contract
 * forward evolution).
 */
import type { DatabaseSync } from "node:sqlite";
import { types } from "node:util";
import type { Db } from "./index.js";
import { withSavepoint } from "./savepoint.js";

const LEDGER_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name       TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );
`;

/** Narrow query-only facade over a host-owned `DatabaseSync` (never exposes `close()`). */
export function queryDb(raw: DatabaseSync): Db {
  return {
    prepare: raw.prepare.bind(raw),
    exec: raw.exec.bind(raw),
  };
}

/**
 * Forward-only named migration step.
 *
 * `swapSafe: true` (expand) runs on both cold starts and hot swaps; `swapSafe: false`
 * (contract) is deferred on hot swaps (`swapPath: true`) and runs only on a cold restart so a
 * rolled-back predecessor platform never hits dropped tables or columns.
 */
export interface Migration {
  readonly name: string;
  readonly swapSafe: boolean;
  readonly up: (db: Db) => void;
}

export interface MigrateResult {
  /** Names applied by this call, in execution order. */
  readonly applied: readonly string[];
  /** Contract (`swapSafe: false`) names skipped because `swapPath: true`. */
  readonly deferred: readonly string[];
}

function hasLedger(db: Db): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
      .get() !== undefined
  );
}

/** Recorded migration names in application order (`rowid`). Empty if the ledger does not exist. */
export function appliedMigrations(db: Db): string[] {
  if (!hasLedger(db)) return [];
  const rows = db.prepare("SELECT name FROM schema_migrations ORDER BY rowid").all() as {
    name: string;
  }[];
  return rows.map((r) => r.name);
}

/** Validates non-empty unique names and synchronous `up` callbacks before any DDL or step runs. */
export function validateMigrations(
  migrations: readonly Pick<Migration, "name" | "up">[],
  label = "Migration",
): void {
  const seen = new Set<string>();
  for (const m of migrations) {
    if (m.name.length === 0) throw new TypeError(`${label} name must be non-empty`);
    if (seen.has(m.name)) throw new Error(`duplicate ${label} '${m.name}'`);
    if (m.up.constructor?.name === "AsyncFunction") {
      throw new TypeError(`${label} '${m.name}' must be synchronous`);
    }
    seen.add(m.name);
  }
}

/**
 * Applies every forward-only migration whose `name` is not yet in `schema_migrations`.
 *
 * Validates unique non-empty names and synchronous `up` functions before executing any step.
 * Each pending step runs against `queryDb(db)` (no `close()`) inside a savepoint together with
 * its ledger row; a thrown error or returned `Promise` rolls back that step without recording it.
 * `PRAGMA user_version` is neither read nor written.
 */
export function migrate(
  db: DatabaseSync,
  migrations: readonly Migration[],
  { swapPath = false }: { swapPath?: boolean } = {},
): MigrateResult {
  validateMigrations(migrations, "migration");

  const handle = queryDb(db);
  const done = new Set(appliedMigrations(handle));
  const pending = migrations.filter((m) => !done.has(m.name));
  if (pending.length === 0) return { applied: [], deferred: [] };

  const applied: string[] = [];
  const deferred: string[] = [];
  for (const m of pending) {
    if (swapPath && m.swapSafe !== true) {
      deferred.push(m.name);
      continue;
    }
    try {
      withSavepoint(db, () => {
        db.exec(LEDGER_DDL);
        const result: unknown = m.up(handle);
        if (types.isPromise(result)) {
          result.catch(() => {});
          throw new TypeError(`Migration '${m.name}' must be synchronous`);
        }
        db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
          m.name,
          new Date().toISOString(),
        );
      });
    } catch (err) {
      throw new Error(`migration ${m.name} failed: ${String(err)}`, { cause: err });
    }
    applied.push(m.name);
  }
  return { applied, deferred };
}
