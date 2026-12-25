/**
 * Structured data types for the CLI `Transcript` model.
 *
 * Uses the actual AMSP record/payload types from `@prismshadow/penguin-core` and server DTO
 * types from `@prismshadow/penguin-server/api` without inventing a new wire protocol.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  BackgroundTaskDone,
  CompactionHandoff,
  CompactionMode,
  CompactionReason,
  ErrorCode,
  HookDecision,
  McpServerConnectResult,
  MessageOrigin,
  SessionSource,
  StopReason,
  TextSender,
  ThinkingLevelName,
  ToolCallPayload,
  ToolStatus,
} from "@prismshadow/penguin-core";
import type {
  ApprovalReason,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";

import type { GoalOutcomeStatus, ReconnectStatus } from "./shared.js";
import type { ToolCommandOutcome, ToolMetricResult } from "./tool-result-facts.js";
import type { TaskUsageSummary, UsageSnapshot } from "./usage.js";

/** Model reference reported by `session_meta` or `session_update`. */
export interface SessionModelInfo {
  provider: string;
  modelId: string;
}

/** Session metadata last observed on `session_meta` / `session_update`. */
export interface TranscriptSessionMeta {
  sessionId?: string;
  model?: SessionModelInfo;
  nextModel?: SessionModelInfo;
  workspace?: string;
  agentState?: string;
  source?: SessionSource;
  thinkingLevel?: ThinkingLevelName;
}

/** Goal run lifecycle status. */
export type GoalStatus = "active" | GoalOutcomeStatus;

/** Current goal-mode state maintained from `GoalServerEvent`s and `goal` hook records. */
export interface GoalProgressState {
  status: GoalStatus;
  objective: string;
  round: number;
  used: number;
  /** Token budget (`-1` when joined mid-goal without a known budget). */
  budget: number;
}

/** An unresolved tool approval awaiting a user decision (main session or nested subagent). */
export interface PendingApproval {
  /** Lookup key: `callKey(toolCallId, origin)`. */
  key: string;
  toolCallId: string;
  /** Compact pairing tag (`tool-xxx` or `agent-yyy-tool-xxx`). */
  tag: string;
  /** Nested subagent origin chain, absent for main-session approvals. */
  origin?: readonly MessageOrigin[];
  /** Complete AMSP `tool_call` record awaiting approval. */
  toolCall: AmspRecord<ToolCallPayload>;
  /** Single-line preview from `tool-render.ts`. */
  preview: string;
  /** Bounded multi-line payload preview for file tools (`renderFileToolApprovalPayload`). */
  filePayload: string | null;
  /** Policy/mode reason attached by the server, when present. */
  reason?: ApprovalReason;
}

