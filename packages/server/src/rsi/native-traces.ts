/**
 * The native Penguin Adapter's `traces.list` and `traces.pull`: this server answering for its
 * own Sessions. Both are pure reads. A pulled Session is a `SessionSnapshot` over the AMSP
 * records its Trace shards hold, read in shard order and line order and never re-sorted, so the
 * platform's in-process import stores exactly the bytes a `traces.push` of it would.
 *
 * What the source lets a Benchmark see is the source's registered `defaultVisibility`, applied
 * by the shared filter so both digests cover the filtered content.
 */
import {
  filterSnapshotByVisibility,
  RsiError,
  type AmspRecord,
  type ChildRef,
  type SessionSnapshot,
  type SessionStatus as RsiSessionStatus,
  type TraceListItem,
  type TracesListResponse,
  type TracesPullResponse,
} from "@prismshadow/rsi-protocol";
import type { RsiSourceRow, RsiStore } from "@prismshadow/penguin-library-rsi";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { traceFilePath } from "@prismshadow/penguin-library-trace";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { Paths } from "../hmr/capabilities.js";
import type { Sessions } from "../runtime/session-manager.js";
import { MAX_SESSION_BYTES, MAX_SESSION_RECORDS } from "./ingest.js";
import { invalidRequest, requireCapability, requireText, resolveAgentId } from "./native-common.js";
import type { AgentResolverDeps, Obj } from "./native-common.js";

const PHASE = "pull_traces" as const;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
/** Records read per ranged read of a shard. */
const READ_BATCH = 1000;
/** Streaming fragments: held in the live tail, never part of a stored history. */
const PARTIAL_TYPES = new Set([
  "partial_text",
  "partial_thinking",
  "partial_tool_call",
  "partial_tool_call_output",
]);

export interface NativeTracesDeps extends AgentResolverDeps {
  sessions: Pick<SessionIndex, "findById" | "listByAgent" | "listByProject">;
  traces: Pick<Traces, "listTraceFiles" | "readEvents" | "subagentChildren">;
  runtime: Pick<Sessions, "statusOf">;
  paths: Pick<Paths, "root">;
  store: Pick<RsiStore, "getSession">;
}

/** A Session that runs or compacts is `running`; between runs it is `idle`. Never `failed`. */
function statusOf(deps: NativeTracesDeps, sessionId: string): RsiSessionStatus {
  return deps.runtime.statusOf(sessionId) === "idle" ? "idle" : "running";
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function itemOf(deps: NativeTracesDeps, source: RsiSourceRow, row: SessionRow): TraceListItem {
  return {
    session_id: row.sessionId,
    source_id: source.sourceId,
    harness_type: "penguin",
    status: statusOf(deps, row.sessionId),
    started_at: row.createdAt,
    source_updated_at: row.lastActiveAt,
    ...(row.workspace !== "" ? { workspace: row.workspace } : {}),
  };
}

/** An integer field in `[min, max]`, or its default when absent. */
function intField(body: Obj, key: string, fallback: number, min: number, max: number): number {
  const v = body[key];
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw invalidRequest(PHASE, `${key} must be an integer from ${min} to ${max}.`);
  }
  return v;
}

/**
 * One page of the source's Sessions, in the order PRFC-0028 fixes: `source_updated_at` newest
 * first, then `source_id`, then `session_id`. There is no cursor, so a page is a pure function
 * of the Sessions that exist.
 */
