/** Scope-native derived Trace cache repo backed by scope_trace_files & scope_trace_sessions. */
import { normalizeSessionSource } from "@prismshadow/penguin-core";
import type { SessionSource } from "@prismshadow/amsp";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { TraceIndexStore } from "../trace.js";

type RecordedSource = SessionSource | null;

export interface TraceFileRow {
  scopeId: number;
  agentId: string;
  sessionId: string;
  fileIndex: number;
  date: string;
  sizeBytes: number;
}

export interface TraceSessionRow {
  sessionId: string;
  scopeId: number;
  agentId: string;
  source: RecordedSource;
  workspace: string;
  title: string | null;
  provider: string | null;
  modelId: string | null;
  firstTs: string | null;
  metaRead: boolean;
}

function mapFile(r: Record<string, unknown>): TraceFileRow {
  return {
    scopeId: Number(r.scope_id),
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
    scopeId: Number(r.scope_id),
    agentId: r.agent_id as string,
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
    this.db
      .prepare(
        `INSERT INTO scope_trace_files (scope_id, agent_id, session_id, file_index, date, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(scope_id, agent_id, session_id, file_index)
         DO UPDATE SET date = excluded.date,
           page_stats = CASE WHEN excluded.size_bytes = scope_trace_files.size_bytes
             THEN scope_trace_files.page_stats ELSE NULL END,
           size_bytes = excluded.size_bytes`,
      )
      .run(row.scopeId, row.agentId, row.sessionId, row.fileIndex, row.date, row.sizeBytes);
  }

  updateFileSize(
    scopeId: number,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_trace_files SET
           page_stats = CASE WHEN size_bytes = ? THEN page_stats ELSE NULL END,
           size_bytes = ?
         WHERE scope_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .run(sizeBytes, sizeBytes, scopeId, agentId, sessionId, fileIndex);
  }

  getPageStats(
    scopeId: number,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null {
    const r = this.db
      .prepare(
        `SELECT page_stats FROM scope_trace_files
         WHERE scope_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .get(scopeId, agentId, sessionId, fileIndex);
    return r ? ((r.page_stats as string | null) ?? null) : null;
  }

  setPageStats(
    scopeId: number,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
    pageStats: string,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_trace_files SET page_stats = ?
         WHERE scope_id = ? AND agent_id = ? AND session_id = ? AND file_index = ? AND size_bytes = ?`,
      )
      .run(pageStats, scopeId, agentId, sessionId, fileIndex, sizeBytes);
  }

  deleteFile(scopeId: number, agentId: string, sessionId: string, fileIndex: number): void {
    this.db
      .prepare(
        `DELETE FROM scope_trace_files
         WHERE scope_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .run(scopeId, agentId, sessionId, fileIndex);
  }

  listFilesByAgent(scopeId: number, agentId: string): TraceFileRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM scope_trace_files WHERE scope_id = ? AND agent_id = ?
         ORDER BY session_id DESC, file_index ASC`,
      )
      .all(scopeId, agentId);
    return rows.map(mapFile);
  }

  listFilesBySession(scopeId: number, agentId: string, sessionId: string): TraceFileRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM scope_trace_files
         WHERE scope_id = ? AND agent_id = ? AND session_id = ?
         ORDER BY file_index ASC`,
      )
      .all(scopeId, agentId, sessionId);
    return rows.map(mapFile);
  }

  findAgentBySession(scopeId: number, sessionId: string): string | null {
    const r = this.db
      .prepare(
        "SELECT agent_id FROM scope_trace_files WHERE scope_id = ? AND session_id = ? LIMIT 1",
      )
      .get(scopeId, sessionId);
    return r ? (r.agent_id as string) : null;
  }

  upsertSession(row: TraceSessionRow): void {
    this.db
      .prepare(
        `INSERT INTO scope_trace_sessions (session_id, scope_id, agent_id, source, workspace, title, provider, model_id, first_ts, meta_read)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           scope_id = excluded.scope_id, agent_id = excluded.agent_id,
           source = excluded.source, workspace = excluded.workspace, title = excluded.title,
           provider = excluded.provider, model_id = excluded.model_id,
           first_ts = excluded.first_ts, meta_read = excluded.meta_read`,
      )
      .run(
        row.sessionId,
        row.scopeId,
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
    const r = this.db
      .prepare("SELECT * FROM scope_trace_sessions WHERE session_id = ?")
      .get(sessionId);
    return r ? mapSession(r) : null;
  }

  listSessionsByAgent(scopeId: number, agentId: string): TraceSessionRow[] {
    const rows = this.db
      .prepare("SELECT * FROM scope_trace_sessions WHERE scope_id = ? AND agent_id = ?")
      .all(scopeId, agentId);
    return rows.map(mapSession);
  }

  deleteBySession(sessionId: string): void {
    this.db.prepare("DELETE FROM scope_trace_files WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM scope_trace_sessions WHERE session_id = ?").run(sessionId);
  }

  deleteByAgent(scopeId: number, agentId: string): void {
    this.db
      .prepare("DELETE FROM scope_trace_files WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
    this.db
      .prepare("DELETE FROM scope_trace_sessions WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const ph = scopeIds.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM scope_trace_files WHERE scope_id IN (${ph})`).run(...scopeIds);
    this.db.prepare(`DELETE FROM scope_trace_sessions WHERE scope_id IN (${ph})`).run(...scopeIds);
  }
}
