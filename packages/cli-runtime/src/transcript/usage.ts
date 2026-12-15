/**
 * Pure per-task and cumulative session usage accounting shared by `StreamRenderer` and
 * `Transcript`.
 *
 * Keeps fixed O(1) scalar state (zero retained records or growing collections), so plain CLI
 * sessions never accumulate memory while structured TUI sessions read live snapshots with the
 * exact same numbers:
 *   - Context occupancy = `request.total` of the latest main-session non-compaction request;
 *     delta = ending context minus starting context (may be negative after compaction).
 *   - Session tokens = main `session.total` + cumulative subagent `request.total`;
 *     task delta = sum of main non-compaction + subagent + mid-turn compaction `request.total`.
 *   - Compaction usage is staged until a subsequent non-compaction `request_end` proves the
 *     compaction ran mid-turn; wrap-up / manual compactions outside a turn are discarded at
 *     task end.
 *   - Elapsed = last non-compaction `request_end` timestamp minus first task message timestamp,
 *     falling back to wall-clock `elapsedMs` when no `request_end` arrived.
 */
import type { StopReason, TokenCounts, TokenUsagePayload } from "@prismshadow/penguin-core";
import { parseContextWindow, parseTimestampMs } from "./shared.js";
import type { SpeedSnapshot } from "./speed.js";

/** Three-bucket + total token counts (mirrors AMSP `TokenCounts` in camelCase). */
export interface TokenBuckets {
  cacheRead: number;
  cacheWrite: number;
  output: number;
  total: number;
}

/** Live usage snapshot for status bars, headers, and inspectors. */
export interface UsageSnapshot {
  /** Most recent main-session non-compaction request total tokens. */
  contextNow: number;
  /** Effective context window when known (`session_meta` or `task_state`). */
  contextWindow?: number;
  /** Rounded occupancy percentage (`0..100+`), or undefined when `contextWindow` is unknown. */
  contextPercent?: number;
  /** True after a completed compaction until the next normal request reports new occupancy. */
  contextStale: boolean;
  /** Main session cumulative tokens (`session.total`). */
  sessionTotal: number;
  /** Cumulative subagent request tokens across the session. */
  subagentTotal: number;
  /** Combined session tokens (`sessionTotal + subagentTotal`). */
  totalTokens: number;
  /** Current in-flight task tokens (parent + subagent + settled mid-turn compaction). */
  taskTokens: number;
  /** Current in-flight task token breakdown by bucket. */
  taskBuckets: TokenBuckets;
  /** Latest main-session cumulative token breakdown by bucket (`token_usage.session`). */
  sessionBuckets: TokenBuckets;
  /** Cumulative elapsed time across settled tasks (ms). */
  sessionElapsedMs: number;
  /** Whether any task usage has been recorded since the last reset. */
  hasUsage: boolean;
  /** True once any main-session `token_usage` has been observed since reset. */
  hasMainUsage?: true;
  /** True once any non-compaction main-session `token_usage` has reported context occupancy since reset. */
  hasMainContext?: true;
  /** Latest normal main-session request cache hit percentage (`0..100`), omitted when unknown. */
  cacheHitPercent?: number;
  /** Main-session decode speed and TTFT snapshot, omitted when unavailable. */
  speed?: SpeedSnapshot;
}

/** Settled stats produced at the end of a Task that observed token usage. */
export interface TaskUsageSummary {
  context: number;
  contextDelta: number;
  contextWindow?: number;
  contextPercent?: number;
  tokens: number;
  tokensDelta: number;
  elapsedMs: number;
  elapsedDeltaMs: number;
  taskBuckets: TokenBuckets;
}

/** Compaction token summary returned when `endCompaction` closes a compaction that used tokens. */
export interface CompactionUsageSummary {
  totalTokens: number;
  compactionTokens: number;
}

function emptyBuckets(): TokenBuckets {
  return { cacheRead: 0, cacheWrite: 0, output: 0, total: 0 };
}

function addTokenCounts(target: TokenBuckets, src: TokenCounts): void {
  target.cacheRead += src.cache_read;
  target.cacheWrite += src.cache_write;
  target.output += src.output;
  target.total += src.total;
}

function addBuckets(target: TokenBuckets, src: TokenBuckets): void {
  target.cacheRead += src.cacheRead;
  target.cacheWrite += src.cacheWrite;
  target.output += src.output;
  target.total += src.total;
}

