import type { Migration } from "../migration.js";

export const scopeAgentApi: Migration = {
  name: "2026-12-03-scope-agent-api",
  // Additive: new INTEGER scope_id tables backfilled from legacy agent_api/agent_api_keys.
  // Legacy tables stay intact as a 0.2.x safety net until 0.3.0 drops them.
  swapSafe: true,
  up(db) {
    const alreadyExisted =
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'scope_agent_api'")
        .get() !== undefined;
    db.exec(`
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
      CREATE INDEX IF NOT EXISTS idx_scope_agent_api_keys_scope_agent
        ON scope_agent_api_keys(scope_id, agent_id);
    `);

    if (alreadyExisted) return;
    const hasLegacy = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_api'")
      .get();
    if (hasLegacy !== undefined) {
      db.exec(`
        INSERT OR IGNORE INTO scope_agent_api (
          scope_id, agent_id, enabled, open, approval_mode, provider, model_id,
          thinking_level, workspace, max_concurrent_runs, updated_at
        )
        SELECT d.target_id, a.agent_id, a.enabled, a.open, a.approval_mode, a.provider,
               a.model_id, a.thinking_level, a.workspace, a.max_concurrent_runs, a.updated_at
        FROM agent_api a
        JOIN scope_dentries d ON d.kind = 'project' AND d.slug = a.project_id;
      `);
    }
    const hasLegacyKeys = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_api_keys'")
      .get();
    if (hasLegacyKeys !== undefined) {
      db.exec(`
        INSERT OR IGNORE INTO scope_agent_api_keys (
          key_id, scope_id, agent_id, token_hash, prefix, name, created_by, created_at, last_used_at
        )
        SELECT k.key_id, d.target_id, k.agent_id, k.token_hash, k.prefix, k.name,
               k.created_by, k.created_at, k.last_used_at
        FROM agent_api_keys k
        JOIN scope_dentries d ON d.kind = 'project' AND d.slug = k.project_id;
      `);
    }
  },
  down(db) {
    db.exec(`
      DROP INDEX IF EXISTS idx_scope_agent_api_keys_scope_agent;
      DROP TABLE IF EXISTS scope_agent_api_keys;
      DROP TABLE IF EXISTS scope_agent_api;
    `);
  },
};
