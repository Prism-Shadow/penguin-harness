/**
 * The RSI tables: what 2026-11-30-rsi-tables adds, and what its stores can rely on.
 *
 * - Given a root from before the RSI tables, when a pushed platform boots, the migration applies
 *   (it is swap-safe) and the root reaches the shape a fresh database is created with.
 * - Given the tables exist, a Session is keyed by (source, session), its revisions cascade away
 *   with it, and a token hash names one token.
 * - Given a revision a Benchmark pinned, the pin refuses to let the revision be deleted.
 * - Given the migration ran, running `up` again changes neither the shape nor a row.
 * - Given the migration is rolled back, every table and index is gone and a second `up` brings
 *   them back empty.
 */
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { appliedMigrations, migrate, MIGRATIONS, rollbackTo } from "../src/migrations/index.js";
import {
  contents,
  dropRsiTables,
  hasTable,
  namesAfter,
  openFresh,
  record,
  shape,
} from "./db-migrations-fixtures.js";

const NAME = "2026-11-30-rsi-tables";
const RSI_TABLES = [
  "rsi_sources",
  "rsi_tokens",
  "rsi_sessions",
  "rsi_revisions",
  "rsi_revision_pins",
  "rsi_skill_epochs",
  "rsi_skill_push_receipts",
  "rsi_skill_backups",
];
const T = "2026-11-30T00:00:00.000Z";

/** A root whose line declared every migration but this one, and so has no RSI tables. */
function openPreRsi(): DatabaseSync {
  const db = openFresh();
  dropRsiTables(db);
  record(
    db,
    namesAfter(null).filter((n) => n !== NAME),
  );
  return db;
}

function insertSource(db: DatabaseSync, id = "src1"): void {
  db.prepare(
    `INSERT INTO rsi_sources (source_id, project_id, harness_type, access_level,
       connection_modes_json, capabilities_json, default_visibility_json, created_at, updated_at)
     VALUES (?, 'p1', 'codex', 'gray_box', '["push"]', '{}', '{}', ?, ?)`,
  ).run(id, T, T);
}

function insertSession(db: DatabaseSync, sessionId = "s1"): void {
  db.prepare(
    `INSERT INTO rsi_sessions (source_id, session_id, project_id, harness_type, started_at,
       started_at_source, status, stored_revision, sync_state, content_sha256, metadata_sha256,
       visibility_json, updated_at)
     VALUES ('src1', ?, 'p1', 'codex', ?, 'source', 'idle', 1, 'synced', 'c', 'm', '{}', ?)`,
  ).run(sessionId, T, T);
}

function insertRevision(db: DatabaseSync, revision: number): void {
  db.prepare(
    `INSERT INTO rsi_revisions (source_id, session_id, revision, content_sha256, metadata_sha256,
       header_json, blob_sha256, created_at)
     VALUES ('src1', 's1', ?, 'c', 'm', '{}', 'c', ?)`,
  ).run(revision, T);
}