export class UsageTracker {
  private contextWindow: number | undefined;
  private contextNow = 0;
  private contextAtTaskStart = 0;
  private contextStale = false;
  private sessionTotal = 0;
  private subagentTotal = 0;
  private sessionElapsedMs = 0;

  private sessionBuckets: TokenBuckets = emptyBuckets();
  private taskBuckets: TokenBuckets = emptyBuckets();
  private pendingCompactionBuckets: TokenBuckets = emptyBuckets();

  private taskTokens = 0;
  private hasUsage = false;
  private hasMainUsage = false;
  private hasMainContext = false;
  private cacheHitPercent: number | undefined;
  private compactionActive = false;
  private compactionTokens = 0;
  private pendingCompactionTokens = 0;

  private taskFirstTsMs: number | null = null;
  private taskLastReqEndMs: number | null = null;

  /** Whether a main-session compaction span is currently open. */
  get isCompacting(): boolean {
    return this.compactionActive;
  }

  /** Effective context window when known. */
  get window(): number | undefined {
    return this.contextWindow;
  }

  /** Adopts the effective context window (clears on `"unknown"` / non-positive). */
  setContextWindow(raw: number | string | undefined): void {
    this.contextWindow = parseContextWindow(raw);
  }

  /** Clears the context window when switching to a different Session. */
  clearContextWindow(): void {
    this.contextWindow = undefined;
  }

  /** Records the timestamp of the task's first non-`session_meta`, non-`session_update` main record. */
  noteTaskTimestamp(timestamp: string): void {
    if (this.taskFirstTsMs !== null) return;
    const ms = parseTimestampMs(timestamp);
    if (ms !== undefined) this.taskFirstTsMs = ms;
  }

  /** Records main-session `token_usage`. */
  trackMainUsage(p: TokenUsagePayload): void {
    this.hasMainUsage = true;
    this.sessionTotal = p.session.total;
    this.sessionBuckets = {
      cacheRead: p.session.cache_read,
      cacheWrite: p.session.cache_write,
      output: p.session.output,
      total: p.session.total,
    };
    if (this.compactionActive) {
      this.pendingCompactionTokens += p.request.total;
      addTokenCounts(this.pendingCompactionBuckets, p.request);
      this.compactionTokens += p.request.total;
      return;
    }
    this.taskTokens += p.request.total;
    addTokenCounts(this.taskBuckets, p.request);
    this.contextNow = p.request.total;
    this.hasMainContext = true;
    this.contextStale = false;
    this.hasUsage = true;
    const promptInput = p.request.cache_read + p.request.cache_write;
    if (
      Number.isFinite(p.request.cache_read) &&
      Number.isFinite(p.request.cache_write) &&
      p.request.cache_read >= 0 &&
      p.request.cache_write >= 0 &&
      promptInput > 0
    ) {
      this.cacheHitPercent = Math.min(
        100,
        Math.max(0, Math.round((p.request.cache_read / promptInput) * 100)),
      );
    } else {
      this.cacheHitPercent = undefined;
    }
  }

  /** Records nested subagent `token_usage` (counts toward task delta and session total, not main context). */
  trackSubagentUsage(p: TokenUsagePayload): void {
    this.taskTokens += p.request.total;
    addTokenCounts(this.taskBuckets, p.request);
    this.subagentTotal += p.request.total;
    this.hasUsage = true;
  }

  /** Opens a main-session compaction span. */
  beginCompaction(): void {
    this.compactionActive = true;
    this.compactionTokens = 0;
  }

  /** Closes a main-session compaction span and returns compaction token stats if any tokens were spent. */
  endCompaction(status?: StopReason): CompactionUsageSummary | undefined {
    this.compactionActive = false;
    if (status === "completed") this.contextStale = true;
    const used = this.compactionTokens;
    this.compactionTokens = 0;
    if (used <= 0) return undefined;
    return {
      totalTokens: this.sessionTotal + this.subagentTotal,
      compactionTokens: used,
    };
  }

  /** Records a non-compaction `request_end`: updates elapsed endpoint and attributes mid-turn compaction usage. */
  noteRequestEnd(timestamp: string): void {
    if (this.compactionActive) return;
    const ms = parseTimestampMs(timestamp);
    if (ms !== undefined) this.taskLastReqEndMs = ms;
    if (this.pendingCompactionTokens > 0) {
      this.taskTokens += this.pendingCompactionTokens;
      addBuckets(this.taskBuckets, this.pendingCompactionBuckets);
      this.pendingCompactionTokens = 0;
      this.pendingCompactionBuckets = emptyBuckets();
      this.hasUsage = true;
    }
  }

