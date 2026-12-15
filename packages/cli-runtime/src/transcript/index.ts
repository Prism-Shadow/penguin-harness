/**
 * Incremental structured `Transcript` model for PenguinHarness CLI surfaces (including the
 * native TUI).
 *
 * Implements `SessionRenderer` so it plugs directly into `SessionView` and `watchTask` without
 * introducing any new wire protocol or runtime. Delegates record reduction to `model-reducer.ts`
 * and `event-reducer.ts`, bounded output retention to `tool-output.ts`, and token/context/elapsed
 * accounting to `usage.ts`.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  ApprovalDecisionPayload,
  MessageOrigin,
  SessionMetaPayload,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import { isEventMessage, isModelMessage, updatedModel } from "@prismshadow/penguin-core";
import type {
  GoalServerEvent,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";

import { renderFileToolApprovalPayload } from "../tool-render.js";
import { applyGoalServerEvent, reduceEventMessage } from "./event-reducer.js";
import {
  applyApprovalDecision,
  closeOpenStreams,
  finalToolPreview,
  reduceModelMessage,
  seedApprovalToolCall,
} from "./model-reducer.js";
import type { ApprovalRequestEvent, SessionRenderer, TaskStateEvent } from "./port.js";
import { callKey, callTag, normalizeOrigin, parseTimestampMs } from "./shared.js";
import {
  createTranscriptScope,
  nextScopeEntryId,
  resetTranscriptScope,
  type TranscriptScope,
} from "./state.js";
import {
  extractSubagentIdArg,
  type SubagentActivitySnapshot,
  type ToolCallMetrics,
  type ToolMetricsLookupOptions,
  type ToolMetricsQueryOptions,
} from "./tool-metrics.js";
import {
  advanceTurnServerTime,
  finishHistoryTurnTiming,
  finishIdleTurnTiming,
  resetTurnTimingState,
} from "./turn-timing.js";
import type {
  GoalProgressState,
  PendingApproval,
  ToolCallEntry,
  TranscriptEntry,
  TranscriptListener,
  TranscriptLoadHistoryOptions,
  TranscriptOptions,
  TranscriptSessionMeta,
  TranscriptState,
} from "./types.js";
import type { TaskUsageSummary, UsageSnapshot } from "./usage.js";

export type { ApprovalRequestEvent, SessionRenderer, TaskStateEvent } from "./port.js";
export {
  CompactionSpanTracker,
  DIFF_OUTPUT_TOOLS,
  callKey,
  callTag,
  classifyRequestEnd,
  compactionDegradedInfo,
  goalHookProgressOf,
  humanizeDuration,
  isContextSummaryOpening,
  isGoalOutcomeStatus,
  mcpConnectFailures,
  normalizeOrigin,
  originKey,
  parseContextWindow,
  parseTimestampMs,
  shortId,
  signedDelta,
  updateDescribedTools,
  type GoalHookProgress,
  type GoalOutcomeStatus,
  type ReconnectStatus,
  type RequestEndClassification,
} from "./shared.js";
export {
  DEFAULT_RECONNECT_RATE_GUARD_MS,
  DEFAULT_TOOL_QUIET_THRESHOLD_MS,
  TOOL_RATE_WINDOW_MS,
  ToolMetricsTracker,
  classifyToolCategory,
  extractCommandText,
  extractSubagentIdArg,
  isSubagentBackgroundOutput,
  normalizeCommandOutcome,
  parseMcpToolName,
  parseToolMetricResult,
  type SubagentActivitySnapshot,
  type ToolCallMetrics,
  type ToolCommandOutcome,
  type ToolDiffLineCounts,
  type ToolMcpInfo,
  type ToolMetricCategory,
  type ToolMetricPhase,
  type ToolMetricResult,
  type ToolMetricResultInput,
  type ToolMetricsLookupOptions,
  type ToolMetricsQueryOptions,
  type ToolMetricsTrackerOptions,
  type ToolOutputState,
  type ToolSubagentMetrics,
} from "./tool-metrics.js";
export {
  DEFAULT_MAX_TOOL_OUTPUT_CHARS,
  IMAGE_PLACEHOLDER,
  StreamingToolOutput,
  boundToolOutputText,
  countOutputLines,
  placeholderImages,
  sanitizeImageUrl,
  type BoundedToolOutput,
} from "./tool-output.js";
export { MAX_SPEED_SAMPLES, SpeedTracker, type SpeedSnapshot } from "./speed.js";
export {
  UsageTracker,
  type CompactionUsageSummary,
  type TaskUsageSummary,
  type TokenBuckets,
  type UsageSnapshot,
} from "./usage.js";
export type {
  AbortEntry,
  AssistantTextEntry,
  BackgroundNoticeEntry,
  CompactionEntry,
  GoalFinishedEntry,
  GoalProgressState,
  GoalRoundEntry,
  GoalStatus,
  HookEntry,
  LlmErrorEntry,
  McpConnectEntry,
  ModelSwitchEntry,
  NoticeEntry,
  PendingApproval,
  ReconnectEntry,
  SessionModelInfo,
  SubagentEntry,
  TaskStatsEntry,
  ThinkingEntry,
  ToolCallEntry,
  TranscriptEntry,
  TranscriptListener,
  TranscriptLoadHistoryOptions,
  TranscriptOptions,
  TranscriptSessionMeta,
  TranscriptState,
  UserImageEntry,
  UserSteeringEntry,
  UserTextEntry,
} from "./types.js";

/**
 * Incremental structured transcript for one Session (and recursively for its nested subagent
 * Sessions). Directly implements `SessionRenderer`.
 */
