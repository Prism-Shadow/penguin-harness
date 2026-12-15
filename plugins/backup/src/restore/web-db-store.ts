/**
 * web.db's half of a restore (core's data-root-restore, PRFC-0049): the store the restore hands
 * the staged database to, before the data root is replaced and before any server opens it.
 *
 * One transaction, over the copy the backup carried, opened without migrating (the next server
 * start migrates an older copy, as it does after an upgrade):
 *
 * - every stored path moves through the restore's map — the registry of path columns the layout
 *   migration rewrites (`@prismshadow/penguin-library-db/recorded-paths`);
 * - the secrets the backup took out of the database go back, when the person gave the passphrase;
 * - every sign-in session and browser extension pairing is cleared: they belong to the browsers
 *   of the old computer (everyone signs in once more, with the same name and password);
 * - the ssh session a machine row names is forgotten: it was a process of the old computer;
 * - schedules and messaging bots are marked as waiting (`restore:waiting`): the old computer may
 *   still run them, and two copies would run each task twice and fight over one bot account. The
 *   scheduler and the messaging connections stay off while the mark is there; the person enables
 *   them from the restore report, which clears it.
 */
import type { DatabaseSync } from "node:sqlite";
import { openExistingDatabase } from "@prismshadow/penguin-library-db";
import { MIGRATIONS } from "@prismshadow/penguin-library-db/migrations";
import { rewriteWebDbPathsWith } from "@prismshadow/penguin-library-db/recorded-paths";
import type {
  RestoreDatabaseResult,
  RestoreDatabaseWork,
  RestoreStore,
} from "@prismshadow/penguin-core/restore";
import type { DbSecretRecord } from "@prismshadow/penguin-core/backup";

/** The `server_settings` key that holds schedules and bots off after a restore. */
export const RESTORE_WAITING_KEY = "restore:waiting";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function hasTable(db: DatabaseSync, table: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

/** Puts one secret back: a column, or a string inside the column's JSON document. */
function fillSecret(db: DatabaseSync, record: DbSecretRecord): void {
  const names = [record.table, record.column, ...Object.keys(record.key)];
  if (!names.every((n) => IDENTIFIER.test(n)) || !hasTable(db, record.table)) return;
  const keys = Object.keys(record.key);
  if (keys.length === 0) return;
  const where = keys.map((k) => `${k} = ?`).join(" AND ");
  const values = keys.map((k) => record.key[k]!);
  if (record.field === undefined) {
    db.prepare(`UPDATE ${record.table} SET ${record.column} = ? WHERE ${where}`).run(
      record.value,
      ...values,
    );
    return;
  }
  const row = db
    .prepare(`SELECT ${record.column} AS doc FROM ${record.table} WHERE ${where}`)
    .get(...values) as { doc?: unknown } | undefined;
  if (row === undefined || typeof row.doc !== "string") return;
  let doc: unknown;
  try {
    doc = JSON.parse(row.doc);
  } catch {
    return;
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return;
  (doc as Record<string, unknown>)[record.field] = record.value;
  db.prepare(`UPDATE ${record.table} SET ${record.column} = ? WHERE ${where}`).run(
    JSON.stringify(doc),
    ...values,
  );
}

function finish(db: DatabaseSync, work: RestoreDatabaseWork): RestoreDatabaseResult {
  rewriteWebDbPathsWith(db, work.mapPath);
  for (const record of work.secrets) fillSecret(db, record);
  if (hasTable(db, "auth_sessions")) db.exec("DELETE FROM auth_sessions");
  if (hasTable(db, "browser_extensions")) db.exec("DELETE FROM browser_extensions");
  let machines: string[] = [];
  if (hasTable(db, "machines")) {
    db.exec("UPDATE machines SET session_pid = NULL");
    machines = (
      db.prepare("SELECT address FROM machines ORDER BY address").all() as {
        address: string;
      }[]
    ).map((row) => row.address.replace(/^ssh:/, ""));
  }
  if (hasTable(db, "server_settings")) {
    db.prepare(
      "INSERT INTO server_settings (key, value) VALUES (?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(
      RESTORE_WAITING_KEY,
      JSON.stringify({ since: work.restoredAt, schedules: true, messaging: true }),
    );
  }
  return { machines };
}

/** web.db as the restore's store. */
export function webDbRestoreStore(): RestoreStore {
  return {
    knownMigrations: () => MIGRATIONS.map((m) => m.name),
    finishDatabase: async (dbPath, work) => {
      const db = openExistingDatabase(dbPath);
      try {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = finish(db, work);
          db.exec("COMMIT");
          return result;
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
      } finally {
        db.close();
      }
    },
  };
}
