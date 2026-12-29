/**
 * Pre-0.3.0 SQLite compatibility bridges — COMPAT(0.3.0): delete at 0.3.0.
 *
 * Consolidates every legacy 0.2.x database upgrade bridge that does not belong in declarative
 * `DbModule.schemas` expand-only DDL:
 * 1. `runPreBootDbCompat(db)`: one-time 0.2.2 `sessions.last_active_at` column + backfill
 *    before `DbModule.setup()` runs domain and plugin schemas (so plugin `CreateIndex` on
 *    `sessions(last_active_at)` works on first open).
 * 2. `runPostBootDbCompat(db, { swapPath })`: forward-only legacy 0.2.x obsolete-table
 *    cleanups (`goal_state`, `org_chat_state`, `org_chat_reads`) recorded in `schema_migrations`.
 *
 * See `changelog/unreleased/2026-12-17-backward-compatibility.md`. At 0.3.0, delete this file,
 * remove `runPreBootDbCompat` / `runPostBootDbCompat` from `packages/server/src/hmr/platform.ts`,
 * and delete `packages/server/test/db/db-compat.test.ts`.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  migrate,
  withSavepoint,
  type MigrateResult,
  type Migration,
} from "@prismshadow/penguin-library-db";

const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  const target = asciiLower(column);
  if (cols.some((c) => asciiLower(c.name) === target)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  return true;
}

/**
 * Legacy 0.2.x cleanup migrations — COMPAT(0.3.0).
 *
 * All other historical 0.2.x tables, columns, and indexes are declared directly by their
 * owning `library/<domain>/src/schema.ts` components on `DbModule.schemas`.
 */
export const COMPAT_MIGRATIONS: readonly Migration[] = [
  {
    name: "2026-09-02-drop-goal-state",
    // Contract: drops a table retired in 0.2.10; deferred on HMR swaps so a rolled-back 0.2.9
    // predecessor never prepares statements against a missing table.
    swapSafe: false,
    up(db) {
      db.exec(`
        DROP INDEX IF EXISTS idx_goal_session;
        DROP TABLE IF EXISTS goal_state;
      `);
    },
  },
  {
    name: "2026-09-16-company-mode-channels",
    // Drops unreleased pre-channel organization chat cache tables superseded by
    // `org_channel_state` and `org_channel_reads`.
    swapSafe: true,
    up(db) {
      db.exec(`
        DROP TABLE IF EXISTS org_chat_state;
        DROP TABLE IF EXISTS org_chat_reads;
      `);
    },
  },
];

/**
 * Pre-boot 0.2.2 compatibility (COMPAT(0.3.0)): adds `sessions.last_active_at` and backfills it
 * once from `usage_records` (when present) else `created_at` inside a single savepoint. No-op on
 * fresh databases (before `sessions` exists) and on already-upgraded databases.
 */
export function runPreBootDbCompat(db: DatabaseSync): void {
  withSavepoint(db, () => {
    const hasSessions =
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions' COLLATE NOCASE",
        )
        .get() !== undefined;
    if (!hasSessions) return;
    if (ensureColumn(db, "sessions", "last_active_at", "TEXT")) {
      const hasUsage =
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'usage_records' COLLATE NOCASE",
          )
          .get() !== undefined;
      db.exec(
        hasUsage
          ? `UPDATE sessions SET last_active_at = COALESCE(
               (SELECT MAX(ts) FROM usage_records WHERE usage_records.session_id = sessions.session_id),
               created_at
             )`
          : `UPDATE sessions SET last_active_at = created_at`,
      );
    }
  });
}

/**
 * Post-boot 0.2.x compatibility (COMPAT(0.3.0)): runs legacy obsolete-table cleanups through the
 * forward-only `schema_migrations` ledger (deferring `swapSafe: false` contracts on HMR swaps).
 */
export function runPostBootDbCompat(
  db: DatabaseSync,
  options: { swapPath?: boolean } = {},
): MigrateResult {
  return migrate(db, COMPAT_MIGRATIONS, options);
}
