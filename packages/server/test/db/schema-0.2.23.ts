/**
 * What a 0.2.23 server creates its database with, without the comments. FROZEN, and spelled out
 * where the fixtures of older releases are taken from today's declaration: those hold every column
 * declared since, also one that no migration adds to an existing database.
 */
export const SCHEMA_0_2_23 = `
CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  password_is_initial INTEGER NOT NULL DEFAULT 0,
  display_name TEXT,
  avatar TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  via TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(user_id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS model_promotions (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  discount REAL NOT NULL CHECK (discount > 0 AND discount < 1),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, provider, model_id)
);
CREATE TABLE IF NOT EXISTS model_off_peak (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  schedule TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, provider, model_id)
);
CREATE TABLE IF NOT EXISTS model_provider_auth_tokens (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  access_token_expires_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, provider)
);
CREATE TABLE IF NOT EXISTS agents (
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, agent_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  workspace TEXT NOT NULL,
  approval_mode TEXT NOT NULL DEFAULT 'allow-all',
  thinking_level TEXT,
  title TEXT,
  archived_at TEXT,
  kept_at TEXT,
  client TEXT,
  has_trace INTEGER NOT NULL DEFAULT 0,
  fork_count INTEGER NOT NULL DEFAULT 0,
  sandbox TEXT,
  last_active_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_agent_created ON sessions(project_id, agent_id, created_at DESC);
CREATE TABLE IF NOT EXISTS usage_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  date TEXT NOT NULL,
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  origin_session_id TEXT,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  cache_read INTEGER NOT NULL,
  cache_write INTEGER NOT NULL,
  output INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  purpose TEXT,
  modalities TEXT
);
CREATE INDEX IF NOT EXISTS idx_usage_project_date ON usage_records(project_id, date);
CREATE INDEX IF NOT EXISTS idx_usage_session_ts ON usage_records(session_id, ts);
CREATE TABLE IF NOT EXISTS error_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  date TEXT NOT NULL,
  project_id TEXT,
  agent_id TEXT,
  session_id TEXT,
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  status INTEGER,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_error_project_date ON error_records(project_id, date);
CREATE TABLE IF NOT EXISTS schedule_state (
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  creator_user_id TEXT,
  start_at_ms INTEGER NOT NULL,
  def_hash TEXT NOT NULL,
  last_slot_ms INTEGER,
  last_fired_at TEXT,
  fired_once INTEGER NOT NULL DEFAULT 0,
  missed INTEGER NOT NULL DEFAULT 0,
  invalid_reason TEXT,
  PRIMARY KEY (project_id, agent_id, name)
);
CREATE TABLE IF NOT EXISTS messaging_bindings (
  session_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  account_id TEXT NOT NULL,
  config_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  line_per_message INTEGER NOT NULL DEFAULT 0,
  final_reply_only INTEGER NOT NULL DEFAULT 0,
  render_markdown INTEGER NOT NULL DEFAULT 1,
  last_chat_id TEXT,
  last_chat_is_direct INTEGER NOT NULL DEFAULT 1,
  last_inbound_message_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (session_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_messaging_by_account ON messaging_bindings(channel, account_id);
CREATE TABLE IF NOT EXISTS messaging_conversations (
  channel TEXT NOT NULL,
  account_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (channel, account_id, chat_id)
);
CREATE TABLE IF NOT EXISTS ui_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  prefs_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_drafts (
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  draft_key TEXT NOT NULL,
  session_id TEXT,
  project_id TEXT,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, draft_key)
);
CREATE INDEX IF NOT EXISTS idx_user_drafts_session ON user_drafts(session_id);
CREATE INDEX IF NOT EXISTS idx_user_drafts_project ON user_drafts(project_id);
CREATE TABLE IF NOT EXISTS user_background_images (
  user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  image TEXT NOT NULL,
  image_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS browser_extensions (
  extension_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_browser_extensions_user ON browser_extensions(user_id);
CREATE TABLE IF NOT EXISTS agent_api (
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  open INTEGER NOT NULL DEFAULT 0,
  approval_mode TEXT NOT NULL DEFAULT 'allow-all',
  provider TEXT,
  model_id TEXT,
  thinking_level TEXT,
  workspace TEXT,
  max_concurrent_runs INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, agent_id)
);
CREATE TABLE IF NOT EXISTS agent_api_keys (
  key_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(user_id),
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_api_keys_agent ON agent_api_keys(project_id, agent_id);
CREATE TABLE IF NOT EXISTS server_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plugin_module_requests (
  package TEXT PRIMARY KEY,
  plugin TEXT NOT NULL,
  project_id TEXT REFERENCES projects(project_id) ON DELETE SET NULL,
  agent_id TEXT,
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  decision TEXT,
  decided_by TEXT,
  decided_at TEXT,
  via TEXT
);
CREATE TABLE IF NOT EXISTS plugin_module_preinstalls (
  package TEXT NOT NULL,
  project_id TEXT NOT NULL,
  listed_at TEXT NOT NULL,
  PRIMARY KEY (package, project_id)
);
CREATE TABLE IF NOT EXISTS project_data_migrations (
  name TEXT NOT NULL,
  project_id TEXT NOT NULL,
  begun_at TEXT NOT NULL,
  finished_at TEXT,
  PRIMARY KEY (name, project_id)
);
CREATE TABLE IF NOT EXISTS machine (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  machine_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS machines (
  address TEXT PRIMARY KEY,
  machine_id TEXT,
  version TEXT,
  installed_at TEXT,
  session_pid INTEGER,
  remote_port INTEGER,
  platform TEXT,
  adopted_at TEXT
);
CREATE TABLE IF NOT EXISTS machine_project (
  project_id TEXT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
  addresses TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trace_files (
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  file_index INTEGER NOT NULL,
  date TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_stats TEXT,
  PRIMARY KEY (project_id, agent_id, session_id, file_index)
);
CREATE INDEX IF NOT EXISTS idx_trace_files_agent_date ON trace_files(project_id, agent_id, date);
CREATE INDEX IF NOT EXISTS idx_trace_files_session ON trace_files(session_id);
CREATE TABLE IF NOT EXISTS trace_sessions (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  source TEXT,
  workspace TEXT NOT NULL DEFAULT '',
  title TEXT,
  provider TEXT,
  model_id TEXT,
  first_ts TEXT,
  meta_read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_trace_sessions_agent ON trace_sessions(project_id, agent_id);
CREATE TABLE IF NOT EXISTS org_sessions (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  current INTEGER NOT NULL DEFAULT 1,
  trigger_hop INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_org_sessions_org ON org_sessions(project_id, org_id);
CREATE TABLE IF NOT EXISTS org_ticket_sessions (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  trigger_hop INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, org_id, ticket_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_org_ticket_sessions_session ON org_ticket_sessions(session_id);
CREATE TABLE IF NOT EXISTS org_calendar_state (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  start_at_ms INTEGER NOT NULL,
  def_hash TEXT NOT NULL,
  last_slot_ms INTEGER,
  last_fired_at TEXT,
  fired_once INTEGER NOT NULL DEFAULT 0,
  missed INTEGER NOT NULL DEFAULT 0,
  invalid_reason TEXT,
  last_outcome TEXT,
  PRIMARY KEY (project_id, org_id, agent_id, name)
);
CREATE TABLE IF NOT EXISTS org_ticket_state (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  status TEXT NOT NULL,
  owner TEXT NOT NULL DEFAULT '',
  blocked TEXT NOT NULL DEFAULT '',
  blocked_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (project_id, org_id, ticket_id)
);
CREATE TABLE IF NOT EXISTS org_channel_state (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  date TEXT NOT NULL,
  offset_bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, org_id, channel_id, date)
);
CREATE TABLE IF NOT EXISTS org_channel_reads (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  last_read_id TEXT NOT NULL,
  PRIMARY KEY (project_id, org_id, channel_id, user_id)
);
CREATE TABLE IF NOT EXISTS org_budget_state (
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  period TEXT NOT NULL,
  warned_at TEXT,
  paused_at TEXT,
  PRIMARY KEY (project_id, org_id, agent_id, period)
);
CREATE TABLE IF NOT EXISTS org_desk_notices (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  change TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_org_desk_notices_agent ON org_desk_notices(project_id, org_id, agent_id);
`;
