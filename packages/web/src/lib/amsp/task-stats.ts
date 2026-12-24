/**
 * Task stats row semantics (aligned line-by-line with the CLI "stats info").
 *
 * Each Task shows one stats row on completion, covering context, Token usage, and elapsed time —
 * all as Session-level cumulative values plus this-Task deltas:
 *   - Context: `request.total` from the most recent (main session) `token_usage`; delta = this
 *     Task's ending value minus the previous Task's ending value. Can be negative (compaction
 *     drop-off / provider stripping historical thinking); not clamped to non-negative;
 *   - Token: main session's latest `session.total` plus each subagent's `request.total`,
 *     Session-level cumulative; delta = sum of `total` across this Task's parent + subagent
 *     Requests (delta and cumulative share the same basis);
 *   - Elapsed: accumulated across Tasks; delta = this Task's elapsed time (= this round's last
 *     non-compaction request_end minus the first message; see stream-model).
 * Compaction attribution depends on whether it falls **within or after this round's span**
 * (test: is there still a normal Request in this round after the compaction?):
 *   - Automatic compaction **mid-round** (engine compacts then keeps running with carry-over) →
 *     elapsed time is enclosed by the span, Token / cost count toward this round (see
 *     commitPendingCompaction) — it genuinely is time and cost spent finishing this round's work;
 *   - Compaction **after round end** (wrap-up auto-compaction / manual /compact) → falls after the
 *     round's end, elapsed time and Token both excluded from this round.
 * Neither case updates the context basis or counts toward TPS (compaction is not a user request).
 * The session's `session.total` always tracks the provider (including compaction, so nothing
 * leaks at the session level; total session cost is reconciled separately server-side from the
 * session total). The compaction banner doesn't display Token.
 *
 * The stats row on the chat page reports **this round's usage** (`tokensByBucket` + `outputTps` +
 * `elapsedDeltaMs` + this round's cost) — all six answer "how much did this round cost";
 * **current context occupancy** is not duplicated in the stats row, it's shown separately by the
 * ring below the input box (`contextNow` / context window). Output TPS = this Task's main-session
 * output tokens ÷ LLM generation seconds (`taskMainOutput / taskLlmMs`, LLM duration taken from
 * paired request event wall-clock times; see stream-model).
 *
 * Pure logic module, no React dependency; driven by stream-model.ts.
 */
import { addTokenCounts } from "@prismshadow/amsp";
import type { TokenCounts, TokenModalities, TokenUsagePayload } from "@prismshadow/amsp";
import type { MessagesPageInfo } from "@prismshadow/penguin-server/api";
import {
  usageCostUsd,
  type UsageCounts,
  type UsageRates,
} from "@prismshadow/penguin-core/usage-cost";
import { computeTps, formatTps, humanizeTokens } from "../format";

/**
 * Token three buckets (cached input / uncached input / output), with their modality split when
 * not all text.
 */
export type TokenBucketCounts = UsageCounts;

/**
 * A row's prices: three text prices in USD per million tokens and optional per-modality and
 * per-call prices (mirrors the server's ModelPricingDto shape).
 */
export type BucketPricing = UsageRates;

/**
 * Converts a three-bucket Token count to USD at per-million-token pricing; null when no pricing
 * is configured (uncosted — callers omit the figure rather than fabricating a $0). Shared by the
 * per-reply stats row's turn cost and the header's live session cost, so the two conversions can
 * never drift apart.
 */
export function bucketCostUsd(
  buckets: TokenBucketCounts,
  pricing: BucketPricing | null | undefined,
): number | null {
  if (!pricing) return null;
  return usageCostUsd(buckets, pricing);
}

/**
 * The modality split after adding one Request's counts to an accumulated three: absent while
 * every Token so far was text with no tool call. Read before the sums are advanced.
 */
