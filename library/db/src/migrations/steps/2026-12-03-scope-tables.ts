import type { DatabaseSync } from "node:sqlite";
import type { Migration } from "../migration.js";

const has = (db: DatabaseSync, table: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
  undefined;

const hasRows = (db: DatabaseSync, table: string): boolean =>
  has(db, table) && db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined;

export const scopeTables: Migration = {
  name: "2026-12-03-scope-tables",
  // Additive: new INTEGER scope_id tables backfilled from legacy project_id tables.
  // Legacy tables stay intact as a 0.2.x safety net until 0.3.0 drops them.
  swapSafe: true,
  up(db) {
    const existed = {
      api: hasRows(db, "scope_agent_api"),
      drafts: hasRows(db, "scope_user_drafts"),
      usage: hasRows(db, "scope_usage_records"),
      errors: hasRows(db, "scope_error_records"),
      schedules: hasRows(db, "scope_schedule_state"),
      trace: hasRows(db, "scope_trace_files"),
      sessions: hasRows(db, "scope_sessions"),
      org: hasRows(db, "scope_org_sessions"),
    };
    db.exec(`
      CREATE TABLE IF NOT EXISTS scope_agent_api (
        scope_id INTEGER NOT NULL REFERENCES scope_inodes(id),
        agent_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
        open INTEGER NOT NULL DEFAULT 0, approval_mode TEXT NOT NULL DEFAULT 'allow-all',
        provider TEXT, model_id TEXT, thinking_level TEXT, workspace TEXT,
        max_concurrent_runs INTEGER NOT NULL DEFAULT 4, updated_at TEXT NOT NULL,
        PRIMARY KEY (scope_id, agent_id)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_agent_api_keys (
        key_id TEXT PRIMARY KEY, scope_id INTEGER NOT NULL REFERENCES scope_inodes(id),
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
      CREATE TABLE IF NOT EXISTS scope_schedule_state (
        scope_id INTEGER NOT NULL, agent_id TEXT NOT NULL, name TEXT NOT NULL,
        creator_user_id TEXT, start_at_ms INTEGER NOT NULL, def_hash TEXT NOT NULL,
        last_slot_ms INTEGER, last_fired_at TEXT, fired_once INTEGER NOT NULL DEFAULT 0,
        missed INTEGER NOT NULL DEFAULT 0, invalid_reason TEXT,
        PRIMARY KEY (scope_id, agent_id, name)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_trace_files (
        scope_id INTEGER NOT NULL, agent_id TEXT NOT NULL, session_id TEXT NOT NULL,
        file_index INTEGER NOT NULL, date TEXT NOT NULL, size_bytes INTEGER NOT NULL, page_stats TEXT,
        PRIMARY KEY (scope_id, agent_id, session_id, file_index)
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_trace_files_scope_agent_date
        ON scope_trace_files(scope_id, agent_id, date);
      CREATE INDEX IF NOT EXISTS idx_scope_trace_files_session ON scope_trace_files(session_id);
      CREATE TABLE IF NOT EXISTS scope_trace_sessions (
        session_id TEXT PRIMARY KEY, scope_id INTEGER NOT NULL, agent_id TEXT NOT NULL,
        source TEXT, workspace TEXT NOT NULL DEFAULT '', title TEXT,
        provider TEXT, model_id TEXT, first_ts TEXT, meta_read INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_trace_sessions_scope_agent
        ON scope_trace_sessions(scope_id, agent_id);
      CREATE TABLE IF NOT EXISTS scope_org_sessions (
        session_id TEXT PRIMARY KEY, scope_id INTEGER NOT NULL, org_id TEXT NOT NULL,
        agent_id TEXT NOT NULL, current INTEGER NOT NULL DEFAULT 1, trigger_hop INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_org_sessions_scope ON scope_org_sessions(scope_id, org_id);
      CREATE TABLE IF NOT EXISTS scope_org_ticket_sessions (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, ticket_id TEXT NOT NULL,
        session_id TEXT NOT NULL, agent_id TEXT NOT NULL, trigger_hop INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (scope_id, org_id, ticket_id, session_id)
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_org_ticket_sessions_session ON scope_org_ticket_sessions(session_id);
      CREATE TABLE IF NOT EXISTS scope_org_calendar_state (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, agent_id TEXT NOT NULL, name TEXT NOT NULL,
        start_at_ms INTEGER NOT NULL, def_hash TEXT NOT NULL, last_slot_ms INTEGER, last_fired_at TEXT,
        fired_once INTEGER NOT NULL DEFAULT 0, missed INTEGER NOT NULL DEFAULT 0, invalid_reason TEXT, last_outcome TEXT,
        PRIMARY KEY (scope_id, org_id, agent_id, name)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_org_ticket_state (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, ticket_id TEXT NOT NULL, status TEXT NOT NULL,
        owner TEXT NOT NULL DEFAULT '', blocked TEXT NOT NULL DEFAULT '', blocked_by TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (scope_id, org_id, ticket_id)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_org_channel_state (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, channel_id TEXT NOT NULL, date TEXT NOT NULL,
        offset_bytes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (scope_id, org_id, channel_id, date)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_org_channel_reads (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, channel_id TEXT NOT NULL, user_id TEXT NOT NULL,
        last_read_id TEXT NOT NULL, PRIMARY KEY (scope_id, org_id, channel_id, user_id)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_org_budget_state (
        scope_id INTEGER NOT NULL, org_id TEXT NOT NULL, agent_id TEXT NOT NULL, period TEXT NOT NULL,
        warned_at TEXT, paused_at TEXT, PRIMARY KEY (scope_id, org_id, agent_id, period)
      ) WITHOUT ROWID, STRICT;
      CREATE TABLE IF NOT EXISTS scope_sessions (
        session_id TEXT PRIMARY KEY, scope_id INTEGER NOT NULL, agent_id TEXT NOT NULL,
        provider TEXT NOT NULL, model_id TEXT NOT NULL, workspace TEXT NOT NULL,
        approval_mode TEXT NOT NULL DEFAULT 'allow-all', thinking_level TEXT,
        title TEXT, archived_at TEXT, kept_at TEXT, client TEXT,
        has_trace INTEGER NOT NULL DEFAULT 0, fork_count INTEGER NOT NULL DEFAULT 0,
        sandbox TEXT, last_active_at TEXT, created_at TEXT NOT NULL
      ) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_scope_sessions_scope_agent_created
        ON scope_sessions(scope_id, agent_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_scope_sessions_scope
        ON scope_sessions(scope_id);
      CREATE TABLE IF NOT EXISTS scope_org_desk_notices (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, scope_id INTEGER NOT NULL, org_id TEXT NOT NULL,
        agent_id TEXT NOT NULL, ticket_id TEXT NOT NULL, change TEXT NOT NULL, at TEXT NOT NULL
      ) STRICT;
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
    if (!existed.schedules && has(db, "schedule_state")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_schedule_state (
          scope_id, agent_id, name, creator_user_id, start_at_ms, def_hash,
          last_slot_ms, last_fired_at, fired_once, missed, invalid_reason
        )
        SELECT d.target_id, s.agent_id, s.name, s.creator_user_id, s.start_at_ms, s.def_hash,
               s.last_slot_ms, s.last_fired_at, s.fired_once, s.missed, s.invalid_reason
        FROM schedule_state s JOIN scope_dentries d ON d.kind = 'project' AND d.slug = s.project_id;
      `);
    }
    if (!existed.trace && has(db, "trace_files")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_trace_files (
          scope_id, agent_id, session_id, file_index, date, size_bytes, page_stats
        )
        SELECT d.target_id, f.agent_id, f.session_id, f.file_index, f.date, f.size_bytes, f.page_stats
        FROM trace_files f JOIN scope_dentries d ON d.kind = 'project' AND d.slug = f.project_id;
      `);
    }
    if (!existed.trace && has(db, "trace_sessions")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_trace_sessions (
          session_id, scope_id, agent_id, source, workspace, title, provider, model_id, first_ts, meta_read
        )
        SELECT t.session_id, d.target_id, t.agent_id, t.source, t.workspace, t.title, t.provider, t.model_id, t.first_ts, t.meta_read
        FROM trace_sessions t JOIN scope_dentries d ON d.kind = 'project' AND d.slug = t.project_id;
      `);
    }
    if (!existed.sessions && has(db, "sessions")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_sessions (
          session_id, scope_id, agent_id, provider, model_id, workspace, approval_mode,
          thinking_level, title, archived_at, kept_at, client, has_trace, fork_count,
          sandbox, last_active_at, created_at
        )
        SELECT s.session_id, d.target_id, s.agent_id, s.provider, s.model_id, s.workspace,
               s.approval_mode, s.thinking_level, s.title, s.archived_at, s.kept_at, s.client,
               s.has_trace, s.fork_count, s.sandbox, s.last_active_at, s.created_at
        FROM sessions s JOIN scope_dentries d ON d.kind = 'project' AND d.slug = s.project_id;
      `);
    }
    if (!existed.org && has(db, "org_sessions")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_org_sessions (session_id, scope_id, org_id, agent_id, current, trigger_hop)
        SELECT o.session_id, d.target_id, o.org_id, o.agent_id, o.current, o.trigger_hop
        FROM org_sessions o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_ticket_sessions (scope_id, org_id, ticket_id, session_id, agent_id, trigger_hop)
        SELECT d.target_id, o.org_id, o.ticket_id, o.session_id, o.agent_id, o.trigger_hop
        FROM org_ticket_sessions o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_calendar_state (scope_id, org_id, agent_id, name, start_at_ms, def_hash, last_slot_ms, last_fired_at, fired_once, missed, invalid_reason, last_outcome)
        SELECT d.target_id, o.org_id, o.agent_id, o.name, o.start_at_ms, o.def_hash, o.last_slot_ms, o.last_fired_at, o.fired_once, o.missed, o.invalid_reason, o.last_outcome
        FROM org_calendar_state o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_ticket_state (scope_id, org_id, ticket_id, status, owner, blocked, blocked_by)
        SELECT d.target_id, o.org_id, o.ticket_id, o.status, o.owner, o.blocked, o.blocked_by
        FROM org_ticket_state o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_channel_state (scope_id, org_id, channel_id, date, offset_bytes)
        SELECT d.target_id, o.org_id, o.channel_id, o.date, o.offset_bytes
        FROM org_channel_state o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_channel_reads (scope_id, org_id, channel_id, user_id, last_read_id)
        SELECT d.target_id, o.org_id, o.channel_id, o.user_id, o.last_read_id
        FROM org_channel_reads o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT OR IGNORE INTO scope_org_budget_state (scope_id, org_id, agent_id, period, warned_at, paused_at)
        SELECT d.target_id, o.org_id, o.agent_id, o.period, o.warned_at, o.paused_at
        FROM org_budget_state o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
        INSERT INTO scope_org_desk_notices (scope_id, org_id, agent_id, ticket_id, change, at)
        SELECT d.target_id, o.org_id, o.agent_id, o.ticket_id, o.change, o.at
        FROM org_desk_notices o JOIN scope_dentries d ON d.kind = 'project' AND d.slug = o.project_id;
      `);
    }
  },
  down(db) {
    db.exec(`
      DROP TABLE IF EXISTS scope_org_desk_notices;
      DROP TABLE IF EXISTS scope_org_budget_state;
      DROP TABLE IF EXISTS scope_org_channel_reads;
      DROP TABLE IF EXISTS scope_org_channel_state;
      DROP TABLE IF EXISTS scope_org_ticket_state;
      DROP TABLE IF EXISTS scope_org_calendar_state;
      DROP TABLE IF EXISTS scope_org_ticket_sessions;
      DROP TABLE IF EXISTS scope_org_sessions;
      DROP TABLE IF EXISTS scope_sessions;
      DROP TABLE IF EXISTS scope_trace_sessions;
      DROP TABLE IF EXISTS scope_trace_files;
      DROP TABLE IF EXISTS scope_schedule_state;
      DROP TABLE IF EXISTS scope_error_records;
      DROP TABLE IF EXISTS scope_usage_records;
      DROP TABLE IF EXISTS scope_user_drafts;
      DROP TABLE IF EXISTS scope_agent_api_keys;
      DROP TABLE IF EXISTS scope_agent_api;
    `);
  },
};
