/**
 * The adapter's own SQLite database (`<stateDir>/state.db`). It holds the Skill ledger and the
 * monotonic trace revision of each session. Penguin's `web.db` is never opened here.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { createSkillStore } from "./skills/store.js";
import type { SkillStore } from "./skills/store.js";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_epochs (
  source_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_id, agent_id)
);
CREATE TABLE IF NOT EXISTS skill_push_receipts (
  source_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  payload_sha256 TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (source_id, agent_id, request_id, epoch)
);
CREATE TABLE IF NOT EXISTS skill_backups (
  backup_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  restored_at TEXT
);
CREATE TABLE IF NOT EXISTS adapter_revisions (
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  content_sha256 TEXT NOT NULL,
  metadata_sha256 TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_id, session_id)
);
`;

const MIGRATION = "2026-12-01-adapter-state";

export class AdapterDatabase {
  readonly skills: SkillStore;
  private closed = false;

  constructor(
    readonly location: string,
    private readonly db: DatabaseSync,
  ) {
    this.skills = createSkillStore(db, (work) => this.transaction(work));
  }

  /**
   * The revision of this session's bytes. Unchanged bytes keep the stored revision. Any change
   * of either digest advances it by exactly one, including a change that restores an older body.
   */
  assignRevision(
    sourceId: string,
    sessionId: string,
    contentSha256: string,
    metadataSha256: string,
  ): number {
    const at = new Date().toISOString();
    return this.transaction(() => {
      const row = this.db
        .prepare(
          `SELECT revision, content_sha256, metadata_sha256
             FROM adapter_revisions WHERE source_id = ? AND session_id = ?`,
        )
        .get(sourceId, sessionId) as
        { revision: number; content_sha256: string; metadata_sha256: string } | undefined;
      if (row === undefined) {
        this.db
          .prepare(
            `INSERT INTO adapter_revisions
               (source_id, session_id, revision, content_sha256, metadata_sha256, updated_at)
             VALUES (?, ?, 1, ?, ?, ?)`,
          )
          .run(sourceId, sessionId, contentSha256, metadataSha256, at);
        return 1;
      }
      if (row.content_sha256 === contentSha256 && row.metadata_sha256 === metadataSha256) {
        return Number(row.revision);
      }
      const next = Number(row.revision) + 1;
      this.db
        .prepare(
          `UPDATE adapter_revisions
              SET revision = ?, content_sha256 = ?, metadata_sha256 = ?, updated_at = ?
            WHERE source_id = ? AND session_id = ?`,
        )
        .run(next, contentSha256, metadataSha256, at, sourceId, sessionId);
      return next;
    });
  }

  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

/** `":memory:"` opens an ephemeral database. Anything else is a state directory. */
export function openAdapterDatabase(location: string): AdapterDatabase {
  const file = location === ":memory:" ? ":memory:" : path.join(location, "state.db");
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite.DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return new AdapterDatabase(file, db);
}

function migrate(db: DatabaseSync): void {
  const applied = tableExists(db, "schema_migrations")
    ? (
        db.prepare("SELECT 1 AS hit FROM schema_migrations WHERE name = ?").get(MIGRATION) as
          { hit: number } | undefined
      )?.hit === 1
    : false;
  if (applied) return;
  const at = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(SCHEMA);
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
      MIGRATION satisfies SQLInputValue,
      at,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT 1 AS hit FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { hit: number } | undefined;
  return row?.hit === 1;
}
