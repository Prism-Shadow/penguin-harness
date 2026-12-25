/**
 * Live per-tool execution observability and structured result metrics for `Transcript`.
 *
 * Tracks five local signals per tool call without fabricating progress percentages or fake rates:
 * - phase (`preparing` / `awaiting_approval` / `approved` / `running` / `quiet` / `waiting_remote` /
 *   `background` / `completed` / `exited` / `signaled` / `failed` / `aborted` / `denied` / `forbidden`),
 * - execution elapsed time (anchored at post-approval `partial_tool_call_output.start`, excluding
 *   model argument streaming and approval wait),
 * - time since last received output (`null` when never received, distinct from `0ms`),
 * - client-observed UTF-8 output delivery rate over a 1-second monotonic sliding window (`null` when
 *   never received, replaying, reconnecting, or settled; `0` when previously active then silent >=1s),
 * - structured command outcomes (`exitCode` / `signal` / `background` / `rawOutputBytes`) and
 *   verified tool-specific result counts (file read/write/edit, search, subagent activity).
 */
import type {
  ApprovalDecision,
  MessageOrigin,
  ToolOutputCommandMeta,
  ToolStatus,
} from "@prismshadow/penguin-core";
import { approximateTokens } from "@prismshadow/penguin-core/context-limits";

import { callKey, normalizeOrigin } from "./shared.js";
import { IMAGE_PLACEHOLDER } from "./tool-output.js";
import {
  classifyToolCategory,
  isSubagentBackgroundOutput,
  normalizeCommandOutcome,
  parseMcpToolName,
  parseToolMetricResult,
  type ToolCommandOutcome,
  type ToolDiffLineCounts,
  type ToolMcpInfo,
  type ToolMetricCategory,
  type ToolMetricResult,
  type ToolMetricResultInput,
} from "./tool-result-facts.js";
import type { ToolCallEntry } from "./types.js";

export {
  classifyToolCategory,
  extractCommandText,
  extractSubagentIdArg,
  isSubagentBackgroundOutput,
  normalizeCommandOutcome,
  parseMcpToolName,
  parseToolMetricResult,
  type ToolCommandOutcome,
  type ToolDiffLineCounts,
  type ToolMcpInfo,
  type ToolMetricCategory,
  type ToolMetricResult,
  type ToolMetricResultInput,
} from "./tool-result-facts.js";

/** Sliding window length (ms) for client-observed UTF-8 output delivery rate. */
export const TOOL_RATE_WINDOW_MS = 1_000;

/** Default silence threshold (ms) before a running tool transitions to `"quiet"`. */
export const DEFAULT_TOOL_QUIET_THRESHOLD_MS = 5_000;

/** Default post-reconnect monotonic catch-up guard (ms) during which burst deltas do not compute live rates. */
export const DEFAULT_RECONNECT_RATE_GUARD_MS = 250;

/** Current execution phase of a single tool call. */
export type ToolMetricPhase =
  | "preparing"
  | "awaiting_approval"
  | "approved"
  | "running"
  | "quiet"
  | "waiting_remote"
  | "background"
  | "completed"
  | "exited"
  | "signaled"
  | "failed"
  | "aborted"
  | "denied"
  | "forbidden";

/**
 * Output arrival state distinguishing never-received, actively streaming, stalled/quiet,
 * unknown (output existed in replay/reconnect backlog before live observation), and settled.
 */
export type ToolOutputState = "never" | "streaming" | "quiet" | "unknown" | "settled";

/** Live child subagent activity snapshot attached to `run_subagent` / `input_subagent` calls. */
export interface ToolSubagentMetrics {
  readonly sessionId?: string;
  readonly running: boolean;
  readonly activeToolCount: number;
  readonly pendingApprovalCount: number;
  /** Monotonic age (ms) since the child last emitted live activity; `null` if none observed live or during replay. */
  readonly lastActivityAgeMs: number | null;
  readonly background: boolean;
}

/** Options when querying a `ToolCallMetrics` snapshot at a point in monotonic time. */
export interface ToolMetricsQueryOptions {
  /** Override monotonic clock reading (ms) for deterministic evaluation/rendering. */
  readonly nowMonoMs?: number;
  /** Silence duration (ms) after which a running tool transitions to `"quiet"` (default 5000ms). */
  readonly quietThresholdMs?: number;
}

/** Options for `Transcript.getToolMetrics` (adds optional subagent `origin` routing). */
export interface ToolMetricsLookupOptions extends ToolMetricsQueryOptions {
  readonly origin?: readonly MessageOrigin[];
}

/** Construction options for `ToolMetricsTracker`. */
export interface ToolMetricsTrackerOptions {
  readonly origin?: readonly MessageOrigin[];
  /** Monotonic clock returning ms (defaults to `() => performance.now()`). */
  readonly now?: () => number;
  readonly quietThresholdMs?: number;
  readonly reconnectGuardMs?: number;
}

