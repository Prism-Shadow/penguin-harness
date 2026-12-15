import type { DatabaseSync } from "node:sqlite";

interface MigrationBase {
  /**
   * Kebab-case, prefixed with the `yyyy-mm-dd-` date the step was introduced: the author date
   * of the commit that first carried it into `main`. It is the migration's IDENTITY: the
   * ledger records it, and every build — older or newer, from any PR line — recognises the
   * work by it. Never renamed once pushed.
   */
  name: string;
  /**
   * Applied inside a transaction together with its ledger row; throw to abort and leave the
   * ledger without it. Must be safe to run again on a database where its work is already done
   * (see the module doc's RE-RUNNABLE rule).
   */
  up: (db: DatabaseSync) => void;
  /**
   * Undoes `up`, or null when this migration cannot be undone — required, not optional, so
   * "there is no undo" is something the author states rather than forgets.
   *
   * Never called by the swap path (see the module doc): a failed boot reverts the platform,
   * not the schema. Reached only through `rollbackTo`, and destructive by nature — dropping
   * a table takes its rows with it.
   */
  down: ((db: DatabaseSync) => void) | null;
}

/**
 * EXPAND: strictly additive, or a superset the previous platform still reads and writes.
 *
 * `2026-09-16-company-mode-channels` is the one exception, kept because it is frozen: it drops
 * two tables in the step that creates their replacements (see its file). No new migration may
 * follow it — a removal is a contract.
 */
interface ExpandMigration extends MigrationBase {
  swapSafe: true;
}

/**
 * CONTRACT: removes or narrows what no platform reads or writes any more. Applied only by the
 * runtime's own open; on the swap path it stays pending and the push boots without it. No
 * platform may depend on its effect, and no expand migration may assume it has run — a change
 * to an existing shape is split into expand (old and new side by side), the platforms moving
 * to the new shape, then contract (the old shape removed).
 */
interface ContractMigration extends MigrationBase {
  swapSafe: false;
}

/**
 * One schema change. `swapSafe` exists because of hot updates: a pushed platform boots against
 * a live database and is ROLLED BACK to its predecessor if it fails; the predecessor then runs
 * on whatever the migration already did.
 */
export type Migration = ExpandMigration | ContractMigration;

/**
 * A domain-owned bundle of schema DDL and named migrations contributed to `DbModule.migrations`.
 *
 * Each domain package (L1 or upper layer) defines a zero-`@Use(Db)` `*Schema` component that
 * contributes a `MigrationPack` to `DbSlots.migrations`, avoiding any reverse boot cycle with
 * `DbModule`. New migrations carry their namespace prefix (e.g. `scope/2026-12-...`); frozen
 * historical migrations keep their exact original names in the shared `schema_migrations` ledger.
 */
export interface MigrationPack {
  readonly namespace: string;
  /** Lower runs earlier (e.g. auth=10, setting=20, scope=30, business=100). */
  readonly order: number;
  /** Optional idempotent initial DDL (`CREATE TABLE IF NOT EXISTS ...`) run before migrations. */
  readonly schemaSql?: string;
  readonly migrations: readonly Migration[];
}

/**
 * Idempotent per-column upgrade for databases formed before the column existed.
 * Returns whether this call actually ALTERed the table (false = the column was already
 * there), so a caller can gate one-time backfill work on it.
 */
export function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  ddl: string,
): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  return true;
}
