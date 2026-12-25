/**
 * Main-session request speed and TTFT tracker for `Transcript`.
 *
 * Measures normal (non-compaction) main-session LLM requests using server timestamps from
 * `request_begin`, first nonempty streaming output delta (`partial_text` / `partial_thinking` /
 * `partial_tool_call.arguments`), matched `tool_call` -> `approval_decision` wait intervals,
 * `token_usage`, and `request_end`.
 */
import type { StopReason, TokenUsagePayload } from "@prismshadow/penguin-core";

/** Maximum number of recent completed main-session request speeds retained for trend and quantiles. */
export const MAX_SPEED_SAMPLES = 20;

const MIN_LIVE_ELAPSED_MS = 250;
const MIN_LIVE_BYTES = 4;
const MIN_SETTLED_ELAPSED_MS = 50;

type Interval = readonly [number, number];

interface ApprovalRecord {
  toolCallSeen: boolean;
  toolCallMs: number | undefined;
  decisionSeen: boolean;
  decisionMs: number | undefined;
  counted: boolean;
}

/** Read-only snapshot of live or settled main-session speed metrics (unknowns omitted). */
export interface SpeedSnapshot {
  readonly tps?: number;
  readonly tpsEstimated?: boolean;
  readonly tpsLast?: true;
  readonly ttftMs?: number;
  readonly speedTrend?: readonly number[];
  readonly tpsMean?: number;
  readonly tpsP10?: number;
  readonly tpsP95?: number;
}

interface ActiveRequest {
  beginMs: number | undefined;
  firstDeltaMs: number | undefined;
  lastDeltaMs: number | undefined;
  firstDeltaAfterApproval: boolean;
  streamedBytes: number;
  outputTokens: number | undefined;
  readonly approvals: Map<string, ApprovalRecord>;
  readonly approvalWaits: Interval[];
  pendingApprovals: number;
  unmatchedDecisions: number;
  approvalUncertain: boolean;
}

function isApprovalUncertain(req: ActiveRequest): boolean {
  return req.approvalUncertain || req.pendingApprovals > 0 || req.unmatchedDecisions > 0;
}

function unionOverlapMs(intervals: readonly Interval[], startMs: number, endMs: number): number {
  if (intervals.length === 0 || endMs <= startMs) return 0;
  const clipped: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    const lo = Math.max(s, startMs);
    const hi = Math.min(e, endMs);
    if (hi > lo) clipped.push([lo, hi]);
  }
  if (clipped.length === 0) return 0;
  if (clipped.length === 1) return clipped[0]![1] - clipped[0]![0];
  clipped.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = clipped[0]![0];
  let curEnd = clipped[0]![1];
  for (let i = 1; i < clipped.length; i++) {
    const [s, e] = clipped[i]!;
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  return total + (curEnd - curStart);
}

function activeTtftMs(req: ActiveRequest): number | undefined {
  if (req.beginMs === undefined || req.firstDeltaMs === undefined) return undefined;
  if (req.firstDeltaAfterApproval && isApprovalUncertain(req)) return undefined;
  const raw = req.firstDeltaMs - req.beginMs;
  if (!Number.isFinite(raw) || raw < 0) return undefined;
  const dt = raw - unionOverlapMs(req.approvalWaits, req.beginMs, req.firstDeltaMs);
  return Math.round(dt);
}

function liveEstimatedTps(req: ActiveRequest): number | undefined {
  if (isApprovalUncertain(req)) return undefined;
  if (req.firstDeltaMs === undefined || req.lastDeltaMs === undefined) return undefined;
  if (req.streamedBytes < MIN_LIVE_BYTES) return undefined;
  const rawDtMs = req.lastDeltaMs - req.firstDeltaMs;
  if (!Number.isFinite(rawDtMs) || rawDtMs < MIN_LIVE_ELAPSED_MS) return undefined;
  const dtMs = rawDtMs - unionOverlapMs(req.approvalWaits, req.firstDeltaMs, req.lastDeltaMs);
  if (!Number.isFinite(dtMs) || dtMs < MIN_LIVE_ELAPSED_MS) return undefined;
  const tps = req.streamedBytes / 4 / (dtMs / 1000);
  return Number.isFinite(tps) && tps > 0 ? tps : undefined;
}

function linearPercentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const weight = pos - lo;
  return sorted[lo]! * (1 - weight) + sorted[hi]! * weight;
}