function addModalities(
  acc: TokenModalities | undefined,
  sums: { cacheRead: number; cacheWrite: number; output: number },
  add: TokenCounts,
): TokenModalities | undefined {
  if (acc === undefined && add.modalities === undefined) return undefined;
  const base: TokenCounts = {
    cache_read: sums.cacheRead,
    cache_write: sums.cacheWrite,
    output: sums.output,
    total: 0,
    ...(acc !== undefined ? { modalities: acc } : {}),
  };
  return addTokenCounts(base, add).modalities;
}

/** The server's part of the header's elapsed time (server `WorkBefore`). */
export type PriorWork = NonNullable<MessagesPageInfo["prior"]["work"]>;

/** Stats tracker: Session-level cumulative counts that persist across Tasks + this-Task delta counts. */
export interface TaskStatsTracker {
  /** Current context occupancy = total from the most recent main-session request (not updated by compaction requests). */
  contextNow: number;
  /**
   * Context occupancy is stale: after a successful compaction the old value is invalid, and the
   * new value isn't known until the next normal Request's token_usage arrives. The live ring
   * draws an empty ring based on this flag (occupancy unknown) instead of falling back to the
   * pre-compaction value. Cleared as soon as the next normal Request reports in.
   */
  contextStale: boolean;
  /** Context at the last stats row produced (delta baseline). */
  contextAtLastStats: number;
  /** session.total from the main session's most recent token_usage. */
  sessionTotal: number;
  /** Session-level cumulative of subagent request.total (persists across Tasks). */
  subagentTotal: number;
  /** This Task's cumulative parent + subagent Request total (the stats row's Token delta). */
  taskTokens: number;
  /** This Task's cumulative parent + subagent Request bucketed usage (for real-time cost calc of this round). */
  taskCacheRead: number;
  taskCacheWrite: number;
  taskOutput: number;
  /** The modality split of the three above; absent while all of it is text. */
  taskModalities?: TokenModalities;
  /** This Task's main-session Request output-token cumulative (main session only, for output TPS; consistent with the Trace page's per-round basis). */
  taskMainOutput: number;
  /** This Task's main-session LLM generation duration cumulative (ms, request_begin↔request_end wall clock; compaction requests excluded). */
  taskLlmMs: number;
  /**
   * This Task's main-session tool EXECUTION intervals (epoch ms), merged into `sessionToolMs`
   * when the Task closes. Kept as intervals rather than a running sum because tool calls run in
   * parallel: summing their durations would report more tool time than the clock ever spent.
   * Only the execution half is recorded — the argument-generation half is the model streaming
   * arguments and is already inside `taskLlmMs`, and the human approval wait belongs to neither.
   */
  taskToolIntervals: Array<[number, number]>;
  /**
   * **Pending** bucket for compaction request usage: when compaction arrives, it's not yet known
   * whether it's **mid-round** (a normal Request still follows in this round → usage belongs to
   * this round) or **after round end** (wrap-up compaction / manual /compact → usage doesn't
   * belong to this round). Held here until the next non-compaction request_end arrives (proving
   * mid-round), at which point commitPendingCompaction settles it into this round; otherwise
   * discarded by resetTaskCounters when the Task closes. Counts only toward Token / cost, not
   * toward the context basis or TPS (consistent with compaction being its own round).
   */
  pendingCompactionTokens: number;
  pendingCompactionCacheRead: number;
  pendingCompactionCacheWrite: number;
  pendingCompactionOutput: number;
  /** The modality split of the pending three; absent while all of it is text. */
  pendingCompactionModalities?: TokenModalities;
  /** Whether token_usage occurred during this Task (if not, no stats row is produced). */
  hasUsage: boolean;
  /** Session total elapsed time (sum of each Task's elapsed time, ms): its own Tasks, no subagent's. */
  sessionElapsedMs: number;
  /** The finished Tasks as spans of server time (epoch ms), for the header's figure (session-work.ts). */
  workSpans: Array<[number, number]>;
  /** The time work was going on before the history window, subagents included. */
  priorWork: PriorWork;
  /**
   * Session cumulative model-API time (ms): the sum of the finished Tasks' `taskLlmMs`. Same
   * scope as `sessionElapsedMs` beside it — main session only, compaction excluded — so the
   * component and the total the header shows it under are measured over the same turns.
   */
  sessionLlmMs: number;
  /**
   * Session cumulative tool wall time (ms): per Task the union of `taskToolIntervals`, summed
   * across Tasks. May **overlap** `sessionLlmMs`, since a background tool keeps running while
   * the model decodes: the two are measured components of the elapsed time, not a partition of
   * it, and the display must never derive one from the other.
   */
  sessionToolMs: number;
  /** Compaction in progress (between compaction_begin and end). */
  compactionActive: boolean;
}

