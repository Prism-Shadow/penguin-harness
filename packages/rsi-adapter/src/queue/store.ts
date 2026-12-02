/**
 * Persistent SQLite queue tables for M2: per-session rollout cursors, immutable record
 * generations, monotonic trace revisions with delivery backoff, and source-level quota/pause state.
 */
import type { DatabaseSync } from "node:sqlite";
import type { AmspRecord, SnapshotHeader, VisibilityMap } from "@prismshadow/rsi-protocol";

export interface LossInterval {
  lost_from: string;
  lost_to: string;
}

export interface QueueSessionRow {
  sourceId: string;
  sessionId: string;
  homeRef: string;
  rolloutPath: string;
  fileIdentity: string | null;
  byteOffset: number;
  currentGeneration: number;
  lastRevision: number;
  lastAckedRevision: number;
  header: SnapshotHeader;
  workspace: string | null;
  startedAt: string;
  updatedAt: string;
  captureState: string;
  lossInterval: LossInterval | null;
  runId: string | null;
}

export interface QueueRecordRow {
  sourceId: string;
  sessionId: string;
  generation: number;
  seq: number;
  record: AmspRecord;
  byteLength: number;
}

export interface RawQueueRecordRow {
  seq: number;
  recordJson: string;
  byteLength: number;
}

export interface QueueRevisionRow {
  sourceId: string;
  sessionId: string;
  revision: number;
  generation: number;
  endSeqExclusive: number;
  header: SnapshotHeader;
  contentSha256: string;
  metadataSha256: string;
  visibility: VisibilityMap;
  mode: "snapshot" | "delta";
  baseRevision: number | null;
  payloadBytes: number;
  attempts: number;
  nextAttemptAt: string;
  ackedAt: string | null;
  pausedReason: string | null;
  createdAt: string;
}

export interface QueueSourceStateRow {
  sourceId: string;
  pausedReason: string | null;
  quotaHaltedAt: string | null;
  lossIntervals: LossInterval[];
  updatedAt: string;
}

export interface QueueUsageSummary {
  totalBytes: number;
  pendingRevisions: number;
  oldestUnackedAt: string | null;
}

export interface CommitCaptureInput {
  session: {
    sourceId: string;
    sessionId: string;
    homeRef: string;
    rolloutPath: string;
    fileIdentity: string | null;
    byteOffset: number;
    currentGeneration: number;
    lastRevision: number;
    lastAckedRevision: number;
    header: SnapshotHeader;
    workspace: string | null;
    startedAt: string;
    updatedAt: string;
    captureState: string;
    lossInterval: LossInterval | null;
    runId: string | null;
  };
  records: {
    generation: number;
    startSeq: number;
    items: readonly { recordJson: string; byteLength: number }[];
  };
  revision: Omit<QueueRevisionRow, "attempts" | "ackedAt">;
}

export interface QueueStore {
  runInTransaction<T>(work: () => T): T;
  getSession(sourceId: string, sessionId: string): QueueSessionRow | null;
  listSessions(sourceId: string, filter?: { workspace?: string }): QueueSessionRow[];
  updateSessionCursor(
    sourceId: string,
    sessionId: string,
    byteOffset: number,
    fileIdentity: string | null,
  ): void;
  getSourceState(sourceId: string): QueueSourceStateRow | null;
  setSourcePaused(sourceId: string, reason: string | null, at: string): void;
  recordQuotaHalt(sourceId: string, at: string): void;
  clearQuotaHalt(sourceId: string, at: string): LossInterval | null;
  queueUsage(sourceId: string): QueueUsageSummary;
  getRecords(
    sourceId: string,
    sessionId: string,
    generation: number,
    fromSeq?: number,
    toSeqExclusive?: number,
  ): QueueRecordRow[];
  getRawRecords(
    sourceId: string,
    sessionId: string,
    generation: number,
    fromSeq?: number,
    toSeqExclusive?: number,
  ): RawQueueRecordRow[];
  getRevision(sourceId: string, sessionId: string, revision: number): QueueRevisionRow | null;
  getLatestRevision(sourceId: string, sessionId: string): QueueRevisionRow | null;
  listNextDeliverableRevisions(
    sourceId: string,
    nowIso: string,
    limit?: number,
  ): QueueRevisionRow[];
  commitCapture(input: CommitCaptureInput): void;
  markRevisionAcked(sourceId: string, sessionId: string, revision: number, at: string): void;
  scheduleRevisionRetry(
    sourceId: string,
    sessionId: string,
    revision: number,
    attempts: number,
    nextAttemptAt: string,
  ): void;
  upgradeRevisionToSnapshot(
    sourceId: string,
    sessionId: string,
    revision: number,
    payloadBytes: number,
  ): void;
  pauseRevision(sourceId: string, sessionId: string, revision: number, reason: string): void;
  reclaimAckedGenerations(sourceId: string, sessionId: string): number;
}

