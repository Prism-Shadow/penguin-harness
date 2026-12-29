/**
 * Trace service.
 *
 * History messages: all of the Session's index files concatenated in order
 * (readTraceTolerant, tolerating a truncated last line and skipping malformed
 * middle lines), containing only the complete messages and events that were
 * actually written to Trace (naturally excluding partial_*); in-flight
 * increments are continued by SSE.
 * Performance analysis is derived from a single Trace file: nearest-neighbor
 * pairing of request_begin/end, tool call duration pairing, reconnect / compaction
 * counts, and Token trend.
 */
import type {
  AgentTraceSessionEntry,
  AgentTracesResponse,
  RequestSpan,
  SessionCategory,
  SessionContextParts,
  ToolCallSpan,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceFileInfo,
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TraceTaskStats,
  TraceToolSpan,
  UsageTrendPointInTrace,
  ForkTraceResult,
  HistoryTraceFile,
  HistoryWindowRead,
  ImportedSession,
  MessageCursor,
  MessagesPageRequest,
  MessagesPageResult,
  RecordSource,
  SessionCategoryCounts,
  HistoryMessage,
  TracePosition,
  WindowPriorStats,
  TraceIndex,
  TraceIndexStore,
  Traces,
  OwnedSubagent,
  SpawnerCandidate,
  UnsettledSubagent,
} from "./trace.js";
import { noteNamesChild, type SubagentNote } from "./subagent-notes.js";
import { lastRoundOutcome } from "./subagent-outcome.js";
import { createReadStream, existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import {
  abortEvent,
  attachedFileLine,
  attachedImageLine,
  forgetTraces,
  formatTraceFileName,
  holdsContext,
  imageFileReference,
  isSessionMeta,
  isSteeredBackgroundNotice,
  isTaskBegin,
  isTaskRecord,
  matchAttachedFileLine,
  matchAttachedImageLine,
  modelVisiblePath,
  parseBackgroundTaskDoneMessage,
  parseInPlaceModelSwitch,
  parseTraceLines,
  parseTraceTolerant,
  parseUserSteeringText,
  readImageReference,
  readTraceTolerant,
  resumeTrace,
  scratchpadDir,
  taskEnd,
  taskRunState,
  traceCopyFileName,
  tracesDir,
  updatedModel,
} from "@prismshadow/penguin-core";
import type {
  AmspRecord,
  CompactionEndPayload,
  CompactionMode,
  TaskRunState,
  TokenModalities,
} from "@prismshadow/penguin-core";
import { distinctPromptLabels, promptLabel } from "./trace-prompt-label.js";
import type {
  ApprovalMode,
  SessionIndex,
  SessionOrigins,
} from "@prismshadow/penguin-library-session";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { TraceFileRow, TraceSessionRow } from "./repos/trace-index.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { removeTree } from "@prismshadow/penguin-library-http/remove-tree";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import { formatLocalDate } from "./dates.js";
import {
  ratesAt,
  requestCostParts,
  requestCostUsd,
  sumCostParts,
  ZERO_COST_PARTS,
  type PricingLookup,
} from "./cost.js";
import type { TieredRates } from "@prismshadow/penguin-library-model";
import {
  encodeCursor,
  finalizeScan,
  initialScanState,
  mergedIntervalMs,
  scanMessages,
} from "./message-window.js";
import type { ChildAggregate, ScanState, StepCut } from "./message-window.js";
import {
  MarksOutdated,
  SEGMENT_BYTES,
  deserializeMarks,
  deserializePrefix,
  fileStamp,
  marksHold,
  readBetween,
  readOnward,
  serializeMarks,
  serializePrefix,
} from "./trace-marks.js";
import type { MadeFrom, TraceCarry, TraceMark } from "./trace-marks.js";
import { buildContextBreakdown, emptyContextBreakdown } from "./context-breakdown.js";
import { sessionIdCreatedAt } from "@prismshadow/penguin-library-session/session-id";
import {
  listCategory,
  listingMarksOf,
  readRecordedSource,
} from "@prismshadow/penguin-library-session/listing";
import { TraceIndexService, traceFilePath } from "./trace-index.js";
import { TraceLineIndex } from "./trace-line-index.js";
import { traceMentions } from "./trace-mentions.js";
import type { TraceLineIndexEntry } from "./trace-line-index.js";
import { fileIdentityOf } from "./history-wire.js";
import {
  traceRecordImage,
  traceRecordImageByDigest,
  withImagesByReference,
} from "./trace-images.js";
import { SubtreeFacts } from "./subtree-facts.js";
import type { ServedForm, SubtreeFact } from "./subtree-facts.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { elideHistoryRecord } from "@prismshadow/penguin-core/interfaces";
import type { TracePricing, TracePaths } from "./ports.js";

/**
 * session_id an imported Trace file may declare: same alphabet as resource ids plus a length
 * cap. The value becomes part of the target **filename**, so this is a path-traversal defense,
 * checked right next to the path construction — never trust the caller to have validated it.
 */
const IMPORT_SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A windowed history page stops adding units once its serialized size (UTF-8, images by
 * reference) would pass this, but never holds fewer than one unit: the unit count alone does
 * not bound a page, since one Task can carry hundreds of tool outputs.
 */
export const MESSAGES_PAGE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * No history answer carries more records than this, as read (UTF-8 JSON): well under V8's
 * longest string (2^29 − 24 code units), so serializing one never throws. A windowed page is
 * bounded far below it by its byte budget; the full read stops once it passes it and answers
 * 413 `history_too_large` instead.
 */
export const HISTORY_RESPONSE_MAX_BYTES = 256 * 1024 * 1024;

/** The classified answer to a history too large to send whole. */
export function historyTooLarge(limitBytes: number): HttpError {
  const mib = Math.round(limitBytes / (1024 * 1024));
  return new HttpError(
    413,
    "history_too_large",
    `This history is larger than ${mib} MiB and cannot be read whole; read it in windows (tailLimit / before).`,
  );
}

/** How long history reads may take of one turn of the event loop before they wait for the next. */
const TURN_READ_MS = 16;

const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A file's size as it is now; null when it is not there. */
function sizeOf(path: string): number | null {
  try {
    return statSync(path, { throwIfNoEntry: false })?.size ?? null;
  } catch {
    return null;
  }
}

/** Recursion depth cap for sub-session expansion (run_subagent depth is already constrained by the SDK; this is just a defensive backstop against cycles). */
const MAX_SUBAGENT_DEPTH = 4;

function forkSessionId(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `session-${formatLocalDate(date)}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
}

function isAssistantText(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: unknown };
  return (
    msg.type === "model_msg" &&
    p.type === "text" &&
    p.role === "assistant" &&
    typeof p.text === "string" &&
    p.text.trim() !== ""
  );
}

/** A `session_update`: a Session-level setting changed, at a Task boundary (see SessionUpdatePayload). */
function isSessionUpdate(msg: AmspRecord): boolean {
  return msg.type === "event_msg" && (msg.payload as { type?: string }).type === "session_update";
}

/**
 * The abort that closes a turn whose server stopped. The next start may write it, days after the
 * turn's last message, so its time says nothing of how long the turn ran.
 */
function isShutdownSeal(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; error_code?: unknown };
  return msg.type === "event_msg" && p.type === "abort" && p.error_code === "server_shutdown";
}

function isTaskStartingUser(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: unknown };
  if (msg.type !== "model_msg") return false;
  if (p.type === "image_url") return true;
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") return false;
  if (parseUserSteeringText(p.text) !== null) return false;
  // A steered background notice rides inside the running Task exactly like steering; only
  // the unstamped form (an idle-launched notice task's own input) starts a Task.
  if (isSteeredBackgroundNotice(p.text)) return false;
  return !p.text.startsWith("[context_summary]") && !p.text.startsWith("<context_summary>");
}

function rewriteForkText(
  text: string,
  sourceScratchpad: string,
  forkScratchpad: string,
  sessions: { source: string; fork: string },
): string {
  const source = modelVisiblePath(sourceScratchpad).replace(/\/$/, "");
  const target = modelVisiblePath(forkScratchpad).replace(/\/$/, "");
  const rewriteTarget = (value: string): string | null => {
    if (value === source) return target;
    if (value.startsWith(`${source}/`)) return `${target}${value.slice(source.length)}`;
    return null;
  };
  // A compaction summary names files of the Session it was written in: the hand-off files in
  // its scratchpad, and its last line the compacted context's Trace file. The fork copied the
  // whole scratchpad and has its own copy of every Trace file, so both are the fork's there.
  if (text.startsWith("[context_summary]")) {
    return rewriteSummaryPaths(text, sourceScratchpad, forkScratchpad, sessions);
  }
  // An in-session model switch's Trace handoff names the Session itself and one of its Trace
  // files: in the fork it names the fork and the fork's copy of that file, or the fork would
  // read it as a /model block pointing at the Session it was cut from.
  const handoff = parseInPlaceModelSwitch(text, sessions.source) !== null;
  return text
    .split("\n")
    .map((line) => {
      if (handoff && line.startsWith(`session: ${sessions.source}`)) {
        return `session: ${sessions.fork}${line.slice(`session: ${sessions.source}`.length)}`;
      }
      if (handoff && line.startsWith("trace: ")) {
        return `trace: ${forkTracePath(line.slice("trace: ".length), sessions)}`;
      }
      const trimmed = line.trim();
      const image = matchAttachedImageLine(trimmed);
      if (image !== null) {
        const rewritten = rewriteTarget(image);
        return rewritten === null ? line : line.replace(trimmed, attachedImageLine(rewritten));
      }
      const file = matchAttachedFileLine(trimmed);
      if (file !== null) {
        const rewritten = rewriteTarget(file);
        return rewritten === null ? line : line.replace(trimmed, attachedFileLine(rewritten));
      }
      return line;
    })
    .join("\n");
}

/**
 * A Trace file's path with the source Session's file made the fork's copy of it, which keeps
 * the date folder and the index; any other path is returned as it is.
 */
function forkTracePath(file: string, sessions: { source: string; fork: string }): string {
  const base = path.basename(file);
  if (!base.startsWith(`${sessions.source}_`)) return file;
  return path.join(path.dirname(file), sessions.fork + base.slice(sessions.source.length));
}

/**
 * A `[context_summary]` text with the source Session's paths made the fork's: every Trace file
 * named after the source Session (`<source>_NNN.jsonl`; the fork's copies keep the date folder
 * and the index), and the source scratchpad directory in each spelling a summary carries — the
 * native one, the model-visible one the compaction Prompt hands the model, and the native one
 * as a quoted `[tool_call]` line's JSON arguments spell it (doubled backslashes on Windows).
 */
export function rewriteSummaryPaths(
  text: string,
  sourceScratchpad: string,
  forkScratchpad: string,
  sessions: { source: string; fork: string },
): string {
  // The JSON spelling goes first: it is the longest, so no shorter spelling is replaced inside it.
  const spellings = new Map<string, string>([
    [jsonSpelling(sourceScratchpad), jsonSpelling(forkScratchpad)],
    [sourceScratchpad, forkScratchpad],
    [modelVisiblePath(sourceScratchpad), modelVisiblePath(forkScratchpad)],
  ]);
  let out = text;
  for (const [source, target] of spellings) out = out.split(source).join(target);
  const traceFile = new RegExp(`${escapeRegExp(sessions.source)}(_\\d{3,}\\.jsonl)`, "g");
  return out.replace(traceFile, `${sessions.fork}$1`);
}

/** `value` as it reads inside a JSON string literal (backslashes and quotes escaped). */
function jsonSpelling(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function positioned(
  messages: readonly AmspRecord[],
  fileIndex: number,
  fromOrdinal = 0,
): HistoryMessage[] {
  return messages.map((msg, i) => ({
    ...msg,
    tracePosition: { fileIndex, ordinal: fromOrdinal + i },
  }));
}

interface LocatedFile {
  path: string;
  date: string;
  index: number;
  /** Last observed size from the index row (the page-stats cache write guard). */
  sizeBytes: number;
}

/** A windowed history read's request shape (see readMessagesPage). */

/**
 * A history window with where each record was read from: what `readMessagesPage` (or, for
 * `full`, `readMessages`) returns, plus `sources`, parallel to `messages` — the input of the
 * history layout (history-layout.ts) and of each record's body refs.
 */

/** One Trace file of a Session or a descendant, as the machine leg of a history stream reads it. */

/** A windowed history read's result (route maps it onto MessagesResponse.page). */

/** A Session's Trace file in a page read: `pos` counts the Session's files. */
interface PageFile extends LocatedFile, MadeFrom {
  projectId: string;
  agentId: string;
  sessionId: string;
  pos: number;
}

/** A run of a file's records as a page read parsed it, with the cut points the scan found. */
interface Stretch {
  pos: number;
  /** What comes before its first record. */
  carry: TraceCarry;
  messages: AmspRecord[];
  /** Unit boundaries and step cuts; ordinals count the file's records. */
  boundaries: Array<{ pos: number; ordinal: number; stats: WindowPriorStats }>;
  steps: Array<{ pos: number; ordinal: number; cut: StepCut }>;
}

const startOf = (file: PageFile): TraceCarry => ({
  ordinal: 0,
  state: file.start,
  head: null,
  model: null,
});

/** The records of a file's lines from byte `at` on. */
const parsePiece = (text: string, path: string, at: number): AmspRecord[] =>
  parseTraceTolerant(text, at === 0 ? path : `${path} (from byte ${at})`);

function headOf(messages: readonly AmspRecord[]): TraceCarry["head"] {
  const meta = messages.find(isSessionMeta)?.payload;
  if (meta === undefined) return null;
  return {
    sessionId: meta.session_id,
    provider: meta.provider,
    modelId: meta.model_id,
    agentState: meta.agent_state,
  };
}

type ChildScan = (sessionId: string) => Promise<ChildAggregate | null>;

/**
 * Per-request expansion context: `projectScanned` caps the miss-path force reconcile at
 * one per request; `ancestry` guards cycles; `raw` memoizes each child session's
 * concatenated shard messages while the request still needs them (see releaseRaw).
 */
interface ExpandCtx {
  projectScanned: boolean;
  ancestry: Set<string>;
  depth: number;
  raw: Map<string, AmspRecord[] | null>;
  /** Where each record was read from, when the caller asked (readHistoryWindow). */
  sources?: WeakMap<object, RecordSource>;
  /** A capped full read: the Trace bytes located so far, and the most it may read (readAll). */
  read?: { bytes: number; max: number };
  /** The subtree facts this request has checked, by SubtreeFacts.key (null: none to trust). */
  facts?: Map<string, SubtreeFact | null>;
}

/**
 * Lets a child's records, and those of every descendant read with it, go from the request's
 * memo: a child larger than a page is read once for its aggregate and once more to measure,
 * and holding every such child at once would hold the whole subtree in memory.
 */
function releaseRaw(ctx: ExpandCtx, childSid: string): void {
  const raw = ctx.raw.get(childSid);
  ctx.raw.delete(childSid);
  for (const msg of raw ?? []) {
    const grandchild = subagentPointer(msg);
    if (grandchild !== null && ctx.raw.has(grandchild)) releaseRaw(ctx, grandchild);
  }
}

/** The Trace files behind what this request counted for these children, and for those below them. */
function childFilesRead(sids: readonly string[], ctx: ExpandCtx): TraceMark["children"] {
  const files = new Map<string, string>();
  const add = (sid: string, depth: number): void => {
    const fact = ctx.facts?.get(SubtreeFacts.key(depth, sid));
    if (!fact || files.has(sid)) return;
    files.set(sid, fact.files);
    for (const child of fact.children) add(child, depth + 1);
  };
  for (const sid of sids) add(sid, ctx.depth);
  return [...files];
}

/** Counts files a capped read is about to read; past its cap, the read stops before reading them. */
function countRead(ctx: ExpandCtx, files: readonly LocatedFile[]): void {
  if (ctx.read === undefined) return;
  for (const file of files) ctx.read.bytes += file.sizeBytes;
  if (ctx.read.bytes > ctx.read.max) throw historyTooLarge(ctx.read.max);
}

/**
 * A **direct sub-session pointer** (the `subagent` event in the parent Trace) ->
 * the sub-session's Session id. The pointer only
 * records the Session id; the sub-session's Agent is located within the Project by
 * its Trace file.
 */
function subagentPointer(msg: AmspRecord): string | null {
  if (msg.type !== "event_msg") return null;
  const p = msg.payload as { type?: string; session_id?: unknown };
  if (p.type !== "subagent" || typeof p.session_id !== "string" || p.session_id === "") {
    return null;
  }
  return p.session_id;
}

/**
 * The interval a tool span actually spent **executing**, as epoch milliseconds, or null when
 * it never produced one.
 *
 * Starts at the approval moment when there was one and at the call otherwise, so the human
 * approval wait stays out; the argument-generation segment is before `callTs` entirely and is
 * model time, counted in the turn's `llmMs`. A span with no `outputTs` never finished within
 * this file — still running when it ended, or interrupted — and contributes nothing rather
 * than being extrapolated to the present.
 */
export function toolExecutionInterval(span: TraceToolSpan): [number, number] | null {
  if (span.outputTs === undefined) return null;
  const end = Date.parse(span.outputTs);
  const start = Date.parse(span.approvalTs ?? span.callTs);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return [start, Math.max(start, end)];
}

/**
 * Read-only slice of the Session index the paginated listing consults (SessionsRepo
 * structurally satisfies it; injected so service tests need no full app): one indexed
 * query answers title / archived / workspace / client for every DB-tracked Session of
 * the Agent.
 */
export interface TraceSessionIndex {
  listByAgent(projectId: string, agentId: string): SessionRow[];
  /** One row by id, from anywhere in the install — the import path's uniqueness check (see importTraceFile). Optional, like the index itself: narrow tests stub only what they read. */
  findById?(sessionId: string): SessionRow | null;
  /** Registers an imported Trace as a Session of the receiving Agent (see importTraceFile); optional for the same reason. */
  insertOrIgnore?(row: SessionRow): void;
}

/** One Session's Trace files to import: each one's date directory, index and content. */

/** TraceService wiring (the trace-file index is required: every listing/locating path serves from it — no directory walks). */
/** One Session's classification result (see classify): its sidebar category + Workspace path ("" = unknown). */
interface TraceSessionFacts {
  category: SessionCategory;
  workspace: string;
}

@Component()
export class TraceService implements Traces {
  @Use() private readonly paths!: TracePaths;
  private get root(): string {
    return this.paths.root;
  }
  @Use() private readonly index!: TraceIndex;
  @Use() private readonly store!: TraceIndexStore;
  /** DB rows supplying titles / archived / workspace / client (narrow tests may omit). */
  @Use() private readonly sessions?: SessionIndex;
  /** The shared in-process Session-origin registry, single source of truth for `source` (narrow tests may omit). */
  @Use() private readonly sources?: SessionOrigins;
  /**
   * The Project's pricing table, read structurally (the server's ProjectConfigStore satisfies
   * it; narrow tests wire their own or none — without pricing the analysis carries no cost).
   */
  @Use() private readonly projectConfig?: TracePricing;
  /**
   * The Project's current price for a paired reference — the same lookup the cost center
   * prices `usage_records` with, so the analysis' per-turn cost and the toolbar's figure come
   * from one price table. Narrow tests wire their own or none; without a price the analysis
   * carries no cost at all.
   */
  private lookupPricing: PricingLookup = async (projectId, provider, modelId) =>
    this.projectConfig?.getPricing(projectId, provider, modelId);
  /**
   * Test observability: called with the path of every Trace shard this service reads
   * from disk, and how much of it (windowed-read tests assert an old-window request never
   * touches the newest shard and vice versa). Production wiring leaves it unset.
   */
  observeShardRead?: (path: string, bytes: number) => void;
  /** See `Traces.importedApproval`. */
  importedApproval?: (projectId: string) => Promise<ApprovalMode>;
  /** A windowed page's byte cap (MESSAGES_PAGE_MAX_BYTES; tests set it small). */
  pageMaxBytes = MESSAGES_PAGE_MAX_BYTES;
  /** How far the marks of a Trace file lie apart (SEGMENT_BYTES; tests set it small). */
  segmentBytes = SEGMENT_BYTES;
  /** The most any history answer carries (HISTORY_RESPONSE_MAX_BYTES; tests set it small). */
  historyMaxBytes = HISTORY_RESPONSE_MAX_BYTES;
  /** What subagent subtrees add up to, across reads (subtree-facts.ts). */
  private readonly subtreeFacts = new SubtreeFacts();
  /** When this service started: a Task a Trace opened before it belongs to no runtime of this process (see sealInterruptedTask). */
  private readonly startedAtMs = Date.now();
  /** Sessions sealInterruptedTask has checked in this process. */
  private readonly sealChecked = new Set<string>();
  /** Sessions whose children sealInterruptedTasks has checked in this process. */
  private readonly sealedTrees = new Set<string>();
  /**
   * Test observability: every byte range the line index reads from a Trace file (a scan, or a
   * page of records). Production wiring leaves it unset.
   */
  observeLineRead?: (path: string, start: number, end: number) => void;
  /**
   * Record offsets per Trace file (trace-line-index.ts): the events endpoint and the image
   * route read only the records they serve, and a Session's subagents are found without
   * reading its Traces again.
   */
  private lineIndex = new TraceLineIndex({
    observeRead: (path, start, end) => this.observeLineRead?.(path, start, end),
  });

  /**
   * All of this Session's Trace files (sorted by index ascending), served from the
   * index. An empty answer force-reconciles once and retries before being believed:
   * disk is the source of truth, and a gate blind spot (a backdated write, or an
   * in-place append, which moves no directory mtime — see trace-index's header) must
   * cost one extra scan, never a false 404. Note this retry only covers a WHOLE-session
   * miss: a session with some shards indexed and a later one missed is served as-is.
   */
  private async locateAll(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<LocatedFile[]> {
    return this.locateIn(projectId, agentId, sessionId, new Set());
  }

  /**
   * `locateAll` within one walk over many Sessions: each Agent's index is reconciled once per
   * walk (`reconciled` remembers which), not once per Session — a walk over a Session's forty
   * subagents under one Agent would otherwise gate that Agent's Trace tree forty times.
   */
  private async locateIn(
    projectId: string,
    agentId: string,
    sessionId: string,
    reconciled: Set<string>,
  ): Promise<LocatedFile[]> {
    if (!reconciled.has(agentId)) {
      await this.index.reconcileAgent(projectId, agentId);
      reconciled.add(agentId);
    }
    let rows = this.store.listFilesBySession(projectId, agentId, sessionId);
    if (rows.length === 0) {
      await this.index.reconcileAgent(projectId, agentId, { force: true });
      rows = this.store.listFilesBySession(projectId, agentId, sessionId);
    }
    return rows.map((r) => ({
      path: traceFilePath(this.root, r),
      date: r.date,
      index: r.fileIndex,
      sizeBytes: r.sizeBytes,
    }));
  }

  /**
   * The Session's Trace files for a history read. The index answers alone when the disk agrees
   * about this one Session: every file it knows is there, from number 1 on, and none follows the
   * last. That is a `stat` per file, in the same turn of the event loop. Checking the Agent's
   * whole Trace tree instead takes a `stat` per day of conversations, and after a restart one per
   * file; every step of it queues behind the other requests of the page being opened.
   *
   * Any disagreement goes through `locateAll`, and so does a Session the index does not know. A
   * file put by hand into another day's directory is seen once the Agent is reconciled, which
   * every listing does: core writes a Session's files into one directory, numbered in a row.
   */
  private async locateForHistory(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<LocatedFile[]> {
    return (
      this.locateIndexed(projectId, agentId, sessionId) ??
      (await this.locateAll(projectId, agentId, sessionId))
    );
  }

  /** The Session's indexed files with their sizes as they are now, or null when the disk has others. */
  private locateIndexed(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): LocatedFile[] | null {
    const rows = this.store.listFilesBySession(projectId, agentId, sessionId);
    const last = rows.at(-1);
    // Numbered from 1 in a row: a number the index lacks may be a file it has not seen.
    if (last === undefined || last.fileIndex !== rows.length) return null;
    if (existsSync(traceFilePath(this.root, { ...last, fileIndex: last.fileIndex + 1 }))) {
      return null;
    }
    const files: LocatedFile[] = [];
    for (const row of rows) {
      const path = traceFilePath(this.root, row);
      const size = sizeOf(path);
      if (size === null) return null;
      // A file that grew voids the window scan kept for it, as a reconcile would.
      if (size !== row.sizeBytes) {
        this.store.updateFileSize(projectId, agentId, sessionId, row.fileIndex, size);
      }
      files.push({ path, date: row.date, index: row.fileIndex, sizeBytes: size });
    }
    return files;
  }

  /**
   * All shard reads funnel through here (deps.observeShardRead is the windowed-read tests' proof
   * of which files were touched).
   */
  private async readShard(path: string): Promise<AmspRecord[]> {
    this.observeShardRead?.(path, sizeOf(path) ?? 0);
    const records: AmspRecord[] = [];
    for await (const piece of this.readPieces(path, [])) {
      for (const record of piece.messages) records.push(record);
    }
    return records;
  }

  /**
   * A file's records from its last mark (or its start) on, a piece at a time. Each piece is read and
   * parsed at once: an asynchronous read gives the event loop away once per 512 KiB and gets it
   * back behind everything else that waits. The loop turns between two pieces once history reads
   * have taken `TURN_READ_MS` of it, so a slow disk holds it for one piece only.
   */
  private async *readPieces(
    path: string,
    marks: readonly TraceMark[],
  ): AsyncGenerator<{ at: number; bytes: number; sum: number; messages: AmspRecord[] }> {
    const pieces = readOnward(path, marks, this.segmentBytes);
    try {
      for (;;) {
        const piece = await this.inTurn(() => {
          const next = pieces.next();
          if (next.done === true) return null;
          const { text, ...piece } = next.value;
          return { ...piece, messages: parsePiece(text, path, piece.at) };
        });
        if (piece === null) return;
        yield piece;
      }
    } finally {
      pieces.return(undefined);
    }
  }

  /** What history reads have taken of this turn of the event loop, in milliseconds. */
  private turnMs = 0;

  /** Runs a read in a turn of the event loop that has time left for it. */
  private async inTurn<T>(read: () => T): Promise<T> {
    while (this.turnMs >= TURN_READ_MS) await nextTurn();
    if (this.turnMs === 0) setImmediate(() => (this.turnMs = 0));
    const from = performance.now();
    try {
      return read();
    } finally {
      this.turnMs += performance.now() - from;
    }
  }

  /**
   * The direct subagent children of a Session: the ids its Trace's `subagent` pointer records
   * name, in Trace order, each with the Agent whose Trace directory holds the child (a child may
   * run under another Agent of the Project; null when no Trace of it is indexed) and the time
   * the pointer was recorded. A fork copies its source's records, pointers included, under their
   * own times, so a pointer older than the Session names a child of the Session it was forked
   * from (see session-deletion.ts). Only the pointer records matter, so each shard is scanned as
   * text and only the lines that can hold one are parsed.
   */
  async subagentChildren(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<Array<{ sessionId: string; agentId: string | null; spawnedAt: string }>> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    const ctx = { projectScanned: false };
    const seen = new Set<string>([sessionId]);
    const out: Array<{ sessionId: string; agentId: string | null; spawnedAt: string }> = [];
    for (const file of files) {
      // The line index keeps each file's pointers as it scans it: a file it has seen costs no
      // read here, and one that grew costs only its new bytes. A torn final line is no record,
      // so it holds no pointer.
      let pointers: TraceLineIndexEntry["pointers"];
      try {
        pointers = (await this.lineIndex.ensure(file.path)).pointers.slice();
      } catch {
        continue; // Vanished mid-walk: nothing in it can be deleted any more either.
      }
      for (const pointer of pointers) {
        if (seen.has(pointer.sessionId)) continue;
        seen.add(pointer.sessionId);
        out.push({
          sessionId: pointer.sessionId,
          agentId: await this.resolveChildAgent(projectId, pointer.sessionId, ctx),
          spawnedAt: pointer.timestamp,
        });
      }
    }
    return out;
  }

  /**
   * The first of `candidates`, in their order, whose Trace records that it spawned `child`; null
   * for none. One file is read at a time. A Trace that has the child's id may only quote it, or be
   * a fork that copied the record, so `ownedSubagents` decides. A file last written before the
   * child was created cannot name it (a day's slack, for a restored file's clock).
   */
  async spawnerOf(
    child: { sessionId: string; createdAt: string },
    candidates: readonly SpawnerCandidate[],
  ): Promise<string | null> {
    const since = Date.parse(child.createdAt) - DAY_MS;
    const reconciled = new Set<string>();
    for (const candidate of candidates) {
      const { projectId, agentId, sessionId } = candidate;
      if (!reconciled.has(agentId)) {
        reconciled.add(agentId);
        await this.index.reconcileAgent(projectId, agentId);
      }
      for (const file of this.store.listFilesBySession(projectId, agentId, sessionId)) {
        const trace = traceFilePath(this.root, file);
        if (!(await traceMentions(trace, child.sessionId, since, this.observeShardRead))) continue;
        const owned = await this.ownedSubagents(candidate);
        if (owned.some((one) => one.sessionId === child.sessionId)) return sessionId;
        break;
      }
    }
    return null;
  }

  /** Direct children across all parent Tasks. The sparse index includes no child conversation bodies. */
  async ownedSubagents(parent: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<OwnedSubagent[]> {
    const { projectId, agentId, sessionId } = parent;
    const children = new Map<string, OwnedSubagent>();
    const handles: Array<{ alias: string; start: number; end: number }> = [];
    const spawnCalls = new Map<string, number>();
    const pointerOrder = new Map<string, number>();
    let order = 0;
    let turnKey = "";
    const ctx = { projectScanned: false };
    for (const file of await this.locateAll(projectId, agentId, sessionId)) {
      const entry = await this.lineIndex.ensure(file.path);
      const events = entry.childContext;
      let index = 0;
      function accept(item: (typeof events)[number]) {
        order++;
        if (item.kind === "task") turnKey = file.index + "." + item.ordinal;
        else if (item.kind === "spawn") spawnCalls.set(item.id, order);
        else if (item.alias && spawnCalls.has(item.id)) {
          handles.push({ alias: item.alias, start: spawnCalls.get(item.id)!, end: order });
          spawnCalls.delete(item.id);
        }
      }
      for (const pointer of entry.pointers) {
        while (index < events.length && events[index]!.ordinal < pointer.ordinal)
          accept(events[index++]!);
        order++;
        if (children.has(pointer.sessionId) || pointer.sessionId === sessionId) continue;
        // A fork copies the source pointers verbatim. An equal/invalid timestamp alone cannot prove ownership.
        if (!(Date.parse(pointer.timestamp) > Date.parse(parent.createdAt))) continue;
        const row = this.sessions?.findById(pointer.sessionId);
        if (row && row.projectId !== projectId) continue;
        const position = file.index + "." + pointer.ordinal;
        if (!turnKey) turnKey = position;
        const agent =
          row?.agentId ?? (await this.resolveChildAgent(projectId, pointer.sessionId, ctx));
        pointerOrder.set(pointer.sessionId, order);
        children.set(pointer.sessionId, {
          sessionId: pointer.sessionId,
          agentId: agent,
          spawnedAt: pointer.timestamp,
          position,
          turnKey,
          title: row?.title ?? null,
          alias: null,
        });
      }
      while (index < events.length) accept(events[index++]!);
    }
    const ordered = [...children.values()];
    function firstAfter(order: number) {
      let low = 0,
        high = ordered.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (pointerOrder.get(ordered[mid]!.sessionId)! <= order) low = mid + 1;
        else high = mid;
      }
      return low;
    }
    const resolved = new Map<string, OwnedSubagent | null>();
    for (const handle of handles) {
      // Match only the direct pointers written while this particular run_subagent call was open.
      const candidates = ordered.slice(firstAfter(handle.start), firstAfter(handle.end - 1));
      const matches =
        candidates.length <= 1
          ? candidates
          : candidates.filter((child) =>
              child.sessionId.endsWith(handle.alias.replace(/^subagent-/, "")),
            );
      if (matches.length === 1) {
        const old = resolved.get(handle.alias);
        resolved.set(handle.alias, old === undefined || old === matches[0] ? matches[0]! : null);
      }
    }
    for (const [alias, child] of resolved) if (child) child.alias = alias;
    return ordered;
  }

  /**
   * The direct children this Session still believes running: the parent's latest harness word
   * on the child's handle (a run_subagent / input_subagent note, or a `[background_task_done]`
   * notice — see subagent-notes.ts) says "running". Each comes with the handle the model holds
   * and how the child's latest round ended by its own Trace (see subagent-outcome.ts). The host
   * filters out children that really are running and reports the rest: their completion report
   * lived only in the memory of a runtime that is gone.
   */
  async unsettledSubagents(parent: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<UnsettledSubagent[]> {
    const owned = await this.ownedSubagents(parent);
    if (owned.length === 0) return [];
    const notes: SubagentNote[] = [];
    for (const file of await this.locateAll(parent.projectId, parent.agentId, parent.sessionId)) {
      notes.push(...(await this.lineIndex.ensure(file.path)).subagentNotes);
    }
    const out: UnsettledSubagent[] = [];
    for (const child of owned) {
      let last: SubagentNote | undefined;
      for (const note of notes) if (noteNamesChild(note.handle, child)) last = note;
      if (last?.state !== "running") continue;
      const records = child.agentId
        ? await this.lastRoundRecords(parent.projectId, child.agentId, child.sessionId)
        : [];
      out.push({
        sessionId: child.sessionId,
        agentId: child.agentId,
        handle: last.handle,
        ...lastRoundOutcome(records),
      });
    }
    return out;
  }

  /** A Session's records from the file holding its latest main-layer `task_begin` to the end (all files when none has one). */
  private async lastRoundRecords(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<AmspRecord[]> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    let records: AmspRecord[] = [];
    for (let i = files.length - 1; i >= 0; i--) {
      const shard = await this.readShard(files[i]!.path);
      records = [...shard, ...records];
      if (shard.some((r) => !r.origin?.length && isTaskBegin(r))) break;
    }
    return records;
  }

  /**
   * Whether a Session runs, by its own Trace alone (amsp `taskRunState`: its last `task_begin`
   * has no `task_end` or `abort` behind it). Reads only the line index's Task-boundary records,
   * newest file first, back to the file holding the last `task_begin`.
   */
  async taskRunState(projectId: string, agentId: string, sessionId: string): Promise<TaskRunState> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    let records: AmspRecord[] = [];
    for (let i = files.length - 1; i >= 0; i--) {
      const shard = (await this.lineIndex.ensure(files[i]!.path)).taskRecords.map((t) => t.record);
      records = [...shard, ...records];
      if (shard.some(isTaskBegin)) break;
    }
    return taskRunState(records);
  }

  /**
   * Closes the Task a process exit left open in this Session's Trace: when its last Task began
   * before this service started, no runtime of this process runs it, and nothing else ever
   * will. The close is what a shutdown writes (`abort` with `server_shutdown`, then `task_end`),
   * appended to the newest file a context has begun in, so every reader of the Trace — the running
   * state, the transcript, a recovered report — sees the Task end where it stopped. (The exit may
   * have left a later file without a record: the next context begins there.) Checked once per
   * Session per process; true when this call wrote the close.
   */
  async sealInterruptedTask(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<boolean> {
    if (this.sealChecked.has(sessionId)) return false;
    this.sealChecked.add(sessionId);
    const state = await this.taskRunState(projectId, agentId, sessionId);
    if (!state.running || !(Date.parse(state.taskBeganAt ?? "") < this.startedAtMs)) return false;
    const files = await this.locateAll(projectId, agentId, sessionId);
    let last = files.pop();
    while (last && !(await holdsContext(last.path))) last = files.pop();
    if (!last) return false;
    // A crash can leave the last line torn (no newline): the close starts on a line of its own.
    const handle = await fs.open(last.path, "r");
    let torn = false;
    try {
      const { size } = await handle.stat();
      if (size > 0) {
        const byte = Buffer.alloc(1);
        await handle.read(byte, 0, 1, size - 1);
        torn = byte[0] !== 0x0a;
      }
    } finally {
      await handle.close();
    }
    const close = [abortEvent("server_shutdown"), taskEnd()]
      .map((record) => JSON.stringify(record))
      .join("\n");
    await fs.appendFile(last.path, `${torn ? "\n" : ""}${close}\n`);
    return true;
  }

  /**
   * `sealInterruptedTask` for a Session and each of its direct subagent children: what a host
   * runs before it serves or loads the Session after a restart, so the children's running
   * state and transcripts read from Traces that say how they ended.
   */
  async sealInterruptedTasks(session: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<void> {
    // Once per Session per process: a child spawned after this service started has no Task a
    // process exit could have left open.
    if (this.sealedTrees.has(session.sessionId)) return;
    await this.sealInterruptedTask(session.projectId, session.agentId, session.sessionId);
    for (const child of await this.ownedSubagents(session)) {
      if (child.agentId)
        await this.sealInterruptedTask(session.projectId, child.agentId, child.sessionId);
    }
    this.sealedTrees.add(session.sessionId);
  }

  /**
   * Deletes all of this Session's Trace files (called when the Session is deleted); the index
   * rows go with them. A file the OS refuses to remove is left and returned rather than thrown:
   * the Session's deletion goes on without it (see session-deletion.ts).
   */
  async deleteSessionTraces(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<SkippedPath[]> {
    await forgetTraces(tracesDir(this.root, projectId, agentId), sessionId);
    const files = await this.locateAll(projectId, agentId, sessionId);
    const skipped: SkippedPath[] = [];
    for (const file of files) skipped.push(...(await removeTree(file.path)));
    // A copy that never took its file's place is this Session's text too.
    for (const dir of new Set(files.map((file) => path.dirname(file.path)))) {
      skipped.push(...(await removeTree(path.join(dir, traceCopyFileName(sessionId)))));
    }
    this.index.removeSession(projectId, agentId, sessionId);
    return skipped;
  }

  /**
   * History messages: all index files concatenated in order, with sub-sessions
   * **expanded in place**.
   *
   * The parent Trace only records a `subagent` pointer event at the spawn point
   * (recording just the child Session id; the content lives in the child
   * Session's own Trace). Here the pointer is used to locate the child Trace
   * within the Project, read it recursively, and splice the child messages —
   * tagged with an origin chain — back in at the pointer's position, so that when
   * the session is reopened, the frontend can re-attach the sub-session to the
   * run_subagent tool card via origin (the child Trace's first `session_meta`,
   * once given an origin, takes the same shape as what's forwarded over the live
   * stream). When expansion succeeds, the pointer event itself is no longer
   * emitted; when the child Trace is missing (deleted), the pointer event is kept
   * so API consumers can still know it existed.
   */
  async readMessages(
    projectId: string,
    agentId: string,
    sessionId: string,
    opts: { capped?: boolean } = {},
  ): Promise<HistoryMessage[]> {
    return this.readAll(projectId, agentId, sessionId, undefined, opts.capped === true);
  }

  /**
   * The whole transcript, expanded. `capped` (a read that is answered over HTTP): it stops with
   * 413 `history_too_large` once the Trace files it reads — the Session's and every child's it
   * expands — pass `historyMaxBytes` on disk, before reading further, and once the records it
   * returns pass it serialized (a child expanded at several pointers counts each time).
   */
  private async readAll(
    projectId: string,
    agentId: string,
    sessionId: string,
    sources?: WeakMap<object, RecordSource>,
    capped = false,
  ): Promise<HistoryMessage[]> {
    const ctx: ExpandCtx = {
      projectScanned: false,
      ancestry: new Set([sessionId]),
      depth: 0,
      raw: new Map(),
      ...(sources !== undefined ? { sources } : {}),
      ...(capped ? { read: { bytes: 0, max: this.historyMaxBytes } } : {}),
    };
    const files = await this.locateForHistory(projectId, agentId, sessionId);
    countRead(ctx, files);
    const out: AmspRecord[] = [];
    for (const file of files) {
      const raw = positioned(await this.readShard(file.path), file.index);
      if (sources !== undefined) {
        raw.forEach((m, ordinal) =>
          sources.set(m, { agentId, sessionId, fileIndex: file.index, ordinal, chain: null }),
        );
      }
      out.push(...(await this.expandMessages(projectId, raw, ctx)));
    }
    if (capped) {
      let bytes = 0;
      for (const m of out) {
        bytes += Buffer.byteLength(JSON.stringify(m), "utf8");
        if (bytes > this.historyMaxBytes) throw historyTooLarge(this.historyMaxBytes);
      }
    }
    return out;
  }

  /**
   * Locates a subagent pointer's owning Agent within the Project: a single index
   * lookup (the old implementation walked EVERY Agent's whole traces tree to build a
   * sessionId → agentId map per readMessages call). On a miss, the whole Project is
   * force-reconciled ONCE per readMessages call and the lookup retried — a child
   * Trace written by an external process is one scan away, never invisible.
   */
  private async resolveChildAgent(
    projectId: string,
    childSid: string,
    ctx: { projectScanned: boolean },
  ): Promise<string | null> {
    const hit = this.store.findAgentBySession(projectId, childSid);
    if (hit !== null || ctx.projectScanned) return hit;
    ctx.projectScanned = true;
    await this.index.reconcileProject(projectId, { force: true });
    return this.store.findAgentBySession(projectId, childSid);
  }

  /** A child session's concatenated raw shard messages, memoized per request; null = no Trace located. */
  private async readChildRaw(
    projectId: string,
    childSid: string,
    ctx: ExpandCtx,
  ): Promise<AmspRecord[] | null> {
    const cached = ctx.raw.get(childSid);
    if (cached !== undefined) return cached;
    const childAgent = await this.resolveChildAgent(projectId, childSid, ctx);
    let raw: AmspRecord[] | null = null;
    if (childAgent) {
      const files = await this.locateForHistory(projectId, childAgent, childSid);
      countRead(ctx, files);
      if (files.length > 0) {
        raw = [];
        for (const file of files) {
          const records = await this.readShard(file.path);
          if (ctx.sources !== undefined) {
            const sources = ctx.sources;
            records.forEach((m, ordinal) =>
              sources.set(m, {
                agentId: childAgent,
                sessionId: childSid,
                fileIndex: file.index,
                ordinal,
                chain: [],
              }),
            );
          }
          raw.push(...records);
        }
      }
    }
    ctx.raw.set(childSid, raw);
    return raw;
  }

  /**
   * Expand subagent pointers within one message span (the whole transcript on the full
   * path, one window on the paged path — same recursive shape either way).
   */
  private async expandMessages(
    projectId: string,
    messages: readonly AmspRecord[],
    ctx: ExpandCtx,
  ): Promise<AmspRecord[]> {
    const out: AmspRecord[] = [];
    for (const msg of messages) {
      // The depth cap guards against runaway recursion; ancestry guards against a
      // cyclic pointer (a tampered Trace pointing to itself/an ancestor is not expanded).
      const childSid = ctx.depth < MAX_SUBAGENT_DEPTH ? subagentPointer(msg) : null;
      if (!childSid || ctx.ancestry.has(childSid)) {
        out.push(msg);
        continue;
      }
      const raw = await this.readChildRaw(projectId, childSid, ctx);
      let nested: AmspRecord[] = [];
      if (raw !== null) {
        ctx.ancestry.add(childSid);
        nested = await this.expandMessages(projectId, raw, { ...ctx, depth: ctx.depth + 1 });
        ctx.ancestry.delete(childSid);
      }
      // Child Trace missing (deleted): keep the pointer event, since the sub-session's content can't be recovered.
      if (nested.length === 0) {
        out.push(msg);
        continue;
      }
      for (const m of nested) {
        const copy = { ...m, origin: [childSid, ...(m.origin ?? [])] };
        // The copy was read where its original was; its chain gains this level.
        const source = ctx.sources?.get(m);
        if (source !== undefined) {
          ctx.sources!.set(copy, { ...source, chain: [childSid, ...(source.chain ?? [])] });
        }
        out.push(copy);
      }
    }
    return out;
  }

  /**
   * A subagent pointer's subtree aggregate for the window scanner (message-window.ts):
   * descendant token_usage request totals plus the subtree's max timestamp — the same
   * contributions the expanded messages make to the Web's parent-level stats tracker.
   * The recursion mirrors expandMessages' depth/ancestry rules exactly, so an
   * unexpandable pointer contributes nothing on both paths.
   */
  private async aggregateChild(
    projectId: string,
    childSid: string,
    ctx: ExpandCtx,
  ): Promise<ChildAggregate | null> {
    if (ctx.depth >= MAX_SUBAGENT_DEPTH || ctx.ancestry.has(childSid)) return null;
    const known = await this.freshFact(projectId, childSid, ctx);
    if (known !== null) return known.agg;
    // Taken before the read: a file that grows meanwhile leaves a fact that is checked stale.
    const files = await this.childFiles(projectId, childSid, ctx);
    const raw = await this.readChildRaw(projectId, childSid, ctx);
    const children: string[] = [];
    let agg: ChildAggregate | null = null;
    if (raw !== null && raw.length > 0) {
      let requestTokens = 0;
      let maxTsMs: number | null = null;
      ctx.ancestry.add(childSid);
      for (const msg of raw) {
        const ms = Date.parse(msg.timestamp);
        if (Number.isFinite(ms) && (maxTsMs === null || ms > maxTsMs)) maxTsMs = ms;
        const p = msg.payload as { type?: string; request?: { total?: number } };
        if (msg.type === "event_msg" && p.type === "token_usage") {
          requestTokens += typeof p.request?.total === "number" ? p.request.total : 0;
          continue;
        }
        const grandchild = subagentPointer(msg);
        if (grandchild !== null) {
          children.push(grandchild);
          const sub = await this.aggregateChild(projectId, grandchild, {
            ...ctx,
            depth: ctx.depth + 1,
          });
          if (sub !== null) {
            requestTokens += sub.requestTokens;
            if (sub.maxTsMs !== null && (maxTsMs === null || sub.maxTsMs > maxTsMs)) {
              maxTsMs = sub.maxTsMs;
            }
          }
        }
      }
      ctx.ancestry.delete(childSid);
      agg = { requestTokens, maxTsMs };
    }
    // The window expands the few children it holds and reads them again then.
    releaseRaw(ctx, childSid);
    const fact: SubtreeFact = { files, children, agg, bytes: {} };
    const key = SubtreeFacts.key(ctx.depth, childSid);
    this.subtreeFacts.set(key, fact);
    ctx.facts?.set(key, fact);
    return agg;
  }

  /** A child's own Trace files as a fact records them: its Agent, then each file's index and stamp. */
  private async childFiles(projectId: string, childSid: string, ctx: ExpandCtx): Promise<string> {
    const childAgent = await this.resolveChildAgent(projectId, childSid, ctx);
    if (childAgent === null) return "";
    const files = await this.locateForHistory(projectId, childAgent, childSid);
    return `${childAgent}|${files.map((f) => `${f.index}:${fileStamp(f.path)}`).join(",")}`;
  }

  /**
   * The fact kept for a child at the request's depth, when its own files and every child it
   * names are as they were (checked once per request), else null.
   */
  private async freshFact(
    projectId: string,
    childSid: string,
    ctx: ExpandCtx,
  ): Promise<SubtreeFact | null> {
    const key = SubtreeFacts.key(ctx.depth, childSid);
    const checked = ctx.facts?.get(key);
    if (checked !== undefined) return checked;
    const fact = this.subtreeFacts.get(key);
    let fresh =
      fact !== undefined && fact.files === (await this.childFiles(projectId, childSid, ctx));
    if (fresh && ctx.depth + 1 < MAX_SUBAGENT_DEPTH) {
      for (const child of fact!.children) {
        if (ctx.ancestry.has(child) || child === childSid) continue;
        if ((await this.freshFact(projectId, child, { ...ctx, depth: ctx.depth + 1 })) === null) {
          fresh = false;
          break;
        }
      }
    }
    const result = fresh ? fact! : null;
    ctx.facts?.set(key, result);
    return result;
  }

  /**
   * End-of-shard scan states for files[0..upto] (cumulative from the transcript's
   * beginning), served from the trace_files.page_stats cache. A missing/stale record
   * costs one read of THAT shard — once ever: every shard here is immutable (rotation
   * opens a new shard; the newest shard never appears in a prefix, because windows are
   * suffixes and their first shard is always read anyway). A record is kept with the
   * shard's stamp from before it was read, so a shard rewritten from outside can only
   * invalidate, never poison, the cache.
   */
  private async prefixStates(
    projectId: string,
    agentId: string,
    sessionId: string,
    files: LocatedFile[],
    upto: number,
    ctx: ExpandCtx,
  ): Promise<ScanState[]> {
    const states: ScanState[] = [];
    for (let j = 0; j <= upto; j++) {
      const start = states[j - 1] ?? initialScanState();
      const file = { ...files[j]!, projectId, agentId, sessionId, pos: j, start, stamp: "" };
      file.stamp = fileStamp(file.path);
      const cached = deserializePrefix(
        this.store.getPageStats(projectId, agentId, sessionId, file.index),
        file,
      );
      if (cached !== null) {
        states.push(cached);
        continue;
      }
      const onward = this.readOnward(
        file,
        await this.freshMarks(file, ctx),
        null,
        (sid) => this.aggregateChild(projectId, sid, ctx),
        ctx,
      );
      let read = await onward.next();
      while (read.done !== true) read = await onward.next();
      const { state } = read.value;
      this.store.setPageStats(
        projectId,
        agentId,
        sessionId,
        file.index,
        file.sizeBytes,
        serializePrefix(file, state),
      );
      states.push(state);
    }
    return states;
  }

  /**
   * The file's marks a read may start from (trace-marks.ts): those up to the first one that is
   * behind other bytes than it was made behind, or behind a subagent whose Trace has changed since.
   */
  private async freshMarks(file: PageFile, ctx: ExpandCtx): Promise<TraceMark[]> {
    if (file.sizeBytes <= this.segmentBytes) return [];
    const { projectId, agentId, sessionId } = file;
    const kept = this.store.getMarks(projectId, agentId, sessionId, file.index);
    let { marks, sameFile } = deserializeMarks(kept, file);
    if (marks.length > 0 && !sameFile) {
      marks = await this.marksThatHold(file, marks);
      const checked = serializeMarks(file, marks);
      this.store.setMarks(projectId, agentId, sessionId, file.index, checked);
    }
    for (const [i, { children }] of marks.entries()) {
      for (const [child, files] of children) {
        // Not looked for over the whole Project: one that turns up is indexed, and differs then.
        const now =
          this.store.findAgentBySession(projectId, child) === null
            ? ""
            : await this.childFiles(projectId, child, ctx);
        if (now !== files) return marks.slice(0, i);
      }
    }
    return marks;
  }

  /** The marks up to the first one with other bytes in front of it. */
  private async marksThatHold(file: PageFile, marks: TraceMark[]): Promise<TraceMark[]> {
    const holds = marksHold(file.path, marks);
    try {
      for (const [i, { at }] of marks.entries()) {
        this.observeShardRead?.(file.path, at - (marks[i - 1]?.at ?? 0));
        if ((await this.inTurn(() => holds.next().value)) !== true) return marks.slice(0, i);
      }
      return marks;
    } finally {
      holds.return(undefined);
    }
  }

  /** Scans the records that follow `carry` in the file, not past ordinal `upTo`. */
  private async scanStretch(
    file: PageFile,
    carry: TraceCarry,
    messages: AmspRecord[],
    upTo: number | null,
    child: ChildScan,
  ): Promise<{ stretch: Stretch; after: TraceCarry }> {
    const { pos } = file;
    const { ordinal: first } = carry;
    const boundaries: Stretch["boundaries"] = [];
    const steps: Stretch["steps"] = [];
    const head = carry.head ?? headOf(messages);
    const state = structuredClone(carry.state);
    const to = Math.min(upTo === null ? messages.length : upTo - first, messages.length);
    await scanMessages(
      state,
      messages,
      (i, stats) => boundaries.push({ pos, ordinal: first + i, stats }),
      child,
      0,
      to,
      (i, cut) => steps.push({ pos, ordinal: first + i, cut }),
      head?.sessionId,
    );
    let { model } = carry;
    for (const message of messages) model = updatedModel(message) ?? model;
    return {
      stretch: { pos, carry, messages: messages.slice(0, to), boundaries, steps },
      after: { ordinal: first + messages.length, state, head, model },
    };
  }

  /**
   * Reads a file from its last mark (without one, from its start) to its end or past ordinal
   * `upTo`, and leaves marks on the way. Returns what the file's end carries.
   */
  private async *readOnward(
    file: PageFile,
    marks: readonly TraceMark[],
    upTo: number | null,
    child: ChildScan,
    ctx: ExpandCtx,
  ): AsyncGenerator<Stretch, TraceCarry> {
    const last = marks.at(-1);
    let carry: TraceCarry = last ?? startOf(file);
    const made: TraceMark[] = [];
    let named: string[] = [];
    for await (const { at, sum, bytes, messages } of this.readPieces(file.path, marks)) {
      this.observeShardRead?.(file.path, bytes);
      if (at > (last?.at ?? 0)) {
        made.push({ ...carry, at, sum, children: childFilesRead(named, ctx) });
        named = [];
      }
      const read = await this.scanStretch(file, carry, messages, upTo, (sid) => {
        named.push(sid);
        return child(sid);
      });
      yield read.stretch;
      carry = read.after;
      if (upTo !== null && carry.ordinal >= upTo) break;
    }
    if (made.length > 0) {
      const { projectId, agentId, sessionId } = file;
      const all = serializeMarks(file, [...marks, ...made]);
      this.store.setMarks(projectId, agentId, sessionId, file.index, all);
    }
    return carry;
  }

  /** A file's records before ordinal `upTo` (null: all), the last stretch first. */
  private async *readBack(
    file: PageFile,
    upTo: number | null,
    child: ChildScan,
    ctx: ExpandCtx,
  ): AsyncGenerator<Stretch> {
    const marks = await this.freshMarks(file, ctx);
    let i = upTo === null ? marks.length : marks.filter((mark) => mark.ordinal < upTo).length;
    if (i === marks.length) {
      const read: Stretch[] = [];
      for await (const stretch of this.readOnward(file, marks, upTo, child, ctx)) {
        read.push(stretch);
      }
      yield* read.reverse();
      i -= 1;
    }
    for (; i >= 0; i--) {
      const from = marks[i - 1];
      const to = marks[i]!;
      this.observeShardRead?.(file.path, to.at - (from?.at ?? 0));
      const messages = await this.inTurn(() =>
        parsePiece(readBetween(file.path, from, to), file.path, from?.at ?? 0),
      );
      const carry = from ?? startOf(file);
      yield (await this.scanStretch(file, carry, messages, upTo, child)).stretch;
    }
  }

  /**
   * Windowed history read (the `tailLimit` / `before` forms of GET /messages). The
   * window is a run of whole units — cut points and unit semantics live in
   * message-window.ts — assembled by reading ONLY the shards the window overlaps
   * (plus, once ever per old shard, the prefix-cache backfill above), and of a long shard
   * only what lies behind the last mark the window needs (trace-marks.ts). Subagent
   * pointers are expanded as the full path expands them, but only within the window:
   * children referenced by older windows load when those windows do.
   *
   * Two limits bound a window: at most `limit` units, and at most the byte budget
   * (`pageMaxBytes`, or the stream's smaller `budget`) of serialized messages, measured
   * with images by reference (the route applies that rewrite after merging the held
   * inputs) and with the subagent records the window expands. Units join newest-first; a
   * newest unit that alone passes the budget is split at its step cuts (message-window.ts
   * StepCut): its newest step always joins, earlier ones while the page stays within the
   * budget, and the page then starts at a step, carrying `taskStartedAt`. A pointer expands
   * only when the page with that child's whole subtree stays within `pageMaxBytes`; one that
   * does not stays a pointer record, its tokens added to `prior.subagentTokens`. A window
   * the budget cut short carries the cursor of its first record like any other.
   */
  async readMessagesPage(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest,
  ): Promise<MessagesPageResult> {
    return this.readPage(projectId, agentId, sessionId, req);
  }

  private async readPage(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest,
    sources?: WeakMap<object, RecordSource>,
  ): Promise<MessagesPageResult> {
    try {
      return await this.readPageOnce(projectId, agentId, sessionId, req, sources);
    } catch (err) {
      if (!(err instanceof MarksOutdated)) throw err;
      for (const { fileIndex } of this.store.listFilesBySession(projectId, agentId, sessionId)) {
        this.store.setMarks(projectId, agentId, sessionId, fileIndex, null);
      }
      return this.readPageOnce(projectId, agentId, sessionId, req, sources);
    }
  }

  private async readPageOnce(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest,
    sources?: WeakMap<object, RecordSource>,
  ): Promise<MessagesPageResult> {
    const files = await this.locateForHistory(projectId, agentId, sessionId);
    const empty = (): MessagesPageResult => ({
      messages: [],
      prior: initialScanState().totals,
      units: 0,
    });
    if (files.length === 0) return empty();
    const ctx: ExpandCtx = {
      projectScanned: false,
      ancestry: new Set([sessionId]),
      depth: 0,
      raw: new Map(),
      facts: new Map(),
      ...(sources !== undefined ? { sources } : {}),
    };

    // The window's exclusive end: the newest shard's end (tail), or the cursor (before).
    let endPos: number;
    let endOrdinal: number | null = null; // null = to the shard's end
    if (req.kind === "tail") {
      endPos = files.length - 1;
    } else {
      endPos = files.findIndex((f) => f.index === req.cursor.fileIndex);
      // Cursor shard no longer on disk (external deletion — locateAll already
      // force-retried): the history it pointed into is gone; report end-of-history
      // rather than a guess at what used to precede it.
      if (endPos < 0) return empty();
      endOrdinal = req.cursor.ordinal;
    }

    const prefixes = await this.prefixStates(projectId, agentId, sessionId, files, endPos - 1, ctx);
    /** Each pointer's subtree aggregate as the scan found it: a pointer the page keeps unexpanded adds its own. */
    const aggregates = new Map<string, ChildAggregate | null>();
    const aggregate = async (sid: string): Promise<ChildAggregate | null> => {
      const agg = await this.aggregateChild(projectId, sid, ctx);
      aggregates.set(sid, agg);
      return agg;
    };
    const records = new WeakMap<AmspRecord, HistoryMessage>();
    /** A stretch's record as the page carries it, with where it was read. */
    const recordAt = ({ pos, carry, messages }: Stretch, i: number): HistoryMessage => {
      const message = messages[i]!;
      let record = records.get(message);
      if (record === undefined) {
        const tracePosition = { fileIndex: files[pos]!.index, ordinal: carry.ordinal + i };
        record = { ...message, tracePosition };
        sources?.set(record, { agentId, sessionId, ...tracePosition, chain: null });
        records.set(message, record);
      }
      return record;
    };

    // Byte budget: newest first, a unit joins while the page stays within it; the first one
    // always joins. Sized as the route serves it, images by reference (trace-images.ts). For a
    // history stream's budget, as that stream sends it: bulky bodies folded (core's
    // history-elision.ts). A unit's subagent records count with it, and a pointer is expanded
    // only while the page, that child's whole subtree included, stays within the page cap.
    const streamed = req.budget !== undefined;
    const form: ServedForm = streamed ? "elided" : "whole";
    const cap = this.pageMaxBytes;
    const budget = streamed ? Math.min(Math.max(0, req.budget!), cap) : cap;
    const served = (m: HistoryMessage): HistoryMessage => {
      const referenced = withImagesByReference(sessionId, m);
      if (!streamed) return referenced;
      const source = ctx.sources?.get(m);
      const position = m.tracePosition;
      return elideHistoryRecord(
        referenced,
        source ??
          (position !== undefined
            ? { agentId, sessionId, fileIndex: position.fileIndex, ordinal: position.ordinal }
            : { agentId, sessionId: m.origin?.at(-1) ?? sessionId, fileIndex: 1, ordinal: 0 }),
      ).record;
    };
    const sizes = new WeakMap<object, number>();
    const size = (m: HistoryMessage): number => {
      let bytes = sizes.get(m);
      if (bytes === undefined) {
        bytes = Buffer.byteLength(JSON.stringify(served(m)), "utf8");
        sizes.set(m, bytes);
      }
      return bytes;
    };
    /** What the records read so far weigh on the page at least; counted until it passes the budget. */
    let weight = 0;
    /**
     * Whether nothing before this stretch can join the page: from some cut in it on, the records
     * alone pass the budget. A pointer counts nothing, since its child may take its place.
     */
    const fills = (stretch: Stretch): boolean => {
      const cuts = new Set([...stretch.boundaries, ...stretch.steps].map((cut) => cut.ordinal));
      for (let i = stretch.messages.length - 1; i >= 0; i--) {
        if (weight <= budget && subagentPointer(stretch.messages[i]!) === null) {
          weight += size(recordAt(stretch, i));
        }
        if (weight > budget && cuts.has(stretch.carry.ordinal + i)) return true;
      }
      return false;
    };

    // Walk backward from the end, stretch by stretch (each scanned from what it carries in),
    // until the window has more units than requested or its bytes are full, or the beginning.
    const stretches: Stretch[] = [];
    let boundaries: Stretch["boundaries"] = [];
    /** The step cut points inside Tasks over the same records, oldest first (see StepCut). */
    let stepCuts: Stretch["steps"] = [];
    walk: for (let pos = endPos; pos >= 0; pos--) {
      const start = prefixes[pos - 1] ?? initialScanState();
      const stamp = fileStamp(files[pos]!.path);
      const file = { ...files[pos]!, projectId, agentId, sessionId, pos, start, stamp };
      const upTo = pos === endPos ? endOrdinal : null;
      for await (const stretch of this.readBack(file, upTo, aggregate, ctx)) {
        stretches.unshift(stretch);
        boundaries = [...stretch.boundaries, ...boundaries];
        stepCuts = [...stretch.steps, ...stepCuts];
        if (boundaries.length > req.limit || fills(stretch)) break walk;
      }
    }

    // The widest window the unit count allows: the last `limit` units, or the very
    // beginning (preamble included) when the whole remaining history holds no more. A walk that
    // ended inside its only Task has no unit's start: the page then starts at one of its steps.
    type Boundary = (typeof boundaries)[number];
    const oldest = stretches[0]!;
    const units = boundaries.slice(-req.limit);
    const reachesStart =
      oldest.pos === 0 && oldest.carry.ordinal === 0 && boundaries.length <= req.limit;
    const fromOldest = reachesStart || units.length === 0;
    const widest = fromOldest ? { pos: oldest.pos, ordinal: oldest.carry.ordinal } : units[0]!;

    const spanRaw: HistoryMessage[] = [];
    /**
     * Where each candidate start lies in spanRaw, oldest first; a null boundary = the beginning,
     * or the middle of the only Task when the walk ended there.
     */
    const starts: Array<{ at: number; boundary: Boundary | null }> = fromOldest
      ? [{ at: 0, boundary: null }]
      : [];
    /** Where each step cut lies in spanRaw, oldest first. */
    const steps: Array<{ at: number; step: (typeof stepCuts)[number] }> = [];
    let nextStep = stepCuts.findIndex(
      (c) => c.pos > widest.pos || (c.pos === widest.pos && c.ordinal >= widest.ordinal),
    );
    if (nextStep < 0) nextStep = stepCuts.length;
    let nextUnit = 0;
    for (const stretch of stretches) {
      const { pos, carry } = stretch;
      const skipped = pos < widest.pos ? Infinity : pos > widest.pos ? 0 : widest.ordinal;
      const from = Math.max(0, skipped - carry.ordinal);
      for (let i = from; i < stretch.messages.length; i++) {
        const ordinal = carry.ordinal + i;
        const unit = units[nextUnit];
        if (unit !== undefined && unit.pos === pos && unit.ordinal === ordinal) {
          // A unit opening the very first record IS the beginning: no cursor precedes it.
          if (starts.at(-1)?.at !== spanRaw.length) {
            starts.push({ at: spanRaw.length, boundary: unit });
          }
          nextUnit += 1;
        }
        const step = stepCuts[nextStep];
        if (step !== undefined && step.pos === pos && step.ordinal === ordinal) {
          steps.push({ at: spanRaw.length, step });
          nextStep += 1;
        }
        spanRaw.push(recordAt(stretch, i));
      }
    }

    /** Each pointer's expansion, once per request (a split unit is assembled again by steps). */
    const subtrees = new Map<AmspRecord, AmspRecord[]>();
    /**
     * spanRaw[from, to) as the page would carry it on top of `pageBytes`: its own records, each
     * subagent pointer expanded in place when the page with the child's whole subtree stays
     * within the cap, otherwise kept as the pointer record (`kept` names those children).
     */
    const assemble = async (
      from: number,
      to: number,
      pageBytes: number,
    ): Promise<{ records: AmspRecord[]; bytes: number; kept: string[] }> => {
      let bytes = 0;
      for (let i = from; i < to; i++) bytes += size(spanRaw[i]!);
      const records: AmspRecord[] = [];
      const kept: string[] = [];
      for (let i = from; i < to; i++) {
        const msg = spanRaw[i]!;
        const childSid = subagentPointer(msg);
        if (childSid === null || ctx.ancestry.has(childSid)) {
          records.push(msg);
          continue;
        }
        // The child replaces its pointer record: what is left for it counts that record back.
        const limit = cap - pageBytes - bytes + size(msg);
        // A subtree measured before (this request or an earlier one) and known not to fit is
        // not read again.
        const fact =
          ctx.depth < MAX_SUBAGENT_DEPTH ? await this.freshFact(projectId, childSid, ctx) : null;
        const measured = fact?.bytes[form];
        if (measured !== undefined && measured.n > limit) {
          records.push(msg);
          kept.push(childSid);
          continue;
        }
        let subtree = subtrees.get(msg);
        if (subtree === undefined) {
          subtree = await this.expandMessages(projectId, [msg], ctx);
          subtrees.set(msg, subtree);
        }
        let childBytes = 0;
        for (const m of subtree) {
          childBytes += size(m);
          if (childBytes > limit) break;
        }
        if (subtree.length === 1 && subtree[0] === msg) {
          records.push(msg); // no Trace to expand into: the pointer stays, as on the full read
        } else if (childBytes > limit) {
          records.push(msg);
          kept.push(childSid);
          // Let the copies go: a later step may give it more room, and re-expands then.
          subtrees.delete(msg);
          releaseRaw(ctx, childSid);
          if (fact !== null && (measured === undefined || !measured.exact)) {
            fact.bytes[form] = { n: Math.max(childBytes, measured?.n ?? 0), exact: false };
          }
        } else {
          records.push(...subtree);
          bytes += childBytes - size(msg);
          if (fact !== null) fact.bytes[form] = { n: childBytes, exact: true };
        }
      }
      return { records, bytes, kept };
    };

    /** The page, newest piece first: whole units, or the newest steps of one over-budget unit. */
    const pieces: AmspRecord[][] = [];
    const keptChildren: string[] = [];
    let pageBytes = 0;
    let chosen = starts.length - 1;
    /** Set when the page starts at a step cut inside its oldest unit rather than at a unit start. */
    let stepStart: (typeof steps)[number] | null = null;
    const join = (piece: { records: AmspRecord[]; bytes: number; kept: string[] }): void => {
      pieces.unshift(piece.records);
      keptChildren.push(...piece.kept);
      pageBytes += piece.bytes;
    };
    for (let k = starts.length - 1; k >= 0; k--) {
      const from = starts[k]!.at;
      const to = k + 1 < starts.length ? starts[k + 1]!.at : spanRaw.length;
      const newest = k === starts.length - 1;
      // Its own records first (cheap, and enough to rule a unit out); then with its children.
      let own = 0;
      for (let i = from; i < to && pageBytes + own <= budget; i++) own += size(spanRaw[i]!);
      if (!newest && pageBytes + own > budget) break;
      const unit = own > budget ? null : await assemble(from, to, pageBytes);
      if (!newest && pageBytes + unit!.bytes > budget) break;
      chosen = k;
      const inside = starts[k]!.boundary === null && !reachesStart;
      const cuts = steps.filter((c) => (inside ? c.at >= from : c.at > from) && c.at < to);
      if (newest && (unit === null || unit.bytes > budget) && cuts.length > 0) {
        // One Task alone passes the budget: its newest step always joins, earlier ones while
        // the page stays within the budget. A step left out ends the page at the step after it;
        // with every step in (their children expanded apart fit), the unit joined whole.
        const bounds = [from, ...cuts.map((c) => c.at), to];
        let joinedFrom = bounds.length - 1;
        for (let j = bounds.length - 2; j >= 0; j--) {
          const newestStep = j === bounds.length - 2;
          if (!newestStep && pageBytes > budget) break;
          const piece = await assemble(bounds[j]!, bounds[j + 1]!, pageBytes);
          if (!newestStep && pageBytes + piece.bytes > budget) break;
          join(piece);
          joinedFrom = j;
        }
        if (joinedFrom > 0) {
          stepStart = cuts[joinedFrom - 1]!;
          break;
        }
        continue;
      }
      join(unit ?? (await assemble(from, to, pageBytes)));
    }

    // The window starts at the chosen unit, or at a step inside it; anything before it gets a
    // `before` cursor.
    let start: { pos: number; ordinal: number };
    let before: string | undefined;
    let prior: WindowPriorStats;
    let taskStartedAt: string | undefined;
    const startBoundary = stepStart === null ? (starts[chosen]?.boundary ?? null) : null;
    if (stepStart !== null) {
      const { pos, ordinal, cut } = stepStart.step;
      start = { pos, ordinal };
      before = encodeCursor({ fileIndex: files[pos]!.index, ordinal });
      prior = cut.stats;
      const opened =
        cut.taskStartMs > 0 ? cut.taskStartMs : Date.parse(spanRaw[stepStart.at]!.timestamp);
      if (Number.isFinite(opened)) taskStartedAt = new Date(opened).toISOString();
    } else if (startBoundary !== null) {
      start = { pos: startBoundary.pos, ordinal: startBoundary.ordinal };
      before = encodeCursor({
        fileIndex: files[startBoundary.pos]!.index,
        ordinal: startBoundary.ordinal,
      });
      prior = startBoundary.stats;
    } else {
      start = { pos: 0, ordinal: 0 };
      prior = initialScanState().totals;
    }
    // A child the page names without its records still counts: its tokens ride the prior, so
    // the client's subagent total equals a full load's.
    if (keptChildren.length > 0) {
      let kept = 0;
      for (const sid of keptChildren) {
        const agg = aggregates.has(sid)
          ? aggregates.get(sid)!
          : await this.aggregateChild(projectId, sid, ctx);
        kept += agg?.requestTokens ?? 0;
      }
      prior = { ...prior, subagentTokens: prior.subagentTokens + kept };
    }
    // The window's units are the boundaries from its start on: all of them when it starts at
    // the beginning (a preamble before the first prompt opens none), none when it starts inside
    // its only Task, else those from the chosen one.
    const windowUnits =
      stepStart !== null
        ? 0
        : startBoundary === null
          ? units.length
          : units.length - units.indexOf(startBoundary);
    // One step that alone outweighs every cap (a context's worth of tool output) is still sent,
    // up to the answer cap and never past it.
    if (pageBytes > this.historyMaxBytes) throw historyTooLarge(this.historyMaxBytes);
    const expanded = pieces.flat();
    // What the start's own stretch carries in names its shard's head. A completed switch's
    // session_update ahead of the window's start in that shard names the model the context from
    // there on runs on (the next Task's task_begin can sit behind it, before the next file
    // opens): the window would otherwise seed the model left behind.
    const opening = stretches.findLast(
      (s) => s.pos === start.pos && s.carry.ordinal <= start.ordinal,
    )!;
    const head = opening.carry.head ?? headOf(opening.messages);
    let switchedModel = opening.carry.model;
    for (const m of opening.messages.slice(0, start.ordinal - opening.carry.ordinal)) {
      switchedModel = updatedModel(m) ?? switchedModel;
    }
    return {
      messages: expanded,
      ...(before !== undefined ? { before } : {}),
      prior,
      units: windowUnits,
      ...(taskStartedAt !== undefined ? { taskStartedAt } : {}),
      ...(head !== null
        ? {
            contextModel:
              switchedModel !== null
                ? { provider: switchedModel.provider, modelId: switchedModel.model_id }
                : { provider: head.provider, modelId: head.modelId },
            agentState: head.agentState,
          }
        : {}),
    };
  }

  /**
   * A history window as `readMessagesPage` reads it (`full`: the whole transcript, as
   * `readMessages` does), with the Trace file and ordinal of every record beside it.
   */
  async readHistoryWindow(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest | { kind: "full" },
  ): Promise<HistoryWindowRead> {
    const sources = new WeakMap<object, RecordSource>();
    const sourceOf = (m: HistoryMessage): RecordSource => {
      const source = sources.get(m);
      if (source === undefined) throw new Error("a history record was read from nowhere");
      return source;
    };
    if (req.kind === "full") {
      const messages = await this.readAll(projectId, agentId, sessionId, sources, true);
      return { messages, sources: messages.map(sourceOf) };
    }
    const { messages, ...page } = await this.readPage(projectId, agentId, sessionId, req, sources);
    return { messages, sources: messages.map(sourceOf), page };
  }

  /**
   * Every Trace file of the Session and of its descendants (subagent children, recursively, by
   * the same depth and cycle rules the history expansion follows), with their line offsets.
   */
  async historyTraceFiles(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<HistoryTraceFile[]> {
    const out: HistoryTraceFile[] = [];
    const seen = new Set<string>([sessionId]);
    const reconciled = new Set<string>();
    const ctx = { projectScanned: false };
    // Every file this walk indexes stays indexed until it is done: its children are read from
    // the same entries, and one walk over more files than the index keeps would drop its own.
    const releases: Array<() => void> = [];
    try {
      // The Session, then its descendants level by level, as deep as the expansion goes.
      let level: Array<{ agentId: string; sessionId: string }> = [{ agentId, sessionId }];
      for (let depth = 0; level.length > 0; depth++) {
        const next: Array<{ agentId: string; sessionId: string }> = [];
        for (const session of level) {
          const files = await this.locateIn(
            projectId,
            session.agentId,
            session.sessionId,
            reconciled,
          );
          // The children, from the pointers the same index entries keep (as subagentChildren
          // finds them, without locating the Session's files a second time).
          const pointers: TraceLineIndexEntry["pointers"] = [];
          for (let i = 0; i < files.length; i++) {
            const file = files[i]!;
            releases.push(this.lineIndex.retain(file.path));
            let entry;
            let stat;
            try {
              entry = await this.lineIndex.ensure(file.path);
              // As bigints: an NTFS file id passes 2^53, which a number would round.
              stat = await fs.stat(file.path, { bigint: true });
            } catch {
              continue; // vanished since it was indexed: absent, as the machine leg reports it
            }
            pointers.push(...entry.pointers);
            out.push({
              agentId: session.agentId,
              sessionId: session.sessionId,
              fileIndex: file.index,
              path: file.path,
              ...fileIdentityOf(stat),
              size: entry.size,
              scanned: entry.scanned,
              starts: entry.starts.slice(),
              ends: entry.ends.slice(),
              final: i < files.length - 1,
            });
          }
          if (depth >= MAX_SUBAGENT_DEPTH) continue;
          for (const pointer of pointers) {
            if (seen.has(pointer.sessionId)) continue;
            seen.add(pointer.sessionId);
            const childAgent = await this.resolveChildAgent(projectId, pointer.sessionId, ctx);
            if (childAgent !== null)
              next.push({ agentId: childAgent, sessionId: pointer.sessionId });
          }
        }
        level = next;
      }
      return out;
    } finally {
      for (const release of releases) release();
    }
  }

  /**
   * Clone a source Session through one completed root-assistant reply. The supplied position
   * names the reply record itself, and `atMs` the time it was written, in case another record is
   * there by now; this method validates it against raw Trace structure and
   * chooses the exclusive cut after the request's closing records but before a later Task or
   * compaction. Earlier shards stay intact so the fork renders the same history, while core
   * resumes from the selected shard exactly as it would after a restart.
   */
  async forkSessionTrace(
    projectId: string,
    agentId: string,
    sourceSessionId: string,
    position: TracePosition,
    atMs?: number,
  ): Promise<ForkTraceResult> {
    const invalid = (message: string) => new HttpError(400, "invalid_fork_position", message);
    const files = await this.locateAll(projectId, agentId, sourceSessionId);
    const targetFilePos = files.findIndex((file) => file.index === position.fileIndex);
    if (targetFilePos < 0) throw invalid("The selected reply no longer exists in this Session.");

    const shards: AmspRecord[][] = [];
    for (let i = 0; i <= targetFilePos; i++) shards.push(await this.readShard(files[i]!.path));
    const targetShard = shards[targetFilePos]!;
    const target = targetShard[position.ordinal];
    if (!target || !isAssistantText(target)) {
      throw invalid("The fork position must identify a completed assistant reply.");
    }
    if (atMs !== undefined && Date.parse(target.timestamp) !== atMs) {
      throw invalid("Another reply is at the fork position by now.");
    }

    // A compaction's assistant summary is a real model message in Trace but never a visible
    // assistant reply. Reject a forged position inside that hidden span.
    let inCompaction = false;
    for (let filePos = 0; filePos <= targetFilePos; filePos++) {
      const messages = shards[filePos]!;
      const stop = filePos === targetFilePos ? position.ordinal : messages.length;
      for (let i = 0; i < stop; i++) {
        const p = messages[i]!.payload as { type?: string };
        if (messages[i]!.type === "event_msg" && p.type === "compaction_begin") {
          inCompaction = true;
        } else if (messages[i]!.type === "event_msg" && p.type === "compaction_end") {
          inCompaction = false;
        }
      }
    }
    if (inCompaction) throw invalid("A compaction summary cannot be used as a fork point.");

    let cutOrdinal = position.ordinal + 1;
    let completedRequest = false;
    for (let i = position.ordinal + 1; i < targetShard.length; i++) {
      const msg = targetShard[i]!;
      const p = msg.payload as { type?: string; status?: string };
      // The next user Task, housekeeping compaction and a model switch all belong after the
      // selected reply — the next Task from its task_begin on, so the fork never ends on an
      // unclosed one; a switch's session_update closes the context it copies.
      if (
        isTaskStartingUser(msg) ||
        isTaskBegin(msg) ||
        (msg.type === "event_msg" && p.type === "compaction_begin") ||
        isSessionUpdate(msg)
      ) {
        break;
      }
      // A Task may contain several assistant segments/requests. Only the final visible reply
      // gets a footer-level fork action; an intermediate segment is not a safe boundary.
      if (isAssistantText(msg)) {
        throw invalid("The selected record is not the final assistant reply of its Task.");
      }
      cutOrdinal = i + 1;
      if (msg.type === "event_msg" && p.type === "request_end") {
        if (p.status === "completed") completedRequest = true;
        else throw invalid("The selected assistant reply belongs to an incomplete request.");
      }
    }
    if (!completedRequest) throw invalid("The selected assistant reply has not completed yet.");

    const resumed = resumeTrace(targetShard.slice(0, cutOrdinal));
    if (
      resumed.contextClosed ||
      resumed.carryOver.length > 0 ||
      !resumed.history.some((message) => message === target)
    ) {
      throw invalid("The selected reply is not a complete resumable Task boundary.");
    }

    const firstMeta = shards.flat().find(isSessionMeta);
    if (!firstMeta) throw invalid("The source Trace has no session metadata.");
    // The fork's model is the target shard's: one shard is one model context, and a model
    // switch's next context opens a new shard headed by its own session_meta (the cut stops
    // at the switch's session_update, above).
    const targetMeta = targetShard.find(isSessionMeta) ?? firstMeta;
    const model = { provider: targetMeta.payload.provider, modelId: targetMeta.payload.model_id };

    const created = new Date();
    const createdAt = created.toISOString();
    const newSessionId = forkSessionId(created);
    const scratchpadRoot = scratchpadDir(this.root, projectId, agentId);
    const sourceScratchpad = path.join(scratchpadRoot, sourceSessionId);
    const forkScratchpad = path.join(scratchpadRoot, newSessionId);
    const written: string[] = [];

    const rewrite = (msg: AmspRecord): AmspRecord => {
      if (isSessionMeta(msg)) {
        const sourcePrompt = msg.payload.system_prompt;
        const sourceVisible = modelVisiblePath(sourceScratchpad);
        const forkVisible = modelVisiblePath(forkScratchpad);
        // A fork is a person's conversation, whatever kind the Session it was cut from was.
        const payload = {
          ...msg.payload,
          session_id: newSessionId,
          system_prompt: sourcePrompt
            .split(sourceSessionId)
            .join(newSessionId)
            .split(sourceVisible)
            .join(forkVisible),
          source: "user" as const,
        };
        return { ...msg, payload };
      }
      const sessions = { source: sourceSessionId, fork: newSessionId };
      const p = msg.payload as { type?: string; role?: string; text?: unknown };
      if (
        msg.type === "model_msg" &&
        p.type === "text" &&
        p.role === "user" &&
        typeof p.text === "string"
      ) {
        return {
          ...msg,
          payload: {
            ...msg.payload,
            text: rewriteForkText(p.text, sourceScratchpad, forkScratchpad, sessions),
          },
        } as AmspRecord;
      }
      // A compaction that handed off repeats, on its end, the text the next context opened
      // with and names the file it closed: both follow the fork exactly as that text does, so
      // the two still read the same in the fork's files.
      const handoff = (msg.payload as Partial<CompactionEndPayload>).handoff;
      if (msg.type === "event_msg" && p.type === "compaction_end" && handoff !== undefined) {
        return {
          ...msg,
          payload: {
            ...msg.payload,
            handoff: {
              text: rewriteForkText(handoff.text, sourceScratchpad, forkScratchpad, sessions),
              ...(handoff.trace_path !== undefined
                ? { trace_path: forkTracePath(handoff.trace_path, sessions) }
                : {}),
            },
          },
        } as AmspRecord;
      }
      return msg;
    };

    try {
      // Snapshot the whole Session scratchpad: besides composer attachments it may contain
      // recovery archives or temporary files explicitly referenced by the retained history.
      try {
        const stat = await fs.stat(sourceScratchpad);
        if (stat.isDirectory()) {
          await fs.mkdir(scratchpadRoot, { recursive: true });
          await fs.cp(sourceScratchpad, forkScratchpad, {
            recursive: true,
            force: false,
            errorOnExist: true,
          });
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }

      for (let filePos = 0; filePos <= targetFilePos; filePos++) {
        const sourceFile = files[filePos]!;
        const sourceMessages = shards[filePos]!;
        const limit = filePos === targetFilePos ? cutOrdinal : sourceMessages.length;
        const records = sourceMessages.slice(0, limit).map(rewrite);
        if (!isSessionMeta(records[0]!)) {
          throw invalid(`Trace shard ${sourceFile.index} does not start with session metadata.`);
        }
        const dir = path.join(tracesDir(this.root, projectId, agentId), sourceFile.date);
        await fs.mkdir(dir, { recursive: true });
        const file = path.join(dir, formatTraceFileName(newSessionId, sourceFile.index));
        const body = records.map((record) => JSON.stringify(record)).join("\n") + "\n";
        await fs.writeFile(file, body, { encoding: "utf8", flag: "wx" });
        written.push(file);
        this.index.registerImportedFile({
          projectId,
          agentId,
          sessionId: newSessionId,
          fileIndex: sourceFile.index,
          date: sourceFile.date,
          sizeBytes: Buffer.byteLength(body, "utf8"),
          records,
        });
      }
      return { sessionId: newSessionId, createdAt, ...model };
    } catch (err) {
      await Promise.all(written.map((file) => fs.rm(file, { force: true }).catch(() => undefined)));
      await fs.rm(forkScratchpad, { recursive: true, force: true }).catch(() => undefined);
      this.index.removeSession(projectId, agentId, newSessionId);
      throw err;
    }
  }

  /**
   * Composition of the Session's current model context, read from its **newest** Trace shard —
   * one shard is one complete context (see context-breakdown.ts). A Session with no Trace yet
   * answers with zeros rather than a 404: "nothing in the context" is a true statement about it,
   * and the caller is a display that would have to invent the same answer.
   */
  async contextBreakdown(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<SessionContextParts> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    const newest = files.reduce<LocatedFile | null>(
      (best, f) => (best === null || f.index > best.index ? f : best),
      null,
    );
    if (newest === null) return emptyContextBreakdown();
    return buildContextBreakdown(await this.readShard(newest.path));
  }

  /** List of Trace files (index / date / size / mtime). */
  async listTraceFiles(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<TraceFileInfo[]> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    const out: TraceFileInfo[] = [];
    for (const file of files) {
      const stat = await fs.stat(file.path);
      out.push({
        index: file.index,
        date: file.date,
        sizeBytes: stat.size,
        mtime: stat.mtime.toISOString(),
      });
    }
    return out;
  }

  /**
   * Reads records [offset, offset + limit) of the Trace file at the given index, in the
   * tolerant reader's ordinals. Served from the file's line index: one ranged read per page,
   * not a parse of the whole file.
   */
  async readEvents(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
    offset: number,
    limit: number,
  ): Promise<TraceEventsResponse> {
    const file = await this.locateByIndex(projectId, agentId, sessionId, index);
    const { events, total } = await this.lineIndex.readRange(file.path, offset, limit);
    return { events, offset, limit, total };
  }

  /**
   * One image of one Trace record, decoded: the `image_url` of the record at
   * (`fileIndex`, `ordinal`), or its tool output's `images[slot]`. This is what a windowed
   * history page's image URL names (trace-images.ts). 404 `trace_image_not_found` when the
   * file, the record or the slot holds no image the route serves.
   */
  async readTraceImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    ordinal: number,
    slot: number | undefined,
  ): Promise<{ mime: string; bytes: Buffer }> {
    const notFound = () =>
      new HttpError(404, "trace_image_not_found", "This Trace record holds no such image.");
    const files = await this.locateAll(projectId, agentId, sessionId);
    const file = files.find((f) => f.index === fileIndex);
    if (file === undefined) throw notFound();
    const { events } = await this.lineIndex.readRange(file.path, ordinal, 1);
    const image = events[0] !== undefined ? traceRecordImage(events[0], slot) : null;
    if (image === null) throw notFound();
    if (!("file" in image)) return image;
    return this.readReference(projectId, agentId, sessionId, image.file, notFound);
  }

  async readScratchpadImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    name: string,
  ): Promise<{ mime: string; bytes: Buffer }> {
    const notFound = () =>
      new HttpError(404, "trace_image_not_found", "This Session holds no such image.");
    // Only a bare file name names a scratchpad file; anything else names nothing.
    let reference: string;
    try {
      reference = imageFileReference(name);
    } catch {
      throw notFound();
    }
    return this.readReference(projectId, agentId, sessionId, reference, notFound);
  }

  /**
   * A `penguin-file:` reference read from this Session's own scratchpad, contained there (a
   * reference that resolves anywhere else, a symlink out included, is the same 404), and only
   * when its bytes are a raster image the route serves.
   */
  private async readReference(
    projectId: string,
    agentId: string,
    sessionId: string,
    reference: string,
    notFound: () => HttpError,
  ): Promise<{ mime: string; bytes: Buffer }> {
    const scratchpad = path.join(scratchpadDir(this.root, projectId, agentId), sessionId);
    const read = await readImageReference(scratchpad, reference);
    if (read === null) throw notFound();
    return read;
  }

  /**
   * The image a link on `sessionId`'s live stream names, once the channel has let its bytes go
   * (the session library's stream-images.ts): the record of `hint.sessionId` — the stream's own
   * Session, or a subagent's of the same Project — stamped `hint.timestamp` whose `image_url`, or
   * one of whose tool output's `images`, is the data URL with `digest`. Files are read newest first,
   * line by line as text, and only a line that carries the timestamp is parsed. Null when no record
   * holds it — a model without vision keeps an input image in the scratchpad instead.
   */
  async findStreamImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    hint: { sessionId: string; timestamp: string },
    digest: string,
  ): Promise<{ mime: string; bytes: Buffer } | null> {
    const { timestamp } = hint;
    // A subagent's record: its Trace is found by the Project's own index, never outside it.
    const owner =
      hint.sessionId === sessionId
        ? agentId
        : await this.resolveChildAgent(projectId, hint.sessionId, { projectScanned: false });
    if (owner === null) return null;
    const files = await this.locateAll(projectId, owner, hint.sessionId);
    // The timestamp as a line spells it: a JSON string.
    const needle = JSON.stringify(timestamp);
    for (const file of [...files].sort((a, b) => b.index - a.index)) {
      const lines = createInterface({
        input: createReadStream(file.path, { encoding: "utf8" }),
        crlfDelay: Infinity,
      });
      try {
        for await (const line of lines) {
          if (!line.includes(needle)) continue;
          let record: AmspRecord;
          try {
            record = JSON.parse(line) as AmspRecord;
          } catch {
            continue; // A torn or malformed line is no record (readTraceTolerant's rule).
          }
          if (record.timestamp !== timestamp) continue;
          const image = traceRecordImageByDigest(record, digest);
          if (image !== null) return image;
        }
      } catch {
        // Gone mid-walk: an older file may still hold it.
      } finally {
        lines.close();
      }
    }
    return null;
  }

  /**
   * The price table the analysis costs a file's Requests against: the Project's current rates
   * for the model named by the file's own `session_meta` head, in both tiers. Null when there
   * is no lookup, when the model has no pricing, and for a head that names no provider — such
   * a Trace is legacy data (core refuses to resume it), and the id alone can exist under
   * several providers at different prices, so nothing is priced rather than a first match.
   */
  private async filePricing(
    projectId: string,
    meta: AmspRecord | undefined,
  ): Promise<{ provider: string; modelId: string; rates: TieredRates } | null> {
    if (meta === undefined) return null;
    const { provider, model_id: modelId } = meta.payload as {
      provider?: unknown;
      model_id?: unknown;
    };
    if (typeof provider !== "string" || provider === "") return null;
    if (typeof modelId !== "string" || modelId === "") return null;
    const rates = await this.lookupPricing(projectId, provider, modelId);
    return rates === undefined ? null : { provider, modelId, rates };
  }

  /** Performance analysis: derived from a single Trace file. */
  async analyze(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<TraceAnalysisResponse> {
    return this.analyzeRecords(
      projectId,
      await this.readFileByIndex(projectId, agentId, sessionId, index),
    );
  }

  /** The analysis of one Trace file's records, however they were read (Traces.analyzeRecords). */
  async analyzeRecords(
    projectId: string,
    messages: readonly AmspRecord[],
  ): Promise<TraceAnalysisResponse> {
    // The file's head: the main session's first `session_meta`.
    const meta = messages.find(
      (m) => isSessionMeta(m) && (m.origin === undefined || m.origin.length === 0),
    );
    const pricing = await this.filePricing(projectId, meta);
    const headWindow = (meta?.payload as { model_context_window?: unknown } | undefined)
      ?.model_context_window;
    const modelContextWindow =
      (typeof headWindow === "number" && Number.isFinite(headWindow)) ||
      (typeof headWindow === "string" && headWindow !== "")
        ? headWindow
        : undefined;

    const requests: RequestSpan[] = [];
    let openRequest: RequestSpan | null = null;
    const toolCalls: ToolCallSpan[] = [];
    const openToolCalls = new Map<string, ToolCallSpan>();
    let reconnectCount = 0;
    let compactionCount = 0;
    const usageTrend: UsageTrendPointInTrace[] = [];
    // Timeline (serial-duration estimation): Trace records completion times; model
    // messages are produced
    // serially (autoregressive decoding), so each segment's start = the previous
    // event's time (the request's first segment = request_begin); a tool's
    // approval/execution runs in parallel with model decoding, on its own lane;
    // prevSerialTs is cleared after request_end, and the next request_begin
    // restarts the count (which presumes all of the previous round's
    // tool_call_output have already come back).
    const modelSegments: TraceModelSegment[] = [];
    const toolSpans: TraceToolSpan[] = [];
    const otherSpans: TraceOtherSpan[] = [];
    const openSpansById = new Map<string, TraceToolSpan>();
    // Open mcp_connect_begin (first-run MCP connect + discovery), closed by its end event
    // into a synthetic tool span so the timeline shows the wait ahead of the next Task.
    let openMcpConnect: { beginTs: string } | null = null;
    let prevSerialTs: string | null = null;
    // Task grouping: one user turn contains multiple Request rounds (the Agent
    // loop sends another round each time it calls a tool); the turn ends once the
    // model produces only text with no further tool call. Consecutive Requests are
    // merged into one Task on this basis, and each Task gets its own independent
    // timeline — different Tasks can be far apart in time (the user is thinking or
    // has stepped away), and sharing one timeline would leave large gaps.
    // Compaction forms its own turn: both compaction_begin/compaction_end break a
    // continuation, so the compaction request becomes its own Task, and the
    // request that resumes after compaction starts yet another Task.
    let taskIndex = -1;
    let continuation = false; // The previous round's Request called a tool -> the next request_begin continues the same Task
    /** Inside the image run that follows a `[user_steering]` text (see the turn-start rule below). */
    let steeringImages = false;
    let sawToolCallThisRequest = false;
    /** The main Request's tool calls so far (cleared at its request_begin). */
    let requestCallIds: string[] = [];
    // Compaction interval (compaction_begin..compaction_end): the compaction
    // request's request_begin/request_end and token_usage all fall inside it (see
    // core context-engine's summarize flow), which is used to exclude the
    // compaction request entirely from TPS — matching the same convention as
    // compactionActive in the Chat page's task-stats.
    let compactionActive = false;
    // The active compaction's mode, read off its `compaction_begin`, so the turn can be
    // reported as the operation it actually was: `discard` drops the old context outright and
    // compacts nothing, so calling it a compaction turn in the UI reads wrong. Null outside a
    // compaction and for a `compaction_begin` carrying no recognizable mode — the DTO field is
    // then simply left absent, which consumers read as the historical `summarize`.
    let compactionMode: CompactionMode | null = null;
    // Token / duration totals per Task (computed server-side over the whole file:
    // frontend events are fetched in pages, so summing them there would be
    // mismatched).
    const taskStats = new Map<number, TraceTaskStats>();
    const ensureTask = (ti: number): TraceTaskStats => {
      let t = taskStats.get(ti);
      if (t === undefined) {
        t = {
          taskIndex: ti,
          messageFrom: -1,
          messageTo: -1,
          startTs: "",
          endTs: "",
          tokens: { cacheRead: 0, cacheWrite: 0, output: 0 },
          // A priced file states a cost for every turn, a turn with no Request included: the
          // card then reads $0 rather than "no price", which is what an absent field means.
          ...(pricing !== null ? { cost: 0 } : {}),
          llmMs: 0,
          toolMs: 0,
        };
        taskStats.set(ti, t);
      }
      return t;
    };
    // The file's cost split by pricing bucket, summed where each turn's `cost` is, from the same
    // Request's Tokens and rates: it covers exactly the Requests the file's `cost` does.
    let costParts = ZERO_COST_PARTS;

    /**
     * Which turn each message belongs to: **decided definitively in one
     * sequential pass**, not left for the frontend to guess by timestamp.
     *
     * Timestamp boundaries can't be pulled apart — the same millisecond can
     * contain "the previous turn's last reply, compaction_begin, the compaction
     * prompt, and the next turn's request_begin" all at once, so assigning by
     * time would inevitably misfile this turn's reply into the next turn.
     *
     * Rule (a turn = one user turn; `request_end` is the end of some Request
     * within a turn):
     *   - The **starting marker** of a new turn: the main session's user Prompt
     *     (outside compaction), or compaction_begin (compaction forms its own
     *     turn). Messages after the marker and before that turn's first
     *     `request_begin` (subsequent images from a multi-image send, the
     *     compaction prompt) are always held pending, waiting for
     *     `request_begin` to settle the new taskIndex before the whole span is
     *     assigned at once — they belong to the **new** turn, not the tail of
     *     the previous one.
     *   - Other messages belong to the current taskIndex: tool output and
     *     approval decisions arriving after request_end still belong to this
     *     turn (they're the results of tools this turn's Request initiated).
     *   - A `task_begin` opens the pending span too — it precedes its Task's
     *     input — but starts no turn by itself: turns are still told apart by
     *     the markers above, so a Trace counts the same turns with or without
     *     Task records. A span holding nothing but Task records (a file that
     *     ends on `compaction_end, task_end, task_begin`) stays with the turn
     *     before it, and no Task record moves a turn's end time.
     */
    const msgTask: number[] = new Array<number>(messages.length).fill(-1);
    /** The pending new turn's starting point (message index); settled once request_begin determines the taskIndex. */
    let pendingFrom: number | null = null;
    /**
     * The pending turn's starting user text: its first one that leaves a navigator label (see
     * promptLabel). The labels are made once every turn's text is known, so equal ones can be
     * told apart (distinctPromptLabels).
     */
    let pendingPrompt: string | null = null;
    /** Each turn's starting user text, by taskIndex. */
    const promptTexts = new Map<number, string>();
    /** Whether the pending span holds a turn's starting marker, not only a `task_begin` that opened it. */
    let pendingStartsTurn = false;

    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi]!;
      const p = msg.payload as Record<string, unknown> & { type?: string };
      // The timeline only looks at the main session (a Trace itself never contains origin messages; this is a defensive skip).
      const hasOrigin = msg.origin !== undefined && msg.origin.length > 0;

      // Starting marker of a new turn: the main session's user Prompt (outside
      // compaction) -> a new user turn; compaction_begin -> a compaction turn
      // (compaction forms its own turn). A single send can be "text + multiple
      // images" = multiple messages; only the **first** one counts (once
      // pendingFrom is set, it's not changed again), otherwise the turn's start
      // would shift to the last image.
      // Mid-run steering (`[user_steering]`-wrapped user text, delivered between turns of a
      // running Task): never a turn starter — same exclusion idea as the compaction summary —
      // and it forces the next request to be a continuation (a steering-only continuation
      // turn has no preceding tool call, but it is still the same Task).
      const isMainUserText =
        !hasOrigin &&
        msg.type === "model_msg" &&
        p.type === "text" &&
        p.role === "user" &&
        typeof p.text === "string";
      const isSteeringText = isMainUserText && parseUserSteeringText(p.text as string) !== null;
      // A background completion notice injected into the running Task gets the same
      // treatment as steering. Recognized by the delivery stamp (`delivery: steering` on
      // its block), or by POSITION for notices written by a pre-stamp core: a Task never
      // ends while the just-ended request's tool calls still await their continuation
      // (sawToolCallThisRequest — the same fact that forces the continuation below), so a
      // notice landing in that gap is in-task even without the stamp. The Web reducer and
      // the message-window scanner apply the identical fallback — the four turn
      // implementations must agree on legacy data too. An unstamped notice after a
      // no-tool turn keeps its independent turn: there an idle launch is genuinely
      // possible and only the stamp (written by new cores) can tell the two apart.
      const noticeParsed = isMainUserText ? parseBackgroundTaskDoneMessage(p.text as string) : null;
      const isInjectedNotice =
        noticeParsed !== null &&
        (noticeParsed.done.delivery === "steering" || sawToolCallThisRequest);
      // The continuation force only applies to a gap delivery (between two requests of the
      // running Task). A notice drained at run start rides behind a fresh user Prompt —
      // pendingFrom is then already open for the new turn, whose own `continuation = false`
      // must win, or the new turn would merge into the previous one.
      if ((isSteeringText || isInjectedNotice) && pendingFrom === null) continuation = true;
      // Images sent with a steering message ride immediately behind its text, exactly as a
      // Prompt's images ride behind theirs — and they inherit its exclusion: still the same
      // Task, so `steeringImages` keeps the window open across the whole run of them and
      // anything else on the main session closes it (an images-only Prompt after a steering
      // message is a genuine new turn). A subagent's messages pass through without closing it:
      // they belong to another session's stream and say nothing about this one's grouping.
      // The Web answers the same "what is one Task" question over the live stream — see
      // `openSteering` in web/src/lib/amsp/stream-model.ts; the two need to stay in step.
      const isImage = !hasOrigin && msg.type === "model_msg" && p.type === "image_url";
      if (!hasOrigin && !isSteeringText && !(isImage && steeringImages)) steeringImages = false;
      if (isSteeringText) steeringImages = true;
      const startsUserTurn =
        !hasOrigin &&
        !compactionActive &&
        !isSteeringText &&
        !isInjectedNotice &&
        !steeringImages &&
        msg.type === "model_msg" &&
        ((p.type === "text" && p.role === "user") || p.type === "image_url");
      const startsCompactionTurn =
        !hasOrigin && msg.type === "event_msg" && p.type === "compaction_begin";
      if (!hasOrigin && isTaskBegin(msg) && pendingFrom === null) pendingFrom = mi;
      if (startsUserTurn || startsCompactionTurn) {
        if (pendingFrom === null) pendingFrom = mi;
        pendingStartsTurn = true;
        if (startsUserTurn && p.type === "text" && pendingPrompt === null) {
          if (promptLabel(p.text as string) !== null) pendingPrompt = p.text as string;
        }
        // A user Prompt **always starts a new turn**: judging continuation solely
        // by "did the previous turn call a tool" isn't enough — if the previous
        // turn ended in a retryable status (given up after exhausting retries),
        // retryable would leave continuation at true, and this new message would
        // get merged into that failed turn, smearing the two turns' messages /
        // Tokens / TPS / duration together.
        if (startsUserTurn) continuation = false;
      }
      // A main-session message that isn't pending belongs to the current turn immediately (taskIndex < 0 = before the first request_begin, e.g. session_meta).
      if (!hasOrigin && pendingFrom === null) msgTask[mi] = taskIndex;

      if (msg.type === "event_msg") {
        if (p.type === "request_begin") {
          if (!hasOrigin) {
            prevSerialTs = msg.timestamp;
            if (!continuation) taskIndex++; // Not a continuation -> a new Task
            sawToolCallThisRequest = false;
            requestCallIds = [];
          }
          // Settle taskIndex before opening the span: the span belongs directly to
          // the current Task. Nearest-neighbor pairing: if the previous begin was
          // never closed (process exited mid-run), the span is left open.
          openRequest = { beginTs: msg.timestamp, taskIndex };
          if (compactionActive) openRequest.compaction = true;
          // The level the request went out at; absent on Traces written before the field.
          if (typeof p.thinking_level === "string") openRequest.thinkingLevel = p.thinking_level;
          requests.push(openRequest);
          if (!hasOrigin) {
            const t = ensureTask(taskIndex);
            if (compactionActive) {
              t.compaction = true; // This turn is a compaction turn
              // Carried alongside the flag, never instead of it: the flag stays the sole gate
              // on "is this a compaction turn" for clients that predate the mode.
              if (compactionMode !== null) t.compactionMode = compactionMode;
            }
            // This turn's duration starts at the first request_begin. It doesn't
            // use the timestamp of the user Prompt / compaction summary or other
            // user text: `[context_summary]` is created during compaction but only
            // written to disk on the next run, so resuming the next day would
            // stretch the first turn out by a whole day for no reason; the Prompt
            // to request-dispatch gap is only ever milliseconds anyway.
            if (t.startTs === "") t.startTs = msg.timestamp;
            // The new turn's taskIndex is only settled here: the pending span
            // (user Prompt / multiple images / compaction prompt) is assigned in
            // full to **this** turn — they're the start of the new turn, not the
            // tail of the previous one.
            if (pendingFrom !== null) {
              for (let k = pendingFrom; k < mi; k++) {
                if (messages[k]!.origin === undefined) msgTask[k] = taskIndex;
              }
              pendingFrom = null;
              pendingStartsTurn = false;
              if (pendingPrompt !== null) promptTexts.set(t.taskIndex, pendingPrompt);
              pendingPrompt = null;
            }
            msgTask[mi] = taskIndex;
          }
        } else if (p.type === "approval_decision") {
          if (!hasOrigin && typeof p.tool_call_id === "string") {
            const span = openSpansById.get(p.tool_call_id);
            if (span && span.approvalTs === undefined) {
              span.approvalTs = msg.timestamp;
              if (typeof p.decision === "string") span.decision = p.decision;
              // Approval wait time is subtracted out of the LLM generation
              // duration: core does `await approve(tc)` inside the streaming loop,
              // so the entire manual wait sits between request_begin and
              // request_end (see RequestSpan.approvalWaitMs). Without subtracting
              // it, "5s generation + 55s approval wait" would show 100 tok/s as 8 tok/s.
              if (openRequest) {
                const wait = Date.parse(msg.timestamp) - Date.parse(span.callTs);
                if (Number.isFinite(wait) && wait > 0) {
                  openRequest.approvalWaitMs = (openRequest.approvalWaitMs ?? 0) + wait;
                }
              }
            }
          }
        } else if (p.type === "request_end") {
          const status = typeof p.status === "string" ? p.status : undefined;
          // A status core reconnects on within the same run (context-engine's retry
          // loop) leaves the resent Request in **the same user turn**: it must
          // continue the turn, otherwise a single blip would split that turn's
          // Tokens/duration/TPS across two Tasks and inflate the Task count.
          //
          // This list must track the engine's: `retryable` is the one reconnecting
          // status today (both loops share RETRY_STATUSES). The legacy spellings keep
          // pre-convergence Traces analyzable — in that era timeout/malformed always
          // reconnected, while `failed` reconnected in the turn loop but ended a
          // compaction attempt (the then fail-fast compaction policy), hence the
          // compactionActive guard on it.
          const retryable =
            status === "retryable" ||
            status === "timeout" ||
            status === "malformed" ||
            (status === "failed" && !compactionActive);
          if (!hasOrigin) {
            prevSerialTs = null;
            continuation = sawToolCallThisRequest || retryable;
            // A Request that did not complete: a call of it with no approval decision was
            // closed with it and never dispatched (the engine decides every call it dispatches
            // before the Request ends), so it gets no timeline lane — one would render as an
            // execution spanning the rest of the timeline.
            if (status !== undefined && status !== "completed") {
              for (const id of requestCallIds) {
                const lane = openSpansById.get(id);
                if (lane === undefined || lane.approvalTs !== undefined) continue;
                openSpansById.delete(id);
                toolSpans.splice(toolSpans.indexOf(lane), 1);
              }
            }
          }
          if (retryable) reconnectCount++;
          if (openRequest) {
            openRequest.endTs = msg.timestamp;
            const dur = Date.parse(msg.timestamp) - Date.parse(openRequest.beginTs);
            if (Number.isFinite(dur)) {
              openRequest.durationMs = dur;
              openRequest.activeMs = Math.max(0, dur - (openRequest.approvalWaitMs ?? 0));
            }
            if (status !== undefined) openRequest.status = status;
            // TPS denominator: accumulated per the turn a Request belongs to. A
            // compaction request counts too — it belongs to **its own compaction
            // turn** (compaction forms its own turn), so it neither pollutes a
            // user turn's TPS, nor does the compaction turn fail to report its own
            // generation speed accurately. A failed retry's duration is counted as
            // well — it belongs to the same turn as the retry that eventually
            // succeeded, and "how long this turn took to produce these tokens"
            // should include the retries by definition.
            if (!hasOrigin && openRequest.activeMs !== undefined) {
              ensureTask(openRequest.taskIndex).llmMs += openRequest.activeMs;
            }
            openRequest = null;
          }
        } else if (p.type === "mcp_connect_begin") {
          if (!hasOrigin) openMcpConnect = { beginTs: msg.timestamp };
        } else if (p.type === "mcp_connect_end") {
          // The connect pair becomes an "other" span (not a tool span — nothing was
          // called) attached to the FOLLOWING Task (taskIndex + 1: Task 0 at file start;
          // after an in-file resume, the next Task), so the timeline renders the
          // pre-request connect wait inside that Task's group under its own lane.
          if (!hasOrigin && openMcpConnect) {
            const q = p as { status?: string };
            const failed = q.status !== "completed";
            otherSpans.push({
              key: `mcp-connect-${openMcpConnect.beginTs}`,
              name: "mcp connect",
              startTs: openMcpConnect.beginTs,
              endTs: msg.timestamp,
              taskIndex: taskIndex + 1,
              ...(failed ? { failed: true } : {}),
            });
            openMcpConnect = null;
          }
        } else if (p.type === "compaction_begin") {
          compactionCount++;
          // Compaction forms its own turn: otherwise, if the previous turn called
          // a tool, continuation would still be true and the compaction request
          // would get merged into the previous Task.
          if (!hasOrigin) {
            continuation = false;
            compactionActive = true;
            const mode = p.mode;
            compactionMode = mode === "summarize" || mode === "discard" ? mode : null;
          }
        } else if (p.type === "compaction_end") {
          // Both ends of compaction break a continuation. This closing one can't
          // be skipped: if the compaction request itself exhausts its retries and
          // ends in timeout, the retryable check above would mark it as "continued",
          // and without clearing it here, the next user turn after compaction
          // would get merged into this compaction Task.
          if (!hasOrigin) {
            continuation = false;
            compactionActive = false;
            compactionMode = null;
          }
        } else if (p.type === "token_usage") {
          const request = p.request as
            | {
                total?: number;
                cache_read?: number;
                cache_write?: number;
                output?: number;
                modalities?: TokenModalities;
              }
            | undefined;
          const session = p.session as { total?: number } | undefined;
          usageTrend.push({
            ts: msg.timestamp,
            requestTotal: request?.total ?? 0,
            sessionTotal: session?.total ?? 0,
          });
          if (!hasOrigin) {
            const t = ensureTask(taskIndex);
            // Cumulative usage for this turn (a running total): those tokens were
            // actually paid for, so the cost can't be dropped. `tokens.output` also
            // doubles as the numerator for output TPS — compaction's output
            // belongs to **its own compaction turn** (compaction forms its own
            // turn), so a user turn's TPS isn't polluted by it, while the
            // compaction turn can still accurately report "how fast the summary
            // was generated".
            t.tokens.cacheRead += request?.cache_read ?? 0;
            t.tokens.cacheWrite += request?.cache_write ?? 0;
            t.tokens.output += request?.output ?? 0;
            if (pricing !== null) {
              // Priced per Request, at the tier this Request's own timestamp fell in — the
              // rule the cost center applies to the usage row this same event produced, so
              // the two figures for one request are the same figure.
              const counts = {
                cacheRead: request?.cache_read ?? 0,
                cacheWrite: request?.cache_write ?? 0,
                output: request?.output ?? 0,
                ...(request?.modalities !== undefined ? { modalities: request.modalities } : {}),
              };
              const rates = ratesAt(
                pricing.rates,
                pricing.provider,
                pricing.modelId,
                new Date(msg.timestamp),
              );
              t.cost = (t.cost ?? 0) + requestCostUsd(counts, rates);
              costParts = sumCostParts(costParts, requestCostParts(counts, rates));
            }
            if (!compactionActive) {
              // The context snapshot only takes non-compaction Requests: tokens
              // consumed by compaction aren't the post-compaction context
              // footprint. A later write overwrites an earlier one -> this
              // naturally leaves behind the snapshot of the Task's **last**
              // non-compaction Request = the context footprint at the end of this
              // turn. Accumulating would be wrong: each Request's input carries
              // the entire history afresh (see TraceTaskStats).
              t.context = {
                cacheRead: request?.cache_read ?? 0,
                cacheWrite: request?.cache_write ?? 0,
                output: request?.output ?? 0,
              };
            }
          }
        }
        continue;
      }
      if (msg.type !== "model_msg") continue;
      // Model serial segments: assistant-side thinking/text/tool_call (a user input sent instantaneously occupies no segment).
      if (
        !hasOrigin &&
        prevSerialTs !== null &&
        (p.type === "thinking" ||
          p.type === "tool_call" ||
          (p.type === "text" && p.role === "assistant"))
      ) {
        const segment: TraceModelSegment = {
          kind: p.type === "thinking" ? "thinking" : p.type === "tool_call" ? "tool_call" : "text",
          startTs: prevSerialTs,
          endTs: msg.timestamp,
          taskIndex,
        };
        if (p.type === "tool_call" && typeof p.tool_call_id === "string") {
          segment.toolCallId = p.tool_call_id;
          if (typeof p.name === "string") segment.name = p.name;
        }
        modelSegments.push(segment);
        prevSerialTs = msg.timestamp;
      }
      if (p.type === "tool_call" && typeof p.tool_call_id === "string") {
        if (!hasOrigin) sawToolCallThisRequest = true; // This turn called a tool -> the next turn continues the same Task
        const span: ToolCallSpan = {
          toolCallId: p.tool_call_id,
          name: typeof p.name === "string" ? p.name : "",
          startTs: msg.timestamp,
        };
        openToolCalls.set(p.tool_call_id, span);
        toolCalls.push(span);
        // A timeline lane, until the call's Request ends without completing and without having
        // dispatched it (see request_end).
        if (!hasOrigin) {
          requestCallIds.push(p.tool_call_id);
          const timeline: TraceToolSpan = {
            toolCallId: p.tool_call_id,
            name: typeof p.name === "string" ? p.name : "",
            callTs: msg.timestamp,
            taskIndex,
          };
          openSpansById.set(p.tool_call_id, timeline);
          toolSpans.push(timeline);
        }
      } else if (p.type === "tool_call_output" && typeof p.tool_call_id === "string") {
        const span = openToolCalls.get(p.tool_call_id);
        if (span && span.endTs === undefined) {
          span.endTs = msg.timestamp;
          const dur = Date.parse(msg.timestamp) - Date.parse(span.startTs);
          if (Number.isFinite(dur)) span.durationMs = dur;
          // A result written before tool results carried a status reads as completed.
          span.status = typeof p.status === "string" ? p.status : "completed";
        }
        const timeline = openSpansById.get(p.tool_call_id);
        if (timeline && timeline.outputTs === undefined) {
          timeline.outputTs = msg.timestamp;
          timeline.status = typeof p.status === "string" ? p.status : "completed";
        }
      }
    }

    // A pending span that never got a request_begin (interrupted right after the
    // user sent it / the process exited): it's a turn that never got to run,
    // and forms its own turn — reattaching it to the previous turn would smear
    // two separate user sends together.
    if (pendingFrom !== null) {
      // Task records alone (the next Task's task_begin behind a closing compaction) are no
      // turn: they stay with the turn before them.
      if (pendingStartsTurn) taskIndex++;
      for (let k = pendingFrom; k < messages.length; k++) {
        if (messages[k]!.origin === undefined) msgTask[k] = taskIndex;
      }
      if (pendingStartsTurn) {
        const t = ensureTask(taskIndex);
        if (pendingPrompt !== null) promptTexts.set(t.taskIndex, pendingPrompt);
      }
    }

    // Each turn's message index range and end-of-turn time are always derived from
    // the per-message assignment done above (same source, so they never disagree
    // with each other). Messages before the first request_begin (session_meta)
    // have taskIndex -1 and are assigned to the first turn, otherwise they'd have
    // nowhere to sit on the page. The turn duration's **starting point** isn't
    // decided here — it was already settled at request_begin (duration only looks
    // at LLM requests; timestamps of the user Prompt / compaction summary or other
    // user text don't participate, see TraceTaskStats.startTs).
    const firstTask = [...taskStats.keys()].sort((a, b) => a - b)[0];
    for (let k = 0; k < messages.length; k++) {
      let ti = msgTask[k]!;
      if (ti < 0) {
        if (firstTask === undefined) continue;
        ti = firstTask;
        msgTask[k] = ti;
      }
      const t = ensureTask(ti);
      if (t.messageFrom < 0 || k < t.messageFrom) t.messageFrom = k;
      if (k > t.messageTo) t.messageTo = k;
      // Flag the compaction turn from its own `compaction_begin` rather than only from the
      // compaction request: a `discard` issues no request at all (core emits begin/end
      // back-to-back, see context-engine's discardContext), so keying off request_begin alone
      // left a discarded round as a bare, unlabelled card. Attribution has resolved the owning
      // turn by this pass, and for `summarize` it lands on the same turn the request-side path
      // already flagged. Subagent messages are skipped for the same reason the main loop skips
      // them — a child's compaction is not this turn's.
      const cur = messages[k]!;
      const cp = cur.payload as { type?: string; mode?: unknown };
      const fromSubagent = cur.origin !== undefined && cur.origin.length > 0;
      if (!fromSubagent && cur.type === "event_msg" && cp.type === "compaction_begin") {
        t.compaction = true;
        if (cp.mode === "summarize" || cp.mode === "discard") t.compactionMode = cp.mode;
      }
      // session_meta is only **listed** in the first turn, and doesn't count
      // toward the end-of-turn time: it's metadata written when the session was
      // created, and its timestamp has nothing to do with this turn (it also gets
      // rewritten verbatim at the start of a new file after compaction splits the file).
      if (messages[k]!.type === "session_meta") continue;
      // Nor do Task records, nor a completed switch's session_update: the next Task's
      // task_begin can sit at the end of this turn's file (behind a closing compaction or
      // switch), written when that next Task started, and the switch happens at a Task
      // boundary, possibly hours after this turn ended.
      if (isTaskRecord(messages[k]!)) continue;
      if (isSessionUpdate(messages[k]!)) continue;
      if (isShutdownSeal(messages[k]!)) continue;
      const ts = messages[k]!.timestamp;
      if (t.endTs === "" || ts > t.endTs) t.endTs = ts;
    }

    const tasks = [...taskStats.values()].sort((a, b) => a.taskIndex - b.taskIndex);
    distinctPromptLabels(tasks.map((t) => promptTexts.get(t.taskIndex) ?? null)).forEach(
      (label, i) => {
        if (label !== null) tasks[i]!.prompt = label;
      },
    );
    // Total elapsed time = **the sum of each turn's duration**, matching exactly
    // the scope shown per-turn below (**including compaction turns** — their wall
    // clock time genuinely elapsed, each turn's card has its own duration, and the
    // overall total is their sum, so the numbers must add up). It is not "last
    // message timestamp minus first message timestamp": that would be the whole
    // file's wall-clock span, counting in the gaps **between** turns (the user
    // thinking, stepping out for coffee, coming back the next day) — none of which
    // is time the Agent spent working. A degenerate turn with no Request has an
    // empty startTs and counts as 0.
    // Note this uses a different convention from the Session's cumulative elapsed
    // time on the Chat page: that one only accumulates user turns (compaction
    // after a turn ends doesn't count toward the turn).
    const elapsedMs = tasks.reduce((sum, t) => {
      const span = Date.parse(t.endTs) - Date.parse(t.startTs);
      return sum + (Number.isFinite(span) ? Math.max(0, span) : 0);
    }, 0);
    // Tool wall time per turn: the union of that turn's execution intervals, so tools running
    // in parallel are counted once. `llmMs` is already accumulated per turn as each Request
    // ends, so the two components need no second pass here.
    const toolIntervalsByTask = new Map<number, Array<[number, number]>>();
    for (const span of toolSpans) {
      const interval = toolExecutionInterval(span);
      if (interval === null) continue;
      const list = toolIntervalsByTask.get(span.taskIndex);
      if (list === undefined) toolIntervalsByTask.set(span.taskIndex, [interval]);
      else list.push(interval);
    }
    for (const t of tasks) t.toolMs = mergedIntervalMs(toolIntervalsByTask.get(t.taskIndex) ?? []);
    // Both global figures are the sum of the per-turn figures, the same convention `elapsedMs`
    // follows above, so a reader adding up the turn cards lands on the totals.
    const apiMs = tasks.reduce((sum, t) => sum + t.llmMs, 0);
    const toolMs = tasks.reduce((sum, t) => sum + t.toolMs, 0);
    const cost = pricing !== null ? tasks.reduce((sum, t) => sum + (t.cost ?? 0), 0) : undefined;
    return {
      elapsedMs,
      apiMs,
      toolMs,
      ...(cost !== undefined ? { cost, costParts } : {}),
      ...(modelContextWindow !== undefined ? { modelContextWindow } : {}),
      requests,
      tasks,
      toolCalls,
      modelSegments,
      toolSpans,
      otherSpans,
      reconnectCount,
      compactionCount,
      usageTrend,
    };
  }

  /**
   * Agent-level browsing, served from the trace-file index (one mtime-gated reconcile,
   * then pure DB — no directory walks, no head-reads). Without `paging`: the legacy full
   * drill-down (newest first: Agent -> date -> Session -> Trace files; sizes are the
   * index's last observed values). With `paging`: session-group-centric — Sessions
   * ordered by id descending (ids embed a timestamp, so that is reverse chronological),
   * optionally filtered to one sidebar `category` — every Session is listed whichever
   * client created it — and only the returned slice gets per-file `fs.stat` for
   * fresh sizes (written back to the index).
   */
  async agentTraces(
    projectId: string,
    agentId: string,
    paging?: { offset: number; limit: number } | null,
    opts: { category?: SessionCategory } = {},
  ): Promise<AgentTracesResponse> {
    await this.index.reconcileAgent(projectId, agentId);
    const files = this.store.listFilesByAgent(projectId, agentId);
    if (paging) return this.agentTracesPage(projectId, agentId, files, paging, opts);
    const byDate = new Map<string, Map<string, { index: number; sizeBytes: number }[]>>();
    for (const f of files) {
      const sessions =
        byDate.get(f.date) ?? new Map<string, { index: number; sizeBytes: number }[]>();
      const list = sessions.get(f.sessionId) ?? [];
      list.push({ index: f.fileIndex, sizeBytes: f.sizeBytes });
      sessions.set(f.sessionId, list);
      byDate.set(f.date, sessions);
    }
    return {
      dates: [...byDate.keys()]
        .sort()
        .reverse()
        .map((date) => ({
          date,
          // session_id embeds a timestamp, so reverse lexicographic order is reverse chronological order.
          sessions: [...byDate.get(date)!.entries()]
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([sessionId, list]) => ({
              sessionId,
              files: list.sort((a, b) => a.index - b.index),
            })),
        })),
    };
  }

  /**
   * Classification (no IO): the listing marks come exactly from the DB row; the source comes
   * from the shared sources registry, else from the Session's registration-time facts
   * (trace_sessions — the reconciler head-read its earliest shard once when the file
   * first appeared, so by listing time every indexed Session is classified exactly), a head
   * without one read with the row's client. Null for a `subagent` or `company` Session, which
   * is in no category (listCategory) and so not in this listing.
   */
  private classify(
    sessionId: string,
    row: SessionRow | undefined,
    facts: TraceSessionRow | undefined,
  ): TraceSessionFacts | null {
    // The registry's answer wins — it can be fresher (subagent registration happens at spawn,
    // before any reconcile); else the stored facts, once their head was read.
    const known = this.sources?.get(sessionId);
    const recorded = known !== undefined ? known : facts?.metaRead ? facts.source : undefined;
    const source = recorded === undefined ? undefined : readRecordedSource(recorded, row?.client);
    const category = listCategory(source, listingMarksOf(row ?? {}));
    if (category === null) return null;
    return { category, workspace: row?.workspace ?? facts?.workspace ?? "" };
  }

  /** The paginated listing behind agentTraces: pure index reads; per-file stat only for the returned slice (sizes written back). */
  private async agentTracesPage(
    projectId: string,
    agentId: string,
    files: TraceFileRow[],
    paging: { offset: number; limit: number },
    opts: { category?: SessionCategory },
  ): Promise<AgentTracesResponse> {
    const bySession = new Map<string, TraceFileRow[]>();
    for (const f of files) {
      const list = bySession.get(f.sessionId) ?? [];
      list.push(f);
      bySession.set(f.sessionId, list);
    }
    // One indexed query per source: the Agent's DB rows (title / archived / workspace /
    // client) and the registration-time facts.
    const rows = new Map(
      (this.sessions?.listByAgent(projectId, agentId) ?? []).map((r) => [r.sessionId, r]),
    );
    const factsBySession = new Map(
      this.store.listSessionsByAgent(projectId, agentId).map((r) => [r.sessionId, r]),
    );
    const ids = [...bySession.keys()].sort((a, b) => b.localeCompare(a));
    // Classify every group once; the same result drives the category filter, the
    // counts AND the returned fields, so a row can never appear in a bucket its own
    // `category` denies. Every Session is listed whichever client created it, but a subagent
    // or company Session, which no category holds.
    const counts: SessionCategoryCounts = { active: 0, archived: 0 };
    const workspaceCounts: Record<string, SessionCategoryCounts> = {};
    const factsById = new Map<string, TraceSessionFacts>();
    const visible: string[] = [];
    for (const id of ids) {
      const facts = this.classify(id, rows.get(id), factsBySession.get(id));
      if (facts === null) continue;
      factsById.set(id, facts);
      visible.push(id);
      counts[facts.category] += 1;
      const ws = (workspaceCounts[facts.workspace] ??= { active: 0, archived: 0 });
      ws[facts.category] += 1;
    }
    const filtered =
      opts.category === undefined
        ? visible
        : visible.filter((id) => factsById.get(id)!.category === opts.category);
    const page = filtered.slice(paging.offset, paging.offset + paging.limit);
    const sessions: AgentTraceSessionEntry[] = [];
    for (const sessionId of page) {
      const shard = bySession.get(sessionId)!.sort((a, b) => a.fileIndex - b.fileIndex);
      // Fresh sizes for the returned page only (an actively-appended shard grows without
      // moving any directory mtime): bounded metadata stats, written back to the index.
      const withSize = await Promise.all(
        shard.map(async (f) => {
          let sizeBytes = f.sizeBytes;
          try {
            sizeBytes = (await fs.stat(traceFilePath(this.root, f))).size;
            if (sizeBytes !== f.sizeBytes) {
              this.store.updateFileSize(projectId, agentId, sessionId, f.fileIndex, sizeBytes);
            }
          } catch {
            /* Vanished mid-request: serve the last observed size; the next reconcile settles the rows. */
          }
          return { index: f.fileIndex, date: f.date, sizeBytes };
        }),
      );
      const facts = factsById.get(sessionId)!;
      // Title: DB row first (?? sends both "no row" and "row with NULL title" onward);
      // else the registration-time first-prompt fallback stored in trace_sessions.
      const title = rows.get(sessionId)?.title ?? factsBySession.get(sessionId)?.title ?? undefined;
      sessions.push({
        sessionId,
        ...(title !== undefined ? { title } : {}),
        category: facts.category,
        workspace: facts.workspace,
        files: withSize,
      });
    }
    return { dates: [], sessions, totalSessions: filtered.length, counts, workspaceCounts };
  }

  private async readFileByIndex(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<AmspRecord[]> {
    const file = await this.locateByIndex(projectId, agentId, sessionId, index);
    return readTraceTolerant(file.path);
  }

  private async locateByIndex(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<LocatedFile> {
    const files = await this.locateAll(projectId, agentId, sessionId);
    const file = files.find((f) => f.index === index);
    if (!file) {
      throw new HttpError(
        404,
        "trace_not_found",
        `This Session has no Trace file with index ${index}.`,
      );
    }
    return file;
  }

  /** Raw bytes of the Trace file at the given index (export/download: the file is served verbatim). */
  async readFileRaw(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<Buffer> {
    const file = await this.locateByIndex(projectId, agentId, sessionId, index);
    return fs.readFile(file.path);
  }

  /**
   * Imports an uploaded Trace file (raw JSONL content). Validates the content itself —
   * parseable JSONL whose first record is a `session_meta` carrying a filename-safe
   * `session_id` (400 invalid_trace otherwise) — then writes it under the Agent's traces
   * directory as a **new Session**: a session id the Agent already has is rejected with
   * 409 `trace_session_exists` (splicing a further index into an existing Session would
   * corrupt its concatenated transcript, silently become its resume point, and could
   * collide with a live Writer's rotation), so the imported file is always index 1. The
   * date dir comes from the first record's timestamp (falling back to now), formatted as
   * a **local** date — the same convention as core's Trace Writer — so an export →
   * import round-trip lands in the same date dir on non-UTC servers.
   */
  async importTraceFile(
    projectId: string,
    agentId: string,
    content: string,
  ): Promise<TraceImportResponse> {
    const invalid = (message: string) => new HttpError(400, "invalid_trace", message);
    let records: AmspRecord[];
    try {
      // Strict parse: import is the gate for user-supplied files, so a malformed middle
      // line is reported as 400 rather than silently dropped (read paths skip it instead).
      records = parseTraceLines(content, { onMalformed: "throw" });
    } catch {
      throw invalid("The file is not valid Trace JSONL.");
    }
    if (records.length === 0) throw invalid("The file contains no Trace records.");
    const first = records[0]!;
    if (!isSessionMeta(first))
      throw invalid("The first record of a Trace file must be session_meta.");
    // The payload type declares session_id: string, but the value came from user-supplied JSON —
    // re-check the runtime shape before it becomes part of a filename.
    const sessionId: unknown = (first.payload as { session_id?: unknown }).session_id;
    if (typeof sessionId !== "string" || !IMPORT_SESSION_ID_RE.test(sessionId)) {
      throw invalid("session_meta carries a missing or invalid session_id.");
    }
    const ts = Date.parse(first.timestamp);
    const date = formatLocalDate(Number.isNaN(ts) ? new Date() : new Date(ts));
    // Normalize to exactly one trailing newline (the JSONL convention the writer follows).
    const body = content.replace(/\n+$/, "") + "\n";
    const { skipped } = await this.importSessions(projectId, agentId, [
      { sessionId, files: [{ date, index: 1, body }] },
    ]);
    if (skipped.length > 0) {
      throw new HttpError(
        409,
        "trace_session_exists",
        `A Session with id ${sessionId} already exists here; a duplicate Trace cannot be imported.`,
      );
    }
    return { sessionId, index: 1, date };
  }

  /**
   * Lands Sessions' Trace files in the Agent's traces/<date>/ under their own indexes and
   * registers each once as a Session of this Agent. A Session id is the identity everywhere —
   * the sessions table keys on it, the frontend dedupes rows by it, /chat/:sessionId routes by
   * it — so one whose id is anywhere in the install is skipped: a second copy would be a Session
   * nothing could own.
   */
  async importSessions(
    projectId: string,
    agentId: string,
    sessions: readonly ImportedSession[],
  ): Promise<{ imported: number; skipped: string[] }> {
    // One forced pass for the whole set: the index is never the authority for absence.
    await this.index.reconcileAgent(projectId, agentId, { force: true });
    const approvalMode = (await this.importedApproval?.(projectId)) ?? "always-ask";
    const skipped: string[] = [];
    for (const { sessionId, files } of sessions) {
      const taken =
        this.store.listFilesBySession(projectId, agentId, sessionId).length > 0 ||
        this.sessions?.findById?.(sessionId);
      if (taken || !(await this.writeShards(projectId, agentId, sessionId, files))) {
        skipped.push(sessionId);
        continue;
      }
      // Write-time registration, from the bytes in hand (no re-read). The earliest shard goes
      // last: the Session's facts are the ones its head names.
      for (const file of [...files].sort((a, b) => b.index - a.index)) {
        this.index.registerImportedFile({
          projectId,
          agentId,
          sessionId,
          fileIndex: file.index,
          date: file.date,
          sizeBytes: Buffer.byteLength(file.body, "utf8"),
          records: parseTraceLines(file.body),
        });
      }
      this.indexImportedSession(projectId, agentId, sessionId, approvalMode);
    }
    return { imported: sessions.length - skipped.length, skipped };
  }

  /** Writes one Session's shards whole or not at all; false when one exists (`wx`: one racer wins). */
  private async writeShards(
    projectId: string,
    agentId: string,
    sessionId: string,
    files: ImportedSession["files"],
  ): Promise<boolean> {
    const written: string[] = [];
    try {
      for (const { date, index, body } of files) {
        const dir = path.join(tracesDir(this.root, projectId, agentId), date);
        await fs.mkdir(dir, { recursive: true });
        const file = path.join(dir, formatTraceFileName(sessionId, index));
        await fs.writeFile(file, body, { encoding: "utf8", flag: "wx" });
        written.push(file);
      }
      return true;
    } catch (err) {
      await Promise.all(written.map((file) => fs.rm(file, { force: true }).catch(() => {})));
      if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw err;
    }
  }

  /**
   * Registers an imported Trace as a **Session of the receiving Agent**, from the facts the
   * registration above just head-read (no second parse).
   *
   * Without this the import produced a Trace file and nothing else: the conversation list is
   * served straight from the sessions table, so an imported Trace stayed invisible unless
   * "show CLI sessions" was on — that filter adopts Sessions this server never created, and
   * a file the user deliberately imported is not one of those. Hence `client: "web"`: an
   * imported conversation is a conversation of this install.
   *
   * `approvalMode` is the Project's (a Trace does not record one); a subagent's Session has none
   * of its own and runs under its parent's. The origin is recorded in the shared registry so the
   * row lands in the right sidebar category. Facts too old or too broken to name a model are skipped rather than inserted
   * half-formed — the Trace file itself is already written and readable either way.
   */
  private indexImportedSession(
    projectId: string,
    agentId: string,
    sessionId: string,
    approvalMode: ApprovalMode,
  ): void {
    const sessions = this.sessions;
    if (!sessions) return;
    const facts = this.store.getSession(sessionId);
    if (!facts?.metaRead || facts.provider === null || facts.modelId === null) return;
    this.sources?.set(sessionId, facts.source);
    const createdAt = sessionIdCreatedAt(sessionId) ?? facts.firstTs ?? new Date().toISOString();
    sessions.insertOrIgnore?.({
      sessionId,
      projectId,
      agentId,
      provider: facts.provider,
      modelId: facts.modelId,
      workspace: facts.workspace,
      approvalMode: facts.source === "subagent" ? "allow-all" : approvalMode,
      title: facts.title,
      client: "web",
      hasTrace: true,
      createdAt,
      // Nothing has run here yet: the imported conversation reads as last-active when it
      // was created, until it is resumed on this install.
      lastActiveAt: createdAt,
    });
  }
}