/** Subagent activity context supplied by `Transcript` when projecting a subagent tool call. */
export interface SubagentActivitySnapshot {
  readonly sessionId?: string;
  readonly running: boolean;
  readonly activeToolCount: number;
  readonly pendingApprovalCount: number;
  readonly lastActivityAgeMs: number | null;
}

/**
 * Complete local observability snapshot for one tool call.
 *
 * Strictly separates:
 * - never received output (`outputState === "never"`, `lastOutputAgeMs === null`, `rateBytesPerSec === null`),
 * - measured zero (`rateBytesPerSec === 0`, or `result.count === 0` / `result.lines === 0`),
 * - unknown / unavailable (`null` / `undefined`, e.g. replay, reconnect catch-up, truncated, legacy Trace).
 */
export interface ToolCallMetrics {
  /** Scoped call key `originKey(origin) + ":" + toolCallId` isolating parent and child calls. */
  readonly key: string;
  readonly toolCallId: string;
  readonly entryId: number;
  readonly name: string;
  readonly origin?: readonly MessageOrigin[];
  readonly category: ToolMetricCategory;
  readonly phase: ToolMetricPhase;
  /** True while execution is live and monotonic timers/age/rates are active. */
  readonly isLive: boolean;
  /** True when the entry originated from history replay or reconnect backlog (no live rate). */
  readonly fromReplay: boolean;
  /**
   * Runtime execution span (ms) from post-approval `partial_tool_call_output.start`
   * (or post-`approval_decision` on Trace replay) to now/settlement.
   * Excludes model argument streaming and approval wait; `null` before execution starts or when unknown.
   */
  readonly elapsedMs: number | null;
  readonly outputState: ToolOutputState;
  /** True if any non-empty output delta has been observed for this call. */
  readonly hasOutput: boolean;
  /**
   * Monotonic age (ms) since the last live output chunk arrived.
   * `null` if never received output, during replay/reconnect reset, or for settled calls without a live background handoff.
   */
  readonly lastOutputAgeMs: number | null;
  /**
   * Client-observed UTF-8 output delivery rate (bytes/sec) over the recent 1-second monotonic
   * sliding window. `0` when live output arrived earlier and 0 bytes arrived in the last 1s;
   * `null` when never received output, during replay/reconnect, or once settled.
   */
  readonly rateBytesPerSec: number | null;
  /** Cumulative UTF-8 bytes received on the client stream for this tool call (post-server-truncation). */
  readonly receivedOutputBytes: number;
  /**
   * Approximate token count of the tool's actual text output (`approximateTokens`: `ceil(ascii / 4) + wide`),
   * excluding images, tool arguments, and metadata. Incrementally accumulated while streaming nonempty partial
   * chunks, replaced once on settle from pre-clipping `rawOutput`, and omitted when empty, placeholder-only,
   * aborted, denied, or forbidden.
   */
  readonly estimatedOutputTokens?: number;
  /** True when the tool is currently awaiting human approval. */
  readonly approvalPending: boolean;
  readonly decision?: ApprovalDecision;
  /** Structured command outcome metadata (present only when supplied by core/server). */
  readonly command?: ToolCommandOutcome;
  /** Verified tool-specific result counts (file read/write/edit, search), omitted when unconfirmed. */
  readonly result?: ToolMetricResult;
  /** Parsed MCP server and tool names when `category === "mcp"`. */
  readonly mcp?: ToolMcpInfo;
  /** Live child activity metrics when `category === "subagent"`. */
  readonly subagent?: ToolSubagentMetrics;
}

interface ByteSample {
  atMs: number;
  bytes: number;
}

/** O(1) amortized 1-second monotonic sliding window over UTF-8 byte counts. */
class SlidingByteRateWindow {
  private samples: ByteSample[] = [];
  private head = 0;
  private totalBytes = 0;

  push(atMs: number, bytes: number): void {
    if (bytes <= 0) return;
    const bucketMs = Math.trunc(atMs);
    this.prune(atMs);
    const len = this.samples.length;
    if (len > this.head && this.samples[len - 1]!.atMs === bucketMs) {
      this.samples[len - 1]!.bytes += bytes;
    } else {
      this.samples.push({ atMs: bucketMs, bytes });
    }
    this.totalBytes += bytes;
  }

  rateAt(nowMs: number): number {
    this.prune(nowMs);
    return this.totalBytes; // window is exactly 1.0s (TOOL_RATE_WINDOW_MS = 1000ms)
  }

  clear(): void {
    this.samples.length = 0;
    this.head = 0;
    this.totalBytes = 0;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - TOOL_RATE_WINDOW_MS;
    while (this.head < this.samples.length && this.samples[this.head]!.atMs <= cutoff) {
      this.totalBytes -= this.samples[this.head]!.bytes;
      this.head += 1;
    }
    if (this.head >= this.samples.length) {
      this.samples.length = 0;
      this.head = 0;
      this.totalBytes = 0;
    } else if (this.head > 64 && this.head * 2 >= this.samples.length) {
      this.samples = this.samples.slice(this.head);
      this.head = 0;
    }
  }
}