export function createTaskStatsTracker(): TaskStatsTracker {
  return {
    contextNow: 0,
    contextStale: false,
    contextAtLastStats: 0,
    sessionTotal: 0,
    subagentTotal: 0,
    taskTokens: 0,
    taskCacheRead: 0,
    taskCacheWrite: 0,
    taskOutput: 0,
    taskMainOutput: 0,
    taskLlmMs: 0,
    taskToolIntervals: [],
    pendingCompactionTokens: 0,
    pendingCompactionCacheRead: 0,
    pendingCompactionCacheWrite: 0,
    pendingCompactionOutput: 0,
    hasUsage: false,
    sessionElapsedMs: 0,
    workSpans: [],
    priorWork: { from: 0, ms: 0, spans: [], running: [] },
    sessionLlmMs: 0,
    sessionToolMs: 0,
    compactionActive: false,
  };
}

/**
 * Total length of the **union** of the given intervals (ms): overlapping and nested runs count
 * once, so parallel tool calls yield wall time instead of a sum of durations. Input order does
 * not matter, and repeating an identical interval changes nothing — which is what lets a tool
 * whose duration settles twice (a streamed stop and then the complete message) be recorded
 * twice without inflating the figure.
 */
export function mergedIntervalMs(intervals: ReadonlyArray<readonly [number, number]>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [openStart, openEnd] = sorted[0]!;
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i]!;
    if (start > openEnd) {
      total += openEnd - openStart;
      openStart = start;
      openEnd = end;
    } else if (end > openEnd) {
      openEnd = end;
    }
  }
  return total + (openEnd - openStart);
}

/**
 * Records one settled tool EXECUTION interval into the open Task (called by stream-model when a
 * tool's output closes). Zero-length and reversed intervals are dropped rather than clamped:
 * they carry no wall time, and keeping them would only grow the array.
 */
export function addToolExecution(t: TaskStatsTracker, startMs: number, endMs: number): void {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return;
  t.taskToolIntervals.push([startMs, endMs]);
}

/**
 * Seed the tracker with the cumulative stats accrued BEFORE a partial history window
 * (MessagesPageInfo.prior from a windowed GET /messages): finished-Task elapsed,
 * subagent token totals, and the last session/context token readings. Applied before
 * the window's messages replay, so header chips and per-turn cumulative rows land on
 * the same figures a full-transcript load computes. sessionTotal/contextNow are only
 * "last seen" fallbacks — any token_usage inside the window overwrites them; the
 * elapsed/subagent/delta baselines genuinely accumulate on top.
 */
export function seedPriorStats(
  t: TaskStatsTracker,
  prior: {
    subagentTokens: number;
    elapsedMs: number;
    apiMs: number;
    toolMs: number;
    sessionTokens: number;
    contextTokens: number;
    work?: PriorWork;
  },
): void {
  t.subagentTotal = prior.subagentTokens;
  t.sessionElapsedMs = prior.elapsedMs;
  // A server that predates `work` counts the Session's own Tasks alone.
  t.priorWork = prior.work
    ? structuredClone(prior.work)
    : { from: 0, ms: prior.elapsedMs, spans: [], running: [] };
  // The elapsed breakdown is seeded alongside its total: seeding one without the others would
  // show a windowed reload a full elapsed time next to components covering only the window.
  t.sessionLlmMs = prior.apiMs;
  t.sessionToolMs = prior.toolMs;
  t.sessionTotal = prior.sessionTokens;
  t.contextNow = prior.contextTokens;
  // The first in-window stats row's context delta measures against the pre-window
  // occupancy, not against zero.
  t.contextAtLastStats = prior.contextTokens;
}

