/**
 * The rsi_* tables repo: the RSI API's registered sources and their hashed tokens, every pushed
 * Session with all its stored revisions, the Benchmark pins that freeze a revision, and the Skill
 * write-back ledger (epochs, push receipts, backups). None of it is rebuildable from files:
 * dropping a table loses what an outside harness pushed. The records themselves are not here;
 * `rsi_revisions.blob_sha256` names the blob file they are in (blob-store.ts).
 *
 * Writes that touch more than one row run in one `BEGIN IMMEDIATE` transaction. The process is
 * the single writer, but a second connection (the CLI) may not be, and the revision guard must
 * hold against it.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import {
  RsiRevisionNotMonotonicError,
  type CommitRevisionInput,
  type DeleteSourceResult,
  type ListSessionsOptions,
  type PurgeExpiredResult,
  type PurgeRevisionResult,
  type RemovedSkillBackup,
  type RsiRevisionPinRow,
  type RsiRevisionRow,
  type RsiSessionRow,
  type RsiSkillBackupRow,
  type RsiSkillPushReceiptRow,
  type RsiSourceRow,
  type RsiStore,
  type RsiTokenInsert,
  type RsiTokenRow,
  type UpdateSourceConnectionInput,
} from "./rsi.js";

type Row = Record<string, unknown>;

const DEFAULT_PAGE_SIZE = 50;

/** NULL column for an absent value; the reverse of `fromJson`. */
function toJson(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

function fromJson<T>(text: unknown): T | null {
  return text === null || text === undefined ? null : (JSON.parse(text as string) as T);
}

function sourceOf(r: Row): RsiSourceRow {
  return {
    sourceId: r.source_id as string,
    projectId: r.project_id as string,
    agentId: (r.agent_id as string | null) ?? null,
    harnessType: r.harness_type as RsiSourceRow["harnessType"],
    harnessVersion: (r.harness_version as string | null) ?? null,
    accessLevel: r.access_level as RsiSourceRow["accessLevel"],
    connectionModes: JSON.parse(r.connection_modes_json as string),
    capabilities: JSON.parse(r.capabilities_json as string),
    defaultVisibility: JSON.parse(r.default_visibility_json as string),
    endpointUrl: (r.endpoint_url as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function tokenOf(r: Row): RsiTokenRow {
  return {
    tokenId: r.token_id as string,
    sourceId: r.source_id as string,
    projectId: r.project_id as string,
    role: r.role as RsiTokenRow["role"],
    scopes: JSON.parse(r.scopes_json as string),
    prefix: r.prefix as string,
    name: r.name as string,
    createdBy: r.created_by as string,
    createdAt: r.created_at as string,
    expiresAt: (r.expires_at as string | null) ?? null,
    revokedAt: (r.revoked_at as string | null) ?? null,
    lastUsedAt: (r.last_used_at as string | null) ?? null,
  };
}

function sessionOf(r: Row): RsiSessionRow {
  return {
    sourceId: r.source_id as string,
    sessionId: r.session_id as string,
    projectId: r.project_id as string,
    harnessType: r.harness_type as RsiSessionRow["harnessType"],
    harnessVersion: (r.harness_version as string | null) ?? null,
    normalization: (r.normalization as RsiSessionRow["normalization"]) ?? null,
    workspace: (r.workspace as string | null) ?? null,
    parentSessionId: (r.parent_session_id as string | null) ?? null,
    forkedFromId: (r.forked_from_id as string | null) ?? null,
    childSessions: fromJson(r.child_sessions_json),
    startedAt: r.started_at as string,
    startedAtSource: r.started_at_source as string,
    endedAt: (r.ended_at as string | null) ?? null,
    status: r.status as RsiSessionRow["status"],
    storedRevision: Number(r.stored_revision),
    syncState: r.sync_state as RsiSessionRow["syncState"],
    contentSha256: r.content_sha256 as string,
    metadataSha256: r.metadata_sha256 as string,
    visibility: JSON.parse(r.visibility_json as string),
    gaps: fromJson(r.gaps_json),
    activeSkills: fromJson(r.active_skills_json),
    skillEvidence: fromJson(r.skill_evidence_json),
    integrity: fromJson(r.integrity_json),
    rawPath: fromJson(r.raw_path),
    recordCount: Number(r.record_count),
    updatedAt: r.updated_at as string,
  };
}

function revisionOf(r: Row): RsiRevisionRow {
  return {
    sourceId: r.source_id as string,
    sessionId: r.session_id as string,
    revision: Number(r.revision),
    contentSha256: r.content_sha256 as string,
    metadataSha256: r.metadata_sha256 as string,
    header: JSON.parse(r.header_json as string),
    blobSha256: r.blob_sha256 as string,
    recordCount: Number(r.record_count),
    createdAt: r.created_at as string,
  };
}

function pinOf(r: Row): RsiRevisionPinRow {
  return {
    pinId: r.pin_id as string,
    sourceId: r.source_id as string,
    sessionId: r.session_id as string,
    revision: Number(r.revision),
    contentSha256: r.content_sha256 as string,
    benchmarkId: r.benchmark_id as string,
    createdAt: r.created_at as string,
  };
}

function receiptOf(r: Row): RsiSkillPushReceiptRow {
  return {
    sourceId: r.source_id as string,
    agentId: r.agent_id as string,
    requestId: r.request_id as string,
    epoch: Number(r.epoch),
    payloadSha256: r.payload_sha256 as string,
    response: JSON.parse(r.response_json as string),
    createdAt: r.created_at as string,
  };
}

function backupOf(r: Row): RsiSkillBackupRow {
  return {
    backupId: r.backup_id as string,
    sourceId: r.source_id as string,
    projectId: r.project_id as string,
    agentId: r.agent_id as string,
    manifest: JSON.parse(r.manifest_json as string),
    createdAt: r.created_at as string,
    restoredAt: (r.restored_at as string | null) ?? null,
  };
}

@Component()
export class RsiRepo implements RsiStore {
  @Use() private readonly db!: Db;

  // ---- Sources ------------------------------------------------------------

  upsertSource(row: RsiSourceRow): RsiSourceRow {
    this.db
      .prepare(
        `INSERT INTO rsi_sources
           (source_id, project_id, agent_id, harness_type, harness_version, access_level,
            connection_modes_json, capabilities_json, default_visibility_json, endpoint_url,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET
           agent_id = COALESCE(excluded.agent_id, rsi_sources.agent_id),
           harness_type = excluded.harness_type, harness_version = excluded.harness_version,
           access_level = excluded.access_level,
           connection_modes_json = excluded.connection_modes_json,
           capabilities_json = excluded.capabilities_json,
           default_visibility_json = excluded.default_visibility_json,
           endpoint_url = excluded.endpoint_url, updated_at = excluded.updated_at
         WHERE rsi_sources.project_id = excluded.project_id`,
      )
      .run(
        row.sourceId,
        row.projectId,
        row.agentId,
        row.harnessType,
        row.harnessVersion,
        row.accessLevel,
        JSON.stringify(row.connectionModes),
        JSON.stringify(row.capabilities),
        JSON.stringify(row.defaultVisibility),
        row.endpointUrl,
        row.createdAt,
        row.updatedAt,
      );
    return this.getSource(row.sourceId)!;
  }

  updateSourceConnection(sourceId: string, patch: UpdateSourceConnectionInput): boolean {
    const result = this.db
      .prepare(
        `UPDATE rsi_sources
            SET harness_version = ?, access_level = ?, connection_modes_json = ?,
                capabilities_json = ?, default_visibility_json = ?, updated_at = ?
          WHERE source_id = ?`,
      )
      .run(
        patch.harnessVersion,
        patch.accessLevel,
        JSON.stringify(patch.connectionModes),
        JSON.stringify(patch.capabilities),
        JSON.stringify(patch.defaultVisibility),
        patch.updatedAt,
        sourceId,
      );
    return Number(result.changes) > 0;
  }

  getSource(sourceId: string): RsiSourceRow | null {
    const r = this.db.prepare("SELECT * FROM rsi_sources WHERE source_id = ?").get(sourceId);
    return r ? sourceOf(r as Row) : null;
  }

  listSourcesByProject(projectId: string): RsiSourceRow[] {
    const rows = this.db
      .prepare("SELECT * FROM rsi_sources WHERE project_id = ? ORDER BY created_at, source_id")
      .all(projectId) as Row[];
    return rows.map(sourceOf);
  }

  deleteSource(sourceId: string): DeleteSourceResult {
    return this.atomically((): DeleteSourceResult => {
      const pinned = this.db
        .prepare("SELECT 1 FROM rsi_revision_pins WHERE source_id = ? LIMIT 1")
        .get(sourceId);
      if (pinned) return { ok: false, reason: "pinned" };
      const { unreferencedBlobs, removedBackups } = this.removeSources([sourceId]);
      return { ok: true, unreferencedBlobs, removedBackups };
    });
  }

  // ---- Tokens -------------------------------------------------------------

  insertToken(row: RsiTokenInsert): void {
    this.db
      .prepare(
        `INSERT INTO rsi_tokens
           (token_id, source_id, project_id, role, scopes_json, token_hash, prefix, name,
            created_by, created_at, expires_at, revoked_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.tokenId,
        row.sourceId,
        row.projectId,
        row.role,
        JSON.stringify(row.scopes),
        row.tokenHash,
        row.prefix,
        row.name,
        row.createdBy,
        row.createdAt,
        row.expiresAt,
        row.revokedAt,
        row.lastUsedAt,
      );
  }

  findTokenByHash(tokenHash: string): RsiTokenRow | null {
    const r = this.db.prepare("SELECT * FROM rsi_tokens WHERE token_hash = ?").get(tokenHash);
    return r ? tokenOf(r as Row) : null;
  }

  listTokensBySource(sourceId: string): RsiTokenRow[] {
    const rows = this.db
      .prepare("SELECT * FROM rsi_tokens WHERE source_id = ? ORDER BY created_at, token_id")
      .all(sourceId) as Row[];
    return rows.map(tokenOf);
  }

  revokeToken(tokenId: string, at: string): boolean {
    const result = this.db
      .prepare("UPDATE rsi_tokens SET revoked_at = ? WHERE token_id = ? AND revoked_at IS NULL")
      .run(at, tokenId);
    return Number(result.changes) > 0;
  }

  touchToken(tokenId: string, at: string): void {
    this.db.prepare("UPDATE rsi_tokens SET last_used_at = ? WHERE token_id = ?").run(at, tokenId);
  }

  // ---- Sessions and revisions ----------------------------------------------

  getSession(sourceId: string, sessionId: string): RsiSessionRow | null {
    const r = this.db
      .prepare("SELECT * FROM rsi_sessions WHERE source_id = ? AND session_id = ?")
      .get(sourceId, sessionId);
    return r ? sessionOf(r as Row) : null;
  }

  listSessionsByProject(
    projectId: string,
    opts: ListSessionsOptions = {},
  ): { items: RsiSessionRow[]; total: number } {
    const where =
      opts.sourceId === undefined ? "project_id = ?" : "project_id = ? AND source_id = ?";
    const args = opts.sourceId === undefined ? [projectId] : [projectId, opts.sourceId];
    const rows = this.db
      .prepare(
        `SELECT * FROM rsi_sessions WHERE ${where}
         ORDER BY updated_at DESC, source_id, session_id LIMIT ? OFFSET ?`,
      )
      .all(...args, opts.limit ?? DEFAULT_PAGE_SIZE, opts.offset ?? 0) as Row[];
    const total = this.db
      .prepare(`SELECT COUNT(*) AS n FROM rsi_sessions WHERE ${where}`)
      .get(...args) as Row;
    return { items: rows.map(sessionOf), total: Number(total.n) };
  }

  getRevision(sourceId: string, sessionId: string, revision: number): RsiRevisionRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
      )
      .get(sourceId, sessionId, revision);
    return r ? revisionOf(r as Row) : null;
  }

  listRevisions(sourceId: string, sessionId: string): RsiRevisionRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM rsi_revisions WHERE source_id = ? AND session_id = ? ORDER BY revision",
      )
      .all(sourceId, sessionId) as Row[];
    return rows.map(revisionOf);
  }

  commitRevision(input: CommitRevisionInput): RsiSessionRow {
    const { header, projectId, recordCount, at } = input;
    return this.atomically(() => {
      const stored = this.db
        .prepare("SELECT stored_revision FROM rsi_sessions WHERE source_id = ? AND session_id = ?")
        .get(header.source_id, header.session_id) as Row | undefined;
      const storedRevision = stored ? Number(stored.stored_revision) : 0;
      if (header.revision <= storedRevision) {
        throw new RsiRevisionNotMonotonicError(
          header.source_id,
          header.session_id,
          header.revision,
          storedRevision,
        );
      }
      this.db
        .prepare(
          `INSERT INTO rsi_sessions
             (source_id, session_id, project_id, harness_type, harness_version, normalization,
              workspace, parent_session_id, forked_from_id, child_sessions_json, started_at,
              started_at_source, ended_at, status, stored_revision, sync_state, content_sha256,
              metadata_sha256, visibility_json, gaps_json, active_skills_json,
              skill_evidence_json, integrity_json, raw_path, record_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(source_id, session_id) DO UPDATE SET
             project_id = excluded.project_id, harness_type = excluded.harness_type,
             harness_version = excluded.harness_version, normalization = excluded.normalization,
             workspace = excluded.workspace, parent_session_id = excluded.parent_session_id,
             forked_from_id = excluded.forked_from_id,
             child_sessions_json = excluded.child_sessions_json,
             started_at = excluded.started_at, started_at_source = excluded.started_at_source,
             ended_at = excluded.ended_at, status = excluded.status,
             stored_revision = excluded.stored_revision, sync_state = excluded.sync_state,
             content_sha256 = excluded.content_sha256, metadata_sha256 = excluded.metadata_sha256,
             visibility_json = excluded.visibility_json, gaps_json = excluded.gaps_json,
             active_skills_json = excluded.active_skills_json,
             skill_evidence_json = excluded.skill_evidence_json,
             integrity_json = excluded.integrity_json, raw_path = excluded.raw_path,
             record_count = excluded.record_count, updated_at = excluded.updated_at`,
        )
        .run(
          header.source_id,
          header.session_id,
          projectId,
          header.harness_type,
          header.harness_version ?? null,
          header.normalization ?? null,
          header.workspace ?? null,
          header.parent_session_id ?? null,
          header.forked_from_id ?? null,
          toJson(header.child_sessions),
          header.started_at,
          header.started_at_source,
          header.ended_at ?? null,
          header.status,
          header.revision,
          input.syncState ?? "synced",
          header.content_sha256,
          header.metadata_sha256,
          JSON.stringify(header.visibility),
          toJson(header.gaps),
          toJson(header.active_skills),
          toJson(header.skill_evidence),
          toJson(header.integrity),
          toJson(header.raw_path),
          recordCount,
          at,
        );
      this.db
        .prepare(
          `INSERT INTO rsi_revisions
             (source_id, session_id, revision, content_sha256, metadata_sha256, header_json,
              blob_sha256, record_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          header.source_id,
          header.session_id,
          header.revision,
          header.content_sha256,
          header.metadata_sha256,
          JSON.stringify(header),
          header.content_sha256,
          recordCount,
          at,
        );
      return this.getSession(header.source_id, header.session_id)!;
    });
  }

  purgeRevision(sourceId: string, sessionId: string, revision: number): PurgeRevisionResult {
    return this.atomically((): PurgeRevisionResult => {
      const target = this.getRevision(sourceId, sessionId, revision);
      if (!target) return { ok: false, reason: "not_found" };
      if (this.listPinsByRevision(sourceId, sessionId, revision).length > 0) {
        return { ok: false, reason: "pinned" };
      }
      if (this.getSession(sourceId, sessionId)?.storedRevision === revision) {
        return { ok: false, reason: "is_latest" };
      }
      this.db
        .prepare(
          "DELETE FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
        )
        .run(sourceId, sessionId, revision);
      return {
        ok: true,
        blobSha256: target.blobSha256,
        blobStillReferenced: this.unreferencedBlobs([target.blobSha256]).length === 0,
      };
    });
  }

  purgeExpiredRevisions(olderThanIso: string): PurgeExpiredResult {
    return this.atomically(() => {
      const expired = this.db
        .prepare(
          `SELECT r.source_id, r.session_id, r.revision, r.blob_sha256
             FROM rsi_revisions r
             JOIN rsi_sessions s ON s.source_id = r.source_id AND s.session_id = r.session_id
            WHERE r.created_at < ? AND r.revision <> s.stored_revision
              AND NOT EXISTS (
                SELECT 1 FROM rsi_revision_pins p
                 WHERE p.source_id = r.source_id AND p.session_id = r.session_id
                   AND p.revision = r.revision)`,
        )
        .all(olderThanIso) as Row[];
      const del = this.db.prepare(
        "DELETE FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
      );
      for (const r of expired)
        del.run(r.source_id as string, r.session_id as string, Number(r.revision));
      return {
        purgedCount: expired.length,
        unreferencedBlobs: this.unreferencedBlobs(expired.map((r) => r.blob_sha256 as string)),
      };
    });
  }

  // ---- Pins ---------------------------------------------------------------

  pinRevision(pin: RsiRevisionPinRow): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO rsi_revision_pins
           (pin_id, source_id, session_id, revision, content_sha256, benchmark_id, created_at)
         SELECT ?, source_id, session_id, revision, content_sha256, ?, ? FROM rsi_revisions
          WHERE source_id = ? AND session_id = ? AND revision = ? AND content_sha256 = ?`,
      )
      .run(
        pin.pinId,
        pin.benchmarkId,
        pin.createdAt,
        pin.sourceId,
        pin.sessionId,
        pin.revision,
        pin.contentSha256,
      );
    return Number(result.changes) > 0;
  }

  unpinRevision(pinId: string): boolean {
    const result = this.db.prepare("DELETE FROM rsi_revision_pins WHERE pin_id = ?").run(pinId);
    return Number(result.changes) > 0;
  }

  unpinRevisionForProject(projectId: string, pinId: string): boolean {
    const result = this.db
      .prepare(
        `DELETE FROM rsi_revision_pins
          WHERE pin_id = ?
            AND EXISTS (
              SELECT 1 FROM rsi_sources s
               WHERE s.source_id = rsi_revision_pins.source_id AND s.project_id = ?
            )`,
      )
      .run(pinId, projectId);
    return Number(result.changes) > 0;
  }

  listPinsByRevision(sourceId: string, sessionId: string, revision: number): RsiRevisionPinRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM rsi_revision_pins WHERE source_id = ? AND session_id = ? AND revision = ?
         ORDER BY created_at, pin_id`,
      )
      .all(sourceId, sessionId, revision) as Row[];
    return rows.map(pinOf);
  }

  listPinsByBenchmark(benchmarkId: string): RsiRevisionPinRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM rsi_revision_pins WHERE benchmark_id = ?
         ORDER BY source_id, session_id, revision, pin_id`,
      )
      .all(benchmarkId) as Row[];
    return rows.map(pinOf);
  }

  // ---- Skill write-back ---------------------------------------------------

  getSkillEpoch(sourceId: string, agentId: string): number {
    const r = this.db
      .prepare("SELECT epoch FROM rsi_skill_epochs WHERE source_id = ? AND agent_id = ?")
      .get(sourceId, agentId) as Row | undefined;
    return r ? Number(r.epoch) : 0;
  }

  bumpSkillEpoch(sourceId: string, agentId: string, at: string): number {
    const r = this.db
      .prepare(
        `INSERT INTO rsi_skill_epochs (source_id, agent_id, epoch, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(source_id, agent_id) DO UPDATE SET
           epoch = rsi_skill_epochs.epoch + 1, updated_at = excluded.updated_at
         RETURNING epoch`,
      )
      .get(sourceId, agentId, at) as Row;
    return Number(r.epoch);
  }

  getSkillPushReceipt(
    sourceId: string,
    agentId: string,
    requestId: string,
    epoch: number,
  ): RsiSkillPushReceiptRow | null {
    const r = this.db
      .prepare(
        `SELECT * FROM rsi_skill_push_receipts
          WHERE source_id = ? AND agent_id = ? AND request_id = ? AND epoch = ?`,
      )
      .get(sourceId, agentId, requestId, epoch);
    return r ? receiptOf(r as Row) : null;
  }

  saveSkillPushReceipt(row: RsiSkillPushReceiptRow): void {
    this.db
      .prepare(
        `INSERT INTO rsi_skill_push_receipts
           (source_id, agent_id, request_id, epoch, payload_sha256, response_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, agent_id, request_id, epoch) DO NOTHING`,
      )
      .run(
        row.sourceId,
        row.agentId,
        row.requestId,
        row.epoch,
        row.payloadSha256,
        JSON.stringify(row.response),
        row.createdAt,
      );
  }

  insertSkillBackup(row: RsiSkillBackupRow): void {
    this.db
      .prepare(
        `INSERT INTO rsi_skill_backups
           (backup_id, source_id, project_id, agent_id, manifest_json, created_at, restored_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.backupId,
        row.sourceId,
        row.projectId,
        row.agentId,
        JSON.stringify(row.manifest),
        row.createdAt,
        row.restoredAt,
      );
  }

  getSkillBackup(backupId: string): RsiSkillBackupRow | null {
    const r = this.db.prepare("SELECT * FROM rsi_skill_backups WHERE backup_id = ?").get(backupId);
    return r ? backupOf(r as Row) : null;
  }

  markSkillBackupRestored(backupId: string, at: string): void {
    this.db
      .prepare("UPDATE rsi_skill_backups SET restored_at = ? WHERE backup_id = ?")
      .run(at, backupId);
  }

  recordSkillPush(backup: RsiSkillBackupRow, receipt: RsiSkillPushReceiptRow): void {
    this.atomically(() => {
      this.insertSkillBackup(backup);
      this.saveSkillPushReceipt(receipt);
    });
  }

  recordSkillRollback(backupId: string, sourceId: string, agentId: string, at: string): number {
    return this.atomically(() => {
      this.markSkillBackupRestored(backupId, at);
      return this.bumpSkillEpoch(sourceId, agentId, at);
    });
  }

  // ---- Project ------------------------------------------------------------

  deleteByProject(projectId: string): string[] {
    return this.atomically(() => {
      const ids = (
        this.db
          .prepare("SELECT source_id FROM rsi_sources WHERE project_id = ?")
          .all(projectId) as Row[]
      ).map((r) => r.source_id as string);
      return this.removeSources(ids).unreferencedBlobs;
    });
  }

  // ---- Internals ----------------------------------------------------------

  /**
   * Removes each source with everything keyed by it: pins first (they restrict the revisions'
   * deletion), then the source, whose tokens, Sessions and revisions cascade, then the Skill
   * ledger rows, which carry no foreign key. Callers that must honour pins check them first.
   * Returns the blobs of the removed revisions that no remaining revision names, and the
   * backup ids whose directories the caller may remove from disk.
   */
  private removeSources(sourceIds: string[]): {
    unreferencedBlobs: string[];
    removedBackups: RemovedSkillBackup[];
  } {
    const blobs: string[] = [];
    const removedBackups: RemovedSkillBackup[] = [];
    for (const id of sourceIds) {
      const named = this.db
        .prepare("SELECT DISTINCT blob_sha256 FROM rsi_revisions WHERE source_id = ?")
        .all(id) as Row[];
      blobs.push(...named.map((r) => r.blob_sha256 as string));
      const backups = this.db
        .prepare(
          "SELECT project_id, agent_id, backup_id FROM rsi_skill_backups WHERE source_id = ?",
        )
        .all(id) as Row[];
      removedBackups.push(
        ...backups.map((r) => ({
          projectId: r.project_id as string,
          agentId: r.agent_id as string,
          backupId: r.backup_id as string,
        })),
      );
      for (const table of [
        "rsi_revision_pins",
        "rsi_sources",
        "rsi_skill_epochs",
        "rsi_skill_push_receipts",
        "rsi_skill_backups",
      ]) {
        this.db.prepare(`DELETE FROM ${table} WHERE source_id = ?`).run(id);
      }
    }
    return { unreferencedBlobs: this.unreferencedBlobs(blobs), removedBackups };
  }

  isBlobReferenced(blobSha256: string): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM rsi_revisions WHERE blob_sha256 = ? LIMIT 1")
        .get(blobSha256) !== undefined
    );
  }

  /** The distinct blobs among `blobs` that no stored revision names any more. */
  private unreferencedBlobs(blobs: readonly string[]): string[] {
    return [...new Set(blobs)].filter((blob) => !this.isBlobReferenced(blob));
  }

  private atomically<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}