interface TrackedToolState {
  readonly entryId: number;
  readonly toolCallId: string;
  readonly key: string;
  name: string;
  argumentsText: string;

  /** True when the entry was created or updated in history/replay without subsequent live execution. */
  fromReplay: boolean;
  /** True when this call has settled terminally (used to deduplicate replayed terminal events). */
  settled: boolean;
  /** True once `partial_tool_call_output.start` (or first partial output chunk) has been observed. */
  execStarted: boolean;
  /** Monotonic anchor (ms) when runtime execution started (post-approval). */
  execStartedMonoMs: number | null;
  /** Server timestamp (ms) of `partial_tool_call_output.start`, when available. */
  execStartedServerMs: number | undefined;
  /** Latest server timestamp (ms) observed during replay/live for this tool (used to backdate mid-run join anchor). */
  lastServerMs: number | undefined;
  /** Server timestamp (ms) of `approval_decision("allow")`, when observed (fallback execution start on Trace replay). */
  approvedServerMs: number | undefined;
  /** Settled runtime execution duration (ms), frozen at terminal event. */
  settledDurationMs: number | null;

  /** Whether any non-empty output chunk was ever received (live or replayed). */
  hasOutput: boolean;
  /** Whether live output has been observed since the last reset/reconnect (enables measured `0 B/s` vs `null`). */
  hasLiveOutput: boolean;
  /** Monotonic timestamp (ms) of the last live non-empty output chunk; `null` when never received live or reset on reconnect. */
  lastOutputMonoMs: number | null;
  /** Frozen `lastOutputAgeMs` at the instant a live command transitioned to background. */
  backgroundOutputAgeMs: number | null;
  /** Total UTF-8 bytes received via `partial_tool_call_output` chunks. */
  receivedOutputBytes: number;
  /** Incremental streaming ASCII/wide code-point counters matching `approximateTokens` in O(chunk). */
  streamedAsciiChars: number;
  streamedWideChars: number;
  streamedPendingHighSurrogate: boolean;
  streamedHasNonWhitespace: boolean;
  /** Settled token estimate computed once from pre-clipping `rawOutput`, or `undefined` when omitted. */
  settledEstimatedOutputTokens: number | undefined;
  /** 1-second monotonic sliding window of live UTF-8 bytes. */
  readonly rateWindow: SlidingByteRateWindow;

  /** Approval and terminal outcome metadata. */
  approvalPending: boolean;
  decision: ApprovalDecision | undefined;
  outputStatus: ToolStatus | undefined;
  command: ToolCommandOutcome | undefined;
  result: ToolMetricResult | undefined;
  subagentBackground: boolean;
}

/**
 * Per-scope live metrics tracker for tool calls (one per `TranscriptScope`, isolated by `origin`).
 *
 * Designed so UI renderers can query fresh `ToolCallMetrics` on a 100–200ms cadence in O(1)
 * without triggering transcript mutations or subscriber notifications.
 */
export class ToolMetricsTracker {
  private readonly origin: readonly MessageOrigin[] | undefined;
  private readonly now: () => number;
  private readonly hasCustomClock: boolean;
  private readonly quietThresholdMs: number;
  private readonly reconnectGuardMs: number;

  private readonly byEntryId = new Map<number, TrackedToolState>();
  private readonly activeByCallId = new Map<string, TrackedToolState>();
  private reconnectGuardUntilMonoMs = Number.NEGATIVE_INFINITY;
  private lastScopeActivityMonoMs: number | null = null;

  constructor(opts: ToolMetricsTrackerOptions = {}) {
    this.origin = normalizeOrigin(opts.origin);
    this.hasCustomClock = opts.now !== undefined;
    this.now = opts.now ?? (() => performance.now());
    this.quietThresholdMs = opts.quietThresholdMs ?? DEFAULT_TOOL_QUIET_THRESHOLD_MS;
    this.reconnectGuardMs = opts.reconnectGuardMs ?? DEFAULT_RECONNECT_RATE_GUARD_MS;
  }

  /** Monotonic timestamp (ms) of the latest live activity observed in this scope (used for child subagents). */
  get lastActivityMonoMs(): number | null {
    return this.lastScopeActivityMonoMs;
  }

  /** Records live activity in this scope (suppressed during replay or reconnect catch-up guard). */
  noteLiveActivity(opts: { readonly replay?: boolean } = {}): void {
    const nowMono = this.now();
    if (opts.replay === true || nowMono < this.reconnectGuardUntilMonoMs) return;
    this.lastScopeActivityMonoMs = nowMono;
  }

