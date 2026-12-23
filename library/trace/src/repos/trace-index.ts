/**
 * trace_files / trace_sessions repo: the Trace-tree derived cache (see schema.ts and
 * services/trace-index.ts for the cache rules). Pure row access — reconciliation
 * policy (mtime gates, head-reads) lives in the service.
 */
import { normalizeSessionSource } from "@prismshadow/penguin-core";
import type { SessionSource } from "@prismshadow/amsp";

/** A recorded source: what the trace head stores - the amsp source, else null (a row
 * from before sources were required). Local to the library: the server's
 * session-sources module derives its own from the amsp type when it reads the head;
 * the reading stays server-side, only the stored shape lives here. */
type RecordedSource = SessionSource | null;
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { TraceIndexStore } from "../trace.js";

/** One indexed Trace shard. */
export interface TraceFileRow {
  projectId: string;
  agentId: string;
  sessionId: string;
  fileIndex: number;
  date: string;
  sizeBytes: number;
}

/** One Session's registration-time facts (earliest shard's head). */
export interface TraceSessionRow {
  sessionId: string;
  projectId: string;
  agentId: string;
  /**
   * The head's session_meta source, narrowed; `null` when the head records none (written before
   * the source was required; read it with the row's client, `readRecordedSource`). Meaningful
   * only once `metaRead`.
   */
  source: RecordedSource;
  workspace: string;
  title: string | null;
  provider: string | null;
  modelId: string | null;
  firstTs: string | null;
  metaRead: boolean;
}

/** What a TraceFileRow takes: a listing leaves the cached scans and marks, kilobytes each, unread. */
const FILE_COLUMNS = "project_id, agent_id, session_id, file_index, date, size_bytes";

function mapFile(r: Record<string, unknown>): TraceFileRow {
  return {
    projectId: r.project_id as string,
    agentId: r.agent_id as string,
    sessionId: r.session_id as string,
    fileIndex: r.file_index as number,
    date: r.date as string,
    sizeBytes: r.size_bytes as number,
  };
}

function mapSession(r: Record<string, unknown>): TraceSessionRow {
  return {
    sessionId: r.session_id as string,
    projectId: r.project_id as string,
    agentId: r.agent_id as string,
    // Narrowed on read as well as write: a row registered before the source was required holds
    // `benchmark` (read as `cli`) or NULL, which is what a head without a source registers as,
    // and junk in a hand-edited DB must not leak out as a source. The cache is derived, so old
    // rows are read, never migrated.
    source: r.source === null || r.source === undefined ? null : normalizeSessionSource(r.source),
    workspace: (r.workspace as string | null) ?? "",
    title: (r.title as string | null) ?? null,
    provider: (r.provider as string | null) ?? null,
    modelId: (r.model_id as string | null) ?? null,
    firstTs: (r.first_ts as string | null) ?? null,
    metaRead: (r.meta_read as number) === 1,
  };
}

@Component()
export class TraceIndexRepo implements TraceIndexStore {
  @Use() private readonly db!: Db;

  upsertFile(row: TraceFileRow): void {
    // page_stats is a derivation of the shard's CONTENT: any observed size change voids
    // it (an unchanged size keeps the cached scan — reconcile passes re-upsert rows).
    this.db
      .prepare(
        `INSERT INTO trace_files (project_id, agent_id, session_id, file_index, date, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, agent_id, session_id, file_index)
         DO UPDATE SET date = excluded.date,
           page_stats = CASE WHEN excluded.size_bytes = trace_files.size_bytes
             THEN trace_files.page_stats ELSE NULL END,
           size_bytes = excluded.size_bytes`,
      )
      .run(row.projectId, row.agentId, row.sessionId, row.fileIndex, row.date, row.sizeBytes);
  }

