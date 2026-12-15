/**
 * Internal mutable state bag for one `Transcript` scope (main Session or nested subagent).
 *
 * Plain data fields shared directly between `index.ts`, `model-reducer.ts`, and
 * `event-reducer.ts` without extra abstraction layers.
 */
import type { ApprovalDecision, MessageOrigin } from "@prismshadow/penguin-core";
import type {
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";

import type { A2uiStreamFilter } from "../a2ui-stream.js";
import { CompactionSpanTracker, normalizeOrigin } from "./shared.js";
import { SpeedTracker } from "./speed.js";
import { ToolMetricsTracker } from "./tool-metrics.js";
import { DEFAULT_MAX_TOOL_OUTPUT_CHARS, type StreamingToolOutput } from "./tool-output.js";
import {
  createTurnTimingState,
  resetTurnTimingState,
  type TurnTimingState,
} from "./turn-timing.js";
import type {
  AssistantTextEntry,
  CompactionEntry,
  GoalProgressState,
  McpConnectEntry,
  PendingApproval,
  ReconnectEntry,
  ThinkingEntry,
  ToolCallEntry,
  TranscriptEntry,
  TranscriptOptions,
  TranscriptSessionMeta,
  UserSteeringEntry,
} from "./types.js";
import { UsageTracker, type TaskUsageSummary } from "./usage.js";

export interface PendingDecisionRecord {
  readonly decision: ApprovalDecision;
  readonly atMs?: number;
}

export interface TranscriptScope {
  readonly originPrefix: readonly MessageOrigin[] | undefined;
  readonly isNested: boolean;
  readonly maxToolOutputChars: number;
  readonly now: () => number;
  readonly customNow: (() => number) | undefined;
  readonly toolQuietThresholdMs: number | undefined;
  readonly reconnectRateGuardMs: number | undefined;

  nextEntryId: number;
  sessionMeta: TranscriptSessionMeta;
  sessionStatus: SessionStatus;
  entries: TranscriptEntry[];
  readonly usage: UsageTracker;
  readonly speed: SpeedTracker;
  readonly toolMetrics: ToolMetricsTracker;
  readonly turn: TurnTimingState;
  lastTaskUsage: TaskUsageSummary | null;
  readonly pendingApprovals: Map<string, PendingApproval>;
  goal: GoalProgressState | null;
  readonly emittedGoalRounds: Set<number>;
  lastGoalFinishedKey: string | null;

  pendingSteering: PendingSteeringInfo[];
  returnedSteering: PendingSteeringInfo[];
  pendingFollowUps: PendingFollowUpInfo[];
  subagentRuntime: SubagentRuntimeInfo[];
  resynced: boolean;

  readonly compactionSpans: CompactionSpanTracker;
  readonly describedTools: Set<string>;
  readonly toolCalls: Map<string, ToolCallEntry>;
  readonly toolNames: Map<string, string>;
  readonly toolOutputBuffers: Map<string, StreamingToolOutput>;
  readonly seededByApproval: Set<string>;
  readonly pendingDecisions: Map<string, PendingDecisionRecord>;

  openText: AssistantTextEntry | null;
  openTextFilter: A2uiStreamFilter | null;
  pendingText: AssistantTextEntry | null;

  openThinking: ThinkingEntry | null;
  pendingThinking: ThinkingEntry | null;

  openSteering: UserSteeringEntry | null;
  openCompaction: CompactionEntry | null;
  openMcpConnect: McpConnectEntry | null;
  pendingReconnect: ReconnectEntry | null;
}

export function createTranscriptScope(
  opts: TranscriptOptions,
  originPrefix?: readonly MessageOrigin[],
): TranscriptScope {
  const normalizedOrigin = normalizeOrigin(originPrefix);
  const now = opts.now ?? (() => performance.now());
  return {
    originPrefix: normalizedOrigin,
    isNested: normalizedOrigin !== undefined,
    maxToolOutputChars: opts.maxToolOutputChars ?? DEFAULT_MAX_TOOL_OUTPUT_CHARS,
    now,
    customNow: opts.now,
    toolQuietThresholdMs: opts.toolQuietThresholdMs,
    reconnectRateGuardMs: opts.reconnectRateGuardMs,

    nextEntryId: 1,
    sessionMeta: opts.sessionId !== undefined ? { sessionId: opts.sessionId } : {},
    sessionStatus: "idle",
    entries: [],
    usage: new UsageTracker(),
    speed: new SpeedTracker(),
    toolMetrics: new ToolMetricsTracker({
      ...(normalizedOrigin !== undefined ? { origin: normalizedOrigin } : {}),
      ...(opts.now !== undefined ? { now: opts.now } : {}),
      ...(opts.toolQuietThresholdMs !== undefined
        ? { quietThresholdMs: opts.toolQuietThresholdMs }
        : {}),
      ...(opts.reconnectRateGuardMs !== undefined
        ? { reconnectGuardMs: opts.reconnectRateGuardMs }
        : {}),
    }),
    turn: createTurnTimingState(),
    lastTaskUsage: null,
    pendingApprovals: new Map(),
    goal: null,
    emittedGoalRounds: new Set(),
    lastGoalFinishedKey: null,

    pendingSteering: [],
    returnedSteering: [],
    pendingFollowUps: [],
    subagentRuntime: [],
    resynced: false,

    compactionSpans: new CompactionSpanTracker(),
    describedTools: new Set(),
    toolCalls: new Map(),
    toolNames: new Map(),
    toolOutputBuffers: new Map(),
    seededByApproval: new Set(),
    pendingDecisions: new Map(),

    openText: null,
    openTextFilter: null,
    pendingText: null,

    openThinking: null,
    pendingThinking: null,

    openSteering: null,
    openCompaction: null,
    openMcpConnect: null,
    pendingReconnect: null,
  };
}

export function nextScopeEntryId(scope: TranscriptScope): number {
  return scope.nextEntryId++;
}

export function removeScopeEntry(scope: TranscriptScope, target: TranscriptEntry): void {
  const idx = scope.entries.lastIndexOf(target);
  if (idx !== -1) scope.entries.splice(idx, 1);
}

export function resetTranscriptScope(scope: TranscriptScope, sessionId?: string): void {
  scope.nextEntryId = 1;
  scope.sessionMeta = sessionId !== undefined ? { sessionId } : {};
  scope.sessionStatus = "idle";
  scope.entries = [];
  scope.usage.reset();
  scope.speed.reset();
  scope.toolMetrics.reset();
  resetTurnTimingState(scope.turn);
  scope.lastTaskUsage = null;
  scope.pendingApprovals.clear();
  scope.goal = null;
  scope.emittedGoalRounds.clear();
  scope.lastGoalFinishedKey = null;

  scope.pendingSteering = [];
  scope.returnedSteering = [];
  scope.pendingFollowUps = [];
  scope.subagentRuntime = [];
  scope.resynced = false;

  scope.compactionSpans.clear();
  scope.describedTools.clear();
  scope.toolCalls.clear();
  scope.toolNames.clear();
  scope.toolOutputBuffers.clear();
  scope.seededByApproval.clear();
  scope.pendingDecisions.clear();

  scope.openText = null;
  scope.openTextFilter = null;
  scope.pendingText = null;
  scope.openThinking = null;
  scope.pendingThinking = null;
  scope.openSteering = null;
  scope.openCompaction = null;
  scope.openMcpConnect = null;
  scope.pendingReconnect = null;
}