  /** Registers or updates a `ToolCallEntry` when created or when its name/arguments update. */
  syncEntry(entry: ToolCallEntry, opts: { readonly replay?: boolean } = {}): void {
    let state = this.byEntryId.get(entry.id);
    if (!state) {
      state = {
        entryId: entry.id,
        toolCallId: entry.toolCallId,
        key: callKey(entry.toolCallId, this.origin),
        name: entry.name,
        argumentsText: entry.argumentsText,
        fromReplay: opts.replay === true,
        settled: entry.outputComplete,
        execStarted: false,
        execStartedMonoMs: null,
        execStartedServerMs: undefined,
        lastServerMs: undefined,
        approvedServerMs: entry.approvedAtMs,
        settledDurationMs: entry.executionDurationMs ?? null,
        hasOutput: entry.output.length > 0,
        hasLiveOutput: false,
        lastOutputMonoMs: null,
        backgroundOutputAgeMs: null,
        receivedOutputBytes: 0,
        streamedAsciiChars: 0,
        streamedWideChars: 0,
        streamedPendingHighSurrogate: false,
        streamedHasNonWhitespace: false,
        settledEstimatedOutputTokens: undefined,
        rateWindow: new SlidingByteRateWindow(),
        approvalPending: entry.approvalPending,
        decision: entry.decision,
        outputStatus: entry.outputStatus,
        command: entry.command,
        result: entry.resultMetrics,
        subagentBackground: false,
      };
      this.byEntryId.set(entry.id, state);
    } else {
      state.name = entry.name;
      state.argumentsText = entry.argumentsText;
      state.approvalPending = entry.approvalPending;
      if (entry.decision !== undefined) state.decision = entry.decision;
      if (entry.outputStatus !== undefined) state.outputStatus = entry.outputStatus;
      if (entry.approvedAtMs !== undefined && state.approvedServerMs === undefined) {
        state.approvedServerMs = entry.approvedAtMs;
      }
    }
    this.activeByCallId.set(entry.toolCallId, state);
  }

  /** Records an approval decision timestamp (post-approval fallback timing on Trace replay). */
  onApprovalDecision(
    entry: ToolCallEntry,
    decision: ApprovalDecision,
    atServerMs: number | undefined,
    opts: { readonly replay?: boolean } = {},
  ): void {
    this.syncEntry(entry, opts);
    const state = this.byEntryId.get(entry.id)!;
    state.decision = decision;
    state.approvalPending = false;
    if (decision === "allow" && atServerMs !== undefined && state.approvedServerMs === undefined) {
      state.approvedServerMs = atServerMs;
    }
    if (decision === "deny" || decision === "forbidden") {
      state.rateWindow.clear();
      clearStreamedTokenCounters(state);
      state.settledEstimatedOutputTokens = undefined;
    }
  }

  /** Updates approvalPending state when an approval is requested or cleared. */
  onApprovalPending(entry: ToolCallEntry, pending: boolean): void {
    const state = this.byEntryId.get(entry.id);
    if (!state) {
      this.syncEntry(entry);
      const created = this.byEntryId.get(entry.id)!;
      created.approvalPending = pending;
      return;
    }
    state.approvalPending = pending;
  }

  /**
   * Consumes a `partial_tool_call_output` record (`start`, `delta`, or `stop`).
   * Starts runtime execution timing at `start` (after approval), tracks UTF-8 delivery rate on
   * live deltas, and suppresses live rate sampling during history replay or reconnect catch-up.
   */
  onPartialOutput(
    entry: ToolCallEntry,
    eventType: "start" | "delta" | "stop",
    outputChunk: string,
    atServerMs: number | undefined,
    opts: { readonly replay?: boolean } = {},
  ): void {
    this.syncEntry(entry, opts);
    const state = this.byEntryId.get(entry.id)!;
    if (state.settled) return; // Deduplicate late/replayed partials after settlement.

    const nowMono = this.now();
    const isReplay = opts.replay === true;
    const rateSuppressed = isReplay || nowMono < this.reconnectGuardUntilMonoMs;

    if (atServerMs !== undefined) {
      if (state.lastServerMs === undefined || atServerMs > state.lastServerMs) {
        state.lastServerMs = atServerMs;
      }
    }

    if (eventType === "stop") {
      state.rateWindow.clear();
      return;
    }

    // Start runtime execution clock at `partial_tool_call_output.start` (or first delta if start was omitted).
    if (!state.execStarted) {
      state.execStarted = true;
      state.execStartedMonoMs = nowMono;
      if (atServerMs !== undefined) state.execStartedServerMs = atServerMs;
      if (entry.executionStartedAtMs === undefined && atServerMs !== undefined) {
        entry.executionStartedAtMs = atServerMs;
      }
    } else if (
      state.execStartedServerMs !== undefined &&
      state.lastServerMs !== undefined &&
      state.execStartedMonoMs !== null
    ) {
      // On mid-run join / reconnect backlog, back-date monotonic start to match observed server span.
      const serverSpan = Math.max(0, state.lastServerMs - state.execStartedServerMs);
      const candidateAnchor = nowMono - serverSpan;
      if (candidateAnchor < state.execStartedMonoMs) {
        state.execStartedMonoMs = candidateAnchor;
      }
    }

    if (outputChunk.length > 0) {
      const bytes = Buffer.byteLength(outputChunk, "utf8");
      if (bytes > 0) {
        state.hasOutput = true;
        state.receivedOutputBytes += bytes;
        if (state.decision !== "deny" && state.decision !== "forbidden") {
          accumulateStreamedTokens(state, outputChunk);
        }
        if (!rateSuppressed) {
          state.fromReplay = false;
          state.hasLiveOutput = true;
          state.lastOutputMonoMs = nowMono;
          state.rateWindow.push(nowMono, bytes);
        }
      }
    }
  }