export class SpeedTracker {
  private active: ActiveRequest | null = null;
  private lastTps: number | undefined;
  private lastTpsEstimated: boolean | undefined;
  private lastTtftMs: number | undefined;

  private readonly samples: number[] = [];
  private trend: readonly number[] = [];
  private mean: number | undefined;
  private p10: number | undefined;
  private p95: number | undefined;

  /** Opens a new normal main-session request (discarding any stale unclosed request). */
  onRequestBegin(atMs: number | undefined): void {
    this.active = {
      beginMs: atMs,
      firstDeltaMs: undefined,
      lastDeltaMs: undefined,
      firstDeltaAfterApproval: false,
      streamedBytes: 0,
      outputTokens: undefined,
      approvals: new Map(),
      approvalWaits: [],
      pendingApprovals: 0,
      unmatchedDecisions: 0,
      approvalUncertain: false,
    };
  }

  /** Records one nonempty streaming output delta without retaining text. */
  onDelta(atMs: number | undefined, chunk: string): void {
    if (this.active === null || chunk.length === 0) return;
    const bytes = Buffer.byteLength(chunk, "utf8");
    if (bytes <= 0) return;
    this.active.streamedBytes += bytes;
    if (atMs === undefined) return;
    if (this.active.firstDeltaMs === undefined) {
      this.active.firstDeltaMs = atMs;
      this.active.lastDeltaMs = atMs;
      this.active.firstDeltaAfterApproval = this.active.approvals.size > 0;
    } else if (this.active.lastDeltaMs === undefined || atMs > this.active.lastDeltaMs) {
      this.active.lastDeltaMs = atMs;
    }
  }

  /** Marks a tool call entering approval inside the open normal main-session request. */
  onToolCall(toolCallId: string, atMs: number | undefined): void {
    const req = this.active;
    if (req === null) return;
    if (!toolCallId) {
      req.approvalUncertain = true;
      return;
    }
    let rec = req.approvals.get(toolCallId);
    if (rec === undefined) {
      rec = {
        toolCallSeen: true,
        toolCallMs: atMs,
        decisionSeen: false,
        decisionMs: undefined,
        counted: false,
      };
      req.approvals.set(toolCallId, rec);
      req.pendingApprovals += 1;
      return;
    }
    if (!rec.toolCallSeen) {
      rec.toolCallSeen = true;
      rec.toolCallMs = atMs;
      req.unmatchedDecisions -= 1;
      this.finalizeApproval(req, rec);
    } else if (rec.toolCallMs === undefined && atMs !== undefined && !rec.counted) {
      rec.toolCallMs = atMs;
    }
  }

  /** Closes a tool call's approval wait interval inside the open normal main-session request. */
  onApprovalDecision(toolCallId: string, atMs: number | undefined): void {
    const req = this.active;
    if (req === null) return;
    if (!toolCallId) {
      req.approvalUncertain = true;
      return;
    }
    let rec = req.approvals.get(toolCallId);
    if (rec === undefined) {
      rec = {
        toolCallSeen: false,
        toolCallMs: undefined,
        decisionSeen: true,
        decisionMs: atMs,
        counted: false,
      };
      req.approvals.set(toolCallId, rec);
      req.unmatchedDecisions += 1;
      return;
    }
    if (rec.decisionSeen) return;
    rec.decisionSeen = true;
    rec.decisionMs = atMs;
    req.pendingApprovals -= 1;
    this.finalizeApproval(req, rec);
  }

  /** Records true provider `request.output` tokens for the open normal main-session request. */
  onTokenUsage(p: TokenUsagePayload): void {
    if (this.active === null) return;
    if (Number.isFinite(p.request.output) && p.request.output >= 0) {
      this.active.outputTokens = p.request.output;
    }
  }

