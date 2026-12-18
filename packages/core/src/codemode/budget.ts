import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { approximateTokens, estimateFractionalTokens } from "../llm/context-limits.js";
import {
  createRedactor,
  sliceUtf8ByBytes,
  type JsonValue,
  type Redactor,
} from "../security/redactor.js";
import {
  MAX_ACTIVE_JS_MS,
  MAX_COMPLETED_CALLS,
  MAX_COMPLETED_CALLS_BYTES,
  MAX_PREVIEW_TOKENS,
  MAX_RESULT_BYTES,
  MAX_WALL_CLOCK_MS,
  type CodemodeCallSummary,
  type CodemodeErrorPayload,
} from "./protocol.js";

export type JsExecutionState = "idle" | "queued_for_slot" | "running" | "parked";

export type InFlightCallPhase = "queued_concurrency" | "awaiting_approval" | "executing_io";

export interface DualClockBudgetOptions {
  maxActiveJsMs?: number;
  maxWallClockMs?: number;
  now?: () => number;
  onActiveJsTimeout?: () => void;
  onWallClockTimeout?: () => void;
}

/**
 * Dual-clock supervisor for a single CodeMode execution:
 * 1. 30s Active JS clock: ticks only while the Worker is actively executing a JS slice.
 * 2. 300s Total Wall-Clock: ticks across JS execution, slot queueing, and tool I/O;
 *    pauses if and only if JS is neither running nor queued for an active slot,
 *    zero tool calls are executing I/O, and at least one in-flight call is awaiting
 *    human approval (calls queued behind the 8-concurrency semaphore that will enter
 *    approval do not block pausing).
 */
export class DualClockBudget {
  readonly maxActiveJsMs: number;
  readonly maxWallClockMs: number;
  private readonly now: () => number;
  private onActiveJsTimeout?: () => void;
  private onWallClockTimeout?: () => void;

  private activeJsElapsedMs = 0;
  private activeSliceStartedAt: number | null = null;
  private activeSliceTimer: ReturnType<typeof setTimeout> | null = null;
  private activeJsTimedOut = false;

  private wallClockElapsedMs = 0;
  private wallClockRunningSince: number | null = null;
  private wallClockTimer: ReturnType<typeof setTimeout> | null = null;
  private wallClockTimedOut = false;

  private jsState: JsExecutionState = "idle";
  private readonly callPhases = new Map<number, InFlightCallPhase>();
  private disposed = false;

  constructor(options: DualClockBudgetOptions = {}) {
    this.maxActiveJsMs = options.maxActiveJsMs ?? MAX_ACTIVE_JS_MS;
    this.maxWallClockMs = options.maxWallClockMs ?? MAX_WALL_CLOCK_MS;
    this.now = options.now ?? (() => performance.now());
    this.onActiveJsTimeout = options.onActiveJsTimeout;
    this.onWallClockTimeout = options.onWallClockTimeout;
  }

  /**
   * Starts the overall execution wall-clock.
   */
  start(): void {
    if (this.disposed) return;
    this.reconcileWallClock();
  }

  setJsState(state: JsExecutionState): void {
    if (this.disposed) return;
    const prev = this.jsState;
    this.jsState = state;
    if (state === "running" && prev !== "running") {
      this.beginJsSlice();
    } else if (prev === "running" && state !== "running") {
      this.endJsSlice();
    }
    this.reconcileWallClock();
  }

  beginJsSlice(): void {
    if (this.disposed || this.activeSliceStartedAt !== null) return;
    this.jsState = "running";
    this.activeSliceStartedAt = this.now();
    this.armActiveSliceTimer();
    this.reconcileWallClock();
  }