  /**
   * Settles a tool call on complete `tool_call_output`, deduplicating repeated terminal records.
   * Returns `false` if this entry was already settled (duplicate terminal event ignored).
   */
  onCompleteOutput(
    entry: ToolCallEntry,
    args: {
      readonly rawOutput: string;
      readonly status: ToolStatus;
      readonly imageCount: number;
      readonly command?: ToolOutputCommandMeta;
      readonly atServerMs?: number;
      readonly replay?: boolean;
    },
  ): boolean {
    this.syncEntry(entry, { replay: args.replay === true });
    const state = this.byEntryId.get(entry.id)!;
    if (state.settled) return false;

    const nowMono = this.now();
    const isReplay = args.replay === true;
    state.settled = true;
    state.outputStatus = args.status;
    state.approvalPending = false;
    state.rateWindow.clear();

    const command = normalizeCommandOutcome(args.command);
    if (command !== undefined) {
      state.command = command;
      entry.command = command;
    }

    if (entry.name === "run_subagent" || entry.name === "input_subagent") {
      state.subagentBackground =
        args.status === "completed" && isSubagentBackgroundOutput(args.rawOutput);
    }

    const result = parseToolMetricResult({
      name: entry.name,
      argumentsText: entry.argumentsText,
      rawOutput: args.rawOutput,
      status: args.status,
      imageCount: args.imageCount,
      ...(command !== undefined ? { command } : {}),
    });
    if (result !== undefined) {
      state.result = result;
      entry.resultMetrics = result;
    }

    // Freeze background last-output age if this call transitioned to background live.
    if (command?.background && !isReplay && state.lastOutputMonoMs !== null) {
      state.backgroundOutputAgeMs = Math.max(0, nowMono - state.lastOutputMonoMs);
    }

    // Compute runtime execution duration (post-approval execution span, never including arg streaming / approval wait).
    const deniedOrForbidden =
      state.decision === "deny" ||
      state.decision === "forbidden" ||
      entry.decision === "deny" ||
      entry.decision === "forbidden";
    let durationMs: number | null = null;
    if (!deniedOrForbidden) {
      const endServerMs = args.atServerMs;
      if (state.execStarted) {
        const serverSpan =
          state.execStartedServerMs !== undefined &&
          endServerMs !== undefined &&
          endServerMs >= state.execStartedServerMs
            ? endServerMs - state.execStartedServerMs
            : null;
        const monoSpan =
          !isReplay && state.execStartedMonoMs !== null
            ? Math.max(0, nowMono - state.execStartedMonoMs)
            : null;
        if (isReplay) {
          durationMs = serverSpan;
        } else if (this.hasCustomClock) {
          durationMs =
            monoSpan !== null && (monoSpan > 0 || serverSpan === null) ? monoSpan : serverSpan;
        } else {
          durationMs = serverSpan ?? monoSpan;
        }
      } else if (
        state.approvedServerMs !== undefined &&
        endServerMs !== undefined &&
        endServerMs >= state.approvedServerMs
      ) {
        // Trace replay: `partial_tool_call_output.start` is absent, but `approval_decision("allow")`
        // is emitted immediately before `Environment.executeTool`.
        durationMs = endServerMs - state.approvedServerMs;
      }
    }

    state.settledDurationMs = durationMs;
    if (args.atServerMs !== undefined) entry.executionCompletedAtMs = args.atServerMs;
    if (durationMs !== null) entry.executionDurationMs = durationMs;

    if (args.rawOutput.length > 0 && !state.hasOutput) {
      state.hasOutput = true;
    }

    // Replace any incremental streaming counters with one settled estimate on pre-clipping rawOutput.
    clearStreamedTokenCounters(state);
    state.settledEstimatedOutputTokens = deniedOrForbidden
      ? undefined
      : estimateSettledOutputTokens({
          rawOutput: args.rawOutput,
          status: args.status,
          ...(command !== undefined ? { command } : {}),
        });

    return true;
  }

  /** True if `entryId` started execution and has not yet settled. */
  isExecuting(entryId: number): boolean {
    const state = this.byEntryId.get(entryId);
    return state !== undefined && !state.settled && state.execStarted;
  }