  /** Refreshes one shard's last-observed size (listings write back their page stats); a changed size voids the cached window scan. */
  updateFileSize(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
  ): void {
    this.db
      .prepare(
        `UPDATE trace_files SET
           page_stats = CASE WHEN size_bytes = ? THEN page_stats ELSE NULL END,
           size_bytes = ?
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .run(sizeBytes, sizeBytes, projectId, agentId, sessionId, fileIndex);
  }

  /** Cached message-window prefix record of one shard (see services/message-window.ts); null = none. */
  getPageStats(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null {
    const r = this.db
      .prepare(
        `SELECT page_stats FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .get(projectId, agentId, sessionId, fileIndex);
    return r ? ((r.page_stats as string | null) ?? null) : null;
  }

  /** Stores a shard's message-window prefix record, guarded on the size it was computed for (a concurrent append voids the write). */
  setPageStats(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
    pageStats: string,
  ): void {
    this.db
      .prepare(
        `UPDATE trace_files SET page_stats = ?
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ? AND size_bytes = ?`,
      )
      .run(pageStats, projectId, agentId, sessionId, fileIndex, sizeBytes);
  }

  /** One shard's marks (trace-marks.ts); null = none. A changed size leaves them: they are checked when used. */
  getMarks(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null {
    const r = this.db
      .prepare(
        `SELECT marks FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .get(projectId, agentId, sessionId, fileIndex);
    return r ? ((r.marks as string | null) ?? null) : null;
  }

  setMarks(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    marks: string | null,
  ): void {
    this.db
      .prepare(
        `UPDATE trace_files SET marks = ?
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .run(marks, projectId, agentId, sessionId, fileIndex);
  }

  deleteFile(projectId: string, agentId: string, sessionId: string, fileIndex: number): void {
    this.db
      .prepare(
        `DELETE FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .run(projectId, agentId, sessionId, fileIndex);
  }

  /** All indexed shards of one Agent (date desc, session desc, index asc — the listing's canonical order). */
  listFilesByAgent(projectId: string, agentId: string): TraceFileRow[] {
    const rows = this.db
      .prepare(
        `SELECT ${FILE_COLUMNS} FROM trace_files WHERE project_id = ? AND agent_id = ?
         ORDER BY session_id DESC, file_index ASC`,
      )
      .all(projectId, agentId);
    return rows.map(mapFile);
  }

  /** One Session's shards, index ascending. */
  listFilesBySession(projectId: string, agentId: string, sessionId: string): TraceFileRow[] {
    const rows = this.db
      .prepare(
        `SELECT ${FILE_COLUMNS} FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ?
         ORDER BY file_index ASC`,
      )
      .all(projectId, agentId, sessionId);
    return rows.map(mapFile);
  }

  /** Owning Agent of a Session's Trace within a Project (the subagent-pointer resolver); null when unindexed. */
  findAgentBySession(projectId: string, sessionId: string): string | null {
    const r = this.db
      .prepare(`SELECT agent_id FROM trace_files WHERE project_id = ? AND session_id = ? LIMIT 1`)
      .get(projectId, sessionId);
    return r ? (r.agent_id as string) : null;
  }

  upsertSession(row: TraceSessionRow): void {
    this.db
      .prepare(
        `INSERT INTO trace_sessions (session_id, project_id, agent_id, source, workspace, title, provider, model_id, first_ts, meta_read)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           project_id = excluded.project_id, agent_id = excluded.agent_id,
           source = excluded.source, workspace = excluded.workspace, title = excluded.title,
           provider = excluded.provider, model_id = excluded.model_id,
           first_ts = excluded.first_ts, meta_read = excluded.meta_read`,
      )
      .run(
        row.sessionId,
        row.projectId,
        row.agentId,
        row.source,
        row.workspace,
        row.title,
        row.provider,
        row.modelId,
        row.firstTs,
        row.metaRead ? 1 : 0,
      );
  }

  getSession(sessionId: string): TraceSessionRow | null {
    const r = this.db.prepare("SELECT * FROM trace_sessions WHERE session_id = ?").get(sessionId);
    return r ? mapSession(r) : null;
  }

  listSessionsByAgent(projectId: string, agentId: string): TraceSessionRow[] {
    const rows = this.db
      .prepare("SELECT * FROM trace_sessions WHERE project_id = ? AND agent_id = ?")
      .all(projectId, agentId);
    return rows.map(mapSession);
  }

  /** Removes one Session's rows from both tables (Session delete keeps the cache coherent). */
  deleteBySession(sessionId: string): void {
    this.db.prepare("DELETE FROM trace_files WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM trace_sessions WHERE session_id = ?").run(sessionId);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    this.db
      .prepare("DELETE FROM trace_files WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
    this.db
      .prepare("DELETE FROM trace_sessions WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
  }

  deleteByProject(projectId: string): void {
    this.db.prepare("DELETE FROM trace_files WHERE project_id = ?").run(projectId);
    this.db.prepare("DELETE FROM trace_sessions WHERE project_id = ?").run(projectId);
  }
}
