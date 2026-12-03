import type { DatabaseSync } from "node:sqlite";
import type { Migration } from "../migration.js";

const has = (db: DatabaseSync, table: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
  undefined;

export const scopeTables: Migration = {
  name: "2026-12-03-scope-tables",
  // Additive: new INTEGER scope_id tables backfilled from legacy project_id tables.
  // Legacy tables stay intact as a 0.2.x safety net until 0.3.0 drops them.
  swapSafe: true,
  up(db) {
    const existed = {
      api: has(db, "scope_agent_api"),
      drafts: has(db, "scope_user_drafts"),
      usage: has(db, "scope_usage_records"),
      errors: has(db, "scope_error_records"),
    };
    db.exec(`
      CREATE TABLE IF NOT EXISTS scope_agent_api (
        scope_id INTEGER NOT NULL REFERENCES scope_inodes(id),
        agent_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        open INTEGER NOT NULL DEFAULT 0,
        approval_mode TEXT NOT NULL DEFAULT 'allow-all',
        provider TEXT, model_id TEXT, thinking_level TEXT, workspace TEXT,
        max_concurrent_runs INTEGER NOT NULL DEFAULT 4,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (scope_id, agent_id)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_agent_api_keys (
        key_id TEXT PRIMARY KEY,
        scope_id INTEGER NOT NULL REFERENCES scope_inodes(id),
        agent_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
        prefix TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL,
        created_at TEXT NOT NULL, last_used_at TEXT
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_agent_api_keys_scope_agent
        ON scope_agent_api_keys(scope_id, agent_id);
      CREATE TABLE IF NOT EXISTS scope_user_drafts (
        user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        draft_key TEXT NOT NULL, session_id TEXT, scope_id INTEGER,
        value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, draft_key)
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_user_drafts_session
        ON scope_user_drafts(session_id) WHERE session_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_scope_user_drafts_scope
        ON scope_user_drafts(scope_id) WHERE scope_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS scope_usage_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL, date TEXT NOT NULL, scope_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL, session_id TEXT NOT NULL, origin_session_id TEXT,
        provider TEXT NOT NULL, model_id TEXT NOT NULL,
        cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL,
        output INTEGER NOT NULL, total INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed', purpose TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_usage_scope_date ON scope_usage_records(scope_id, date);
      CREATE INDEX IF NOT EXISTS idx_scope_usage_session_ts ON scope_usage_records(session_id, ts);
      CREATE TABLE IF NOT EXISTS scope_error_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL, date TEXT NOT NULL, scope_id INTEGER,
        agent_id TEXT, session_id TEXT, source TEXT NOT NULL,
        kind TEXT NOT NULL, code TEXT NOT NULL, status INTEGER, message TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_errors_scope_date ON scope_error_records(scope_id, date);
      CREATE INDEX IF NOT EXISTS idx_scope_errors_date ON scope_error_records(date);
    `);

    if (!existed.api && has(db, "agent_api")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_agent_api (
          scope_id, agent_id, enabled, open, approval_mode, provider, model_id,
          thinking_level, workspace, max_concurrent_runs, updated_at
        )
        SELECT d.target_id, a.agent_id, a.enabled, a.open, a.approval_mode, a.provider,
               a.model_id, a.thinking_level, a.workspace, a.max_concurrent_runs, a.updated_at
        FROM agent_api a JOIN scope_dentries d ON d.kind = 'project' AND d.slug = a.project_id;
      `);
    }
    if (!existed.api && has(db, "agent_api_keys")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_agent_api_keys (
          key_id, scope_id, agent_id, token_hash, prefix, name, created_by, created_at, last_used_at
        )
        SELECT k.key_id, d.target_id, k.agent_id, k.token_hash, k.prefix, k.name,
               k.created_by, k.created_at, k.last_used_at
        FROM agent_api_keys k JOIN scope_dentries d ON d.kind = 'project' AND d.slug = k.project_id;
      `);
    }
    if (!existed.drafts && has(db, "user_drafts")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_user_drafts (user_id, draft_key, session_id, scope_id, value_json, updated_at)
        SELECT u.user_id, u.draft_key, u.session_id, d.target_id, u.value_json, u.updated_at
        FROM user_drafts u
        LEFT JOIN sessions s ON s.session_id = u.session_id
        LEFT JOIN scope_dentries d ON d.kind = 'project' AND d.slug = COALESCE(u.project_id, s.project_id);
      `);
    }
    if (!existed.usage && has(db, "usage_records")) {
      db.exec(`
        INSERT INTO scope_usage_records (
          ts, date, scope_id, agent_id, session_id, origin_session_id,
          provider, model_id, cache_read, cache_write, output, total, status, purpose
        )
        SELECT u.ts, u.date, d.target_id, u.agent_id, u.session_id, u.origin_session_id,
               u.provider, u.model_id, u.cache_read, u.cache_write, u.output, u.total, u.status, u.purpose
        FROM usage_records u JOIN scope_dentries d ON d.kind = 'project' AND d.slug = u.project_id;
      `);
    }
    if (!existed.errors && has(db, "error_records")) {
      db.exec(`
        INSERT INTO scope_error_records (
          ts, date, scope_id, agent_id, session_id, source, kind, code, status, message
        )
        SELECT e.ts, e.date, d.target_id, e.agent_id, e.session_id, e.source, e.kind, e.code, e.status, e.message
        FROM error_records e
        LEFT JOIN scope_dentries d ON d.kind = 'project' AND d.slug = e.project_id
        WHERE e.project_id IS NULL OR d.target_id IS NOT NULL;
      `);
    }
  },
  down(db) {
    db.exec(`
      DROP TABLE IF EXISTS scope_error_records;
      DROP TABLE IF EXISTS scope_usage_records;
      DROP TABLE IF EXISTS scope_user_drafts;
      DROP TABLE IF EXISTS scope_agent_api_keys;
      DROP TABLE IF EXISTS scope_agent_api;
    `);
  },
};