  /** Settles any unclosed calls when the run aborts, ends, or loads inactive history (`closeOpenStreams`). */
  onCloseOpenStreams(
    entries: Iterable<ToolCallEntry>,
    opts: { readonly clearScopeActivity?: boolean } = {},
  ): void {
    if (opts.clearScopeActivity !== false) {
      this.lastScopeActivityMonoMs = null;
    }
    for (const entry of entries) {
      const state = this.byEntryId.get(entry.id);
      if (!state || state.settled) continue;
      state.approvalPending = false;
      state.rateWindow.clear();
      state.lastOutputMonoMs = null;
      state.hasLiveOutput = false;
      if (entry.outputComplete || state.execStarted) {
        state.settled = true;
        state.outputStatus = entry.outputStatus ?? "aborted";
        // Incomplete cut-off results have no observed terminal `tool_call_output`: never fake elapsed time.
        state.settledDurationMs = null;
        clearStreamedTokenCounters(state);
        state.settledEstimatedOutputTokens = undefined;
        delete entry.executionDurationMs;
      }
    }
  }

  /**
   * Resets volatile live rate/age state on SSE reconnect or `resync_required` and suppresses
   * live rate sampling for the catch-up guard window so replayed backlog bursts never produce
   * fake rates.
   */
  onReconnect(): void {
    const nowMono = this.now();
    this.reconnectGuardUntilMonoMs = nowMono + this.reconnectGuardMs;
    this.lastScopeActivityMonoMs = null;
    for (const state of this.byEntryId.values()) {
      state.rateWindow.clear();
      state.lastOutputMonoMs = null;
      state.hasLiveOutput = false;
      if (!state.settled) {
        state.fromReplay = true;
      }
    }
  }

  /** Clears all tracked state (on `Transcript.reset` or `loadHistory`). */
  reset(): void {
    this.byEntryId.clear();
    this.activeByCallId.clear();
    this.reconnectGuardUntilMonoMs = Number.NEGATIVE_INFINITY;
    this.lastScopeActivityMonoMs = null;
  }

  /** True if any tracked tool call in this scope is currently live and executing. */
  hasLiveTools(): boolean {
    for (const state of this.byEntryId.values()) {
      if (
        !state.settled &&
        state.execStarted &&
        state.decision !== "deny" &&
        state.decision !== "forbidden"
      ) {
        return true;
      }
    }
    return false;
  }

  /** Counts in-flight executing tool calls in this scope (used for parent subagent summaries). */
  activeToolCount(): number {
    let count = 0;
    for (const state of this.byEntryId.values()) {
      if (state.settled) continue;
      if (state.decision === "deny" || state.decision === "forbidden") continue;
      if (state.execStarted || !state.approvalPending) count += 1;
    }
    return count;
  }

  /** Evaluates the current `ToolCallMetrics` snapshot for a tracked `ToolCallEntry`. */
  snapshotForEntry(
    entry: ToolCallEntry,
    opts: ToolMetricsQueryOptions = {},
    subagentCtx?: SubagentActivitySnapshot,
  ): ToolCallMetrics {
    let state = this.byEntryId.get(entry.id);
    if (!state) {
      this.syncEntry(entry);
      state = this.byEntryId.get(entry.id)!;
    }
    return this.buildSnapshot(entry, state, opts, subagentCtx);
  }

  /** Evaluates the latest `ToolCallMetrics` snapshot for `toolCallId` in this scope, or undefined. */
  snapshotForCallId(
    toolCallId: string,
    entryLookup: (id: string) => ToolCallEntry | undefined,
    opts: ToolMetricsQueryOptions = {},
    subagentCtx?: SubagentActivitySnapshot,
  ): ToolCallMetrics | undefined {
    const entry = entryLookup(toolCallId);
    if (!entry) return undefined;
    return this.snapshotForEntry(entry, opts, subagentCtx);
  }

