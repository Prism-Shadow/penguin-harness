import type { Db } from "./index.js";

let savepointSeq = 0;

/**
 * Runs `fn` inside a nested SQLite `SAVEPOINT` on an existing shared connection (`Db` or
 * `DatabaseSync`). Releases on success; rolls back to and releases the savepoint on error
 * while preserving the original error if SQLite already rolled back the enclosing transaction.
 */
export function withSavepoint<T>(db: Pick<Db, "exec">, fn: () => T): T {
  const sp = `sp_${++savepointSeq}`;
  db.exec(`SAVEPOINT ${sp}`);
  try {
    const out = fn();
    db.exec(`RELEASE SAVEPOINT ${sp}`);
    return out;
  } catch (err) {
    try {
      db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
      db.exec(`RELEASE SAVEPOINT ${sp}`);
    } catch {
      // Preserve original error if SQLite already rolled back the enclosing transaction.
    }
    throw err;
  }
}
