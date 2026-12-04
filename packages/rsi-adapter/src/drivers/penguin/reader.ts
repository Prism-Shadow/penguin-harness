/**
 * Read-only view of a Penguin data directory: `web.db` for the session index, JSONL shards for
 * the records. `trace_files.file_index` is the shard number. A shard path is
 * `projects/<p>/agents/<a>/traces/<date>/<sessionId>_<NNN>.jsonl`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { AmspRecord } from "@prismshadow/rsi-protocol";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

const DATE_DIR = /^\d{4}-\d{2}-\d{2}$/;

export interface PenguinSessionRow {
  sessionId: string;
  projectId: string;
  agentId: string;
  workspace: string;
  createdAt: string;
  lastActiveAt: string;
}

export interface PenguinShard {
  fileIndex: number;
  date: string;
  filePath: string;
}

export interface ShardRead {
  records: AmspRecord[];
  droppedLines: number;
  /** The file did not end in a newline, so its last partial line was ignored. */
  tornTail: boolean;
}

export function openWebDb(penguinDataDir: string): DatabaseSync | null {
  const file = path.join(penguinDataDir, "web.db");
  if (!existsSync(file)) return null;
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000;");
  return db;
}

export function listPenguinSessions(
  db: DatabaseSync,
  projectId: string,
  agentId: string | null,
): PenguinSessionRow[] {
  const sql =
    agentId === null
      ? `SELECT session_id, project_id, agent_id, workspace, created_at, last_active_at
           FROM sessions WHERE project_id = ?`
      : `SELECT session_id, project_id, agent_id, workspace, created_at, last_active_at
           FROM sessions WHERE project_id = ? AND agent_id = ?`;
  const rows = (
    agentId === null ? db.prepare(sql).all(projectId) : db.prepare(sql).all(projectId, agentId)
  ) as Record<string, unknown>[];
  return rows.map(sessionOf);
}

export function findPenguinSession(db: DatabaseSync, sessionId: string): PenguinSessionRow | null {
  const row = db
    .prepare(
      `SELECT session_id, project_id, agent_id, workspace, created_at, last_active_at
         FROM sessions WHERE session_id = ?`,
    )
    .get(sessionId) as Record<string, unknown> | undefined;
  return row === undefined ? null : sessionOf(row);
}

export function listPenguinShards(
  db: DatabaseSync,
  penguinDataDir: string,
  projectId: string,
  agentId: string,
  sessionId: string,
): PenguinShard[] {
  const rows = db
    .prepare(
      `SELECT file_index, date FROM trace_files
        WHERE project_id = ? AND agent_id = ? AND session_id = ?
        ORDER BY file_index ASC`,
    )
    .all(projectId, agentId, sessionId) as Record<string, unknown>[];
  const shards: PenguinShard[] = [];
  for (const row of rows) {
    const fileIndex = Number(row.file_index);
    const date = String(row.date);
    if (!DATE_DIR.test(date) || !Number.isInteger(fileIndex) || fileIndex < 0 || fileIndex > 9999) {
      continue;
    }
    const name = `${sessionId}_${String(fileIndex).padStart(3, "0")}.jsonl`;
    shards.push({
      fileIndex,
      date,
      filePath: path.join(
        penguinDataDir,
        "projects",
        projectId,
        "agents",
        agentId,
        "traces",
        date,
        name,
      ),
    });
  }
  return shards;
}

/**
 * Parse one shard. A file that does not end in a newline has its last partial line dropped and
 * reported as a torn tail, even when that fragment happens to be valid JSON. Any other line that
 * is not a JSON object counts as dropped.
 */
export function readJsonlShard(filePath: string): ShardRead {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { records: [], droppedLines: 0, tornTail: false };
    }
    throw error;
  }
  const tornTail = text.length > 0 && !text.endsWith("\n");
  const complete = tornTail ? text.slice(0, Math.max(0, text.lastIndexOf("\n") + 1)) : text;
  const records: AmspRecord[] = [];
  let droppedLines = 0;
  if (complete.length > 0) {
    for (const line of complete.split("\n")) {
      const raw = line.endsWith("\r") ? line.slice(0, -1) : line;
      if (raw === "") continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        droppedLines += 1;
        continue;
      }
      const record = asRecord(parsed);
      if (record === null) {
        droppedLines += 1;
        continue;
      }
      records.push(record);
    }
  }
  return { records, droppedLines, tornTail };
}

function sessionOf(row: Record<string, unknown>): PenguinSessionRow {
  const createdAt = String(row.created_at);
  const last = row.last_active_at;
  return {
    sessionId: String(row.session_id),
    projectId: String(row.project_id),
    agentId: String(row.agent_id),
    workspace: typeof row.workspace === "string" ? row.workspace : "",
    createdAt,
    lastActiveAt: typeof last === "string" && last !== "" ? last : createdAt,
  };
}

function asRecord(value: unknown): AmspRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.type !== "string" || typeof record.timestamp !== "string") return null;
  return value as AmspRecord;
}
