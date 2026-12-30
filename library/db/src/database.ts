/**
 * SQLite connection & initialization (node:sqlite DatabaseSync).
 *
 * Single process, single writer: a synchronous API is sufficient and avoids a connection
 * pool; WAL mode and foreign key constraints are enabled. Domain tables live in each
 * owning library (`*Schema` on `DbModule.schemas`) and are applied via `applySchemas`.
 */
import { chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { applySchemas, type DbSchema } from "./schema-sql.js";

// Fetch the runtime module via process.getBuiltinModule (node >=22.3): avoids static
// resolution of `node:sqlite` by bundlers/vite (some tools' builtin lists don't yet
// recognize this experimental module).
const sqlite = process.getBuiltinModule("node:sqlite");

/**
 * Opens an EXISTING database for a narrow write, without running any schema work.
 *
 * `openDatabase` migrates — table creation, column upgrades, index swaps, and the ledger.
 * That is right for the process that owns the database and wrong for a short-lived CLI writing
 * one row (`penguin auth token`): after `penguin update` the CLI on disk can be NEWER than the
 * running server, and migrating under a live server's prepared statements is not something a
 * token mint should do. The caller has already established that the file exists.
 */
export function openExistingDatabase(dbPath: string): DatabaseSync {
  const db = new sqlite.DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  // Wait for the live server's write lock instead of failing SQLITE_BUSY at once.
  db.exec("PRAGMA busy_timeout = 5000;");
  return db;
}

/**
 * Opens an EXISTING database for reading only — SQLite refuses every write on the connection,
 * so a reader cannot change the file even by mistake. For a question asked of a database some
 * other process owns (`penguin server status`, run over ssh by a controller): the answer must
 * not reshape that server's schema, and must not be able to. The caller has established that
 * the file exists; a read-only open of a missing file is an error, not a creation.
 */
export function openDatabaseReadOnly(dbPath: string): DatabaseSync {
  const db = new sqlite.DatabaseSync(dbPath, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000;");
  return db;
}

/**
 * Lets no other account of this machine read the database: it holds tokens of sign-ins as they are,
 * so it has the mode of the other secret files. Where a file system keeps no modes, it stays as it is.
 */
function keepToThisAccount(dbPath: string): void {
  for (const file of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      chmodSync(file, 0o600);
    } catch {
      // Not there, or not ours to change.
    }
  }
}

/** Open the database and configure the connection without creating tables or running migrations. */
export function openBareDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new sqlite.DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  if (dbPath !== ":memory:") keepToThisAccount(dbPath);
  // A second connection (the CLI minting a token while the server runs) waits for the write
  // lock rather than failing SQLITE_BUSY at once.
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

/**
 * Open (creating if necessary) the database: ensure parent directory exists, set PRAGMAs,
 * and apply the supplied typed domain `schemas`.
 */
export function openDatabase(dbPath: string, schemas: readonly DbSchema[] = []): DatabaseSync {
  const db = openBareDatabase(dbPath);
  if (schemas.length > 0) {
    applySchemas(db, schemas);
  }
  return db;
}
