/**
 * The traces mechanisms: what a node may require, declared apart from what implements it.
 */
import type {
  ContextFileShare,
  ContextToolShare,
  SessionCategory,
  SessionCategoryCounts,
  SessionContextParts,
  TracePosition,
} from "@prismshadow/penguin-library-session/contract";
import type {
  AgentTraceDateGroup,
  AgentTraceFileRef,
  AgentTraceSessionEntry,
  AgentTraceSessionFile,
  AgentTraceSessionGroup,
  AgentTracesResponse,
  CostParts,
  HistoryFileFact,
  HistoryFileKey,
  HistoryHave,
  HistoryHeldRange,
  HistoryLinesEvent,
  HistoryLinesFrame,
  HistoryLinesWindow,
  HistoryMessage,
  HistoryNamedFiles,
  HistoryPage,
  HistoryPartFrame,
  HistoryProgress,
  HistoryRecords,
  HistorySegment,
  HistoryStreamError,
  HistoryStreamEvent,
  HistoryStub,
  HistoryWindowPart,
  MessagesLiveTail,
  MessagesPageInfo,
  MessagesResponse,
  RequestSpan,
  ToolCallSpan,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceFileInfo,
  TraceImportRequest,
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TraceTaskStats,
  TraceToolSpan,
  UsageTrendPointInTrace,
} from "./types.js";
export type {
  AgentTraceDateGroup,
  AgentTraceFileRef,
  AgentTraceSessionEntry,
  AgentTraceSessionFile,
  AgentTraceSessionGroup,
  AgentTracesResponse,
  CostParts,
  HistoryFileFact,
  HistoryFileKey,
  HistoryHave,
  HistoryHeldRange,
  HistoryLinesEvent,
  HistoryLinesFrame,
  HistoryLinesWindow,
  HistoryMessage,
  HistoryNamedFiles,
  HistoryPage,
  HistoryPartFrame,
  HistoryProgress,
  HistoryRecords,
  HistorySegment,
  HistoryStreamError,
  HistoryStreamEvent,
  HistoryStub,
  HistoryWindowPart,
  MessagesLiveTail,
  MessagesPageInfo,
  MessagesResponse,
  RequestSpan,
  ToolCallSpan,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceFileInfo,
  TraceImportRequest,
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TraceTaskStats,
  TraceToolSpan,
  UsageTrendPointInTrace,
} from "./types.js";

export type {
  ContextFileShare,
  ContextToolShare,
  SessionCategory,
  SessionCategoryCounts,
  SessionContextParts,
  TracePosition,
} from "@prismshadow/penguin-library-session/contract";
import type { CompactionMode, TaskRunState } from "@prismshadow/amsp";
import type { ElidedBody } from "@prismshadow/penguin-core/interfaces";

import { Interface } from "@prismshadow/penguin-core/kernel";

import type { ApprovalMode, SessionStatus } from "@prismshadow/penguin-library-session";
import type { ErrorDetails } from "@prismshadow/penguin-library-http/errors";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";

import type { TraceFileRow, TraceSessionRow } from "./repos/trace-index.js";
import type { SubagentRoundOutcome } from "./subagent-outcome.js";
import type {
  AbortPayload,
  ApprovalDecisionPayload,
  CompactionBeginPayload,
  CompactionEndPayload,
  ImageUrlPayload,
  InlineDataPayload,
  InlineThinkingPayload,
  McpConnectBeginPayload,
  McpConnectEndPayload,
  AmspRecord,
  AmspPayload,
  PartialTextPayload,
  PartialThinkingPayload,
  PartialToolCallOutputPayload,
  PartialToolCallPayload,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaPayload,
  SubagentPayload,
  TextPayload,
  ThinkingPayload,
  TokenUsagePayload,
  ToolCallOutputPayload,
  ToolCallPayload,
  ToolListReadyPayload,
} from "@prismshadow/penguin-core";

export interface ForkTraceResult {
  sessionId: string;
  createdAt: string;
  /**
   * The model the fork resumes on: the `session_meta` of the shard the cut falls in. Each shard
   * records its own context's model, so a source that switched models mid-way forks onto the
   * model that was serving the selected reply, not the one the source runs on today.
   */
  provider: string;
  modelId: string;
}

export interface HistoryTraceFile {
  agentId: string;
  sessionId: string;
  fileIndex: number;
  path: string;
  /** Inode and device, decimal: an NTFS file id passes 2^53. */
  ino: string;
  dev: string;
  birthtimeMs: number;
  /** Bytes, as the line index last saw the file. */
  size: number;
  /** One past the last `\n`: whole lines end here; an unterminated tail lies beyond. */
  scanned: number;
  /** Each record's first byte and one past its last, by ordinal (trace-line-index.ts). */
  starts: number[];
  ends: number[];
  /** A rotated shard (its Session has a newer one): it never changes again. */
  final: boolean;
}

export interface ImportedSession {
  sessionId: string;
  files: readonly { date: string; index: number; body: string }[];
}