  private buildSnapshot(
    entry: ToolCallEntry,
    state: TrackedToolState,
    opts: ToolMetricsQueryOptions,
    subagentCtx?: SubagentActivitySnapshot,
  ): ToolCallMetrics {
    const nowMono = opts.nowMonoMs ?? this.now();
    const quietThresholdMs = opts.quietThresholdMs ?? this.quietThresholdMs;
    const category = classifyToolCategory(entry.name, entry.argumentsText);
    const mcp = category === "mcp" ? parseMcpToolName(entry.name) : undefined;
    const decision = entry.decision ?? state.decision;
    const approvalPending = entry.approvalPending;
    const settled = state.settled || entry.outputComplete;
    const command = state.command ?? entry.command;
    const result = state.result ?? entry.resultMetrics;

    const isLive =
      !settled &&
      state.execStarted &&
      !approvalPending &&
      decision !== "deny" &&
      decision !== "forbidden";

    // 1. Runtime execution elapsed time (post-approval only).
    let elapsedMs: number | null;
    if (settled) {
      elapsedMs = state.settledDurationMs ?? entry.executionDurationMs ?? null;
    } else if (state.execStarted && state.execStartedMonoMs !== null) {
      elapsedMs = Math.max(0, nowMono - state.execStartedMonoMs);
    } else {
      elapsedMs = null;
    }

    // 2. Last output age & client-observed UTF-8 delivery rate.
    let lastOutputAgeMs: number | null = null;
    let rateBytesPerSec: number | null = null;
    let outputState: ToolOutputState;

    if (settled) {
      outputState = state.hasOutput ? "settled" : "never";
      if (command?.background && state.backgroundOutputAgeMs !== null) {
        lastOutputAgeMs = state.backgroundOutputAgeMs;
      }
      rateBytesPerSec = null;
    } else if (!state.execStarted) {
      outputState = "never";
      lastOutputAgeMs = null;
      rateBytesPerSec = null;
    } else if (state.hasLiveOutput && state.lastOutputMonoMs !== null) {
      const age = Math.max(0, nowMono - state.lastOutputMonoMs);
      lastOutputAgeMs = age;
      outputState = age >= quietThresholdMs ? "quiet" : "streaming";
      rateBytesPerSec =
        nowMono < this.reconnectGuardUntilMonoMs ? null : state.rateWindow.rateAt(nowMono);
    } else if (state.hasOutput) {
      // Output existed from history/replay/reconnect backlog, not yet observed live: never fake age/rate.
      outputState = "unknown";
      lastOutputAgeMs = null;
      rateBytesPerSec = null;
    } else {
      outputState = "never";
      lastOutputAgeMs = null;
      rateBytesPerSec = null;
    }

    // 3. Subagent activity block.
    let subagent: ToolSubagentMetrics | undefined;
    if (category === "subagent") {
      const background = state.subagentBackground || (settled && subagentCtx?.running === true);
      subagent = {
        ...(subagentCtx?.sessionId !== undefined
          ? { sessionId: subagentCtx.sessionId }
          : entry.subagentSessionId !== undefined
            ? { sessionId: entry.subagentSessionId }
            : {}),
        running: subagentCtx?.running ?? (!settled && state.execStarted),
        activeToolCount: subagentCtx?.activeToolCount ?? 0,
        pendingApprovalCount: subagentCtx?.pendingApprovalCount ?? 0,
        lastActivityAgeMs: subagentCtx?.lastActivityAgeMs ?? null,
        background,
      };
    }

    // 4. Phase resolution.
    const phase = resolvePhase({
      entry,
      state,
      category,
      settled,
      approvalPending,
      decision,
      elapsedMs,
      lastOutputAgeMs,
      quietThresholdMs,
      command,
      subagent,
    });

    // 5. Estimated text output tokens (omitted on denied/forbidden/aborted/empty/placeholder-only).
    let estimatedOutputTokens: number | undefined;
    if (phase !== "denied" && phase !== "forbidden" && phase !== "aborted") {
      if (settled) {
        estimatedOutputTokens = state.settledEstimatedOutputTokens;
      } else if (state.streamedHasNonWhitespace) {
        const streamingTokens = Math.ceil(state.streamedAsciiChars / 4) + state.streamedWideChars;
        if (streamingTokens > 0) estimatedOutputTokens = streamingTokens;
      }
    }

    return {
      key: state.key,
      toolCallId: entry.toolCallId,
      entryId: entry.id,
      name: entry.name,
      ...(this.origin !== undefined ? { origin: this.origin } : {}),
      category,
      phase,
      isLive,
      fromReplay: state.fromReplay,
      elapsedMs,
      outputState,
      hasOutput: state.hasOutput,
      lastOutputAgeMs,
      rateBytesPerSec,
      receivedOutputBytes: state.receivedOutputBytes,
      ...(estimatedOutputTokens !== undefined ? { estimatedOutputTokens } : {}),
      approvalPending,
      ...(decision !== undefined ? { decision } : {}),
      ...(command !== undefined ? { command } : {}),
      ...(result !== undefined ? { result } : {}),
      ...(mcp !== undefined ? { mcp } : {}),
      ...(subagent !== undefined ? { subagent } : {}),
    };
  }
}