type Row = Record<string, unknown>;

function toSession(r: Row): QueueSessionRow {
  return {
    sourceId: String(r.source_id),
    sessionId: String(r.session_id),
    homeRef: String(r.home_ref),
    rolloutPath: String(r.rollout_path),
    fileIdentity: r.file_identity === null ? null : String(r.file_identity),
    byteOffset: Number(r.byte_offset),
    currentGeneration: Number(r.current_generation),
    lastRevision: Number(r.last_revision),
    lastAckedRevision: Number(r.last_acked_revision),
    header: JSON.parse(String(r.header_json)) as SnapshotHeader,
    workspace: r.workspace === null ? null : String(r.workspace),
    startedAt: String(r.started_at),
    updatedAt: String(r.updated_at),
    captureState: String(r.capture_state),
    lossInterval:
      r.loss_interval_json === null
        ? null
        : (JSON.parse(String(r.loss_interval_json)) as LossInterval),
    runId: r.run_id === null ? null : String(r.run_id),
  };
}

function toRevision(r: Row): QueueRevisionRow {
  return {
    sourceId: String(r.source_id),
    sessionId: String(r.session_id),
    revision: Number(r.revision),
    generation: Number(r.generation),
    endSeqExclusive: Number(r.end_seq_exclusive),
    header: JSON.parse(String(r.header_json)) as SnapshotHeader,
    contentSha256: String(r.content_sha256),
    metadataSha256: String(r.metadata_sha256),
    visibility: JSON.parse(String(r.visibility_json)) as VisibilityMap,
    mode: String(r.mode) as "snapshot" | "delta",
    baseRevision: r.base_revision === null ? null : Number(r.base_revision),
    payloadBytes: Number(r.payload_bytes),
    attempts: Number(r.attempts),
    nextAttemptAt: String(r.next_attempt_at),
    ackedAt: r.acked_at === null ? null : String(r.acked_at),
    pausedReason: r.paused_reason === null ? null : String(r.paused_reason),
    createdAt: String(r.created_at),
  };
}

function toSourceState(r: Row): QueueSourceStateRow {
  return {
    sourceId: String(r.source_id),
    pausedReason: r.paused_reason === null ? null : String(r.paused_reason),
    quotaHaltedAt: r.quota_halted_at === null ? null : String(r.quota_halted_at),
    lossIntervals: JSON.parse(String(r.loss_intervals_json)) as LossInterval[],
    updatedAt: String(r.updated_at),
  };
}

export function mergeLossInterval(a: LossInterval | null, b: LossInterval): LossInterval {
  if (a === null) return b;
  const aFrom = Date.parse(a.lost_from);
  const bFrom = Date.parse(b.lost_from);
  const aTo = Date.parse(a.lost_to);
  const bTo = Date.parse(b.lost_to);
  return {
    lost_from: aFrom <= bFrom ? a.lost_from : b.lost_from,
    lost_to: aTo >= bTo ? a.lost_to : b.lost_to,
  };
}