/** This Task's bucketed accumulation (shared by main + subagent sessions; for real-time cost calc). */
function addBuckets(t: TaskStatsTracker, p: TokenUsagePayload): void {
  setTaskModalities(t, addModalities(t.taskModalities, taskSums(t), p.request));
  t.taskCacheRead += p.request.cache_read;
  t.taskCacheWrite += p.request.cache_write;
  t.taskOutput += p.request.output;
}

/** Main-session token_usage: normal requests count toward this Task; compaction requests are held pending (attribution undetermined, see pendingCompactionTokens). */
export function trackMainUsage(t: TaskStatsTracker, p: TokenUsagePayload): void {
  // The session cumulative always tracks the provider's session.total (including compaction, so
  // nothing is missed at the session level; total session cost is reconciled separately
  // server-side from the session total, unaffected by this).
  t.sessionTotal = p.session.total;
  if (t.compactionActive) {
    // Compaction usage is held pending: whether it belongs to this round depends on whether a
    // normal Request follows in this round (mid-round → belongs; after round end → doesn't).
    // Doesn't update the context basis (post-compaction occupancy comes from the next normal
    // request) or count toward TPS (compaction is not a user request).
    t.pendingCompactionTokens += p.request.total;
    const pending = addModalities(
      t.pendingCompactionModalities,
      {
        cacheRead: t.pendingCompactionCacheRead,
        cacheWrite: t.pendingCompactionCacheWrite,
        output: t.pendingCompactionOutput,
      },
      p.request,
    );
    if (pending === undefined) delete t.pendingCompactionModalities;
    else t.pendingCompactionModalities = pending;
    t.pendingCompactionCacheRead += p.request.cache_read;
    t.pendingCompactionCacheWrite += p.request.cache_write;
    t.pendingCompactionOutput += p.request.output;
    return;
  }
  t.taskTokens += p.request.total;
  addBuckets(t, p);
  t.contextNow = p.request.total; // Current context occupancy = total from the most recent normal request
  t.contextStale = false; // New occupancy measured, ring resumes showing a real value
  t.taskMainOutput += p.request.output; // Output TPS numerator (normal requests only)
  t.hasUsage = true;
}

/**
 * Settles pending compaction usage: called by stream-model at a **non-compaction** request_end —
 * reaching this point means the preceding compaction is followed by a normal Request in this
 * round (compaction **mid-round**), so its Token / cost belongs to this round. Counted into the
 * Token and cost buckets, but **not** into TPS (taskMainOutput — compaction output is not
 * user-requested generation) or the context basis.
 */
export function commitPendingCompaction(t: TaskStatsTracker): void {
  if (t.pendingCompactionTokens === 0) return;
  t.taskTokens += t.pendingCompactionTokens;
  setTaskModalities(
    t,
    addModalities(t.taskModalities, taskSums(t), {
      cache_read: t.pendingCompactionCacheRead,
      cache_write: t.pendingCompactionCacheWrite,
      output: t.pendingCompactionOutput,
      total: 0,
      ...(t.pendingCompactionModalities !== undefined
        ? { modalities: t.pendingCompactionModalities }
        : {}),
    }),
  );
  t.taskCacheRead += t.pendingCompactionCacheRead;
  t.taskCacheWrite += t.pendingCompactionCacheWrite;
  t.taskOutput += t.pendingCompactionOutput;
  t.hasUsage = true;
  clearPendingCompaction(t);
}

