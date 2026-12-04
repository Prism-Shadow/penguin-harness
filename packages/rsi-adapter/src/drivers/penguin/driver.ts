/**
 * Option A Penguin driver: read `web.db` and the JSONL shards, resolve skills under
 * `agent_state/skills`, and optionally ask the live server whether a session is running.
 * Hooks and eval are not implemented, and the capability bits say so.
 */
import { statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  filterSnapshotByVisibility,
  RsiError,
  type AmspRecord,
  type ChildRef,
  type HarnessCapabilities,
  type RsiErrorPhase,
  type SessionSnapshot,
  type SessionStatus,
  type TraceListItem,
  type TracesListResponse,
  type TracesPullResponse,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { HarnessDriver, ListTracesArgs, PullTraceArgs, RevisionAssigner } from "../types.js";
import {
  findPenguinSession,
  listPenguinSessions,
  listPenguinShards,
  openWebDb,
  readJsonlShard,
} from "./reader.js";
import { lookupSessionStatus } from "./status-overlay.js";

const AGENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;
const PARTIAL_TYPES = new Set([
  "partial_text",
  "partial_thinking",
  "partial_tool_call",
  "partial_tool_call_output",
]);
const MAX_SESSION_RECORDS = 50_000;
const MAX_SESSION_BYTES = 64 * 1024 * 1024;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const PHASE = "pull_traces" as const;

const CAPABILITIES: HarnessCapabilities = {
  traces: { list: true, pull: true, push: true, source_replay: true },
  skills: {
    pull: true,
    push: true,
    rollback: true,
    needs_manual_approval: false,
    scopes: [],
    writable: true,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

export interface PenguinDriverOptions {
  penguinDataDir: string;
  sourceId: string;
  projectId: string;
  /** When set, the driver answers for this Agent only. */
  agentId?: string;
  harnessVersion?: string;
  visibility: VisibilityMap;
  serverUrl?: string;
  /** Defaults to on when `serverUrl` is set. */
  statusOverlay?: boolean;
  statusTimeoutMs?: number;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

type Obj = Record<string, unknown>;

export class PenguinDriver implements HarnessDriver {
  readonly harnessType = "penguin" as const;
  readonly harnessVersion?: string;
  private web: DatabaseSync | null = null;
  private readonly overlay: boolean;

  constructor(private readonly options: PenguinDriverOptions) {
    if (!AGENT_ID.test(options.projectId)) {
      throw new Error(`projectId ${JSON.stringify(options.projectId)} is not a valid id.`);
    }
    if (options.agentId !== undefined && !AGENT_ID.test(options.agentId)) {
      throw new Error(`agentId ${JSON.stringify(options.agentId)} is not a valid id.`);
    }
    this.harnessVersion = options.harnessVersion;
    this.overlay = options.statusOverlay ?? options.serverUrl !== undefined;
  }

  capabilities(): HarnessCapabilities {
    return CAPABILITIES;
  }

  async listTraces(req: ListTracesArgs): Promise<TracesListResponse> {
    const body = req as Obj;
    const page = intField(body, "page", 1, 1, Number.MAX_SAFE_INTEGER);
    const pageSize = intField(body, "page_size", DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    if (body.workspace !== undefined && typeof body.workspace !== "string") {
      throw invalid("workspace must be a string.");
    }
    const agentId = this.resolveAgent(body.agent_id, PHASE, false);
    const db = this.database();
    const rows = db === null ? [] : listPenguinSessions(db, this.options.projectId, agentId);
    const items = rows
      .filter((row) => body.workspace === undefined || row.workspace === body.workspace)
      .map((row): TraceListItem => ({
        session_id: row.sessionId,
        source_id: this.options.sourceId,
        harness_type: "penguin",
        status: "idle",
        started_at: row.createdAt,
        source_updated_at: row.lastActiveAt,
        ...(row.workspace !== "" ? { workspace: row.workspace } : {}),
      }))
      .sort(
        (a, b) =>
          compareText(b.source_updated_at, a.source_updated_at) ||
          compareText(a.source_id, b.source_id) ||
          compareText(a.session_id, b.session_id),
      );
    const from = (page - 1) * pageSize;
    const pageItems = items.slice(from, from + pageSize);
    if (this.overlay && this.options.serverUrl !== undefined) {
      await Promise.all(
        pageItems.map(async (item) => {
          item.status = await this.statusOf(item.session_id);
        }),
      );
    }
    return {
      sessions: pageItems,
      page,
      page_size: pageSize,
      has_more: from + pageSize < items.length,
    };
  }

  async pullTrace(
    req: PullTraceArgs,
    assignRevision: RevisionAssigner,
  ): Promise<TracesPullResponse> {
    const body = req as unknown as Obj;
    if (typeof body.session_id !== "string" || !SESSION_ID.test(body.session_id)) {
      throw invalid("session_id must be a non-empty session id.");
    }
    if (body.include_raw_path !== undefined && typeof body.include_raw_path !== "boolean") {
      throw invalid("include_raw_path must be a boolean.");
    }
    const sessionId = body.session_id;
    const agentId = this.resolveAgent(body.agent_id, PHASE, false);
    const notFound = () =>
      new RsiError("session_not_found", "This source has no such Session.", { phase: PHASE });
    const db = this.database();
    if (db === null) throw notFound();
    const row = findPenguinSession(db, sessionId);
    if (
      row === null ||
      row.projectId !== this.options.projectId ||
      (agentId !== null && row.agentId !== agentId) ||
      !AGENT_ID.test(row.agentId)
    ) {
      throw notFound();
    }
    const shards = listPenguinShards(
      db,
      this.options.penguinDataDir,
      row.projectId,
      row.agentId,
      sessionId,
    );
    if (shards.length === 0) throw notFound();

    const records: AmspRecord[] = [];
    let dropped = 0;
    let torn = false;
    let bytes = 0;
    for (const shard of shards) {
      const read = readJsonlShard(shard.filePath);
      dropped += read.droppedLines;
      torn = torn || read.tornTail;
      for (const record of read.records) {
        if (skipRecord(record)) continue;
        records.push(record);
        bytes += Buffer.byteLength(JSON.stringify(record), "utf8") + 1;
        if (records.length > MAX_SESSION_RECORDS) {
          throw new RsiError(
            "payload_too_large",
            "This Session is beyond what one pull may carry.",
            {
              phase: PHASE,
              details: { limit: MAX_SESSION_RECORDS },
            },
          );
        }
        if (bytes > MAX_SESSION_BYTES) {
          throw new RsiError(
            "payload_too_large",
            "This Session is beyond what one pull may carry.",
            {
              phase: PHASE,
              details: { limit_bytes: MAX_SESSION_BYTES },
            },
          );
        }
      }
    }

    const visibility = this.options.visibility;
    const raw =
      body.include_raw_path === true &&
      (visibility.raw_log === "available" || visibility.raw_log === "partial");
    const status = await this.statusOf(sessionId);
    const snapshot: SessionSnapshot = {
      session_id: row.sessionId,
      source_id: this.options.sourceId,
      harness_type: "penguin",
      ...(this.harnessVersion !== undefined ? { harness_version: this.harnessVersion } : {}),
      normalization: "native",
      ...(row.workspace !== "" ? { workspace: row.workspace } : {}),
      child_sessions: childrenOf(records, sessionId),
      started_at: row.createdAt,
      started_at_source: "session_index",
      updated_at: row.lastActiveAt,
      status,
      revision: 1,
      visibility,
      integrity: { dropped_lines: dropped, torn_tail: torn },
      ...(raw ? { raw_path: shards.map((shard) => shard.filePath) } : {}),
      records,
      content_sha256: "",
      metadata_sha256: "",
    };
    const filtered = filterSnapshotByVisibility(snapshot);
    const revision = assignRevision(sessionId, filtered.content_sha256, filtered.metadata_sha256);
    return { snapshot: { ...filtered, revision } };
  }

  async resolveSkillsDir(agentId: string, phase: RsiErrorPhase): Promise<string> {
    const resolved = this.resolveAgent(agentId, phase, true);
    return path.join(
      this.options.penguinDataDir,
      "projects",
      this.options.projectId,
      "agents",
      resolved!,
      "agent_state",
      "skills",
    );
  }

  close(): void {
    this.web?.close();
    this.web = null;
  }

  private database(): DatabaseSync | null {
    if (this.web !== null) return this.web;
    const opened = openWebDb(this.options.penguinDataDir);
    if (opened !== null) this.web = opened;
    return opened;
  }

  private resolveAgent(requested: unknown, phase: RsiErrorPhase, required: boolean): string | null {
    if (requested !== undefined) {
      if (typeof requested !== "string" || !AGENT_ID.test(requested)) {
        throw new RsiError("invalid_request", "agent_id is not a valid Agent id.", { phase });
      }
      if (this.options.agentId !== undefined && requested !== this.options.agentId) {
        throw new RsiError("permission_denied", "This source is bound to another Agent.", {
          phase,
        });
      }
    }
    const agentId =
      (typeof requested === "string" ? requested : undefined) ?? this.options.agentId ?? null;
    if (agentId === null) {
      if (required) throw new RsiError("invalid_request", "agent_id is required.", { phase });
      return null;
    }
    if (!this.agentExists(agentId)) {
      throw new RsiError("invalid_request", "agent_id names no Agent of this Project.", { phase });
    }
    return agentId;
  }

  private agentExists(agentId: string): boolean {
    try {
      return statSync(
        path.join(
          this.options.penguinDataDir,
          "projects",
          this.options.projectId,
          "agents",
          agentId,
          "agent_state",
          "system_config.yaml",
        ),
      ).isFile();
    } catch {
      return false;
    }
  }

  private async statusOf(sessionId: string): Promise<SessionStatus> {
    if (!this.overlay || this.options.serverUrl === undefined) return "idle";
    return lookupSessionStatus({
      penguinDataDir: this.options.penguinDataDir,
      serverUrl: this.options.serverUrl,
      sessionId,
      timeoutMs: this.options.statusTimeoutMs,
      fetch: this.options.fetch,
    });
  }
}

function skipRecord(record: AmspRecord): boolean {
  const origin = (record as { origin?: unknown }).origin;
  if (Array.isArray(origin) && origin.length > 0) return true;
  const payload = record.payload as { type?: unknown } | undefined;
  const type = payload?.type;
  return typeof type === "string" && PARTIAL_TYPES.has(type);
}

function childrenOf(records: readonly AmspRecord[], sessionId: string): ChildRef[] {
  const seen = new Set<string>([sessionId]);
  const children: ChildRef[] = [];
  for (const record of records) {
    if (record.type !== "event_msg") continue;
    const payload = record.payload as { type?: unknown; session_id?: unknown };
    if (payload?.type !== "subagent") continue;
    if (typeof payload.session_id !== "string" || payload.session_id === "") continue;
    if (seen.has(payload.session_id)) continue;
    seen.add(payload.session_id);
    children.push({ session_id: payload.session_id, relation: "subagent", readable: true });
  }
  return children;
}

function intField(body: Obj, key: string, fallback: number, min: number, max: number): number {
  const value = body[key];
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${key} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function invalid(message: string): RsiError {
  return new RsiError("invalid_request", message, { phase: PHASE });
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