export interface HistoryWindowRead {
  messages: HistoryMessage[];
  sources: RecordSource[];
  /** The window's page facts; absent for the full transcript. */
  page?: Omit<MessagesPageResult, "messages">;
}

export type MessagesPageRequest = (
  { kind: "tail"; limit: number } | { kind: "before"; cursor: MessageCursor; limit: number }
) & {
  /**
   * The window's byte budget as the `history` stream sends its records — images by reference
   * and bodies elided (core's history-elision.ts) — capped at MESSAGES_PAGE_MAX_BYTES. Absent:
   * MESSAGES_PAGE_MAX_BYTES of records with their bodies whole, as `/messages` serves them.
   */
  budget?: number;
};

export interface MessagesPageResult {
  /** The window's records with their `tracePosition`, images still inline (the route references them). */
  messages: AmspRecord[];
  /** Cursor of the window's first unit; absent = the window reaches the beginning. */
  before?: string;
  /** Cumulative stats before the window (earlierTurns = prior.turns). */
  prior: WindowPriorStats;
  /** The units (Tasks) the window holds: the scanner's boundaries from its start on. */
  units: number;
  /** When the window starts partway into a Task (a step cut): when that Task began (ISO). */
  taskStartedAt?: string;
  /**
   * The model of the context the window starts in: the `session_meta` heading the shard its
   * first unit lies in. One shard is one model context, and a window that starts partway into
   * one does not hold that record. Absent for an empty transcript.
   */
  contextModel?: { provider: string; modelId: string };
  /** Agent State directory from the same context's metadata, for memory-change detection. */
  agentState?: string;
}

export interface MessageCursor {
  fileIndex: number;
  ordinal: number;
}

/** Where one returned record was read from. */
export interface RecordSource {
  agentId: string;
  sessionId: string;
  fileIndex: number;
  ordinal: number;
  /**
   * The origin chain the history expansion prepended to the line's own `origin`, outer to
   * inner; null for the Session's own records, which carry a `tracePosition` instead.
   */
  chain: string[] | null;
}

/** Cumulative totals at a point in the trace (all values are "before this point"). */
export interface WindowPriorStats {
  /** Outline entries opened before this point (the Web outline's global numbering offset). */
  turns: number;
  /** Sum of subagent token_usage request totals (all descendant sessions) before this point. */
  subagentTokens: number;
  /** Sum of finished Tasks' elapsed time before this point (the Web's sessionElapsedMs basis). */
  elapsedMs: number;
  /**
   * Sum of finished Tasks' model-API time before this point (the Web's sessionLlmMs basis):
   * paired request spans with the human approval wait deducted, compaction requests excluded —
   * the same scope `elapsedMs` uses, so the component and its total cover the same turns.
   */
  apiMs: number;
  /**
   * Sum of finished Tasks' tool wall time before this point (the Web's sessionToolMs basis):
   * per Task the union of its tool execution intervals, so parallel tools count once. Overlaps
   * `apiMs` when a tool runs on while the model decodes; the two never partition `elapsedMs`.
   */
  toolMs: number;
  /** The last main-session token_usage `session.total` seen before this point (0 = none). */
  sessionTokens: number;
  /** The last main-session NON-compaction token_usage `request.total` before this point (context occupancy basis). */
  contextTokens: number;
}