export class Transcript implements SessionRenderer {
  readonly acceptsIdleOriginFrames = true;
  private readonly scope: TranscriptScope;
  private readonly listeners = new Set<TranscriptListener>();
  private readonly subagentMap = new Map<string, Transcript>();
  private readonly boundSubagents = new Set<string>();

  private rev = 0;
  private batchDepth = 0;
  private dirty = false;

  constructor(opts: TranscriptOptions = {}, originPrefix?: readonly MessageOrigin[]) {
    this.scope = createTranscriptScope(opts, originPrefix);
  }

  /** Monotonic revision counter bumped on every observable change. */
  get version(): number {
    return this.rev;
  }

  /** Origin chain for a nested subagent transcript; undefined for the main Session. */
  get origin(): readonly MessageOrigin[] | undefined {
    return this.scope.originPrefix;
  }

  /** Latest observed Session metadata (sessionId, model, workspace, thinking level). */
  get session(): Readonly<TranscriptSessionMeta> {
    return this.scope.sessionMeta;
  }

  /** Last reported Session run status (`idle` | `running` | `compacting`). */
  get status(): SessionStatus {
    return this.scope.sessionStatus;
  }

  /** Ordered transcript entries for this Session scope. */
  get entries(): readonly TranscriptEntry[] {
    return this.scope.entries;
  }

  /** Direct child subagent transcripts keyed by child Session id. */
  get subagents(): ReadonlyMap<string, Transcript> {
    return this.subagentMap;
  }

  /** Live cumulative and in-flight token/context/elapsed usage snapshot. */
  get usage(): UsageSnapshot {
    return this.scope.usage.snapshot(this.scope.speed.snapshot());
  }

  /** Stats settled by the most recent `endTask` that observed usage; null if none yet. */
  get lastTaskUsage(): TaskUsageSummary | null {
    return this.scope.lastTaskUsage;
  }

  /** Local-clock anchor (epoch ms) for the active turn's live elapsed display; null when idle or untimed. */
  get activeTurnStartedAtMs(): number | null {
    return this.scope.sessionStatus === "idle" ? null : this.scope.turn.anchorLocalMs;
  }

  /** Unresolved tool approvals (main and nested subagents), keyed by `callKey(toolCallId, origin)`. */
  get pendingApprovals(): ReadonlyMap<string, PendingApproval> {
    return this.scope.pendingApprovals;
  }

  /** Current goal-mode state, or null when no goal has been observed. */
  get goal(): GoalProgressState | null {
    return this.scope.goal;
  }

  /** Steering messages queued on the server (`task_state.pendingSteering`). */
  get pendingSteering(): readonly PendingSteeringInfo[] {
    return this.scope.pendingSteering;
  }

  /** Undelivered steering messages returned at task end (`task_state.returnedSteering`). */
  get returnedSteering(): readonly PendingSteeringInfo[] {
    return this.scope.returnedSteering;
  }

  /** Follow-up tasks queued on the server (`task_state.pendingFollowUps`). */
  get pendingFollowUps(): readonly PendingFollowUpInfo[] {
    return this.scope.pendingFollowUps;
  }

  /** Live subagent runtime info reported by `task_state.subagents`. */
  get subagentRuntime(): readonly SubagentRuntimeInfo[] {
    return this.scope.subagentRuntime;
  }

  /** True if `resync_required` arrived since the last `loadHistory` or `reset`. */
  get resynced(): boolean {
    return this.scope.resynced;
  }