export interface UserTextEntry {
  kind: "user_text";
  id: number;
  text: string;
  sender?: TextSender;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface UserSteeringEntry {
  kind: "user_steering";
  id: number;
  /** Inner user message with `[user_steering]` markers stripped. */
  text: string;
  /** Lightweight placeholder entries (never raw base64 payloads) matching `imageCount`. */
  images?: string[];
  imageCount?: number;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface UserImageEntry {
  kind: "user_image";
  id: number;
  imageUrl: string;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface BackgroundNoticeEntry {
  kind: "background_notice";
  id: number;
  done: BackgroundTaskDone;
  /** Display body after the `[background_task_done]` block. */
  body: string;
  rawText: string;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface ModelSwitchEntry {
  kind: "model_switch";
  id: number;
  tracePath?: string;
  prevProvider?: string;
  prevModelId?: string;
  atMs?: number;
}

export interface ThinkingEntry {
  kind: "thinking";
  id: number;
  text: string;
  streaming: boolean;
  /** Effective thinking level from the enclosing `request_begin`, when known. */
  level?: ThinkingLevelName;
  origin?: readonly MessageOrigin[];
  startedAtMs?: number;
  completedAtMs?: number;
  durationMs?: number;
}

export interface AssistantTextEntry {
  kind: "assistant_text";
  id: number;
  /** Raw assistant text (accumulated from partials, replaced by complete record). */
  text: string;
  /** Terminal-safe fallback text with `a2ui` blocks rendered via `A2uiStreamFilter` / `toFallbackMarkdown`. */
  displayText: string;
  streaming: boolean;
  origin?: readonly MessageOrigin[];
  atMs?: number;
  /** Settled per-turn duration (ms) from server event timestamps, stamped on the turn's completed final answer. */
  turnDurationMs?: number;
}

export interface ToolCallEntry {
  kind: "tool_call";
  id: number;
  toolCallId: string;
  /** Compact pairing tag (`tool-xxx` or `agent-yyy-tool-xxx`). */
  tag: string;
  origin?: readonly MessageOrigin[];
  name: string;
  argumentsText: string;
  /** Readable preview from `renderPartialToolCall`, or null while awaiting description/path. */
  preview: string | null;
  callStreaming: boolean;
  callComplete: boolean;
  /** True when the output arrived without a preceding call (e.g. `--tail` cutoff or mid-stream join). */
  outputOnly?: true;
  /** Bounded retained tool output (head + tail when `outputTruncated` is true). */
  output: string;
  /** True when retained `output` was truncated to fit `maxToolOutputChars`. */
  outputTruncated: boolean;
  /** Original character length of the tool output before bounding (present when `outputTruncated`). */
  outputTotalChars?: number;
  /** Characters omitted from retained `output` (present when `outputTruncated`). */
  outputOmittedChars?: number;
  /** Total line count of the original tool output (present when `outputTruncated`). */
  outputTotalLines?: number;
  /** Number of retained head lines before the omitted middle (present when `outputTruncated`). */
  outputHeadLines?: number;
  /** Number of images carried by the tool output (0 when none). */
  imageCount: number;
  /** Lightweight placeholder entries matching `imageCount` (never retains raw base64 payloads). */
  images?: string[];
  outputStreaming: boolean;
  outputComplete: boolean;
  outputStatus?: ToolStatus;
  /** True for `edit_file` / `write_file`, whose output lines carry git-style diffs. */
  isDiffOutput: boolean;
  decision?: ApprovalDecision;
  approvalPending: boolean;
  approvalReason?: ApprovalReason;
  /** Bound direct child Session id for `run_subagent` calls when child records arrive. */
  subagentSessionId?: string;
  startedAtMs?: number;
  completedAtMs?: number;
  durationMs?: number;
  /** Server timestamp (ms) of `approval_decision("allow")`, when observed. */
  approvedAtMs?: number;
  /** Server timestamp (ms) of post-approval `partial_tool_call_output.start`, when observed. */
  executionStartedAtMs?: number;
  /** Server timestamp (ms) of terminal `tool_call_output`, when observed. */
  executionCompletedAtMs?: number;
  /** Runtime execution span (ms) from post-approval start to settlement (excludes arg streaming & approval wait). */
  executionDurationMs?: number;
  /** Structured command outcome metadata when provided by core/server (never scraped from stdout). */
  command?: ToolCommandOutcome;
  /** Verified tool-specific result counts (file read/write/edit, search), omitted when unconfirmed. */
  resultMetrics?: ToolMetricResult;
}

/** Standalone subagent entry emitted when child records arrive without an unbound `run_subagent` call. */
export interface SubagentEntry {
  kind: "subagent";
  id: number;
  sessionId: string;
  origin: readonly MessageOrigin[];
}

export interface CompactionEntry {
  kind: "compaction";
  id: number;
  mode: CompactionMode;
  reason: CompactionReason;
  running: boolean;
  context?: number;
  turns?: number;
  status?: StopReason;
  errorCode?: ErrorCode;
  errorMessage?: string;
  degraded?: { room: boolean };
  handoff?: CompactionHandoff;
  /** Raw summary draft streamed during compaction (cleared if compaction degrades or fails). */
  summaryText?: string;
  /** Raw thinking text streamed during compaction. */
  thinkingText?: string;
  /** Tokens consumed by this compaction, when any. */
  tokensUsed?: number;
  /** Session total tokens after compaction, when `tokensUsed` is present. */
  totalTokensAfter?: number;
  origin?: readonly MessageOrigin[];
  startedAtMs?: number;
  completedAtMs?: number;
  durationMs?: number;
}

export interface McpConnectEntry {
  kind: "mcp_connect";
  id: number;
  servers: readonly string[];
  running: boolean;
  status?: StopReason;
  results?: readonly McpServerConnectResult[];
  failures?: ReadonlyArray<{ server: string; error: string }>;
  origin?: readonly MessageOrigin[];
  startedAtMs?: number;
  completedAtMs?: number;
  durationMs?: number;
}

export interface ReconnectEntry {
  kind: "reconnect";
  id: number;
  status: ReconnectStatus;
  attempt: number;
  retrying: boolean;
  gaveUp: boolean;
  errorCode?: ErrorCode;
  errorMessage?: string;
  retryInMs?: number;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface LlmErrorEntry {
  kind: "llm_error";
  id: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  attempt?: number;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface AbortEntry {
  kind: "abort";
  id: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  reason?: string | null;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface HookEntry {
  kind: "hook";
  id: number;
  hook: "stop" | "pre_tool_use" | "user_prompt";
  name: string;
  decision?: HookDecision;
  reason?: string;
  output?: Record<string, string | number | boolean>;
  origin?: readonly MessageOrigin[];
  atMs?: number;
}

export interface GoalRoundEntry {
  kind: "goal_round";
  id: number;
  round: number;
  used: number;
  budget: number;
}

export interface GoalFinishedEntry {
  kind: "goal_finished";
  id: number;
  outcome: GoalOutcomeStatus;
  rounds: number;
  used: number;
  budget?: number;
}

export interface TaskStatsEntry {
  kind: "task_stats";
  id: number;
  usage: TaskUsageSummary;
}

export interface NoticeEntry {
  kind: "notice";
  id: number;
  noticeKind: "resync" | "info";
  text: string;
}

export type TranscriptEntry =
  | UserTextEntry
  | UserSteeringEntry
  | UserImageEntry
  | BackgroundNoticeEntry
  | ModelSwitchEntry
  | ThinkingEntry
  | AssistantTextEntry
  | ToolCallEntry
  | SubagentEntry
  | CompactionEntry
  | McpConnectEntry
  | ReconnectEntry
  | LlmErrorEntry
  | AbortEntry
  | HookEntry
  | GoalRoundEntry
  | GoalFinishedEntry
  | TaskStatsEntry
  | NoticeEntry;

/** Options for constructing a `Transcript`. */
export interface TranscriptOptions {
  /** Initial Session id (used for in-place model-switch handoff detection). */
  sessionId?: string;
  /** Maximum retained characters per tool call output (defaults to 64 KiB). */
  maxToolOutputChars?: number;
  /** Optional monotonic clock (ms) for live tool metrics (defaults to `performance.now`). */
  now?: () => number;
  /** Silence threshold (ms) before a running tool transitions to `"quiet"` (defaults to 5000ms). */
  toolQuietThresholdMs?: number;
  /** Post-reconnect guard window (ms) suppressing burst rate calculation (defaults to 250ms). */
  reconnectRateGuardMs?: number;
}

/** Options for `Transcript.loadHistory`. */
export interface TranscriptLoadHistoryOptions {
  /** Session id for in-place model-switch handoff detection ahead of `session_meta`. */
  sessionId?: string;
  /** Keep only the last `tail` records for display while still tracking prior compaction and tool-name context. */
  tail?: number;
  /** True when history ends inside an active legacy run (keeps current task usage open instead of settling baseline). */
  activeRun?: boolean;
}

/** Immutable-view snapshot of live Session state tracked by `Transcript`. */
export interface TranscriptState {
  readonly version: number;
  readonly session: Readonly<TranscriptSessionMeta>;
  readonly status: SessionStatus;
  readonly entries: readonly TranscriptEntry[];
  readonly usage: UsageSnapshot;
  readonly lastTaskUsage: TaskUsageSummary | null;
  /** Local-clock anchor (epoch ms) for the active turn's live elapsed display; null when idle or untimed. */
  readonly activeTurnStartedAtMs: number | null;
  readonly pendingApprovals: ReadonlyMap<string, PendingApproval>;
  readonly goal: GoalProgressState | null;
  readonly pendingSteering: readonly PendingSteeringInfo[];
  readonly returnedSteering: readonly PendingSteeringInfo[];
  readonly pendingFollowUps: readonly PendingFollowUpInfo[];
  readonly subagentRuntime: readonly SubagentRuntimeInfo[];
  readonly resynced: boolean;
}

/** Listener invoked whenever `Transcript` state changes. */
export type TranscriptListener = () => void;
