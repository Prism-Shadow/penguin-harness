import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  RsiRevisionNotMonotonicError,
  type CommitRevisionInput,
  type DeleteSourceResult,
  type ListAuditLogsOptions,
  type ListExperimentsOptions,
  type ListSessionsOptions,
  type ListSourcesOptions,
  type PurgeExpiredResult,
  type PurgeRevisionResult,
  type RsiAuditLogRow,
  type RsiExperimentRow,
  type RsiExperimentRunRow,
  type RsiRevisionPinRow,
  type RsiRevisionRow,
  type RsiSessionRow,
  type RsiSourceRow,
  type RsiTokenInsert,
  type RsiTokenRow,
  type UpdateSourceConnectionInput,
} from "./types.js";

type Row = Record<string, SQLInputValue | undefined>;

const DEFAULT_PAGE_SIZE = 50;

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
    controlTokenEnc: (r.control_token_enc as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function tokenOf(r: Row): RsiTokenRow {
  return {
    tokenId: r.token_id as string,
    sourceId: (r.source_id as string | null) ?? null,
    projectId: r.project_id as string,
    agentId: (r.agent_id as string | null) ?? null,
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

function auditLogOf(r: Row): RsiAuditLogRow {
  return {
    auditId: r.audit_id as string,
    projectId: r.project_id as string,
    sourceId: (r.source_id as string | null) ?? null,
    actor: r.actor as string,
    tokenId: (r.token_id as string | null) ?? null,
    action: r.action as string,
    proofSha256: (r.proof_sha256 as string | null) ?? null,
    backupId: (r.backup_id as string | null) ?? null,
    result: r.result as string,
    details: fromJson<Record<string, unknown>>(r.details_json),
    createdAt: r.created_at as string,
  };
}

function experimentOf(r: Row): RsiExperimentRow {
  return {
    expId: r.exp_id as string,
    projectId: r.project_id as string,
    sourceId: r.source_id as string,
    agentId: (r.agent_id as string | null) ?? null,
    benchmarkId: r.benchmark_id as string,
    benchmarkContentSha256: r.benchmark_content_sha256 as string,
    skillName: r.skill_name as string,
    evalEnvironment: r.eval_environment as RsiExperimentRow["evalEnvironment"],
    runsPerCase: Number(r.runs_per_case),
    runtime: JSON.parse(r.runtime_json as string),
    gatePolicy: r.gate_policy as RsiExperimentRow["gatePolicy"],
    splitLocked: Number(r.split_locked) === 1,
    currentRound: Number(r.current_round),
    status: r.status as string,
    state: JSON.parse(r.state_json as string),
    etag: r.etag as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function experimentRunOf(r: Row): RsiExperimentRunRow {
  return {
    runId: r.run_id as string,
    expId: r.exp_id as string,
    projectId: r.project_id as string,
    round: Number(r.round),
    stage: r.stage as string,
    status: r.status as string,
    events: JSON.parse(r.events_json as string),
    result: fromJson<Record<string, unknown>>(r.result_json),
    error: fromJson<Record<string, unknown>>(r.error_json),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export class RsiRepo {
  constructor(private readonly db: DatabaseSync) {}

  upsertSource(row: RsiSourceRow): RsiSourceRow {
    this.run(
      `INSERT INTO rsi_sources
         (source_id, project_id, agent_id, harness_type, harness_version, access_level,
          connection_modes_json, capabilities_json, default_visibility_json, endpoint_url,
          control_token_enc, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source_id) DO UPDATE SET
         agent_id = excluded.agent_id,
         harness_type = excluded.harness_type, harness_version = excluded.harness_version,
         access_level = excluded.access_level,
         connection_modes_json = excluded.connection_modes_json,
         capabilities_json = excluded.capabilities_json,
         default_visibility_json = excluded.default_visibility_json,
         endpoint_url = excluded.endpoint_url,
         control_token_enc = excluded.control_token_enc,
         updated_at = excluded.updated_at
       WHERE rsi_sources.project_id = excluded.project_id`,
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
      row.controlTokenEnc ?? null,
      row.createdAt,
      row.updatedAt,
    );
    return this.getSource(row.sourceId)!;
  }

  updateSourceConnection(sourceId: string, patch: UpdateSourceConnectionInput): boolean {
    return (
      this.run(
        `UPDATE rsi_sources
            SET harness_version = ?, access_level = ?, connection_modes_json = ?,
                capabilities_json = ?, default_visibility_json = ?, updated_at = ?
          WHERE source_id = ?`,
        patch.harnessVersion,
        patch.accessLevel,
        JSON.stringify(patch.connectionModes),
        JSON.stringify(patch.capabilities),
        JSON.stringify(patch.defaultVisibility),
        patch.updatedAt,
        sourceId,
      ) > 0
    );
  }

  getSource(sourceId: string): RsiSourceRow | null {
    const r = this.get("SELECT * FROM rsi_sources WHERE source_id = ?", sourceId);
    return r ? sourceOf(r) : null;
  }

  listSources(filter?: string | ListSourcesOptions): RsiSourceRow[] {
    const opts: ListSourcesOptions =
      typeof filter === "string" ? { projectId: filter } : (filter ?? {});
    const clauses: string[] = [];
    const args: SQLInputValue[] = [];
    if (opts.projectId !== undefined) {
      clauses.push("project_id = ?");
      args.push(opts.projectId);
    }
    if (opts.agentId !== undefined) {
      clauses.push("agent_id = ?");
      args.push(opts.agentId);
    }
    const where = clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`;
    return this.all(
      `SELECT * FROM rsi_sources ${where} ORDER BY created_at, source_id`,
      ...args,
    ).map(sourceOf);
  }

  deleteSource(sourceId: string): DeleteSourceResult {
    return this.atomically((): DeleteSourceResult => {
      const pinned = this.get(
        "SELECT 1 AS ok FROM rsi_revision_pins WHERE source_id = ? LIMIT 1",
        sourceId,
      );
      if (pinned) return { ok: false, reason: "pinned" };
      return { ok: true, unreferencedBlobs: this.removeSources([sourceId]) };
    });
  }

  insertToken(row: RsiTokenInsert): void {
    this.run(
      `INSERT INTO rsi_tokens
         (token_id, source_id, project_id, agent_id, role, scopes_json, token_hash, prefix, name,
          created_by, created_at, expires_at, revoked_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.tokenId,
      row.sourceId,
      row.projectId,
      row.agentId ?? null,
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

  getToken(tokenId: string): RsiTokenRow | null {
    const r = this.get("SELECT * FROM rsi_tokens WHERE token_id = ?", tokenId);
    return r ? tokenOf(r) : null;
  }

  findTokenByHash(tokenHash: string): RsiTokenRow | null {
    const r = this.get("SELECT * FROM rsi_tokens WHERE token_hash = ?", tokenHash);
    return r ? tokenOf(r) : null;
  }

  listTokensBySource(sourceId: string): RsiTokenRow[] {
    return this.all(
      "SELECT * FROM rsi_tokens WHERE source_id = ? ORDER BY created_at, token_id",
      sourceId,
    ).map(tokenOf);
  }

  listConsoleTokens(projectId?: string): RsiTokenRow[] {
    const rows =
      projectId === undefined
        ? this.all("SELECT * FROM rsi_tokens WHERE role = 'console' ORDER BY created_at, token_id")
        : this.all(
            "SELECT * FROM rsi_tokens WHERE role = 'console' AND project_id = ? ORDER BY created_at, token_id",
            projectId,
          );
    return rows.map(tokenOf);
  }

  revokeToken(tokenId: string, at: string): boolean {
    return (
      this.run(
        "UPDATE rsi_tokens SET revoked_at = ? WHERE token_id = ? AND revoked_at IS NULL",
        at,
        tokenId,
      ) > 0
    );
  }

  touchToken(tokenId: string, at: string): void {
    this.run("UPDATE rsi_tokens SET last_used_at = ? WHERE token_id = ?", at, tokenId);
  }

  getSession(sourceId: string, sessionId: string): RsiSessionRow | null {
    const r = this.get(
      "SELECT * FROM rsi_sessions WHERE source_id = ? AND session_id = ?",
      sourceId,
      sessionId,
    );
    return r ? sessionOf(r) : null;
  }

  listSessions(opts: ListSessionsOptions = {}): { items: RsiSessionRow[]; total: number } {
    const { from, where, args } = sessionFilter(opts);
    const rows = this.all(
      `SELECT s.* ${from} ${where}
       ORDER BY s.updated_at DESC, s.source_id, s.session_id LIMIT ? OFFSET ?`,
      ...args,
      opts.limit ?? DEFAULT_PAGE_SIZE,
      opts.offset ?? 0,
    );
    const total = this.get(`SELECT COUNT(*) AS n ${from} ${where}`, ...args);
    return { items: rows.map(sessionOf), total: Number(total?.n ?? 0) };
  }

  getRevision(sourceId: string, sessionId: string, revision: number): RsiRevisionRow | null {
    const r = this.get(
      "SELECT * FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
      sourceId,
      sessionId,
      revision,
    );
    return r ? revisionOf(r) : null;
  }

  listRevisions(sourceId: string, sessionId: string): RsiRevisionRow[] {
    return this.all(
      "SELECT * FROM rsi_revisions WHERE source_id = ? AND session_id = ? ORDER BY revision",
      sourceId,
      sessionId,
    ).map(revisionOf);
  }

  isBlobReferenced(blobSha256: string): boolean {
    return (
      this.get("SELECT 1 AS ok FROM rsi_revisions WHERE blob_sha256 = ? LIMIT 1", blobSha256) !==
      undefined
    );
  }

  commitRevision(input: CommitRevisionInput): RsiSessionRow {
    const { header, projectId, recordCount, at } = input;
    return this.atomically(() => {
      const stored = this.get(
        "SELECT stored_revision FROM rsi_sessions WHERE source_id = ? AND session_id = ?",
        header.source_id,
        header.session_id,
      );
      const storedRevision = stored ? Number(stored.stored_revision) : 0;
      if (header.revision <= storedRevision) {
        throw new RsiRevisionNotMonotonicError(
          header.source_id,
          header.session_id,
          header.revision,
          storedRevision,
        );
      }
      this.run(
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
      this.run(
        `INSERT INTO rsi_revisions
           (source_id, session_id, revision, content_sha256, metadata_sha256, header_json,
            blob_sha256, record_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      this.run(
        "DELETE FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
        sourceId,
        sessionId,
        revision,
      );
      return {
        ok: true,
        blobSha256: target.blobSha256,
        blobStillReferenced: this.unreferencedBlobs([target.blobSha256]).length === 0,
      };
    });
  }

  purgeExpiredRevisions(olderThanIso: string, limit?: number): PurgeExpiredResult {
    return this.atomically(() => {
      const limitClause = limit === undefined ? "" : " LIMIT ?";
      const args: SQLInputValue[] =
        limit === undefined ? [olderThanIso] : [olderThanIso, Math.max(1, Math.floor(limit))];
      const expired = this.all(
        `SELECT r.source_id, r.session_id, r.revision, r.blob_sha256
           FROM rsi_revisions r
           JOIN rsi_sessions s ON s.source_id = r.source_id AND s.session_id = r.session_id
          WHERE r.created_at < ? AND r.revision <> s.stored_revision
            AND NOT EXISTS (
              SELECT 1 FROM rsi_revision_pins p
               WHERE p.source_id = r.source_id AND p.session_id = r.session_id
                 AND p.revision = r.revision)
          ORDER BY r.created_at ASC, r.source_id, r.session_id, r.revision${limitClause}`,
        ...args,
      );
      for (const r of expired) {
        this.run(
          "DELETE FROM rsi_revisions WHERE source_id = ? AND session_id = ? AND revision = ?",
          r.source_id as string,
          r.session_id as string,
          Number(r.revision),
        );
      }
      return {
        purgedCount: expired.length,
        unreferencedBlobs: this.unreferencedBlobs(expired.map((r) => r.blob_sha256 as string)),
      };
    });
  }

  pinRevision(pin: RsiRevisionPinRow): boolean {
    return (
      this.run(
        `INSERT INTO rsi_revision_pins
           (pin_id, source_id, session_id, revision, content_sha256, benchmark_id, created_at)
         SELECT ?, source_id, session_id, revision, content_sha256, ?, ? FROM rsi_revisions
          WHERE source_id = ? AND session_id = ? AND revision = ? AND content_sha256 = ?`,
        pin.pinId,
        pin.benchmarkId,
        pin.createdAt,
        pin.sourceId,
        pin.sessionId,
        pin.revision,
        pin.contentSha256,
      ) > 0
    );
  }

  unpinRevision(pinId: string): boolean {
    return this.run("DELETE FROM rsi_revision_pins WHERE pin_id = ?", pinId) > 0;
  }

  listPinsByRevision(sourceId: string, sessionId: string, revision: number): RsiRevisionPinRow[] {
    return this.all(
      `SELECT * FROM rsi_revision_pins WHERE source_id = ? AND session_id = ? AND revision = ?
       ORDER BY created_at, pin_id`,
      sourceId,
      sessionId,
      revision,
    ).map(pinOf);
  }

  listPinsByBenchmark(benchmarkId: string): RsiRevisionPinRow[] {
    return this.all(
      `SELECT * FROM rsi_revision_pins WHERE benchmark_id = ?
       ORDER BY source_id, session_id, revision, pin_id`,
      benchmarkId,
    ).map(pinOf);
  }

  insertAuditLog(row: RsiAuditLogRow): void {
    this.run(
      `INSERT INTO rsi_audit_log
         (audit_id, project_id, source_id, actor, token_id, action, proof_sha256,
          backup_id, result, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.auditId,
      row.projectId,
      row.sourceId,
      row.actor,
      row.tokenId,
      row.action,
      row.proofSha256,
      row.backupId,
      row.result,
      toJson(row.details),
      row.createdAt,
    );
  }

  listAuditLogs(opts: ListAuditLogsOptions = {}): { items: RsiAuditLogRow[]; total: number } {
    const clauses: string[] = [];
    const args: SQLInputValue[] = [];
    if (opts.projectId !== undefined) {
      clauses.push("project_id = ?");
      args.push(opts.projectId);
    }
    if (opts.sourceId !== undefined) {
      clauses.push("source_id = ?");
      args.push(opts.sourceId);
    }
    const where = clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`;
    const rows = this.all(
      `SELECT * FROM rsi_audit_log ${where}
       ORDER BY created_at DESC, audit_id DESC LIMIT ? OFFSET ?`,
      ...args,
      opts.limit ?? DEFAULT_PAGE_SIZE,
      opts.offset ?? 0,
    );
    const total = this.get(`SELECT COUNT(*) AS n FROM rsi_audit_log ${where}`, ...args);
    return { items: rows.map(auditLogOf), total: Number(total?.n ?? 0) };
  }

  upsertExperiment(row: RsiExperimentRow): RsiExperimentRow {
    this.run(
      `INSERT INTO rsi_experiments
         (exp_id, project_id, source_id, agent_id, benchmark_id, benchmark_content_sha256,
          skill_name, eval_environment, runs_per_case, runtime_json, gate_policy,
          split_locked, current_round, status, state_json, etag, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(exp_id) DO UPDATE SET
         agent_id = excluded.agent_id,
         benchmark_id = excluded.benchmark_id,
         benchmark_content_sha256 = excluded.benchmark_content_sha256,
         skill_name = excluded.skill_name,
         eval_environment = excluded.eval_environment,
         runs_per_case = excluded.runs_per_case,
         runtime_json = excluded.runtime_json,
         gate_policy = excluded.gate_policy,
         split_locked = excluded.split_locked,
         current_round = excluded.current_round,
         status = excluded.status,
         state_json = excluded.state_json,
         etag = excluded.etag,
         updated_at = excluded.updated_at`,
      row.expId,
      row.projectId,
      row.sourceId,
      row.agentId,
      row.benchmarkId,
      row.benchmarkContentSha256,
      row.skillName,
      row.evalEnvironment,
      row.runsPerCase,
      JSON.stringify(row.runtime),
      row.gatePolicy,
      row.splitLocked ? 1 : 0,
      row.currentRound,
      row.status,
      JSON.stringify(row.state),
      row.etag,
      row.createdAt,
      row.updatedAt,
    );
    return this.getExperiment(row.expId)!;
  }

  getExperiment(expId: string): RsiExperimentRow | null {
    const r = this.get("SELECT * FROM rsi_experiments WHERE exp_id = ?", expId);
    return r ? experimentOf(r) : null;
  }

  hasExperimentsForBenchmark(projectId: string, benchmarkId: string): boolean {
    return (
      this.get(
        "SELECT 1 AS hit FROM rsi_experiments WHERE project_id = ? AND benchmark_id = ? LIMIT 1",
        projectId,
        benchmarkId,
      ) !== undefined
    );
  }

  listExperiments(opts: ListExperimentsOptions = {}): RsiExperimentRow[] {
    const clauses: string[] = [];
    const args: SQLInputValue[] = [];
    if (opts.projectId !== undefined) {
      clauses.push("project_id = ?");
      args.push(opts.projectId);
    }
    if (opts.sourceId !== undefined) {
      clauses.push("source_id = ?");
      args.push(opts.sourceId);
    }
    if (opts.agentId !== undefined) {
      clauses.push("agent_id = ?");
      args.push(opts.agentId);
    }
    const where = clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`;
    return this.all(
      `SELECT * FROM rsi_experiments ${where} ORDER BY updated_at DESC, exp_id DESC`,
      ...args,
    ).map(experimentOf);
  }

  upsertExperimentRun(row: RsiExperimentRunRow): RsiExperimentRunRow {
    this.run(
      `INSERT INTO rsi_experiment_runs
         (run_id, exp_id, project_id, round, stage, status, events_json, result_json,
          error_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id) DO UPDATE SET
         status = excluded.status,
         events_json = excluded.events_json,
         result_json = excluded.result_json,
         error_json = excluded.error_json,
         updated_at = excluded.updated_at`,
      row.runId,
      row.expId,
      row.projectId,
      row.round,
      row.stage,
      row.status,
      JSON.stringify(row.events),
      toJson(row.result),
      toJson(row.error),
      row.createdAt,
      row.updatedAt,
    );
    return this.getExperimentRun(row.runId)!;
  }

  getExperimentRun(runId: string): RsiExperimentRunRow | null {
    const r = this.get("SELECT * FROM rsi_experiment_runs WHERE run_id = ?", runId);
    return r ? experimentRunOf(r) : null;
  }

  listExperimentRuns(expId: string): RsiExperimentRunRow[] {
    return this.all(
      "SELECT * FROM rsi_experiment_runs WHERE exp_id = ? ORDER BY created_at DESC, run_id DESC",
      expId,
    ).map(experimentRunOf);
  }

  /** Marks every run still queued/running as failed; used to recover after a server restart. */
  failInterruptedExperimentRuns(at: string, code: string, message: string): number {
    return this.run(
      `UPDATE rsi_experiment_runs
          SET status = 'failed', error_json = ?, updated_at = ?
        WHERE status IN ('queued', 'running')`,
      JSON.stringify({ code, message }),
      at,
    );
  }

  /** Drops every source and project-scoped console token of the project, naming unused blobs. */
  deleteByProject(projectId: string): string[] {
    return this.atomically(() => {
      const ids = this.all("SELECT source_id FROM rsi_sources WHERE project_id = ?", projectId).map(
        (r) => r.source_id as string,
      );
      this.run("DELETE FROM rsi_experiments WHERE project_id = ?", projectId);
      this.run("DELETE FROM rsi_tokens WHERE project_id = ?", projectId);
      return this.removeSources(ids);
    });
  }

  private removeSources(sourceIds: string[]): string[] {
    const blobs: string[] = [];
    for (const id of sourceIds) {
      const named = this.all(
        "SELECT DISTINCT blob_sha256 FROM rsi_revisions WHERE source_id = ?",
        id,
      );
      blobs.push(...named.map((r) => r.blob_sha256 as string));
      this.run("DELETE FROM rsi_revision_pins WHERE source_id = ?", id);
      this.run("DELETE FROM rsi_sources WHERE source_id = ?", id);
    }
    return this.unreferencedBlobs(blobs);
  }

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
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // RAISE(ABORT) may already have ended the transaction.
      }
      throw err;
    }
  }

  private get(sql: string, ...args: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...args) as Row | undefined;
  }

  private all(sql: string, ...args: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...args) as unknown as Row[];
  }

  private run(sql: string, ...args: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...args).changes);
  }
}

function sessionFilter(opts: ListSessionsOptions): {
  from: string;
  where: string;
  args: SQLInputValue[];
} {
  const from =
    opts.agentId !== undefined
      ? "FROM rsi_sessions s JOIN rsi_sources src ON src.source_id = s.source_id"
      : "FROM rsi_sessions s";
  const clauses: string[] = [];
  const args: SQLInputValue[] = [];
  if (opts.projectId !== undefined) {
    clauses.push("s.project_id = ?");
    args.push(opts.projectId);
  }
  if (opts.sourceId !== undefined) {
    clauses.push("s.source_id = ?");
    args.push(opts.sourceId);
  }
  if (opts.agentId !== undefined) {
    clauses.push("src.agent_id = ?");
    args.push(opts.agentId);
  }
  return { from, where: clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`, args };
}