  /** Returns a read-only state view of this transcript for UI rendering. */
  snapshot(): TranscriptState {
    return {
      version: this.rev,
      session: { ...this.scope.sessionMeta },
      status: this.scope.sessionStatus,
      entries: this.scope.entries,
      usage: this.scope.usage.snapshot(this.scope.speed.snapshot()),
      lastTaskUsage: this.scope.lastTaskUsage,
      activeTurnStartedAtMs: this.activeTurnStartedAtMs,
      pendingApprovals: this.scope.pendingApprovals,
      goal: this.scope.goal ? { ...this.scope.goal } : null,
      pendingSteering: this.scope.pendingSteering,
      returnedSteering: this.scope.returnedSteering,
      pendingFollowUps: this.scope.pendingFollowUps,
      subagentRuntime: this.scope.subagentRuntime,
      resynced: this.scope.resynced,
    };
  }

  /** Subscribes to transcript state mutations; returns an unsubscribe callback. */
  subscribe(listener: TranscriptListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Looks up a paired `ToolCallEntry` at the main Session or any nested `origin` depth. */
  findToolCall(toolCallId: string, origin?: readonly MessageOrigin[]): ToolCallEntry | undefined {
    const chain = normalizeOrigin(origin);
    if (!chain) return this.scope.toolCalls.get(toolCallId);
    const target = this.findSubagent(chain);
    return target?.scope.toolCalls.get(toolCallId);
  }

  /** Evaluates live or settled observability metrics for `toolCallId` (main or nested `origin`). */
  getToolMetrics(
    toolCallId: string,
    opts: ToolMetricsLookupOptions = {},
  ): ToolCallMetrics | undefined {
    const chain = normalizeOrigin(opts.origin);
    const target = chain ? this.findSubagent(chain) : this;
    if (!target) return undefined;
    const entry = target.scope.toolCalls.get(toolCallId);
    if (!entry) return undefined;
    return this.snapshotMetricsInTarget(target, entry, opts);
  }

  /** Evaluates live or settled observability metrics for a specific `ToolCallEntry` (safe across legacy id reuse and nested origins). */
  getToolMetricsForEntry(
    entry: ToolCallEntry,
    opts: ToolMetricsQueryOptions = {},
  ): ToolCallMetrics {
    const chain = normalizeOrigin(entry.origin);
    const target = chain ? this.findSubagent(chain) : this;
    if (!target) {
      return this.scope.toolMetrics.snapshotForEntry(entry, opts);
    }
    return this.snapshotMetricsInTarget(target, entry, opts);
  }

  /** True when main or any nested subagent currently has a live running tool or active child session. */
  hasLiveToolMetrics(): boolean {
    if (this.scope.toolMetrics.hasLiveTools()) return true;
    if (this.scope.subagentRuntime.some((s) => s.running)) return true;
    for (const child of this.subagentMap.values()) {
      if (child.hasLiveToolMetrics()) return true;
    }
    return false;
  }

  /** Clears all entries and runtime state (keeps subscribers; optionally binds a new `sessionId`). */
  reset(sessionId?: string): void {
    this.batch(() => {
      this.clearState(sessionId);
      this.markDirty();
    });
  }

  /**
   * Replays historical AMSP records (resetting prior state first). Relies on `SessionView`'s
   * server cursor cut (`live=run` + `skipThrough`) rather than serializing full envelopes for
   * overlap deduplication; live `partial_*` → complete convergence remains handled structurally.
   */
  loadHistory(records: readonly AmspRecord[], opts: TranscriptLoadHistoryOptions = {}): void {
    this.batch(() => {
      const nextSessionId = opts.sessionId ?? this.scope.sessionMeta.sessionId;
      this.clearState(nextSessionId);
      const first = opts.tail === undefined ? 0 : Math.max(0, records.length - opts.tail);
      for (let i = 0; i < records.length; i++) {
        this.ingestRecord(records[i]!, { history: true, replay: true, visible: i >= first });
      }
      if (!opts.activeRun) {
        this.scope.usage.settleHistoryBaseline();
        this.scope.speed.discardActive();
      }
      finishHistoryTurnTiming(this.scope, opts.activeRun === true);
      if (!opts.activeRun) {
        this.closeScopeActivity();
        this.closeStoppedSubagents(true);
      }
      this.markDirty();
    });
  }

  /**
   * Ingests a replayed backlog batch (e.g. `SessionView` joined-run records) without computing
   * fake live output delivery rates or synthetic live output ages (`SessionRenderer.handleReplay`).
   */
  handleReplay(records: readonly AmspRecord[]): void {
    if (records.length === 0) return;
    this.batch(() => {
      for (const rec of records) {
        this.ingestRecord(rec, { history: false, replay: true, visible: true });
      }
      this.markDirty();
    });
  }

  /** Ingests a batch of records with a single listener notification at the end. */
  handleMany(records: readonly AmspRecord[]): void {
    this.batch(() => {
      for (const rec of records) this.handle(rec);
    });
  }

  /** Consumes one AMSP record incrementally (`SessionRenderer.handle`). */
  handle(msg: AmspRecord): void {
    this.batch(() => {
      this.ingestRecord(msg, { history: false, replay: false, visible: true });
      this.markDirty();
    });
  }

  /** Names the active Session ahead of any `session_meta` (`SessionRenderer.followSession`). */
  followSession(sessionId: string): void {
    if (this.scope.sessionMeta.sessionId === sessionId) return;
    this.batch(() => {
      this.scope.usage.clearContextWindow();
      this.scope.sessionMeta = { ...this.scope.sessionMeta, sessionId };
      this.markDirty();
    });
  }

  /** Adopts the active context window (`SessionRenderer.setContextWindow`). */
  setContextWindow(raw: number | string): void {
    const prev = this.scope.usage.window;
    this.scope.usage.setContextWindow(raw);
    if (this.scope.usage.window !== prev) this.notifyNow();
  }

  /** Applies a `task_state` control frame (`SessionRenderer.onTaskState`). */
  onTaskState(event: TaskStateEvent): void {
    this.batch(() => {
      const prevSubagentRuntime = this.scope.subagentRuntime;
      this.scope.sessionStatus = event.state;
      if (event.state === "idle") {
        finishIdleTurnTiming(this.scope);
        this.scope.speed.discardActive();
        this.closeScopeActivity();
      }
      if (event.contextWindow !== undefined) {
        this.scope.usage.setContextWindow(event.contextWindow);
      }
      // On the wire, empty queue/steering/subagent arrays are omitted (absent = none).
      this.scope.pendingSteering = event.pendingSteering ?? [];
      this.scope.returnedSteering = event.returnedSteering ?? [];
      this.scope.pendingFollowUps = event.pendingFollowUps ?? [];
      this.scope.subagentRuntime = event.subagents ?? [];
      this.prunePendingApprovalsForState(prevSubagentRuntime);
      this.closeStoppedSubagents(event.state === "idle", prevSubagentRuntime);
      this.markDirty();
    });
  }

  /** Registers an unresolved approval request (`SessionRenderer.onApprovalRequest`). */
  onApprovalRequest(event: ApprovalRequestEvent): void {
    this.batch(() => {
      const tc = event.toolCall;
      const origin = normalizeOrigin(event.origin) ?? normalizeOrigin(tc.origin);
      const normalizedTc: AmspRecord<ToolCallPayload> =
        origin !== undefined &&
        (tc.origin === undefined ||
          tc.origin.length !== origin.length ||
          !tc.origin.every((hop, i) => hop === origin[i]))
          ? { ...tc, origin: [...origin] }
          : tc;
      const key = callKey(normalizedTc.payload.tool_call_id, origin);
      const target = origin ? this.ensureSubagentPath(origin) : this;
      const entry = seedApprovalToolCall(target.scope, normalizedTc, event.reason);
      if (entry.decision === undefined) {
        for (const [existingKey, existing] of this.scope.pendingApprovals) {
          if (existingKey !== key && existing.toolCallId === normalizedTc.payload.tool_call_id) {
            const oldEntry = this.findToolCall(existing.toolCallId, existing.origin);
            if (oldEntry) oldEntry.approvalPending = false;
            this.scope.pendingApprovals.delete(existingKey);
          }
        }
        this.scope.pendingApprovals.set(key, {
          key,
          toolCallId: normalizedTc.payload.tool_call_id,
          tag: callTag(normalizedTc.payload.tool_call_id, origin),
          ...(origin !== undefined ? { origin } : {}),
          toolCall: normalizedTc,
          preview:
            entry.preview ??
            finalToolPreview(normalizedTc.payload.name, normalizedTc.payload.arguments),
          filePayload: renderFileToolApprovalPayload(
            normalizedTc.payload.name,
            normalizedTc.payload.arguments,
          ),
          ...(event.reason !== undefined ? { reason: event.reason } : {}),
        });
      }
      this.markDirty();
    });
  }

  /** Records an approval decision ahead of the `approval_decision` AMSP event (`SessionRenderer.noteApprovalDecision`). */
  noteApprovalDecision(toolCall: AmspRecord<ToolCallPayload>, decision: ApprovalDecision): void {
    this.batch(() => {
      const origin = normalizeOrigin(toolCall.origin);
      const key = callKey(toolCall.payload.tool_call_id, origin);
      this.scope.pendingApprovals.delete(key);
      const target = origin ? this.ensureSubagentPath(origin) : this;
      const entry = seedApprovalToolCall(target.scope, toolCall);
      entry.decision = decision;
      entry.approvalPending = false;
      target.scope.toolMetrics.onApprovalDecision(entry, decision, undefined);
      this.markDirty();
    });
  }

  /** Clears a pending approval and its `approvalPending` flag without recording a decision (`SessionRenderer.clearPendingApproval`). */
  clearPendingApproval(toolCallId: string, origin?: readonly MessageOrigin[]): void {
    const chain = normalizeOrigin(origin);
    const key = callKey(toolCallId, chain);
    const pending = this.scope.pendingApprovals.get(key);
    const entry = this.findToolCall(toolCallId, chain);
    if (pending === undefined && !entry?.approvalPending) return;
    this.batch(() => {
      if (pending !== undefined) {
        this.deletePendingApproval(key, pending);
      } else if (entry?.approvalPending) {
        entry.approvalPending = false;
        const target = chain ? this.findSubagent(chain) : this;
        target?.scope.toolMetrics.onApprovalPending(entry, false);
      }
      this.markDirty();
    });
  }

  /** Optimistically resolves a pending approval by `toolCallId` and optional `origin`. */
  resolvePendingApproval(
    toolCallId: string,
    decision: ApprovalDecision,
    origin?: readonly MessageOrigin[],
  ): void {
    this.batch(() => {
      const chain = normalizeOrigin(origin);
      this.scope.pendingApprovals.delete(callKey(toolCallId, chain));
      const target = chain ? this.findSubagent(chain) : this;
      if (target) applyApprovalDecision(target.scope, toolCallId, decision);
      this.markDirty();
    });
  }

  /** Applies a `GoalServerEvent` (`SessionRenderer.onGoalEvent`). */
  onGoalEvent(event: GoalServerEvent): void {
    this.batch(() => {
      applyGoalServerEvent(this.scope, event);
      this.markDirty();
    });
  }

  /** Seeds or clears goal state (e.g. hydrated from `GET /api/sessions/:id/goal` on resume). */
  setGoal(goal: GoalProgressState | null): void {
    this.batch(() => {
      this.scope.goal = goal ? { ...goal } : null;
      if (goal === null) {
        this.scope.emittedGoalRounds.clear();
        this.scope.lastGoalFinishedKey = null;
      }
      this.markDirty();
    });
  }

  /**
   * Resets volatile live rate/age state across main and nested subagents on SSE reconnect so
   * post-reconnect catch-up bursts never fabricate live output rates (`SessionRenderer.onReconnect`).
   */
  onReconnect(): void {
    this.resetLiveToolMetrics();
  }

  /** Notes a stream buffer eviction (`SessionRenderer.onResync`). */
  onResync(): void {
    this.batch(() => {
      this.resetLiveToolMetrics();
      this.scope.resynced = true;
      this.scope.entries.push({
        kind: "notice",
        id: nextScopeEntryId(this.scope),
        noticeKind: "resync",
        text: "stream resync required",
      });
      this.markDirty();
    });
  }

  /** Records a standalone informational notice (`SessionRenderer.printLine`). */
  printLine(text: string): void {
    this.batch(() => {
      this.scope.entries.push({
        kind: "notice",
        id: nextScopeEntryId(this.scope),
        noticeKind: "info",
        text,
      });
      this.markDirty();
    });
  }

  /** Settles the active watched task (`SessionRenderer.endTask`). */
  endTask(elapsedMs = 0): void {
    this.batch(() => {
      const hadIncompleteStream =
        this.scope.openText !== null ||
        this.scope.openThinking !== null ||
        this.scope.pendingText !== null;
      this.closeScopeActivity();
      this.closeStoppedSubagents(true);
      this.clearPendingApprovalsForTaskEnd();

      if (!this.scope.isNested) {
        this.scope.speed.discardActive();
        finishIdleTurnTiming(this.scope, { hadIncompleteStream });
        const summary = this.scope.usage.endTask(elapsedMs);
        if (summary !== null) {
          this.scope.lastTaskUsage = summary;
          this.scope.entries.push({
            kind: "task_stats",
            id: nextScopeEntryId(this.scope),
            usage: summary,
          });
        }
      }
      this.markDirty();
    });
  }

  /** Cleans up after a manual `/compact` outside a Task boundary. */
  endCompact(elapsedMs = 0): void {
    this.batch(() => {
      if (!this.scope.isNested) this.scope.speed.discardActive();
      this.scope.compactionSpans.clearActive();
      if (this.scope.turn.compactionOnly) {
        resetTurnTimingState(this.scope.turn);
      }
      this.scope.usage.endCompact(elapsedMs);
      this.markDirty();
    });
  }

  // -------------------------------------------------------------------------
  // Internal record dispatch & subagent routing
  // -------------------------------------------------------------------------

  private ingestRecord(
    msg: AmspRecord,
    opts: { history: boolean; replay: boolean; visible: boolean },
  ): void {
    const nestedOrigin = normalizeOrigin(msg.origin);
    if (nestedOrigin) {
      this.ingestNested(msg, nestedOrigin, opts);
      return;
    }

    if (isEventMessage(msg) && msg.payload.type === "session_update") {
      const next = updatedModel(msg);
      if (next) {
        const prev = this.scope.sessionMeta.nextModel ?? this.scope.sessionMeta.model;
        if (
          !this.scope.isNested &&
          (prev === undefined || prev.provider !== next.provider || prev.modelId !== next.model_id)
        ) {
          this.scope.speed.reset();
        }
        this.scope.sessionMeta = {
          ...this.scope.sessionMeta,
          nextModel: { provider: next.provider, modelId: next.model_id },
        };
      }
      return;
    }

    if (msg.type === "session_meta") {
      const meta = msg.payload as SessionMetaPayload;
      const prev = this.scope.sessionMeta.nextModel ?? this.scope.sessionMeta.model;
      if (
        !this.scope.isNested &&
        prev !== undefined &&
        (prev.provider !== meta.provider || prev.modelId !== meta.model_id)
      ) {
        this.scope.speed.reset();
      }
      const nextMeta: TranscriptSessionMeta = {
        ...this.scope.sessionMeta,
        sessionId: meta.session_id,
        model: { provider: meta.provider, modelId: meta.model_id },
        workspace: meta.workspace,
        agentState: meta.agent_state,
        source: meta.source,
      };
      delete nextMeta.nextModel;
      this.scope.sessionMeta = nextMeta;
      this.scope.usage.setContextWindow(meta.model_context_window);
      this.scope.compactionSpans.onSessionMeta();
      return;
    }

    this.scope.usage.noteTaskTimestamp(msg.timestamp);

    if (isEventMessage(msg)) {
      reduceEventMessage(this.scope, msg, opts, () => this.clearMainPendingApprovals());
      return;
    }

    if (isModelMessage(msg)) {
      reduceModelMessage(this.scope, msg, opts);
    }
  }

  private ingestNested(
    msg: AmspRecord,
    origin: readonly MessageOrigin[],
    opts: { history: boolean; replay: boolean; visible: boolean },
  ): void {
    if (this.scope.turn.open) {
      advanceTurnServerTime(this.scope.turn, parseTimestampMs(msg.timestamp), Date.now());
    }
    if (isEventMessage(msg)) {
      if (msg.payload.type === "token_usage") {
        this.scope.usage.trackSubagentUsage(msg.payload as TokenUsagePayload);
      } else if (msg.payload.type === "approval_decision") {
        const p = msg.payload as ApprovalDecisionPayload;
        const fullOrigin = this.scope.originPrefix
          ? [...this.scope.originPrefix, ...origin]
          : origin;
        this.scope.pendingApprovals.delete(callKey(p.tool_call_id, fullOrigin));
      } else if (msg.payload.type === "abort") {
        const fullOrigin = this.scope.originPrefix
          ? [...this.scope.originPrefix, ...origin]
          : origin;
        this.clearPendingApprovalsForOrigin(fullOrigin);
      }
    }

    const childId = origin[0]!;
    const rest = origin.slice(1);
    const child = this.ensureSubagent(childId, opts.visible);
    child.scope.toolMetrics.noteLiveActivity({ replay: opts.history || opts.replay });
    const forwarded: AmspRecord =
      rest.length > 0 ? { ...msg, origin: rest } : { ...msg, origin: undefined };
    child.ingestRecord(forwarded, opts);
  }

  private ensureSubagent(childId: string, visible: boolean): Transcript {
    let child = this.subagentMap.get(childId);
    const childOrigin = [...(this.scope.originPrefix ?? []), childId];
    if (!child) {
      child = new Transcript(
        {
          maxToolOutputChars: this.scope.maxToolOutputChars,
          ...(this.scope.customNow !== undefined ? { now: this.scope.customNow } : {}),
          ...(this.scope.toolQuietThresholdMs !== undefined
            ? { toolQuietThresholdMs: this.scope.toolQuietThresholdMs }
            : {}),
          ...(this.scope.reconnectRateGuardMs !== undefined
            ? { reconnectRateGuardMs: this.scope.reconnectRateGuardMs }
            : {}),
        },
        childOrigin,
      );
      this.subagentMap.set(childId, child);
    }
    if (visible && !this.boundSubagents.has(childId)) {
      this.boundSubagents.add(childId);
      const spawning = this.findUnboundSubagentCall();
      if (spawning) {
        spawning.subagentSessionId = childId;
      } else {
        this.scope.entries.push({
          kind: "subagent",
          id: nextScopeEntryId(this.scope),
          sessionId: childId,
          origin: childOrigin,
        });
      }
    }
    return child;
  }

  private ensureSubagentPath(origin: readonly MessageOrigin[]): Transcript {
    let cur: Transcript = this;
    for (const hop of origin) cur = cur.ensureSubagent(hop, true);
    return cur;
  }

  private findSubagent(origin: readonly MessageOrigin[]): Transcript | undefined {
    let cur: Transcript | undefined = this;
    for (const hop of origin) {
      cur = cur.subagentMap.get(hop);
      if (!cur) return undefined;
    }
    return cur;
  }

  private findUnboundSubagentCall(): ToolCallEntry | undefined {
    for (let i = this.scope.entries.length - 1; i >= 0; i--) {
      const entry = this.scope.entries[i]!;
      if (
        entry.kind === "tool_call" &&
        entry.name === "run_subagent" &&
        entry.subagentSessionId === undefined &&
        !entry.outputComplete &&
        entry.decision !== "deny" &&
        entry.decision !== "forbidden"
      ) {
        return entry;
      }
    }
    return undefined;
  }

  private isSubagentRunning(childSessionId: string): boolean {
    return this.scope.subagentRuntime.some((s) => s.running && s.sessionId === childSessionId);
  }

  private isSubagentStopped(
    childSessionId: string,
    parentStopped: boolean,
    prevRuntime?: readonly SubagentRuntimeInfo[],
  ): boolean {
    if (this.isSubagentRunning(childSessionId)) return false;
    return (
      parentStopped ||
      this.scope.subagentRuntime.some((s) => !s.running && s.sessionId === childSessionId) ||
      (prevRuntime?.some((s) => s.running && s.sessionId === childSessionId) ?? false)
    );
  }

  private isOriginStopped(
    origin: readonly MessageOrigin[] | undefined,
    parentStopped: boolean,
    prevRuntime?: readonly SubagentRuntimeInfo[],
  ): boolean {
    if (origin === undefined || origin.length === 0) return parentStopped;
    let stopped = parentStopped;
    for (const hop of origin) {
      stopped = this.isSubagentStopped(hop, stopped, prevRuntime);
    }
    return stopped;
  }

  private closeScopeActivity(): void {
    closeOpenStreams(this.scope);
    this.scope.compactionSpans.clearActive();
    if (this.scope.openCompaction) {
      this.scope.openCompaction.running = false;
      this.scope.openCompaction = null;
    }
    if (this.scope.openMcpConnect) {
      this.scope.openMcpConnect.running = false;
      this.scope.openMcpConnect = null;
    }
    if (this.scope.pendingReconnect && !this.scope.pendingReconnect.retrying) {
      this.scope.pendingReconnect.gaveUp = true;
    }
    this.scope.pendingReconnect = null;
    this.scope.openSteering = null;
    this.scope.seededByApproval.clear();
    this.scope.pendingDecisions.clear();
    for (const entry of this.scope.toolCalls.values()) {
      if (entry.approvalPending) entry.approvalPending = false;
    }
  }

  private closeStoppedSubagents(
    parentStopped: boolean,
    prevRuntime?: readonly SubagentRuntimeInfo[],
  ): void {
    const walk = (parent: Transcript, ancestorStopped: boolean): void => {
      for (const [childId, child] of parent.subagentMap) {
        const stopped = this.isSubagentStopped(childId, ancestorStopped, prevRuntime);
        if (stopped) child.closeScopeActivity();
        walk(child, stopped);
      }
    };
    walk(this, parentStopped);
  }

  private deletePendingApproval(key: string, pending: PendingApproval): void {
    const entry = this.findToolCall(pending.toolCallId, pending.origin);
    if (entry) {
      entry.approvalPending = false;
      const target = pending.origin ? this.findSubagent(pending.origin) : this;
      target?.scope.toolMetrics.onApprovalPending(entry, false);
    }
    this.scope.pendingApprovals.delete(key);
  }

  private resetLiveToolMetrics(): void {
    this.scope.toolMetrics.onReconnect();
    for (const child of this.subagentMap.values()) {
      child.resetLiveToolMetrics();
    }
  }

  private snapshotMetricsInTarget(
    target: Transcript,
    entry: ToolCallEntry,
    opts: ToolMetricsQueryOptions,
  ): ToolCallMetrics {
    const subagentCtx =
      entry.name === "run_subagent" || entry.name === "input_subagent"
        ? this.resolveSubagentActivity(target, entry, opts)
        : undefined;
    return target.scope.toolMetrics.snapshotForEntry(entry, opts, subagentCtx);
  }

  private resolveSubagentActivity(
    owner: Transcript,
    entry: ToolCallEntry,
    opts: ToolMetricsQueryOptions,
  ): SubagentActivitySnapshot {
    let childSessionId = entry.subagentSessionId;
    if (childSessionId === undefined && entry.name === "input_subagent") {
      const sidArg = extractSubagentIdArg(entry.argumentsText);
      if (sidArg !== undefined) {
        const fromRuntime = this.scope.subagentRuntime.find(
          (s) => s.subagentId === sidArg || s.sessionId === sidArg,
        );
        if (fromRuntime) {
          childSessionId = fromRuntime.sessionId;
        } else {
          for (const id of owner.subagentMap.keys()) {
            if (id === sidArg || id.endsWith(sidArg)) {
              childSessionId = id;
              break;
            }
          }
        }
      }
    }

    const child = childSessionId !== undefined ? owner.subagentMap.get(childSessionId) : undefined;
    const runtimeEntry =
      childSessionId !== undefined
        ? this.scope.subagentRuntime.find((s) => s.sessionId === childSessionId)
        : undefined;

    const activeToolCount = child ? countRecursiveActiveTools(child) : 0;
    const childOrigin =
      childSessionId !== undefined
        ? [...(owner.scope.originPrefix ?? []), childSessionId]
        : undefined;
    const pendingApprovalCount =
      childOrigin !== undefined
        ? countPendingApprovalsForPrefix(this.scope.pendingApprovals, childOrigin)
        : 0;

    const lastMono = child?.scope.toolMetrics.lastActivityMonoMs ?? null;
    const nowMono = opts.nowMonoMs ?? this.scope.now();
    const lastActivityAgeMs = lastMono !== null ? Math.max(0, nowMono - lastMono) : null;

    const running =
      runtimeEntry !== undefined
        ? runtimeEntry.running
        : child !== undefined
          ? child.hasLiveToolMetrics() || (!entry.outputComplete && entry.outputStreaming)
          : !entry.outputComplete && entry.outputStreaming;

    return {
      ...(childSessionId !== undefined ? { sessionId: childSessionId } : {}),
      running,
      activeToolCount,
      pendingApprovalCount,
      lastActivityAgeMs,
    };
  }

  private prunePendingApprovalsForState(prevRuntime?: readonly SubagentRuntimeInfo[]): void {
    const idle = this.scope.sessionStatus === "idle";
    for (const [key, pending] of this.scope.pendingApprovals) {
      if (this.isOriginStopped(pending.origin, idle, prevRuntime)) {
        this.deletePendingApproval(key, pending);
      }
    }
  }

  private clearPendingApprovalsForTaskEnd(): void {
    for (const [key, pending] of this.scope.pendingApprovals) {
      if (this.isOriginStopped(pending.origin, true)) {
        this.deletePendingApproval(key, pending);
      }
    }
  }

  private clearMainPendingApprovals(): void {
    for (const [key, pending] of this.scope.pendingApprovals) {
      if (pending.origin !== undefined && pending.origin.length > 0) continue;
      this.deletePendingApproval(key, pending);
    }
  }

  private clearPendingApprovalsForOrigin(prefix: readonly MessageOrigin[]): void {
    for (const [key, pending] of this.scope.pendingApprovals) {
      if (
        pending.origin !== undefined &&
        pending.origin.length >= prefix.length &&
        prefix.every((hop, i) => pending.origin![i] === hop)
      ) {
        this.deletePendingApproval(key, pending);
      }
    }
  }

  private clearState(sessionId?: string): void {
    resetTranscriptScope(this.scope, sessionId);
    this.subagentMap.clear();
    this.boundSubagents.clear();
  }

  private batch(fn: () => void): void {
    this.batchDepth += 1;
    try {
      fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.dirty) {
        this.dirty = false;
        this.notifyNow();
      }
    }
  }

  private markDirty(): void {
    if (this.batchDepth > 0) this.dirty = true;
    else this.notifyNow();
  }

  private notifyNow(): void {
    this.rev += 1;
    for (const listener of this.listeners) listener();
  }
}

function countRecursiveActiveTools(transcript: Transcript): number {
  let count = 0;
  for (const entry of transcript.entries) {
    if (
      entry.kind === "tool_call" &&
      !entry.outputComplete &&
      entry.decision !== "deny" &&
      entry.decision !== "forbidden" &&
      (entry.outputStreaming || (!entry.approvalPending && entry.callComplete))
    ) {
      count += 1;
    }
  }
  for (const nested of transcript.subagents.values()) {
    count += countRecursiveActiveTools(nested);
  }
  return count;
}

function countPendingApprovalsForPrefix(
  approvals: ReadonlyMap<string, PendingApproval>,
  prefix: readonly MessageOrigin[],
): number {
  let count = 0;
  for (const pending of approvals.values()) {
    if (
      pending.origin !== undefined &&
      pending.origin.length >= prefix.length &&
      prefix.every((hop, i) => pending.origin![i] === hop)
    ) {
      count += 1;
    }
  }
  return count;
}