/** Discards pending compaction usage (compaction **after round end**: no further Request in this round follows, so it doesn't belong to this round). */
function clearPendingCompaction(t: TaskStatsTracker): void {
  t.pendingCompactionTokens = 0;
  t.pendingCompactionCacheRead = 0;
  t.pendingCompactionCacheWrite = 0;
  t.pendingCompactionOutput = 0;
  delete t.pendingCompactionModalities;
}

/** This Task's three accumulated buckets (the sums the modality split is relative to). */
function taskSums(t: TaskStatsTracker): { cacheRead: number; cacheWrite: number; output: number } {
  return { cacheRead: t.taskCacheRead, cacheWrite: t.taskCacheWrite, output: t.taskOutput };
}

function setTaskModalities(t: TaskStatsTracker, m: TokenModalities | undefined): void {
  if (m === undefined) delete t.taskModalities;
  else t.taskModalities = m;
}

/**
 * Adds one main-session LLM Request's wall-clock duration (request_begin↔request_end outer time
 * difference) to this Task's LLM duration (for output TPS); called by stream-model when pairing
 * request events, compaction requests excluded.
 */
export function addLlmDuration(t: TaskStatsTracker, ms: number): void {
  if (ms > 0) t.taskLlmMs += ms;
}

/** Subagent (with origin) token_usage: request delta counts toward this Task and the Session-level subagent cumulative. */
export function trackSubagentUsage(t: TaskStatsTracker, p: TokenUsagePayload): void {
  t.taskTokens += p.request.total;
  addBuckets(t, p);
  t.subagentTotal += p.request.total;
  t.hasUsage = true;
}

/** Enter compaction interval (see module comment). */
export function beginCompaction(t: TaskStatsTracker): void {
  t.compactionActive = true;
}

/**
 * End the compaction interval.
 *
 * On **successful** compaction, marks context occupancy stale (`contextStale`): the old context
 * has been replaced by a summary, so the pre-compaction number no longer holds, and the new
 * occupancy isn't known until the next normal Request's `token_usage` (the provider-reported
 * prompt size) arrives. Meanwhile the live ring draws an empty ring for "unknown" — it must not
 * still show "almost full" right after the user runs `/compact`, since after a manual compaction
 * the user specifically wants to see whether space was freed. On non-completed status
 * (abandoned/interrupted), the original context is retained (see core's
 * CompactionEndPayload.status) and the flag is not set.
 *
 * Note this only sets the flag, it does not clear `contextNow`: the latter also serves as
 * TaskStats' per-round history (`context` and the negative `contextDelta` for "compaction
 * drop-off"), and zeroing it would erase that record too. The two consumers need two different
 * views.
 */
export function endCompaction(t: TaskStatsTracker, status?: string): void {
  t.compactionActive = false;
  if (status === "completed") t.contextStale = true;
}

/**
 * Resets this-Task counters when a new Task starts: usage outside Task boundaries (e.g. manual
 * compaction) must not be mistakenly counted into the next Task's delta (corresponds to the
 * CLI's endCompact semantics).
 */
export function resetTaskCounters(t: TaskStatsTracker): void {
  t.taskTokens = 0;
  t.taskCacheRead = 0;
  t.taskCacheWrite = 0;
  t.taskOutput = 0;
  delete t.taskModalities;
  t.taskMainOutput = 0;
  t.taskLlmMs = 0;
  // Dropped, not folded into the session cumulative — the same treatment sessionElapsedMs gets
  // here: time measured outside a Task boundary belongs to no Task and enters no total.
  t.taskToolIntervals = [];
  // Unsettled pending compaction usage is discarded here: the round has ended and no further
  // Request follows in this round → compaction after round end, doesn't belong to this round.
  clearPendingCompaction(t);
  t.hasUsage = false;
  t.compactionActive = false;
}

