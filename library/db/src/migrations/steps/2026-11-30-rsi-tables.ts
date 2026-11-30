import type { Migration } from "../migration.js";

export const rsiTables: Migration = {
  name: "2026-11-30-rsi-tables",
  // Additive: new tables and indexes only. The RSI API's own store (PRFC-0028): the registered
  // sources and their tokens, the externally pushed Sessions with every stored revision, the
  // Benchmark pins that freeze a revision, and the Skill write-back ledger. They are kept apart
  // from the native sessions / trace_* tables on purpose: those are a derived index of local
  // Trace files, these are the only copy of what an outside harness pushed. A predecessor build
  // never reads them and serves no /api/rsi route, so a rollback survives it.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the RSI API foundation; do not re-derive from schema.ts.
    // IF NOT EXISTS because the declarative track may already have created them (ADOPTION).
    db.exec(`
      CREATE TABLE IF NOT EXISTS rsi_sources (          -- one row per connected harness: the registry a token and every pushed Session hang off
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
      CREATE TABLE IF NOT EXISTS rsi_tokens (           -- a credential bound to one source, stored only hashed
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
      CREATE TABLE IF NOT EXISTS rsi_sessions (         -- the latest stored state of one pushed Session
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
      CREATE TABLE IF NOT EXISTS rsi_revisions (        -- every revision a Session was stored at; the records live in the content-addressed blob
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
      CREATE TABLE IF NOT EXISTS rsi_revision_pins (    -- a Benchmark's hold on one revision: a pinned revision is never purged
        pin_id         TEXT PRIMARY KEY,
        source_id      TEXT NOT NULL,
        session_id     TEXT NOT NULL,
        revision       INTEGER NOT NULL,
        content_sha256 TEXT NOT NULL,
        benchmark_id   TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        FOREIGN KEY (source_id, session_id, revision) REFERENCES rsi_revisions(source_id, session_id, revision) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_rsi_pins_revision ON rsi_revision_pins(source_id, session_id, revision);
      CREATE TABLE IF NOT EXISTS rsi_skill_epochs (     -- a rollback bumps the epoch, which retires every request_id of the earlier one
        source_id  TEXT NOT NULL,
        agent_id   TEXT NOT NULL,
        epoch      INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (source_id, agent_id)
      );
      CREATE TABLE IF NOT EXISTS rsi_skill_push_receipts ( -- skills.push idempotency: the response a request_id was answered with
        source_id      TEXT NOT NULL,
        agent_id       TEXT NOT NULL,
        request_id     TEXT NOT NULL,
        epoch          INTEGER NOT NULL,
        payload_sha256 TEXT NOT NULL,
        response_json  TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        PRIMARY KEY (source_id, agent_id, request_id, epoch)
      );
      CREATE TABLE IF NOT EXISTS rsi_skill_backups (    -- what skills.rollback restores: one manifest per skills.push that wrote
        backup_id     TEXT PRIMARY KEY,
        source_id     TEXT NOT NULL,
        project_id    TEXT NOT NULL,
        agent_id      TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        created_at    TEXT NOT NULL,
        restored_at   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_rsi_skill_backups_agent ON rsi_skill_backups(source_id, agent_id, created_at DESC);
    `);
  },
  // LOSES every RSI source, token and pushed Session with all its revisions, every Benchmark pin
  // and every Skill write-back record: each connected harness must be registered and issued a
  // token again, and its Sessions pushed anew. The blob files stay on disk, unreferenced. A
  // Skill backup directory on disk loses its manifest, so its backup can no longer be rolled back.
  down(db) {
    db.exec(`
      DROP INDEX IF EXISTS idx_rsi_skill_backups_agent;
      DROP TABLE IF EXISTS rsi_skill_backups;
      DROP TABLE IF EXISTS rsi_skill_push_receipts;
      DROP TABLE IF EXISTS rsi_skill_epochs;
      DROP INDEX IF EXISTS idx_rsi_pins_revision;
      DROP TABLE IF EXISTS rsi_revision_pins;
      DROP INDEX IF EXISTS idx_rsi_revisions_blob;
      DROP TABLE IF EXISTS rsi_revisions;
      DROP INDEX IF EXISTS idx_rsi_sessions_project;
      DROP TABLE IF EXISTS rsi_sessions;
      DROP INDEX IF EXISTS idx_rsi_tokens_source;
      DROP TABLE IF EXISTS rsi_tokens;
      DROP INDEX IF EXISTS idx_rsi_sources_project;
      DROP TABLE IF EXISTS rsi_sources;
    `);
  },
};
