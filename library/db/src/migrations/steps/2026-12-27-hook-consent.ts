import type { Migration } from "../migration.js";

export const hookConsent: Migration = {
  name: "2026-12-27-hook-consent",
  // Additive: three new tables. A predecessor build never reads them and runs what is in
  // agent_state/hooks/ as it always did, so a rollback survives them.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of PRFC-0058; do not re-derive from schema.ts. IF NOT EXISTS
    // because the declarative track may already have created it (RE-RUNNABLE in index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS hook_consent (
        project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        agent_id   TEXT NOT NULL,
        guarded    INTEGER NOT NULL DEFAULT 1,
        packages   TEXT NOT NULL,
        PRIMARY KEY (project_id, agent_id)
      );
      CREATE TABLE IF NOT EXISTS hook_proposals (
        id         TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        agent_id   TEXT NOT NULL,
        package    TEXT NOT NULL,
        session_id TEXT,
        base_hash  TEXT NOT NULL,
        hash       TEXT NOT NULL,
        content    TEXT NOT NULL,
        says       TEXT NOT NULL,
        found      INTEGER NOT NULL DEFAULT 0,
        status     TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        decided_by TEXT,
        decided_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_hook_proposals_agent ON hook_proposals(project_id, agent_id, status);
      CREATE TABLE IF NOT EXISTS program_set_passwords (
        user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE
      );
    `);
  },
  // LOSES what each user agreed to, every open proposal, and which passwords a program set. The
  // hook packages in agent_state/hooks/ stay: a later up starts from them again.
  down(db) {
    db.exec(
      "DROP TABLE IF EXISTS hook_proposals; DROP TABLE IF EXISTS hook_consent; DROP TABLE IF EXISTS program_set_passwords;",
    );
  },
};