/** Structured data for one stats row (rendered by the view layer via formatTaskStats). */
export interface TaskStats {
  context: number;
  contextDelta: number;
  tokens: number;
  tokensDelta: number;
  elapsedMs: number;
  elapsedDeltaMs: number;
  /** This Task's bucketed usage (the stats row's input/cached/output, also the basis for this round's cost calc; 0 when there's no token_usage). */
  tokensByBucket: TokenBucketCounts;
  /** This Task's output TPS = main-session output tokens ÷ LLM generation seconds; null when there's no LLM timing. */
  outputTps: number | null;
}

/**
 * Task end: settles Session elapsed time and produces a stats snapshot; returns null if no
 * token_usage occurred during this Task (no stats row shown, but elapsed time still accumulates).
 * Resets this-Task counters and advances the context delta baseline after producing the snapshot.
 */
export function endTask(t: TaskStatsTracker, elapsedMs: number): TaskStats | null {
  t.sessionElapsedMs += elapsedMs;
  // The two components fold on the same boundary as the total above and are cleared here, so
  // the early return below (a Task with no usage) cannot leave them to be folded a second time.
  // taskLlmMs is still the TPS denominator further down, so it is read out before clearing.
  const taskLlmMs = t.taskLlmMs;
  t.sessionLlmMs += taskLlmMs;
  t.sessionToolMs += mergedIntervalMs(t.taskToolIntervals);
  t.taskLlmMs = 0;
  t.taskToolIntervals = [];
  // Unsettled pending compaction usage is discarded at close: the round's end is fixed and no
  // further Request follows in this round → compaction after round end, doesn't belong to this round.
  clearPendingCompaction(t);
  if (!t.hasUsage) {
    t.taskTokens = 0;
    return null;
  }
  const stats: TaskStats = {
    context: t.contextNow,
    contextDelta: t.contextNow - t.contextAtLastStats,
    tokens: t.sessionTotal + t.subagentTotal,
    tokensDelta: t.taskTokens,
    elapsedMs: t.sessionElapsedMs,
    elapsedDeltaMs: elapsedMs,
    tokensByBucket: {
      cacheRead: t.taskCacheRead,
      cacheWrite: t.taskCacheWrite,
      output: t.taskOutput,
      ...(t.taskModalities !== undefined ? { modalities: t.taskModalities } : {}),
    },
    outputTps: computeTps(t.taskMainOutput, taskLlmMs),
  };
  t.contextAtLastStats = t.contextNow;
  t.taskTokens = 0;
  t.taskCacheRead = 0;
  t.taskCacheWrite = 0;
  t.taskOutput = 0;
  delete t.taskModalities;
  t.taskMainOutput = 0;
  t.hasUsage = false;
  t.compactionActive = false;
  return stats;
}

/** A subagent the history window does not hold began a Task (its `task_begin`, live). */
export function beginPriorWork(t: TaskStatsTracker, sessionId: string, sinceMs: number): void {
  if (t.priorWork.running.some((c) => c.sessionId === sessionId)) return;
  t.priorWork.running.push({ sessionId, since: sinceMs });
}

/**
 * It ended the Task: the time it worked is settled, up to the end of its work when this page saw
 * that (StreamModel.taskWorkEndMs), else up to the closing record.
 */
export function endPriorWork(
  t: TaskStatsTracker,
  sessionId: string,
  workEndMs: number | null,
  recordMs: number,
): void {
  const { priorWork } = t;
  const child = priorWork.running.find((c) => c.sessionId === sessionId);
  if (child === undefined) return;
  const endMs = workEndMs !== null && workEndMs >= child.since ? workEndMs : recordMs;
  priorWork.running = priorWork.running.filter((c) => c !== child);
  priorWork.spans.push([child.since, endMs]);
}

/** The two measured components of a Session's elapsed time (see sessionElapsedBreakdown). */
export interface ElapsedBreakdown {
  apiMs: number;
  toolMs: number;
}

