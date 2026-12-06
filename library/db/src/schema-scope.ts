/** Single source of truth for Scope VFS & Scope-native table DDL (shared by schema.ts and migrations). */
export const SCOPE_VFS_DDL = `
CREATE TABLE IF NOT EXISTS scope_inodes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL,
  vers       INTEGER NOT NULL DEFAULT 0,
  nlink      INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS scope_dentries (
  parent_id  INTEGER NOT NULL REFERENCES scope_inodes(id),
  kind       TEXT NOT NULL,
  slug       TEXT NOT NULL,
  target_id  INTEGER NOT NULL REFERENCES scope_inodes(id),
  PRIMARY KEY (parent_id, kind, slug)
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_dentries_target ON scope_dentries(target_id);
`;

export const SCOPE_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS scope_agent_api (
  scope_id            INTEGER NOT NULL REFERENCES scope_inodes(id),
  agent_id            TEXT NOT NULL,
  enabled             INTEGER NOT NULL DEFAULT 0,
  open                INTEGER NOT NULL DEFAULT 0,
  approval_mode       TEXT NOT NULL DEFAULT 'allow-all',
  provider            TEXT,
  model_id            TEXT,
  thinking_level      TEXT,
  workspace           TEXT,
  max_concurrent_runs INTEGER NOT NULL DEFAULT 4,
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (scope_id, agent_id)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_agent_api_keys (
  key_id       TEXT PRIMARY KEY,
  scope_id     INTEGER NOT NULL REFERENCES scope_inodes(id),
  agent_id     TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  prefix       TEXT NOT NULL,
  name         TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_agent_api_keys_scope_agent ON scope_agent_api_keys(scope_id, agent_id);
CREATE TABLE IF NOT EXISTS scope_user_drafts (
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  draft_key  TEXT NOT NULL,
  session_id TEXT,
  scope_id   INTEGER,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, draft_key)
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_user_drafts_session
  ON scope_user_drafts(session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scope_user_drafts_scope
  ON scope_user_drafts(scope_id) WHERE scope_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS scope_usage_records (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  ts                TEXT NOT NULL,
  date              TEXT NOT NULL,
  scope_id          INTEGER NOT NULL,
  agent_id          TEXT NOT NULL,
  session_id        TEXT NOT NULL,
  origin_session_id TEXT,
  provider          TEXT NOT NULL,
  model_id          TEXT NOT NULL,
  cache_read        INTEGER NOT NULL,
  cache_write       INTEGER NOT NULL,
  output            INTEGER NOT NULL,
  total             INTEGER NOT NULL,
  status            TEXT NOT NULL DEFAULT 'completed',
  purpose           TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_usage_scope_date ON scope_usage_records(scope_id, date);
CREATE INDEX IF NOT EXISTS idx_scope_usage_session_ts ON scope_usage_records(session_id, ts);
CREATE TABLE IF NOT EXISTS scope_error_records (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         TEXT NOT NULL,
  date       TEXT NOT NULL,
  scope_id   INTEGER,
  agent_id   TEXT,
  session_id TEXT,
  source     TEXT NOT NULL,
  kind       TEXT NOT NULL,
  code       TEXT NOT NULL,
  status     INTEGER,
  message    TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_errors_scope_date ON scope_error_records(scope_id, date);
CREATE INDEX IF NOT EXISTS idx_scope_errors_date ON scope_error_records(date);
CREATE TABLE IF NOT EXISTS scope_schedule_state (
  scope_id        INTEGER NOT NULL,
  agent_id        TEXT NOT NULL,
  name            TEXT NOT NULL,
  creator_user_id TEXT,
  start_at_ms     INTEGER NOT NULL,
  def_hash        TEXT NOT NULL,
  last_slot_ms    INTEGER,
  last_fired_at   TEXT,
  fired_once      INTEGER NOT NULL DEFAULT 0,
  missed          INTEGER NOT NULL DEFAULT 0,
  invalid_reason  TEXT,
  PRIMARY KEY (scope_id, agent_id, name)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_trace_files (
  scope_id   INTEGER NOT NULL,
  agent_id   TEXT NOT NULL,
  session_id TEXT NOT NULL,
  file_index INTEGER NOT NULL,
  date       TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_stats TEXT,
  PRIMARY KEY (scope_id, agent_id, session_id, file_index)
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_trace_files_scope_agent_date
  ON scope_trace_files(scope_id, agent_id, date);
CREATE INDEX IF NOT EXISTS idx_scope_trace_files_session
  ON scope_trace_files(session_id);
CREATE TABLE IF NOT EXISTS scope_trace_sessions (
  session_id TEXT PRIMARY KEY,
  scope_id   INTEGER NOT NULL,
  agent_id   TEXT NOT NULL,
  source     TEXT,
  workspace  TEXT NOT NULL DEFAULT '',
  title      TEXT,
  provider   TEXT,
  model_id   TEXT,
  first_ts   TEXT,
  meta_read  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_trace_sessions_scope_agent
  ON scope_trace_sessions(scope_id, agent_id);
CREATE TABLE IF NOT EXISTS scope_sessions (
  session_id     TEXT PRIMARY KEY,
  scope_id       INTEGER NOT NULL,
  agent_id       TEXT NOT NULL,
  provider       TEXT NOT NULL,
  model_id       TEXT NOT NULL,
  workspace      TEXT NOT NULL,
  approval_mode  TEXT NOT NULL DEFAULT 'allow-all',
  thinking_level TEXT,
  title          TEXT,
  archived_at    TEXT,
  kept_at        TEXT,
  client         TEXT,
  has_trace      INTEGER NOT NULL DEFAULT 0,
  fork_count     INTEGER NOT NULL DEFAULT 0,
  sandbox        TEXT,
  last_active_at TEXT,
  created_at     TEXT NOT NULL
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_sessions_scope_agent_created
  ON scope_sessions(scope_id, agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scope_sessions_scope ON scope_sessions(scope_id);
CREATE TABLE IF NOT EXISTS scope_org_sessions (
  session_id  TEXT PRIMARY KEY,
  scope_id    INTEGER NOT NULL,
  org_id      TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  current     INTEGER NOT NULL DEFAULT 1,
  trigger_hop INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_org_sessions_scope ON scope_org_sessions(scope_id, org_id);
CREATE TABLE IF NOT EXISTS scope_org_ticket_sessions (
  scope_id    INTEGER NOT NULL,
  org_id      TEXT NOT NULL,
  ticket_id   TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  trigger_hop INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope_id, org_id, ticket_id, session_id)
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_org_ticket_sessions_session ON scope_org_ticket_sessions(session_id);
CREATE TABLE IF NOT EXISTS scope_org_calendar_state (
  scope_id       INTEGER NOT NULL,
  org_id         TEXT NOT NULL,
  agent_id       TEXT NOT NULL,
  name           TEXT NOT NULL,
  start_at_ms    INTEGER NOT NULL,
  def_hash       TEXT NOT NULL,
  last_slot_ms   INTEGER,
  last_fired_at  TEXT,
  fired_once     INTEGER NOT NULL DEFAULT 0,
  missed         INTEGER NOT NULL DEFAULT 0,
  invalid_reason TEXT,
  last_outcome   TEXT,
  PRIMARY KEY (scope_id, org_id, agent_id, name)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_org_ticket_state (
  scope_id   INTEGER NOT NULL,
  org_id     TEXT NOT NULL,
  ticket_id  TEXT NOT NULL,
  status     TEXT NOT NULL,
  owner      TEXT NOT NULL DEFAULT '',
  blocked    TEXT NOT NULL DEFAULT '',
  blocked_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (scope_id, org_id, ticket_id)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_org_channel_state (
  scope_id     INTEGER NOT NULL,
  org_id       TEXT NOT NULL,
  channel_id   TEXT NOT NULL,
  date         TEXT NOT NULL,
  offset_bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope_id, org_id, channel_id, date)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_org_channel_reads (
  scope_id     INTEGER NOT NULL,
  org_id       TEXT NOT NULL,
  channel_id   TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  last_read_id TEXT NOT NULL,
  PRIMARY KEY (scope_id, org_id, channel_id, user_id)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_org_budget_state (
  scope_id  INTEGER NOT NULL,
  org_id    TEXT NOT NULL,
  agent_id  TEXT NOT NULL,
  period    TEXT NOT NULL,
  warned_at TEXT,
  paused_at TEXT,
  PRIMARY KEY (scope_id, org_id, agent_id, period)
) WITHOUT ROWID, STRICT;
CREATE TABLE IF NOT EXISTS scope_org_desk_notices (
  seq       INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_id  INTEGER NOT NULL,
  org_id    TEXT NOT NULL,
  agent_id  TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  change    TEXT NOT NULL,
  at        TEXT NOT NULL
) STRICT;
`;