  private armActiveSliceTimer(): void {
    const remaining = Math.max(0, this.maxActiveJsMs - this.activeJsElapsedMs);
    this.clearActiveSliceTimer();
    if (remaining <= 0) {
      this.triggerActiveJsTimeout();
      return;
    }
    this.activeSliceTimer = setTimeout(() => {
      this.activeSliceTimer = null;
      this.flushActiveSliceElapsed();
      this.armActiveSliceTimer();
    }, Math.ceil(remaining));
    this.activeSliceTimer.unref?.();
  }

  endJsSlice(reportedSliceMs?: number): void {
    if (this.activeSliceStartedAt !== null) {
      const elapsed = Math.max(0, this.now() - this.activeSliceStartedAt);
      this.activeJsElapsedMs +=
        reportedSliceMs !== undefined ? Math.max(elapsed, reportedSliceMs) : elapsed;
      this.activeSliceStartedAt = null;
    } else if (reportedSliceMs !== undefined && reportedSliceMs > 0) {
      this.activeJsElapsedMs += reportedSliceMs;
    }
    this.clearActiveSliceTimer();
    if (this.jsState === "running") {
      this.jsState = "parked";
    }
    if (!this.activeJsTimedOut && this.activeJsElapsedMs >= this.maxActiveJsMs) {
      this.triggerActiveJsTimeout();
    }
    this.reconcileWallClock();
  }

  setCallPhase(callSeq: number, phase: InFlightCallPhase): void {
    if (this.disposed) return;
    this.callPhases.set(callSeq, phase);
    this.reconcileWallClock();
  }

  removeCall(callSeq: number): void {
    if (this.disposed) return;
    this.callPhases.delete(callSeq);
    this.reconcileWallClock();
  }

  /**
   * Returns true when the 300s wall-clock is currently paused waiting purely on human approval.
   */
  isWallClockPausedForApproval(): boolean {
    if (this.jsState === "running" || this.jsState === "queued_for_slot") {
      return false;
    }
    if (this.callPhases.size === 0) {
      return false;
    }
    let awaitingApprovalCount = 0;
    for (const phase of this.callPhases.values()) {
      if (phase === "executing_io") {
        return false;
      }
      if (phase === "awaiting_approval") {
        awaitingApprovalCount++;
      }
    }
    return awaitingApprovalCount > 0;
  }

  getActiveJsMs(): number {
    let total = this.activeJsElapsedMs;
    if (this.activeSliceStartedAt !== null) {
      total += Math.max(0, this.now() - this.activeSliceStartedAt);
    }
    return Math.round(total);
  }

  getWallClockMs(): number {
    let total = this.wallClockElapsedMs;
    if (this.wallClockRunningSince !== null) {
      total += Math.max(0, this.now() - this.wallClockRunningSince);
    }
    return Math.round(total);
  }

  hasActiveJsTimedOut(): boolean {
    return this.activeJsTimedOut;
  }

  hasWallClockTimedOut(): boolean {
    return this.wallClockTimedOut;
  }