  /**
   * Settles the current task, advances cumulative elapsed time and context baseline, resets
   * per-task counters, and returns a summary if the task observed usage (null otherwise).
   */
  endTask(elapsedMs = 0): TaskUsageSummary | null {
    const elapsed =
      this.taskFirstTsMs !== null && this.taskLastReqEndMs !== null
        ? Math.max(0, this.taskLastReqEndMs - this.taskFirstTsMs)
        : elapsedMs;
    this.sessionElapsedMs += elapsed;

    let summary: TaskUsageSummary | null = null;
    if (this.hasUsage) {
      const contextDelta = this.contextNow - this.contextAtTaskStart;
      const contextPercent =
        this.contextWindow === undefined
          ? undefined
          : Math.round((this.contextNow / this.contextWindow) * 100);
      summary = {
        context: this.contextNow,
        contextDelta,
        ...(this.contextWindow !== undefined ? { contextWindow: this.contextWindow } : {}),
        ...(contextPercent !== undefined ? { contextPercent } : {}),
        tokens: this.sessionTotal + this.subagentTotal,
        tokensDelta: this.taskTokens,
        elapsedMs: this.sessionElapsedMs,
        elapsedDeltaMs: elapsed,
        taskBuckets: { ...this.taskBuckets },
      };
      this.contextAtTaskStart = this.contextNow;
    }

    this.resetTaskCounters();
    return summary;
  }

  /**
   * Cleans up after a manual `/compact` outside a Task boundary: adds elapsed time and
   * resets task/compaction counters without advancing `contextAtTaskStart` or producing stats.
   */
  endCompact(elapsedMs = 0): void {
    this.sessionElapsedMs += elapsedMs;
    this.resetTaskCounters();
  }

  /**
   * Primes the baseline after replaying finished history so the next live task computes
   * deltas relative to the replayed history rather than zero.
   */
  settleHistoryBaseline(): void {
    this.contextAtTaskStart = this.contextNow;
    this.resetTaskCounters();
  }

  /** Resets all session and task state back to zero. */
  reset(): void {
    this.contextWindow = undefined;
    this.contextNow = 0;
    this.contextAtTaskStart = 0;
    this.contextStale = false;
    this.sessionTotal = 0;
    this.subagentTotal = 0;
    this.sessionElapsedMs = 0;
    this.hasMainUsage = false;
    this.hasMainContext = false;
    this.cacheHitPercent = undefined;
    this.sessionBuckets = emptyBuckets();
    this.resetTaskCounters();
  }

  /** Returns a read-only snapshot of the current cumulative and in-flight usage. */
  snapshot(speed?: SpeedSnapshot): UsageSnapshot {
    const contextPercent =
      this.contextWindow === undefined || !this.hasMainContext
        ? undefined
        : Math.round((this.contextNow / this.contextWindow) * 100);
    return {
      contextNow: this.contextNow,
      ...(this.contextWindow !== undefined ? { contextWindow: this.contextWindow } : {}),
      ...(contextPercent !== undefined ? { contextPercent } : {}),
      contextStale: this.contextStale,
      sessionTotal: this.sessionTotal,
      subagentTotal: this.subagentTotal,
      totalTokens: this.sessionTotal + this.subagentTotal,
      taskTokens: this.taskTokens,
      taskBuckets: { ...this.taskBuckets },
      sessionBuckets: { ...this.sessionBuckets },
      sessionElapsedMs: this.sessionElapsedMs,
      hasUsage: this.hasUsage,
      ...(this.hasMainUsage ? { hasMainUsage: true as const } : {}),
      ...(this.hasMainContext ? { hasMainContext: true as const } : {}),
      ...(this.cacheHitPercent !== undefined ? { cacheHitPercent: this.cacheHitPercent } : {}),
      ...(speed !== undefined ? { speed } : {}),
    };
  }

  private resetTaskCounters(): void {
    this.taskTokens = 0;
    this.taskBuckets = emptyBuckets();
    this.pendingCompactionTokens = 0;
    this.pendingCompactionBuckets = emptyBuckets();
    this.taskFirstTsMs = null;
    this.taskLastReqEndMs = null;
    this.hasUsage = false;
    this.compactionActive = false;
    this.compactionTokens = 0;
  }
}