describe("named 2026-11-30-rsi-tables migration", () => {
  it("is swap-safe: a pushed platform boots through it and reaches the fresh shape", () => {
    const db = openPreRsi();
    const fresh = openFresh();
    try {
      expect(hasTable(db, "rsi_sources")).toBe(false);
      expect(MIGRATIONS.find((m) => m.name === NAME)?.swapSafe).toBe(true);
      expect(migrate(db, { swapPath: true })).toEqual({
        adopted: false,
        applied: [NAME],
        deferred: [],
      });
      expect(appliedMigrations(db).at(-1)).toBe(NAME);
      expect(shape(db)).toBe(shape(fresh));
      for (const table of RSI_TABLES) expect(hasTable(db, table), table).toBe(true);
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("keys a Session by (source, session), cascades its revisions away with it, and names one token per hash", () => {
    const db = openPreRsi();
    try {
      migrate(db);
      db.exec("PRAGMA foreign_keys = ON");
      insertSource(db);
      insertSession(db);
      expect(() => insertSession(db)).toThrow(/UNIQUE/);
      // The same Session id from another source is another Session.
      insertSource(db, "src2");
      db.prepare(
        `INSERT INTO rsi_sessions (source_id, session_id, project_id, harness_type, started_at,
           started_at_source, status, stored_revision, sync_state, content_sha256, metadata_sha256,
           visibility_json, updated_at)
         VALUES ('src2', 's1', 'p1', 'codex', ?, 'source', 'idle', 1, 'synced', 'c', 'm', '{}', ?)`,
      ).run(T, T);
      insertRevision(db, 1);
      expect(() => insertRevision(db, 1)).toThrow(/UNIQUE/);

      const token = (id: string, hash: string, source: string) =>
        db
          .prepare(
            `INSERT INTO rsi_tokens (token_id, source_id, project_id, role, scopes_json, token_hash,
               prefix, name, created_by, created_at)
             VALUES (?, ?, 'p1', 'ingest', '[]', ?, 'penguin_rsi_', 'ci', 'alice', ?)`,
          )
          .run(id, source, hash, T);
      token("t1", "h1", "src1");
      expect(() => token("t2", "h1", "src1")).toThrow(/UNIQUE/);
      expect(() => token("t3", "h3", "ghost")).toThrow(/FOREIGN KEY/);

      db.exec("DELETE FROM rsi_sessions WHERE source_id = 'src1'");
      expect(db.prepare("SELECT COUNT(*) AS n FROM rsi_revisions").get()).toEqual({ n: 0 });
      db.exec("DELETE FROM rsi_sources WHERE source_id = 'src1'");
      expect(db.prepare("SELECT COUNT(*) AS n FROM rsi_tokens").get()).toEqual({ n: 0 });
    } finally {
      db.close();
    }
  });

  it("refuses to delete a revision a Benchmark pinned", () => {
    const db = openPreRsi();
    try {
      migrate(db);
      db.exec("PRAGMA foreign_keys = ON");
      insertSource(db);
      insertSession(db);
      insertRevision(db, 1);
      db.prepare(
        `INSERT INTO rsi_revision_pins (pin_id, source_id, session_id, revision, content_sha256, benchmark_id, created_at)
         VALUES ('pin1', 'src1', 's1', 1, 'c', 'bench', ?)`,
      ).run(T);
      expect(() => db.exec("DELETE FROM rsi_revisions WHERE revision = 1")).toThrow(/FOREIGN KEY/);
      // The Session's own deletion would cascade into the pinned revision, so it is refused too.
      expect(() => db.exec("DELETE FROM rsi_sessions WHERE session_id = 's1'")).toThrow(
        /FOREIGN KEY/,
      );
      expect(db.prepare("SELECT COUNT(*) AS n FROM rsi_revisions").get()).toEqual({ n: 1 });
    } finally {
      db.close();
    }
  });

  it("is re-runnable: up again leaves the shape and every row as they were", () => {
    const db = openPreRsi();
    try {
      migrate(db);
      insertSource(db);
      insertSession(db);
      insertRevision(db, 1);
      const before = { shape: shape(db), contents: contents(db) };
      MIGRATIONS.find((m) => m.name === NAME)!.up(db);
      expect({ shape: shape(db), contents: contents(db) }).toEqual(before);
    } finally {
      db.close();
    }
  });

  it("down drops every table and index, and a second up recreates them empty", () => {
    const db = openPreRsi();
    const atPre = openPreRsi();
    try {
      migrate(db);
      insertSource(db);
      rollbackTo(
        db,
        namesAfter(null)
          .filter((n) => n !== NAME)
          .at(-1)!,
      );
      expect(appliedMigrations(db)).not.toContain(NAME);
      expect(shape(db)).toBe(shape(atPre));
      for (const table of RSI_TABLES) expect(hasTable(db, table), table).toBe(false);
      migrate(db);
      expect(db.prepare("SELECT COUNT(*) AS n FROM rsi_sources").get()).toEqual({ n: 0 });
    } finally {
      db.close();
      atPre.close();
    }
  });
});
