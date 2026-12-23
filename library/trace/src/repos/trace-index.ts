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

type FileKey = Pick<TraceFileRow, "projectId" | "agentId" | "sessionId" | "fileIndex">;
const keyOf = (f: FileKey): string =>
  `${f.projectId}\0${f.agentId}\0${f.sessionId}\0${f.fileIndex}`;

/**
 * A reader writes what it found before it answers. On a full disk that write is refused, and
 * the conversation is there all the same: the row is kept in memory, every answer counts it in,
 * and a later read writes it. After a restart the files are read again.
 */
@Component()
export class TraceIndexRepo implements TraceIndexStore {
  @Use() private readonly db!: Db;
  private readonly refusedFiles = new Map<string, TraceFileRow>();
  private readonly refusedRemovals = new Map<string, FileKey>();
  private readonly refusedSessions = new Map<string, TraceSessionRow>();

  private refusing = false;

  /** Runs one write; whether the disk took it. Says once that it does not. */
  private taken(write: () => void): boolean {
    try {
      write();
      this.refusing = false;
      return true;
    } catch (err) {
      if (!this.refusing) {
        console.warn(
          `[trace] the index is kept in memory: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      this.refusing = true;
      return false;
    }
  }

  /** Writes what was refused, up to the first row that is refused again. */
  private retry(): void {
    for (const [key, row] of this.refusedFiles) {
      this.upsertFile(row);
      if (this.refusedFiles.has(key)) return;
    }
    for (const [key, f] of this.refusedRemovals) {
      this.deleteFile(f.projectId, f.agentId, f.sessionId, f.fileIndex);
      if (this.refusedRemovals.has(key)) return;
    }
    for (const [key, row] of this.refusedSessions) {
      this.upsertSession(row);
      if (this.refusedSessions.has(key)) return;
    }
  }

  /** The rows read, without those a refused write replaces or removes, and with the refused ones that belong. */
  private withRefused(
    rows: TraceFileRow[],
    belongs: (row: TraceFileRow) => boolean,
  ): TraceFileRow[] {
    if (this.refusedFiles.size + this.refusedRemovals.size === 0) return rows;
    return [
      ...rows.filter(
        (r) => ![this.refusedFiles, this.refusedRemovals].some((m) => m.has(keyOf(r))),
      ),
      ...[...this.refusedFiles.values()].filter(belongs),
    ].sort((a, b) =>
      a.sessionId === b.sessionId ? a.fileIndex - b.fileIndex : a.sessionId < b.sessionId ? 1 : -1,
    );
  }

  private forget(belongs: (row: FileKey | TraceSessionRow) => boolean): void {
    for (const refused of [this.refusedFiles, this.refusedRemovals, this.refusedSessions]) {
      for (const [key, row] of refused) if (belongs(row)) refused.delete(key);
    }
  }

  upsertFile(row: TraceFileRow): void {
    // page_stats is a derivation of the shard's CONTENT: any observed size change voids
    // it (an unchanged size keeps the cached scan — reconcile passes re-upsert rows).
    const taken = this.taken(() =>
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
        .run(row.projectId, row.agentId, row.sessionId, row.fileIndex, row.date, row.sizeBytes),
    );
    this.refusedRemovals.delete(keyOf(row));
    const stored = taken ? row : this.storedFile(row);
    if (stored?.date === row.date && stored.sizeBytes === row.sizeBytes) {
      this.refusedFiles.delete(keyOf(row));
    } else {
      this.refusedFiles.set(keyOf(row), row);
    }
  }

  private storedFile(file: FileKey): TraceFileRow | null {
    const r = this.db
      .prepare(
        `SELECT * FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
      )
      .get(file.projectId, file.agentId, file.sessionId, file.fileIndex);
    return r ? mapFile(r) : null;
  }

  /** Refreshes one shard's last-observed size (listings write back their page stats); a changed size voids the cached window scan. */
  updateFileSize(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
  ): void {
    const file = { projectId, agentId, sessionId, fileIndex };
    const row = this.refusedFiles.get(keyOf(file)) ?? this.storedFile(file);
    if (row !== null) this.upsertFile({ ...row, sizeBytes });
  }

  /** Cached message-window prefix record of one shard (see services/message-window.ts); null = none. */
  getPageStats(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null {
    // The scan on disk is of the size the refused row replaces.
    if (this.refusedFiles.has(keyOf({ projectId, agentId, sessionId, fileIndex }))) return null;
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
    // The row on disk is of another size. Refused itself, the next read scans the shard again.
    if (this.refusedFiles.has(keyOf({ projectId, agentId, sessionId, fileIndex }))) return;
    this.taken(() =>
      this.db
        .prepare(
          `UPDATE trace_files SET page_stats = ?
           WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ? AND size_bytes = ?`,
        )
        .run(pageStats, projectId, agentId, sessionId, fileIndex, sizeBytes),
    );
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
    const file = { projectId, agentId, sessionId, fileIndex };
    this.refusedFiles.delete(keyOf(file));
    const taken = this.taken(() =>
      this.db
        .prepare(
          `DELETE FROM trace_files
           WHERE project_id = ? AND agent_id = ? AND session_id = ? AND file_index = ?`,
        )
        .run(projectId, agentId, sessionId, fileIndex),
    );
    if (taken) this.refusedRemovals.delete(keyOf(file));
    else this.refusedRemovals.set(keyOf(file), file);
  }

  /** All indexed shards of one Agent (date desc, session desc, index asc — the listing's canonical order). */
  listFilesByAgent(projectId: string, agentId: string): TraceFileRow[] {
    this.retry();
    const rows = this.db
      .prepare(
        `SELECT ${FILE_COLUMNS} FROM trace_files WHERE project_id = ? AND agent_id = ?
         ORDER BY session_id DESC, file_index ASC`,
      )
      .all(projectId, agentId);
    return this.withRefused(
      rows.map(mapFile),
      (f) => f.projectId === projectId && f.agentId === agentId,
    );
  }

  /** One Session's shards, index ascending. */
  listFilesBySession(projectId: string, agentId: string, sessionId: string): TraceFileRow[] {
    this.retry();
    const rows = this.db
      .prepare(
        `SELECT ${FILE_COLUMNS} FROM trace_files
         WHERE project_id = ? AND agent_id = ? AND session_id = ?
         ORDER BY file_index ASC`,
      )
      .all(projectId, agentId, sessionId);
    return this.withRefused(
      rows.map(mapFile),
      (f) => f.projectId === projectId && f.agentId === agentId && f.sessionId === sessionId,
    );
  }

  /** Owning Agent of a Session's Trace within a Project (the subagent-pointer resolver); null when unindexed. */
  findAgentBySession(projectId: string, sessionId: string): string | null {
    const r = this.db
      .prepare(`SELECT agent_id FROM trace_files WHERE project_id = ? AND session_id = ? LIMIT 1`)
      .get(projectId, sessionId);
    if (r) return r.agent_id as string;
    for (const f of this.refusedFiles.values()) {
      if (f.projectId === projectId && f.sessionId === sessionId) return f.agentId;
    }
    return null;
  }

  upsertSession(row: TraceSessionRow): void {
    const taken = this.taken(() =>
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
        ),
    );
    if (taken) this.refusedSessions.delete(row.sessionId);
    else this.refusedSessions.set(row.sessionId, row);
  }

  getSession(sessionId: string): TraceSessionRow | null {
    const refused = this.refusedSessions.get(sessionId);
    if (refused !== undefined) return refused;
    const r = this.db.prepare("SELECT * FROM trace_sessions WHERE session_id = ?").get(sessionId);
    return r ? mapSession(r) : null;
  }

  listSessionsByAgent(projectId: string, agentId: string): TraceSessionRow[] {
    const rows = this.db
      .prepare("SELECT * FROM trace_sessions WHERE project_id = ? AND agent_id = ?")
      .all(projectId, agentId);
    return [
      ...rows.map(mapSession).filter((r) => !this.refusedSessions.has(r.sessionId)),
      ...[...this.refusedSessions.values()].filter(
        (r) => r.projectId === projectId && r.agentId === agentId,
      ),
    ];
  }

  /** Removes one Session's rows from both tables (Session delete keeps the cache coherent). */
  deleteBySession(sessionId: string): void {
    this.forget((r) => r.sessionId === sessionId);
    this.db.prepare("DELETE FROM trace_files WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM trace_sessions WHERE session_id = ?").run(sessionId);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    this.forget((r) => r.projectId === projectId && r.agentId === agentId);
    this.db
      .prepare("DELETE FROM trace_files WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
    this.db
      .prepare("DELETE FROM trace_sessions WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
  }

  deleteByProject(projectId: string): void {
    this.forget((r) => r.projectId === projectId);
    this.db.prepare("DELETE FROM trace_files WHERE project_id = ?").run(projectId);
    this.db.prepare("DELETE FROM trace_sessions WHERE project_id = ?").run(projectId);
  }
}
