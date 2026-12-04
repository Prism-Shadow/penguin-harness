/**
 * The adapter's own SQLite database (`<stateDir>/state.db`). It holds the Skill ledger and the
 * monotonic trace revision of each session. Penguin's `web.db` is never opened here.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { createQueueStore, type QueueStore } from "./queue/store.js";
import { createSkillStore } from "./skills/store.js";
import type { SkillStore } from "./skills/store.js";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

const SCHEMA = `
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

const ROLLBACK_INTENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS skill_rollback_intents (
  intent_id TEXT PRIMARY KEY,
  backup_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  skills_dir TEXT NOT NULL,
  names_json TEXT NOT NULL,
  expected_hashes_json TEXT NOT NULL,
  parking_dir TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'aborted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skill_rollback_intents_pending
  ON skill_rollback_intents (status, source_id, agent_id);
`;

const M2_QUEUE_SCHEMA = `
CREATE TABLE IF NOT EXISTS queue_sessions (
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  home_ref TEXT NOT NULL,
  rollout_path TEXT NOT NULL,
  file_identity TEXT,
  byte_offset INTEGER NOT NULL DEFAULT 0,
  current_generation INTEGER NOT NULL DEFAULT 1,
  last_revision INTEGER NOT NULL DEFAULT 0,
  last_acked_revision INTEGER NOT NULL DEFAULT 0,
  header_json TEXT NOT NULL,
  workspace TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  capture_state TEXT NOT NULL DEFAULT 'active',
  loss_interval_json TEXT,
  run_id TEXT,
  PRIMARY KEY (source_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_queue_sessions_list
  ON queue_sessions (source_id, updated_at DESC, session_id);

CREATE TABLE IF NOT EXISTS queue_records (
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  PRIMARY KEY (source_id, session_id, generation, seq)
);

CREATE TABLE IF NOT EXISTS queue_revisions (
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  end_seq_exclusive INTEGER NOT NULL,
  header_json TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  metadata_sha256 TEXT NOT NULL,
  visibility_json TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('snapshot', 'delta')),
  base_revision INTEGER,
  payload_bytes INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  acked_at TEXT,
  paused_reason TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (source_id, session_id, revision)
);
CREATE INDEX IF NOT EXISTS idx_queue_revisions_pending
  ON queue_revisions (acked_at, next_attempt_at, source_id, session_id, revision);

CREATE TABLE IF NOT EXISTS queue_source_state (
  source_id TEXT PRIMARY KEY,
  paused_reason TEXT,
  quota_halted_at TEXT,
  loss_intervals_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS queue_spool (
  event_id TEXT PRIMARY KEY,
  hook_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  session_id TEXT,
  observed_at TEXT NOT NULL,
  transcript_path TEXT,
  payload_json TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_spool_pending
  ON queue_spool (source_id, consumed_at, created_at);
`;

const M2_HOOKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS queue_hooks (
  hook_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('Stop', 'SessionEnd')),
  config_path TEXT NOT NULL,
  marker TEXT NOT NULL,
  trust_key TEXT,
  command TEXT NOT NULL,
  config_before_sha256 TEXT,
  config_before_absent INTEGER NOT NULL DEFAULT 0,
  config_after_sha256 TEXT,
  backup_path TEXT,
  stage TEXT NOT NULL CHECK (stage IN ('pending', 'installed', 'uninstalling', 'removed')),
  is_managed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_hooks_source
  ON queue_hooks (source_id, event, hook_id);
`;

const M2_EVAL_JOBS_SCHEMA = `
CREATE TABLE IF NOT EXISTS eval_jobs (
  job_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  request_json TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'failed', 'timeout')),
  session_id TEXT,
  result_json TEXT,
  error_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_eval_jobs_source
  ON eval_jobs (source_id, state, created_at);
`;

const PUSH_INTENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS skill_push_intents (
  intent_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  payload_sha256 TEXT NOT NULL,
  skills_dir TEXT NOT NULL,
  backup_id TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  response_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'aborted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source_id, agent_id, request_id, epoch)
);
CREATE INDEX IF NOT EXISTS idx_skill_push_intents_pending
  ON skill_push_intents (status, source_id, agent_id);
`;

const MIGRATIONS: ReadonlyArray<{ readonly name: string; readonly sql: string }> = [
  { name: "2026-12-01-adapter-state", sql: SCHEMA },
  { name: "2026-12-02-rollback-intents", sql: ROLLBACK_INTENTS_SCHEMA },
  { name: "2026-12-02-m2-queue-and-rollouts", sql: M2_QUEUE_SCHEMA },
  { name: "2026-12-02-m2-hooks", sql: M2_HOOKS_SCHEMA },
  { name: "2026-12-02-m2-eval-jobs", sql: M2_EVAL_JOBS_SCHEMA },
  { name: "2026-12-03-push-intents", sql: PUSH_INTENTS_SCHEMA },
];

export class AdapterDatabase {
  readonly skills: SkillStore;
  readonly queue: QueueStore;
  private closed = false;
  private txDepth = 0;
  private savepointSeq = 0;

  constructor(
    readonly location: string,
    private readonly db: DatabaseSync,
  ) {
    this.skills = createSkillStore(db, (work) => this.transaction(work));
    this.queue = createQueueStore(db, (work) => this.transaction(work));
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
    if (this.txDepth === 0) {
      this.db.exec("BEGIN IMMEDIATE");
      this.txDepth = 1;
      try {
        const result = work();
        this.db.exec("COMMIT");
        return result;
      } catch (error) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failures (e.g. closed handle or auto-rollback) so the original error surfaces.
        }
        throw error;
      } finally {
        this.txDepth = 0;
      }
    }

    const sp = `sp_${++this.savepointSeq}`;
    this.db.exec(`SAVEPOINT ${sp}`);
    this.txDepth += 1;
    try {
      const result = work();
      this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (error) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
        this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Ignore savepoint rollback failure so the original error surfaces.
      }
      throw error;
    } finally {
      this.txDepth -= 1;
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
  // Set busy_timeout before WAL initialization so concurrent cold boots wait rather than fail with SQLITE_BUSY.
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return new AdapterDatabase(file, db);
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const isApplied = db.prepare("SELECT 1 AS hit FROM schema_migrations WHERE name = ?");
  const record = db.prepare(
    "INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)",
  );
  for (const migration of MIGRATIONS) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const applied =
        (isApplied.get(migration.name satisfies SQLInputValue) as { hit: number } | undefined)
          ?.hit === 1;
      if (!applied) {
        db.exec(migration.sql);
        record.run(migration.name satisfies SQLInputValue, new Date().toISOString());
      }
      db.exec("COMMIT");
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failure so migration error surfaces.
      }
      throw error;
    }
  }
}