  onTimeout(listener: () => void): void {
    const prevActive = this.onActiveJsTimeout;
    const prevWall = this.onWallClockTimeout;
    this.onActiveJsTimeout = () => {
      prevActive?.();
      listener();
    };
    this.onWallClockTimeout = () => {
      prevWall?.();
      listener();
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.flushActiveSliceElapsed();
    this.flushWallClockElapsed();
    this.disposed = true;
    this.clearActiveSliceTimer();
    this.clearWallClockTimer();
    this.callPhases.clear();
  }

  private flushActiveSliceElapsed(): void {
    if (this.activeSliceStartedAt !== null) {
      const now = this.now();
      this.activeJsElapsedMs += Math.max(0, now - this.activeSliceStartedAt);
      this.activeSliceStartedAt = now;
    }
  }

  private flushWallClockElapsed(): void {
    if (this.wallClockRunningSince !== null) {
      const now = this.now();
      this.wallClockElapsedMs += Math.max(0, now - this.wallClockRunningSince);
      this.wallClockRunningSince = null;
    }
  }

  private reconcileWallClock(): void {
    if (this.disposed || this.wallClockTimedOut) return;

    const shouldPause = this.isWallClockPausedForApproval();
    if (shouldPause) {
      if (this.wallClockRunningSince !== null) {
        this.flushWallClockElapsed();
        this.clearWallClockTimer();
      }
      return;
    }

    if (this.wallClockRunningSince === null) {
      this.wallClockRunningSince = this.now();
    } else {
      const now = this.now();
      this.wallClockElapsedMs += Math.max(0, now - this.wallClockRunningSince);
      this.wallClockRunningSince = now;
    }

    const remaining = Math.max(0, this.maxWallClockMs - this.wallClockElapsedMs);
    this.clearWallClockTimer();
    if (remaining <= 0) {
      this.triggerWallClockTimeout();
      return;
    }
    this.wallClockTimer = setTimeout(() => {
      this.wallClockTimer = null;
      this.flushWallClockElapsed();
      if (this.wallClockElapsedMs >= this.maxWallClockMs) {
        this.triggerWallClockTimeout();
      } else {
        this.reconcileWallClock();
      }
    }, Math.ceil(remaining));
    this.wallClockTimer.unref?.();
  }

  private triggerActiveJsTimeout(): void {
    if (this.activeJsTimedOut || this.disposed) return;
    this.activeJsTimedOut = true;
    this.clearActiveSliceTimer();
    this.onActiveJsTimeout?.();
  }

  private triggerWallClockTimeout(): void {
    if (this.wallClockTimedOut || this.disposed) return;
    this.wallClockTimedOut = true;
    this.clearWallClockTimer();
    this.onWallClockTimeout?.();
  }

  private clearActiveSliceTimer(): void {
    if (this.activeSliceTimer !== null) {
      clearTimeout(this.activeSliceTimer);
      this.activeSliceTimer = null;
    }
  }

  private clearWallClockTimer(): void {
    if (this.wallClockTimer !== null) {
      clearTimeout(this.wallClockTimer);
      this.wallClockTimer = null;
    }
  }
}

export interface TruncateOutputPreviewOptions {
  maxPreviewTokens?: number;
  maxResultBytes?: number;
  redactor?: Redactor;
}

export type TruncateOutputPreviewOutcome =
  | {
      ok: true;
      output: JsonValue;
      output_truncated: boolean;
      rawBytes: number;
      estimatedTokens: number;
    }
  | {
      ok: false;
      error: CodemodeErrorPayload;
    };

function truncateStringToTokenBudget(text: string, maxTokens: number): string {
  const suffix = "…[truncated]";
  let lo = 0;
  // No prefix can fit more than four ASCII characters per token.
  let hi = Math.min(text.length, maxTokens * 4);
  let best = "";
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    let candidate = text.slice(0, mid);
    if (candidate.length > 0) {
      const lastCode = candidate.charCodeAt(candidate.length - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        candidate = candidate.slice(0, -1);
      }
    }
    const withSuffix = candidate + suffix;
    const tokens = approximateTokens(JSON.stringify(withSuffix));
    if (tokens <= maxTokens) {
      best = withSuffix;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

// The caller has already measured this value and found it too large.
function truncateJsonValueToTokenBudget(value: JsonValue, maxTokens: number): JsonValue {
  if (typeof value === "string") {
    return truncateStringToTokenBudget(value, maxTokens);
  }

  if (Array.isArray(value)) {
    const result: JsonValue[] = [];
    const commaTokens = estimateFractionalTokens(",");
    let currentTokens = estimateFractionalTokens("[]");
    for (let i = 0; i < value.length; i++) {
      const remainingItems = value.length - i;
      const tailMarker = `…(${remainingItems} more items truncated)`;
      const tailMarkerTokens = approximateTokens(JSON.stringify(tailMarker)) + 2;
      const availableForItem = maxTokens - Math.ceil(currentTokens) - tailMarkerTokens - 2;
      if (availableForItem <= 4) {
        if (currentTokens + tailMarkerTokens <= maxTokens) {
          result.push(tailMarker);
        }
        return result;
      }
      const item = value[i]!;
      const itemTokens = estimateFractionalTokens(JSON.stringify(item));
      if (itemTokens <= availableForItem) {
        result.push(item);
        currentTokens += itemTokens + (i === 0 ? 0 : commaTokens);
      } else {
        result.push(truncateJsonValueToTokenBudget(item, availableForItem));
        // We reserved space for a marker at least this long.
        if (remainingItems > 1) result.push(`…(${remainingItems - 1} more items truncated)`);
        break;
      }
    }
    return result;
  }

  if (value !== null && typeof value === "object") {
    const result: [string, JsonValue][] = [];
    let currentTokens = estimateFractionalTokens("{}");
    for (const [key, item] of Object.entries(value)) {
      const keyTokens = estimateFractionalTokens(JSON.stringify(key));
      const available = maxTokens - Math.ceil(currentTokens) - Math.ceil(keyTokens) - 8;
      if (available <= 4) break;
      const itemTokens = estimateFractionalTokens(JSON.stringify(item));
      if (itemTokens > available) {
        result.push([key, truncateJsonValueToTokenBudget(item, available)]);
        break;
      }
      currentTokens +=
        keyTokens + itemTokens + estimateFractionalTokens(result.length ? ",:" : ":");
      result.push([key, item]);
    }
    return Object.fromEntries(result);
  }

  return truncateStringToTokenBudget(JSON.stringify(value), maxTokens);
}

/**
 * Enforces the 16 MiB hard result cap and 10,000-token context preview budget
 * using `approximateTokens` from `packages/core/src/llm/context-limits.ts`.
 */
export function truncateOutputPreview(
  value: JsonValue,
  options: TruncateOutputPreviewOptions = {},
): TruncateOutputPreviewOutcome {
  const maxResultBytes = options.maxResultBytes ?? MAX_RESULT_BYTES;
  const maxPreviewTokens = options.maxPreviewTokens ?? MAX_PREVIEW_TOKENS;
  const redactor = options.redactor;

  const redacted = redactor ? redactor.redactJson(value, Number.MAX_SAFE_INTEGER).value : value;
  const serialized = JSON.stringify(redacted);
  const rawBytes = Buffer.byteLength(serialized, "utf8");

  if (rawBytes > maxResultBytes) {
    return {
      ok: false,
      error: {
        code: "result_too_large",
        message: `Script result size (${rawBytes} bytes) exceeds hard limit of ${maxResultBytes} bytes`,
      },
    };
  }

  const initialTokens = approximateTokens(serialized);
  if (initialTokens <= maxPreviewTokens) {
    return {
      ok: true,
      output: redacted,
      output_truncated: false,
      rawBytes,
      estimatedTokens: initialTokens,
    };
  }

  const truncated = truncateJsonValueToTokenBudget(redacted, maxPreviewTokens);
  const finalJson = JSON.stringify(truncated);
  return {
    ok: true,
    output: truncated,
    output_truncated: true,
    rawBytes,
    estimatedTokens: approximateTokens(finalJson),
  };
}

/**
 * Bounds `completed_calls` to `MAX_COMPLETED_CALLS` (64) and `MAX_COMPLETED_CALLS_BYTES` (16 KiB)
 * and redacts tool names via `redactor.ts`.
 */
export function boundCompletedCalls(
  calls: readonly CodemodeCallSummary[],
  options?: {
    maxCalls?: number;
    maxBytes?: number;
    redactor?: Redactor;
  },
): CodemodeCallSummary[] {
  const maxCalls = options?.maxCalls ?? MAX_COMPLETED_CALLS;
  const maxBytes = options?.maxBytes ?? MAX_COMPLETED_CALLS_BYTES;
  const redactor = options?.redactor ?? createRedactor();

  const result: CodemodeCallSummary[] = [];
  let currentBytes = 2; // "[]"

  for (const call of calls) {
    if (result.length >= maxCalls) break;
    const sanitized: CodemodeCallSummary = {
      tool_call_id: call.tool_call_id,
      tool: sliceUtf8ByBytes(redactor.redactText(call.tool), 256),
      status: call.status,
      duration_ms: Math.max(0, Math.round(call.duration_ms)),
    };
    const entryBytes = Buffer.byteLength(JSON.stringify(sanitized), "utf8");
    const separatorBytes = result.length > 0 ? 1 : 0;
    if (currentBytes + separatorBytes + entryBytes > maxBytes) {
      break;
    }
    result.push(sanitized);
    currentBytes += separatorBytes + entryBytes;
  }

  return result;
}

/**
 * Normalizes a sandbox error and stack trace:
 * - Maps `<codemode>:line:col` back to 1-based user script lines by subtracting `lineOffset`.
 * - Strips wrapper IIFE frames (`__penguin_codemode_entry__` outer call and `<prelude>`)
 *   and rewrites top-level `__penguin_codemode_entry__ (<codemode>:L:C)` to `<codemode>:L:C`.
 * - Delegates stack frame filtering and secret/path redaction to `createRedactor`.
 */
export function sanitizeSandboxStack(
  name: string,
  message: string,
  rawStack?: string,
  options?: {
    lineOffset?: number;
    userLineCount?: number;
    redactor?: Redactor;
  },
): string {
  const redactor = options?.redactor ?? createRedactor();
  const lineOffset = options?.lineOffset ?? 1;
  const userLineCount = options?.userLineCount;

  const cleanName = (name || "Error").trim() || "Error";
  let cleanMsg = redactor.redactText(message || "").trim();
  if (cleanMsg.startsWith(`${cleanName}:`)) {
    cleanMsg = cleanMsg.slice(cleanName.length + 1).trim();
  }
  const header = cleanMsg ? `${cleanName}: ${cleanMsg}` : cleanName;

  if (!rawStack || typeof rawStack !== "string") {
    return header;
  }

  const candidateFrames: string[] = [];
  const rawLines = rawStack.replace(/\r\n/g, "\n").split("\n");

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(`${cleanName}:`) || trimmed === cleanName) {
      continue;
    }
    if (trimmed.includes("<prelude>")) {
      continue;
    }

    // Check if this is the outer wrapper invocation line at userLineCount + lineOffset + 1
    const match = /<codemode>:(\d+)(?::(\d+))?/.exec(rawLine);
    if (match) {
      const rawLineNum = Number.parseInt(match[1]!, 10);
      if (
        userLineCount !== undefined &&
        rawLineNum > userLineCount + lineOffset &&
        (trimmed.includes("<eval>") || !trimmed.includes("__penguin_codemode_entry__"))
      ) {
        continue;
      }
    }

    const cleanedFrame = rawLine
      .replace(/\bat\s+__penguin_codemode_entry__\s+\((<codemode>:[^)]+)\)/g, "at $1")
      .replace(/__penguin_codemode_entry__/g, "<codemode>")
      .replace(
        /(<codemode>):(\d+)(?::(\d+))?/g,
        (_m, file: string, lineStr: string, colStr?: string) => {
          let lineNum = Math.max(1, Number.parseInt(lineStr, 10) - lineOffset);
          if (userLineCount !== undefined && userLineCount > 0) {
            lineNum = Math.min(lineNum, userLineCount);
          }
          return colStr !== undefined ? `${file}:${lineNum}:${colStr}` : `${file}:${lineNum}`;
        },
      );

    candidateFrames.push(cleanedFrame);
  }

  const combined = candidateFrames.length > 0 ? `${header}\n${candidateFrames.join("\n")}` : header;
  return redactor.redactStack(combined);
}