function resolvePhase(ctx: {
  readonly entry: ToolCallEntry;
  readonly state: TrackedToolState;
  readonly category: ToolMetricCategory;
  readonly settled: boolean;
  readonly approvalPending: boolean;
  readonly decision: ApprovalDecision | undefined;
  readonly elapsedMs: number | null;
  readonly lastOutputAgeMs: number | null;
  readonly quietThresholdMs: number;
  readonly command: ToolCommandOutcome | undefined;
  readonly subagent: ToolSubagentMetrics | undefined;
}): ToolMetricPhase {
  if (ctx.decision === "forbidden") return "forbidden";
  if (ctx.decision === "deny") return "denied";
  if (ctx.approvalPending) return "awaiting_approval";

  if (ctx.settled) {
    const status = ctx.entry.outputStatus ?? ctx.state.outputStatus ?? "completed";
    if (status === "fatal") return "failed";
    if (status === "aborted") return "aborted";
    if (ctx.command?.background) return "background";
    if (ctx.subagent?.background) return "background";
    if (ctx.command?.signal != null) return "signaled";
    if (typeof ctx.command?.exitCode === "number") return "exited";
    return "completed";
  }

  if (!ctx.state.execStarted) {
    if (ctx.decision === "allow") return "approved";
    return "preparing";
  }

  if (ctx.category === "mcp" && !ctx.state.hasOutput) {
    return "waiting_remote";
  }

  if (ctx.category === "subagent") {
    return "running";
  }

  if (ctx.lastOutputAgeMs !== null) {
    if (ctx.lastOutputAgeMs >= ctx.quietThresholdMs) return "quiet";
    return "running";
  }

  if (!ctx.state.hasOutput && ctx.elapsedMs !== null && ctx.elapsedMs >= ctx.quietThresholdMs) {
    return "quiet";
  }

  return "running";
}

const TOOL_EMPTY_NOTE = "[no output]";
const EXIT_CODE_TRAILER_RE = /^\[exit code: (?:-?\d+|unknown)\]$/;
const SIGNAL_TRAILER_RE = /^\[terminated by signal [A-Z0-9_+-]+\]$/;

function clearStreamedTokenCounters(state: TrackedToolState): void {
  state.streamedAsciiChars = 0;
  state.streamedWideChars = 0;
  state.streamedPendingHighSurrogate = false;
  state.streamedHasNonWhitespace = false;
}

/**
 * Updates incremental ASCII/wide code-point counters in O(chunk.length) to match
 * `@prismshadow/penguin-core/context-limits`'s `approximateTokens` (`ceil(ascii / 4) + wide`),
 * including surrogate pairs split across consecutive streaming chunks.
 */
function accumulateStreamedTokens(state: TrackedToolState, chunk: string): void {
  const len = chunk.length;
  if (len === 0) return;

  if (!state.streamedHasNonWhitespace && chunk.trim().length > 0) {
    state.streamedHasNonWhitespace = true;
  }

  let i = 0;
  if (state.streamedPendingHighSurrogate) {
    state.streamedPendingHighSurrogate = false;
    const first = chunk.charCodeAt(0);
    if (first >= 0xdc00 && first <= 0xdfff) {
      i = 1;
    }
  }

  let ascii = 0;
  let wide = 0;
  for (; i < len; i += 1) {
    const code = chunk.charCodeAt(i);
    if (code < 0x80) {
      ascii += 1;
    } else {
      wide += 1;
      if (code >= 0xd800 && code <= 0xdbff) {
        if (i + 1 < len) {
          const next = chunk.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            i += 1;
          }
        } else {
          state.streamedPendingHighSurrogate = true;
        }
      }
    }
  }

  state.streamedAsciiChars += ascii;
  state.streamedWideChars += wide;
}

function isImagePlaceholderOnly(trimmed: string): boolean {
  if (trimmed === IMAGE_PLACEHOLDER) return true;
  if (!trimmed.includes("\n")) return false;
  for (const line of trimmed.split("\n")) {
    const t = line.trim();
    if (t.length > 0 && t !== IMAGE_PLACEHOLDER) return false;
  }
  return true;
}

function isEngineEmptyCommandTrailer(trimmed: string, command: ToolCommandOutcome): boolean {
  if (command.rawOutputBytes !== 0) return false;
  if (typeof command.exitCode === "number") {
    if (command.exitCode !== 0 && trimmed === `[exit code: ${command.exitCode}]`) return true;
  } else if (EXIT_CODE_TRAILER_RE.test(trimmed)) {
    return true;
  }
  if (typeof command.signal === "string") {
    if (trimmed === `[terminated by signal ${command.signal}]`) return true;
  } else if (command.signal === undefined && SIGNAL_TRAILER_RE.test(trimmed)) {
    return true;
  }
  return false;
}

function estimateSettledOutputTokens(args: {
  readonly rawOutput: string;
  readonly status: ToolStatus;
  readonly command?: ToolCommandOutcome;
}): number | undefined {
  if (args.status === "aborted") return undefined;
  const trimmed = args.rawOutput.trim();
  if (trimmed.length === 0) return undefined;

  const command = args.command;
  const hasConfirmedCommandOutput =
    command?.rawOutputBytes !== undefined && command.rawOutputBytes > 0;
  if (!hasConfirmedCommandOutput) {
    if (trimmed === TOOL_EMPTY_NOTE) return undefined;
    if (isImagePlaceholderOnly(trimmed)) return undefined;
    if (command !== undefined && isEngineEmptyCommandTrailer(trimmed, command)) return undefined;
  }

  const tokens = approximateTokens(args.rawOutput);
  return tokens > 0 ? tokens : undefined;
}