export async function listNativeTraces(
  deps: NativeTracesDeps,
  source: RsiSourceRow,
  body: Obj,
): Promise<TracesListResponse> {
  requireCapability(source.capabilities.traces.list, PHASE, "traces.list");
  const page = intField(body, "page", 1, 1, Number.MAX_SAFE_INTEGER);
  const pageSize = intField(body, "page_size", DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
  if (body.workspace !== undefined && typeof body.workspace !== "string") {
    throw invalidRequest(PHASE, "workspace must be a string.");
  }
  const agentId = await resolveAgentId(deps, source, body.agent_id, PHASE);
  const rows =
    agentId === null
      ? deps.sessions.listByProject(source.projectId)
      : deps.sessions.listByAgent(source.projectId, agentId);
  const items = rows
    .filter((row) => body.workspace === undefined || row.workspace === body.workspace)
    .map((row) => itemOf(deps, source, row))
    .sort(
      (a, b) =>
        compareText(b.source_updated_at, a.source_updated_at) ||
        compareText(a.source_id, b.source_id) ||
        compareText(a.session_id, b.session_id),
    );
  const from = (page - 1) * pageSize;
  return {
    sessions: items.slice(from, from + pageSize),
    page,
    page_size: pageSize,
    has_more: from + pageSize < items.length,
  };
}

const tooLarge = (details: Record<string, unknown>): RsiError =>
  new RsiError("payload_too_large", "This Session is beyond what one pull may carry.", {
    phase: PHASE,
    details,
  });

/** The Session's records and the Trace files they came from, in shard then line order. */
async function readRecords(
  deps: NativeTracesDeps,
  row: SessionRow,
): Promise<{ records: AmspRecord[]; rawPath: string[] } | null> {
  const files = (await deps.traces.listTraceFiles(row.projectId, row.agentId, row.sessionId)).sort(
    (a, b) => a.index - b.index,
  );
  if (files.length === 0) return null;
  const records: AmspRecord[] = [];
  let bytes = 0;
  for (const file of files) {
    for (let offset = 0; ; offset += READ_BATCH) {
      const { events, total } = await deps.traces.readEvents(
        row.projectId,
        row.agentId,
        row.sessionId,
        file.index,
        offset,
        READ_BATCH,
      );
      for (const event of events) {
        if (Array.isArray(event.origin) && event.origin.length > 0) continue;
        const type = (event.payload as { type?: unknown }).type;
        if (typeof type === "string" && PARTIAL_TYPES.has(type)) continue;
        records.push(event);
        bytes += Buffer.byteLength(JSON.stringify(event), "utf8") + 1;
        if (records.length > MAX_SESSION_RECORDS) throw tooLarge({ limit: MAX_SESSION_RECORDS });
        if (bytes > MAX_SESSION_BYTES) throw tooLarge({ limit_bytes: MAX_SESSION_BYTES });
      }
      if (offset + READ_BATCH >= total) break;
    }
  }
  const rawPath = files.map((file) =>
    traceFilePath(deps.paths.root, {
      projectId: row.projectId,
      agentId: row.agentId,
      sessionId: row.sessionId,
      fileIndex: file.index,
      date: file.date,
      sizeBytes: file.sizeBytes,
    }),
  );
  return { records, rawPath };
}

async function childrenOf(deps: NativeTracesDeps, row: SessionRow): Promise<ChildRef[]> {
  const children = await deps.traces.subagentChildren(row.projectId, row.agentId, row.sessionId);
  return children.map((child) => ({
    session_id: child.sessionId,
    relation: "subagent",
    readable: true,
  }));
}

/**
 * One Session as a native snapshot whose revision tracks what is already stored (1 when unseen,
 * the stored revision when content and metadata digests are unchanged, `storedRevision + 1` when
 * changed). A Session of another Project, or of another Agent than a bound source's, is the same
 * 404 as one that does not exist.
 */
export async function pullNativeTrace(
  deps: NativeTracesDeps,
  source: RsiSourceRow,
  body: Obj,
): Promise<TracesPullResponse> {
  requireCapability(source.capabilities.traces.pull, PHASE, "traces.pull");
  const sessionId = requireText(body, "session_id", PHASE);
  if (body.include_raw_path !== undefined && typeof body.include_raw_path !== "boolean") {
    throw invalidRequest(PHASE, "include_raw_path must be a boolean.");
  }
  const agentId = await resolveAgentId(deps, source, body.agent_id, PHASE);
  const notFound = () =>
    new RsiError("session_not_found", "This source has no such Session.", { phase: PHASE });
  const row = deps.sessions.findById(sessionId);
  if (
    row === null ||
    row.projectId !== source.projectId ||
    (agentId !== null && row.agentId !== agentId)
  ) {
    throw notFound();
  }
  const read = await readRecords(deps, row);
  if (read === null) throw notFound();

  const visibility = source.defaultVisibility;
  const raw =
    body.include_raw_path === true &&
    (visibility.raw_log === "available" || visibility.raw_log === "partial");
  const snapshot: SessionSnapshot = {
    session_id: row.sessionId,
    source_id: source.sourceId,
    harness_type: "penguin",
    ...(source.harnessVersion !== null ? { harness_version: source.harnessVersion } : {}),
    normalization: "native",
    ...(row.workspace !== "" ? { workspace: row.workspace } : {}),
    child_sessions: await childrenOf(deps, row),
    started_at: row.createdAt,
    started_at_source: "session_index",
    updated_at: row.lastActiveAt,
    status: statusOf(deps, row.sessionId),
    revision: 1,
    visibility,
    ...(raw ? { raw_path: read.rawPath } : {}),
    records: read.records,
    // Both digests are recomputed by the filter over what it keeps.
    content_sha256: "",
    metadata_sha256: "",
  };
  const filtered = filterSnapshotByVisibility(snapshot);
  const stored = deps.store.getSession(source.sourceId, row.sessionId);
  const revision =
    stored === null
      ? 1
      : stored.contentSha256 === filtered.content_sha256 &&
          stored.metadataSha256 === filtered.metadata_sha256
        ? stored.storedRevision
        : stored.storedRevision + 1;
  return { snapshot: { ...filtered, revision } };
}