  /** Settles a completed normal request or discards an aborted/failed one. */
  onRequestEnd(status: StopReason, atMs: number | undefined): void {
    const req = this.active;
    this.active = null;
    if (req === null || status !== "completed") return;

    const uncertain = isApprovalUncertain(req);
    const ttft = activeTtftMs(req);
    const output = req.outputTokens;
    let tps: number | undefined;
    let estimated: boolean | undefined;

    if (
      !uncertain &&
      atMs !== undefined &&
      output !== undefined &&
      Number.isFinite(output) &&
      output > 0
    ) {
      let tryWhole = req.firstDeltaMs === undefined;
      if (req.firstDeltaMs !== undefined) {
        const rawDecodeMs = atMs - req.firstDeltaMs;
        if (Number.isFinite(rawDecodeMs) && rawDecodeMs >= 0) {
          const decodeMs = rawDecodeMs - unionOverlapMs(req.approvalWaits, req.firstDeltaMs, atMs);
          if (decodeMs >= MIN_SETTLED_ELAPSED_MS) {
            tps = output / (decodeMs / 1000);
            estimated = false;
          } else {
            tryWhole = true;
          }
        }
      }
      if (tryWhole && req.beginMs !== undefined) {
        const rawWholeMs = atMs - req.beginMs;
        if (Number.isFinite(rawWholeMs) && rawWholeMs >= MIN_SETTLED_ELAPSED_MS) {
          const wholeMs = rawWholeMs - unionOverlapMs(req.approvalWaits, req.beginMs, atMs);
          if (wholeMs >= MIN_SETTLED_ELAPSED_MS) {
            tps = output / (wholeMs / 1000);
            estimated = true;
          }
        }
      }
    }

    if (tps !== undefined && Number.isFinite(tps) && tps > 0) {
      this.lastTps = tps;
      this.lastTpsEstimated = estimated;
      this.lastTtftMs = ttft;
      if (estimated === false) this.recordSample(tps);
    } else if (ttft !== undefined) {
      this.lastTps = undefined;
      this.lastTpsEstimated = undefined;
      this.lastTtftMs = ttft;
    }
  }

  private finalizeApproval(req: ActiveRequest, rec: ApprovalRecord): void {
    if (rec.counted) return;
    rec.counted = true;
    if (
      rec.toolCallMs === undefined ||
      rec.decisionMs === undefined ||
      !Number.isFinite(rec.toolCallMs) ||
      !Number.isFinite(rec.decisionMs) ||
      rec.decisionMs < rec.toolCallMs
    ) {
      req.approvalUncertain = true;
      return;
    }
    if (rec.decisionMs > rec.toolCallMs) {
      req.approvalWaits.push([rec.toolCallMs, rec.decisionMs]);
    }
  }

  /** Discards any unclosed/stale active request while preserving settled completed stats. */
  discardActive(): void {
    this.active = null;
  }

  /** Resets all active and completed speed state back to empty. */
  reset(): void {
    this.active = null;
    this.lastTps = undefined;
    this.lastTpsEstimated = undefined;
    this.lastTtftMs = undefined;
    this.samples.length = 0;
    this.trend = [];
    this.mean = undefined;
    this.p10 = undefined;
    this.p95 = undefined;
  }

  /** Returns current live or settled speed metrics, or undefined when nothing is known. */
  snapshot(): SpeedSnapshot | undefined {
    let tps: number | undefined;
    let tpsEstimated: boolean | undefined;
    let tpsLast: true | undefined;
    let ttftMs: number | undefined;

    if (this.active !== null) {
      ttftMs = activeTtftMs(this.active);
      const liveTps = liveEstimatedTps(this.active);
      if (liveTps !== undefined) {
        tps = liveTps;
        tpsEstimated = true;
      }
    } else {
      tps = this.lastTps;
      tpsEstimated = this.lastTpsEstimated;
      if (tps !== undefined) tpsLast = true;
      ttftMs = this.lastTtftMs;
    }

    if (tps === undefined && ttftMs === undefined && this.trend.length === 0) {
      return undefined;
    }

    return {
      ...(tps !== undefined ? { tps } : {}),
      ...(tps !== undefined && tpsEstimated !== undefined ? { tpsEstimated } : {}),
      ...(tps !== undefined && tpsLast === true ? { tpsLast: true } : {}),
      ...(ttftMs !== undefined ? { ttftMs } : {}),
      ...(this.trend.length > 0 ? { speedTrend: this.trend } : {}),
      ...(this.mean !== undefined ? { tpsMean: this.mean } : {}),
      ...(this.p10 !== undefined ? { tpsP10: this.p10 } : {}),
      ...(this.p95 !== undefined ? { tpsP95: this.p95 } : {}),
    };
  }

  private recordSample(tps: number): void {
    if (this.samples.length >= MAX_SPEED_SAMPLES) {
      this.samples.shift();
    }
    this.samples.push(tps);
    this.trend = [...this.samples];

    let sum = 0;
    for (const v of this.samples) sum += v;
    this.mean = sum / this.samples.length;

    const sorted = [...this.samples].sort((a, b) => a - b);
    this.p10 = linearPercentile(sorted, 0.1);
    this.p95 = linearPercentile(sorted, 0.95);
  }
}