function appendAndMergeIntervals(
  existing: readonly LossInterval[],
  next: LossInterval,
): LossInterval[] {
  const all = [...existing, next].sort((a, b) => Date.parse(a.lost_from) - Date.parse(b.lost_from));
  const merged: LossInterval[] = [];
  for (const item of all) {
    const prev = merged.at(-1);
    if (prev !== undefined && Date.parse(prev.lost_to) >= Date.parse(item.lost_from)) {
      if (Date.parse(item.lost_to) > Date.parse(prev.lost_to)) prev.lost_to = item.lost_to;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

export function createQueueStore(
  db: DatabaseSync,
  transaction: <T>(work: () => T) => T,
): QueueStore {
  return {
    runInTransaction(work) {
      return transaction(work);
    },

    getSession(sourceId, sessionId) {
      const row = db
        .prepare("SELECT * FROM queue_sessions WHERE source_id = ? AND session_id = ?")
        .get(sourceId, sessionId) as Row | undefined;
      return row === undefined ? null : toSession(row);
    },

    listSessions(sourceId, filter) {
      const rows =
        filter?.workspace === undefined
          ? (db
              .prepare(
                "SELECT * FROM queue_sessions WHERE source_id = ? ORDER BY updated_at DESC, session_id ASC",
              )
              .all(sourceId) as Row[])
          : (db
              .prepare(
                `SELECT * FROM queue_sessions
                  WHERE source_id = ? AND workspace = ?
                  ORDER BY updated_at DESC, session_id ASC`,
              )
              .all(sourceId, filter.workspace) as Row[]);
      return rows.map(toSession);
    },

    updateSessionCursor(sourceId, sessionId, byteOffset, fileIdentity) {
      db.prepare(
        `UPDATE queue_sessions
            SET byte_offset = ?, file_identity = ?
          WHERE source_id = ? AND session_id = ?`,
      ).run(byteOffset, fileIdentity, sourceId, sessionId);
    },

    getSourceState(sourceId) {
      const row = db
        .prepare("SELECT * FROM queue_source_state WHERE source_id = ?")
        .get(sourceId) as Row | undefined;
      return row === undefined ? null : toSourceState(row);
    },

    setSourcePaused(sourceId, reason, at) {
      transaction(() => {
        db.prepare(
          `INSERT INTO queue_source_state
             (source_id, paused_reason, quota_halted_at, loss_intervals_json, updated_at)
           VALUES (?, ?, NULL, '[]', ?)
           ON CONFLICT(source_id) DO UPDATE SET
             paused_reason = excluded.paused_reason,
             updated_at = excluded.updated_at`,
        ).run(sourceId, reason, at);
      });
    },

    recordQuotaHalt(sourceId, at) {
      transaction(() => {
        const current = db
          .prepare("SELECT quota_halted_at FROM queue_source_state WHERE source_id = ?")
          .get(sourceId) as Row | undefined;
        if (current !== undefined && current.quota_halted_at !== null) {
          db.prepare("UPDATE queue_source_state SET updated_at = ? WHERE source_id = ?").run(
            at,
            sourceId,
          );
          return;
        }
        db.prepare(
          `INSERT INTO queue_source_state
             (source_id, paused_reason, quota_halted_at, loss_intervals_json, updated_at)
           VALUES (?, NULL, ?, '[]', ?)
           ON CONFLICT(source_id) DO UPDATE SET
             quota_halted_at = COALESCE(queue_source_state.quota_halted_at, excluded.quota_halted_at),
             updated_at = excluded.updated_at`,
        ).run(sourceId, at, at);
      });
    },

    clearQuotaHalt(sourceId, at) {
      return transaction(() => {
        const stateRow = db
          .prepare("SELECT * FROM queue_source_state WHERE source_id = ?")
          .get(sourceId) as Row | undefined;
        if (stateRow === undefined || stateRow.quota_halted_at === null) return null;

        const state = toSourceState(stateRow);
        const interval: LossInterval = {
          lost_from: state.quotaHaltedAt!,
          lost_to: at,
        };
        const mergedSourceIntervals = appendAndMergeIntervals(state.lossIntervals, interval);
        db.prepare(
          `UPDATE queue_source_state
              SET quota_halted_at = NULL, loss_intervals_json = ?, updated_at = ?
            WHERE source_id = ?`,
        ).run(JSON.stringify(mergedSourceIntervals), at, sourceId);

        const sessions = db
          .prepare(
            "SELECT session_id, started_at, loss_interval_json FROM queue_sessions WHERE source_id = ?",
          )
          .all(sourceId) as Row[];
        const updateSession = db.prepare(
          "UPDATE queue_sessions SET loss_interval_json = ? WHERE source_id = ? AND session_id = ?",
        );
        const lostToMs = Date.parse(interval.lost_to);
        for (const sess of sessions) {
          if (Date.parse(String(sess.started_at)) >= lostToMs) continue;
          const prev =
            sess.loss_interval_json === null
              ? null
              : (JSON.parse(String(sess.loss_interval_json)) as LossInterval);
          const combined = mergeLossInterval(prev, interval);
          updateSession.run(JSON.stringify(combined), sourceId, String(sess.session_id));
        }
        return interval;
      });
    },

    queueUsage(sourceId) {
      // Only count records beyond the highest ACKed end_seq_exclusive in pending generations
      // so already-acknowledged prefixes in an ongoing delta generation are never double-counted.
      const recRow = db
        .prepare(
          `SELECT COALESCE(SUM(r.byte_length), 0) AS bytes
             FROM queue_records r
            WHERE r.source_id = ?
              AND EXISTS (
                SELECT 1 FROM queue_revisions q
                 WHERE q.source_id = r.source_id
                   AND q.session_id = r.session_id
                   AND q.generation = r.generation
                   AND q.acked_at IS NULL
              )
              AND r.seq >= COALESCE(
                (
                  SELECT MAX(qa.end_seq_exclusive)
                    FROM queue_revisions qa
                   WHERE qa.source_id = r.source_id
                     AND qa.session_id = r.session_id
                     AND qa.generation = r.generation
                     AND qa.acked_at IS NOT NULL
                ),
                0
              )`,
        )
        .get(sourceId) as Row | undefined;
      const revMetaRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt,
                  MIN(created_at) AS oldest,
                  COALESCE(SUM(LENGTH(CAST(header_json AS BLOB))), 0) AS meta_bytes
             FROM queue_revisions
            WHERE source_id = ? AND acked_at IS NULL`,
        )
        .get(sourceId) as Row | undefined;
      const spoolRow = db
        .prepare(
          `SELECT COALESCE(SUM(LENGTH(CAST(payload_json AS BLOB))), 0) AS bytes
             FROM queue_spool
            WHERE source_id = ? AND consumed_at IS NULL`,
        )
        .get(sourceId) as Row | undefined;
      return {
        totalBytes:
          Number(recRow?.bytes ?? 0) +
          Number(revMetaRow?.meta_bytes ?? 0) +
          Number(spoolRow?.bytes ?? 0),
        pendingRevisions: Number(revMetaRow?.cnt ?? 0),
        oldestUnackedAt:
          revMetaRow?.oldest === null || revMetaRow?.oldest === undefined
            ? null
            : String(revMetaRow.oldest),
      };
    },

    getRecords(sourceId, sessionId, generation, fromSeq = 0, toSeqExclusive) {
      return this.getRawRecords(sourceId, sessionId, generation, fromSeq, toSeqExclusive).map(
        (r) => ({
          sourceId,
          sessionId,
          generation,
          seq: r.seq,
          record: JSON.parse(r.recordJson) as AmspRecord,
          byteLength: r.byteLength,
        }),
      );
    },

    getRawRecords(sourceId, sessionId, generation, fromSeq = 0, toSeqExclusive) {
      const rows =
        toSeqExclusive === undefined
          ? (db
              .prepare(
                `SELECT seq, record_json, byte_length FROM queue_records
                  WHERE source_id = ? AND session_id = ? AND generation = ? AND seq >= ?
                  ORDER BY seq ASC`,
              )
              .all(sourceId, sessionId, generation, fromSeq) as Row[])
          : (db
              .prepare(
                `SELECT seq, record_json, byte_length FROM queue_records
                  WHERE source_id = ? AND session_id = ? AND generation = ?
                    AND seq >= ? AND seq < ?
                  ORDER BY seq ASC`,
              )
              .all(sourceId, sessionId, generation, fromSeq, toSeqExclusive) as Row[]);
      return rows.map((r) => ({
        seq: Number(r.seq),
        recordJson: String(r.record_json),
        byteLength: Number(r.byte_length),
      }));
    },

    getRevision(sourceId, sessionId, revision) {
      const row = db
        .prepare(
          "SELECT * FROM queue_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
        )
        .get(sourceId, sessionId, revision) as Row | undefined;
      return row === undefined ? null : toRevision(row);
    },

    getLatestRevision(sourceId, sessionId) {
      const row = db
        .prepare(
          `SELECT * FROM queue_revisions
            WHERE source_id = ? AND session_id = ?
            ORDER BY revision DESC LIMIT 1`,
        )
        .get(sourceId, sessionId) as Row | undefined;
      return row === undefined ? null : toRevision(row);
    },

    listNextDeliverableRevisions(sourceId, nowIso, limit = 50) {
      const rows = db
        .prepare(
          `SELECT q.*
             FROM queue_revisions q
            WHERE q.source_id = ?
              AND q.acked_at IS NULL
              AND q.paused_reason IS NULL
              AND q.next_attempt_at <= ?
              AND q.revision = (
                SELECT MIN(q2.revision)
                  FROM queue_revisions q2
                 WHERE q2.source_id = q.source_id
                   AND q2.session_id = q.session_id
                   AND q2.acked_at IS NULL
              )
            ORDER BY q.next_attempt_at ASC, q.session_id ASC, q.revision ASC
            LIMIT ?`,
        )
        .all(sourceId, nowIso, limit) as Row[];
      return rows.map(toRevision);
    },

    commitCapture(input) {
      transaction(() => {
        const s = input.session;
        db.prepare(
          `INSERT INTO queue_sessions
             (source_id, session_id, home_ref, rollout_path, file_identity, byte_offset,
              current_generation, last_revision, last_acked_revision, header_json, workspace,
              started_at, updated_at, capture_state, loss_interval_json, run_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(source_id, session_id) DO UPDATE SET
             home_ref = excluded.home_ref,
             rollout_path = excluded.rollout_path,
             file_identity = excluded.file_identity,
             byte_offset = excluded.byte_offset,
             current_generation = excluded.current_generation,
             last_revision = excluded.last_revision,
             last_acked_revision = excluded.last_acked_revision,
             header_json = excluded.header_json,
             workspace = excluded.workspace,
             updated_at = excluded.updated_at,
             capture_state = excluded.capture_state,
             loss_interval_json = excluded.loss_interval_json,
             run_id = excluded.run_id`,
        ).run(
          s.sourceId,
          s.sessionId,
          s.homeRef,
          s.rolloutPath,
          s.fileIdentity,
          s.byteOffset,
          s.currentGeneration,
          s.lastRevision,
          s.lastAckedRevision,
          JSON.stringify(s.header),
          s.workspace,
          s.startedAt,
          s.updatedAt,
          s.captureState,
          s.lossInterval === null ? null : JSON.stringify(s.lossInterval),
          s.runId,
        );

        const insertRecord = db.prepare(
          `INSERT OR REPLACE INTO queue_records
             (source_id, session_id, generation, seq, record_json, byte_length)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        for (let i = 0; i < input.records.items.length; i++) {
          const item = input.records.items[i]!;
          insertRecord.run(
            s.sourceId,
            s.sessionId,
            input.records.generation,
            input.records.startSeq + i,
            item.recordJson,
            item.byteLength,
          );
        }

        const rev = input.revision;
        db.prepare(
          `INSERT INTO queue_revisions
             (source_id, session_id, revision, generation, end_seq_exclusive, header_json,
              content_sha256, metadata_sha256, visibility_json, mode, base_revision,
              payload_bytes, attempts, next_attempt_at, acked_at, paused_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`,
        ).run(
          rev.sourceId,
          rev.sessionId,
          rev.revision,
          rev.generation,
          rev.endSeqExclusive,
          JSON.stringify(rev.header),
          rev.contentSha256,
          rev.metadataSha256,
          JSON.stringify(rev.visibility),
          rev.mode,
          rev.baseRevision,
          rev.payloadBytes,
          rev.nextAttemptAt,
          rev.pausedReason,
          rev.createdAt,
        );
      });
    },

    markRevisionAcked(sourceId, sessionId, revision, at) {
      transaction(() => {
        db.prepare(
          `UPDATE queue_revisions
              SET acked_at = COALESCE(acked_at, ?), paused_reason = NULL
            WHERE source_id = ? AND session_id = ? AND revision = ?`,
        ).run(at, sourceId, sessionId, revision);
        db.prepare(
          `UPDATE queue_sessions
              SET last_acked_revision = MAX(last_acked_revision, ?)
            WHERE source_id = ? AND session_id = ?`,
        ).run(revision, sourceId, sessionId);
      });
    },

    scheduleRevisionRetry(sourceId, sessionId, revision, attempts, nextAttemptAt) {
      db.prepare(
        `UPDATE queue_revisions
            SET attempts = ?, next_attempt_at = ?
          WHERE source_id = ? AND session_id = ? AND revision = ? AND acked_at IS NULL`,
      ).run(attempts, nextAttemptAt, sourceId, sessionId, revision);
    },

    upgradeRevisionToSnapshot(sourceId, sessionId, revision, payloadBytes) {
      db.prepare(
        `UPDATE queue_revisions
            SET mode = 'snapshot', base_revision = NULL, payload_bytes = ?
          WHERE source_id = ? AND session_id = ? AND revision = ? AND acked_at IS NULL`,
      ).run(payloadBytes, sourceId, sessionId, revision);
    },

    pauseRevision(sourceId, sessionId, revision, reason) {
      db.prepare(
        `UPDATE queue_revisions
            SET paused_reason = ?
          WHERE source_id = ? AND session_id = ? AND revision = ? AND acked_at IS NULL`,
      ).run(reason, sourceId, sessionId, revision);
    },

    reclaimAckedGenerations(sourceId, sessionId) {
      return transaction(() => {
        const res = db
          .prepare(
            `DELETE FROM queue_records
              WHERE source_id = ? AND session_id = ?
                AND generation < (
                  SELECT current_generation FROM queue_sessions
                   WHERE source_id = ? AND session_id = ?
                )
                AND NOT EXISTS (
                  SELECT 1 FROM queue_revisions q
                   WHERE q.source_id = queue_records.source_id
                     AND q.session_id = queue_records.session_id
                     AND q.generation = queue_records.generation
                     AND q.acked_at IS NULL
                )`,
          )
          .run(sourceId, sessionId, sourceId, sessionId);
        return Number(res.changes);
      });
    },
  };
}