/**
 * The elapsed time's breakdown for display: the settled cross-Task cumulative plus whatever the
 * OPEN Task has settled so far, so the parts keep pace with the ticking total instead of lagging
 * a whole Task behind it. Both are exact at every moment — a Request or tool still in flight
 * joins only when it closes, which is why the parts trail the total slightly mid-turn.
 *
 * They are two measurements, not a partition: they can overlap (a background tool running while
 * the model decodes) and they can undershoot (approval waits and harness overhead belong to
 * neither), so a caller must never derive one from the elapsed total minus the other.
 */
export function sessionElapsedBreakdown(t: TaskStatsTracker): ElapsedBreakdown {
  return {
    apiMs: t.sessionLlmMs + t.taskLlmMs,
    toolMs: t.sessionToolMs + mergedIntervalMs(t.taskToolIntervals),
  };
}

/**
 * Session elapsed time for live display (the header chip): the settled cross-Task cumulative
 * plus the currently running Task's wall clock so far. While no Task is open this is exactly
 * `sessionElapsedMs`, so the idle rendering equals the settled value. At task end {@link endTask}
 * folds the Task's elapsed into `sessionElapsedMs` in the same model update that flips `taskOpen`
 * off, so the live addition never double-counts across the boundary.
 *
 * The running addition counts from the model's task-start local clock (`taskStartLocalMs`),
 * clamped so a clock anomaly never makes the sum go backwards.
 *
 * This is the only place a local clock reaches the elapsed figure at all, and only to animate the
 * Task in flight. `taskStartLocalMs` is not the instant this client loaded the page: on a history
 * rebuild it is back-dated by the elapsed already behind the Task, measured entirely in server
 * time (see pushMessages), so reloading mid-run resumes the ticking value instead of restarting
 * it, covers an event still in flight, and carries no client/server clock offset. The moment the
 * Task settles the number is replaced by one computed from Trace timestamps alone.
 */
export function liveSessionElapsedMs(
  t: TaskStatsTracker,
  taskOpen: boolean,
  taskStartLocalMs: number | null,
  nowMs: number,
): number {
  const running = taskOpen && taskStartLocalMs != null ? Math.max(0, nowMs - taskStartLocalMs) : 0;
  return t.sessionElapsedMs + running;
}

/** Localized labels for {@link formatTaskStats} (supplied by the view layer's active dictionary). */
export interface TaskStatsLabels {
  /** Row prefix, e.g. "Stats". */
  stats: string;
  /** Input-tokens label, e.g. "Input tokens". */
  input: string;
  /** Cached-amount label, e.g. "cached". */
  cached: string;
  /** Output-tokens label, e.g. "Output tokens". */
  output: string;
  /** Opening wrapper before the cached amount — keeps per-locale typography (e.g. " (" / "（"). */
  parenOpen: string;
  /** Closing wrapper after the cached amount (e.g. ")" / "）"). */
  parenClose: string;
}

/**
 * Stats row text (copy fallback / used when there's no body text): same basis as the stats row —
 * this round's usage "input tokens (including cached amount) · output tokens · output TPS", e.g.
 * `[Stats] Input tokens 4k (cached 3k) · Output tokens 1.2k · 42.5 tok/s`. Labels (including the
 * parenthesis wrappers) come from the caller's active locale dictionary, so the copied text keeps
 * per-locale typography — ASCII `(…)` in English, fullwidth `（…）` in Chinese.
 */
export function formatTaskStats(s: TaskStats, labels: TaskStatsLabels): string {
  const b = s.tokensByBucket;
  return (
    `[${labels.stats}] ${labels.input} ${humanizeTokens(b.cacheRead + b.cacheWrite)}${labels.parenOpen}${labels.cached} ${humanizeTokens(b.cacheRead)}${labels.parenClose}` +
    ` · ${labels.output} ${humanizeTokens(b.output)}` +
    ` · ${formatTps(s.outputTps)}`
  );
}
