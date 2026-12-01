import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

// Runtime lookup so bundlers never statically resolve the experimental `node:sqlite` builtin.
const sqlite = process.getBuiltinModule("node:sqlite") as {
  DatabaseSync: new (location: string) => DatabaseSync;
};

export type SqliteDatabase = DatabaseSync;

const MIGRATION_NAME = "2026-11-30-rsi-l3-tables";

/** The five L3 tables only. Skill epochs, receipts, and backups belong to the L2 adapter. */
const L3_DDL = `
CREATE TABLE IF NOT EXISTS rsi_sources (
  source_id               TEXT PRIMARY KEY,
  project_id              TEXT NOT NULL,
  agent_id                TEXT,
  harness_type            TEXT NOT NULL,
  harness_version         TEXT,
  access_level            TEXT NOT NULL,
  connection_modes_json   TEXT NOT NULL,
  capabilities_json       TEXT NOT NULL,
  default_visibility_json TEXT NOT NULL,
  endpoint_url            TEXT,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rsi_sources_project ON rsi_sources(project_id);
CREATE TABLE IF NOT EXISTS rsi_tokens (
  token_id     TEXT PRIMARY KEY,
  source_id    TEXT NOT NULL REFERENCES rsi_sources(source_id) ON DELETE CASCADE,
  project_id   TEXT NOT NULL,
  role         TEXT NOT NULL,
  scopes_json  TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  prefix       TEXT NOT NULL,
  name         TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT,
  revoked_at   TEXT,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_rsi_tokens_source ON rsi_tokens(source_id);
CREATE TABLE IF NOT EXISTS rsi_sessions (
  source_id          TEXT NOT NULL REFERENCES rsi_sources(source_id) ON DELETE CASCADE,
  session_id         TEXT NOT NULL,
  project_id         TEXT NOT NULL,
  harness_type       TEXT NOT NULL,
  harness_version    TEXT,
  normalization      TEXT,
  workspace          TEXT,
  parent_session_id  TEXT,
  forked_from_id     TEXT,
  child_sessions_json TEXT,
  started_at         TEXT NOT NULL,
  started_at_source  TEXT NOT NULL,
  ended_at           TEXT,
  status             TEXT NOT NULL,
  stored_revision    INTEGER NOT NULL,
  sync_state         TEXT NOT NULL,
  content_sha256     TEXT NOT NULL,
  metadata_sha256    TEXT NOT NULL,
  visibility_json    TEXT NOT NULL,
  gaps_json          TEXT,
  active_skills_json TEXT,
  skill_evidence_json TEXT,
  integrity_json     TEXT,
  raw_path           TEXT,
  record_count       INTEGER NOT NULL DEFAULT 0,
  updated_at         TEXT NOT NULL,
  PRIMARY KEY (source_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_rsi_sessions_project ON rsi_sessions(project_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS rsi_revisions (
  source_id       TEXT NOT NULL,
  session_id      TEXT NOT NULL,
  revision        INTEGER NOT NULL,
  content_sha256  TEXT NOT NULL,
  metadata_sha256 TEXT NOT NULL,
  header_json     TEXT NOT NULL,
  blob_sha256     TEXT NOT NULL,
  record_count    INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (source_id, session_id, revision),
  FOREIGN KEY (source_id, session_id) REFERENCES rsi_sessions(source_id, session_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_rsi_revisions_blob ON rsi_revisions(blob_sha256);
CREATE TABLE IF NOT EXISTS rsi_revision_pins (
  pin_id         TEXT PRIMARY KEY,
  source_id      TEXT NOT NULL,
  session_id     TEXT NOT NULL,
  revision       INTEGER NOT NULL,
  content_sha256 TEXT NOT NULL,
  benchmark_id   TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  FOREIGN KEY (source_id, session_id, revision)
    REFERENCES rsi_revisions(source_id, session_id, revision) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_rsi_pins_revision ON rsi_revision_pins(source_id, session_id, revision);
`;

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = db
    .prepare("SELECT 1 AS ok FROM schema_migrations WHERE name = ?")
    .get(MIGRATION_NAME);
  if (applied !== undefined) return;
  db.exec(L3_DDL);
  db.prepare("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
    MIGRATION_NAME,
    new Date().toISOString(),
  );
}

/** Opens `<dataDir>/rsi.db`, or `:memory:` in tests, and applies the L3 migration. */
export function openRsiDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new sqlite.DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
}