@Interface()
export abstract class TraceIndexStore {
  abstract upsertFile(row: TraceFileRow): void;
  abstract updateFileSize(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
  ): void;
  abstract getPageStats(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null;
  abstract setPageStats(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    sizeBytes: number,
    pageStats: string,
  ): void;
  /** One shard's marks (trace-marks.ts), as they were stored; null when it has none. */
  abstract getMarks(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): string | null;
  abstract setMarks(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    marks: string | null,
  ): void;
  abstract deleteFile(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
  ): void;
  abstract listFilesByAgent(projectId: string, agentId: string): TraceFileRow[];
  abstract listFilesBySession(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): TraceFileRow[];
  abstract findAgentBySession(projectId: string, sessionId: string): string | null;
  abstract upsertSession(row: TraceSessionRow): void;
  abstract getSession(sessionId: string): TraceSessionRow | null;
  abstract listSessionsByAgent(projectId: string, agentId: string): TraceSessionRow[];
  abstract deleteBySession(sessionId: string): void;
  abstract deleteByAgent(projectId: string, agentId: string): void;
  abstract deleteByProject(projectId: string): void;
}

/** TraceIndex: the mechanism TraceIndexService implements. */
@Interface()
export abstract class TraceIndex {
  abstract readonly counters: { gateStats: number; dirScans: number; headReads: number };
  abstract reconcileAgent(
    projectId: string,
    agentId: string,
    opts?: { force?: boolean },
  ): Promise<void>;
  abstract reconcileProject(projectId: string, opts?: { force?: boolean }): Promise<void>;
  abstract registerImportedFile(args: {
    projectId: string;
    agentId: string;
    sessionId: string;
    fileIndex: number;
    date: string;
    sizeBytes: number;
    records: AmspRecord[];
  }): void;
  abstract removeSession(projectId: string, agentId: string, sessionId: string): void;
  abstract removeAgent(projectId: string, agentId: string): void;
  abstract removeProject(projectId: string): void;
}

export interface OwnedSubagent {
  sessionId: string;
  agentId: string | null;
  spawnedAt: string;
  position: string;
  turnKey: string;
  alias: string | null;
  title: string | null;
}

/** A Session that may have spawned a given subagent (Traces.spawnerOf). */
export interface SpawnerCandidate {
  projectId: string;
  agentId: string;
  sessionId: string;
  createdAt: string;
}

/** A direct child its parent still believes running (see TraceService.unsettledSubagents). */
export interface UnsettledSubagent extends SubagentRoundOutcome {
  sessionId: string;
  agentId: string | null;
  /** The handle the parent's latest note names: what the model holds as `subagent_id`. */
  handle: string;
}

/** Traces: the mechanism TraceService implements. */
@Interface()
export abstract class Traces {
  abstract observeShardRead?: ((path: string, bytes: number) => void) | undefined;
  /**
   * The approval mode an imported Session starts on in this Project. The session runtime binds it
   * (SessionService.tracedApproval), since it is assembled on top of this service; without it an
   * imported Session asks.
   */
  abstract importedApproval?: ((projectId: string) => Promise<ApprovalMode>) | undefined;
  abstract spawnerOf(
    child: { sessionId: string; createdAt: string },
    candidates: readonly SpawnerCandidate[],
  ): Promise<string | null>;
  abstract ownedSubagents(parent: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<OwnedSubagent[]>;
  abstract unsettledSubagents(parent: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<UnsettledSubagent[]>;
  /** Whether a Session runs, by its own Trace (amsp `taskRunState`). */
  abstract taskRunState(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<TaskRunState>;
  /** Closes, once per process, the Task a process exit left open in a Session's Trace and its direct children's. */
  abstract sealInterruptedTasks(session: {
    projectId: string;
    agentId: string;
    sessionId: string;
    createdAt: string;
  }): Promise<void>;
  abstract subagentChildren(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<Array<{ sessionId: string; agentId: string | null; spawnedAt: string }>>;
  /** The files the OS refused to remove come back; the rest, and the index rows, are gone. */
  abstract deleteSessionTraces(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<SkippedPath[]>;
  abstract readMessages(
    projectId: string,
    agentId: string,
    sessionId: string,
    opts?: { capped?: boolean },
  ): Promise<HistoryMessage[]>;
  abstract readMessagesPage(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest,
  ): Promise<MessagesPageResult>;
  abstract readHistoryWindow(
    projectId: string,
    agentId: string,
    sessionId: string,
    req: MessagesPageRequest | { kind: "full" },
  ): Promise<HistoryWindowRead>;
  abstract historyTraceFiles(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<HistoryTraceFile[]>;
  abstract forkSessionTrace(
    projectId: string,
    agentId: string,
    sourceSessionId: string,
    position: TracePosition,
    atMs?: number,
  ): Promise<ForkTraceResult>;
  abstract contextBreakdown(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<SessionContextParts>;
  abstract listTraceFiles(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<TraceFileInfo[]>;
  abstract readEvents(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
    offset: number,
    limit: number,
  ): Promise<TraceEventsResponse>;
  abstract readTraceImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    fileIndex: number,
    ordinal: number,
    slot: number | undefined,
  ): Promise<{ mime: string; bytes: Buffer }>;
  /** A user image the Session recorded by reference, by its scratchpad file name (`trace-image?name=`). */
  abstract readScratchpadImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    name: string,
  ): Promise<{ mime: string; bytes: Buffer }>;
  abstract findStreamImage(
    projectId: string,
    agentId: string,
    sessionId: string,
    hint: { sessionId: string; timestamp: string },
    digest: string,
  ): Promise<{ mime: string; bytes: Buffer } | null>;
  abstract analyze(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<TraceAnalysisResponse>;
  /**
   * The same analysis of one Trace file's records read elsewhere — a machine's file from the
   * hub's copy (machines/history-routes.ts) — priced with `projectId`'s rates.
   */
  abstract analyzeRecords(
    projectId: string,
    messages: readonly AmspRecord[],
  ): Promise<TraceAnalysisResponse>;
  abstract agentTraces(
    projectId: string,
    agentId: string,
    paging: { offset: number; limit: number } | null,
    opts?: { category?: SessionCategory },
  ): Promise<AgentTracesResponse>;
  abstract readFileRaw(
    projectId: string,
    agentId: string,
    sessionId: string,
    index: number,
  ): Promise<Buffer<ArrayBufferLike>>;
  abstract importTraceFile(
    projectId: string,
    agentId: string,
    content: string,
  ): Promise<TraceImportResponse>;
  abstract importSessions(
    projectId: string,
    agentId: string,
    sessions: readonly ImportedSession[],
  ): Promise<{ imported: number; skipped: string[] }>;
}
