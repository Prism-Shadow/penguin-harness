/**
 * web.db in the backup: a consistent copy, taken last. SQLite's `VACUUM INTO` writes the database
 * as one transaction saw it into a new file, while the server keeps writing to its own — copying
 * the file (and its write-ahead log) as files could catch a page half written. The copy is the
 * backup's own: its secrets are taken out (secret-locations.ts) before it is packed, and it is
 * read for what the manifest records — the migrations applied, the conversations, the Workspaces
 * the rows name.
 */
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { openDatabaseReadOnly } from "@prismshadow/penguin-library-db";
import { recordedWebDbWorkspaces } from "@prismshadow/penguin-library-db/recorded-paths";
import { takeDbSecrets, type DbSecrets, type PluginSecretFields } from "./secret-locations.js";

const sqlite = process.getBuiltinModule("node:sqlite");

export interface WebDbFacts {
  /** The migration ledger, by name. */
  migrations: string[];
  sessions: number;
  /** Every Workspace the rows record. */
  workspaces: string[];
  /** Where its secrets are, as a person reads it. */
  secretPlaces: string[];
}

function hasTable(db: DatabaseSync, table: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

function factsOf(db: DatabaseSync, secretPlaces: string[]): WebDbFacts {
  const migrations = hasTable(db, "schema_migrations")
    ? (
        db.prepare("SELECT name FROM schema_migrations ORDER BY rowid").all() as { name: string }[]
      ).map((r) => r.name)
    : [];
  const sessions = hasTable(db, "sessions")
    ? Number((db.prepare("SELECT count(*) AS n FROM sessions").get() as { n: number }).n)
    : 0;
  return { migrations, sessions, workspaces: recordedWebDbWorkspaces(db), secretPlaces };
}

/** What the database holds now, read without changing it (the manifest is written before the copy). */
export function readWebDbFacts(
  dbPath: string,
  pluginSecretFields: PluginSecretFields,
): WebDbFacts | null {
  if (!fs.existsSync(dbPath)) return null;
  const db = openDatabaseReadOnly(dbPath);
  try {
    return factsOf(db, takeDbSecrets(db, pluginSecretFields, true).places);
  } finally {
    db.close();
  }
}

export interface WebDbSnapshot extends WebDbFacts {
  secrets: DbSecrets;
}

/** Writes a consistent copy of `dbPath` to `into` (which must not exist), without its secrets. */
export function snapshotWebDb(
  dbPath: string,
  into: string,
  pluginSecretFields: PluginSecretFields,
): WebDbSnapshot {
  const source = openDatabaseReadOnly(dbPath);
  try {
    source.prepare("VACUUM INTO ?").run(into);
  } finally {
    source.close();
  }
  const db = new sqlite.DatabaseSync(into);
  try {
    db.exec("BEGIN IMMEDIATE");
    let secrets: DbSecrets;
    try {
      secrets = takeDbSecrets(db, pluginSecretFields);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    // The emptied values must not linger in free pages of the copy.
    db.exec("VACUUM");
    return { ...factsOf(db, secrets.places), secrets };
  } finally {
    db.close();
  }
}
