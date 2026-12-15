/**
 * Pure AMSP interpretation and formatting helpers shared by the plain streaming renderer
 * (`render.ts`) and the structured `Transcript` model (`transcript/index.ts`).
 */
import type {
  CompactionEndPayload,
  CompactionMode,
  ErrorCode,
  HookPayload,
  McpConnectEndPayload,
  MessageOrigin,
  RequestEndPayload,
  StopReason,
  ToolDefinition,
} from "@prismshadow/penguin-core";

/** The two file tools whose outputs carry git-style diffs (`+`/`-`/`@@`). */
export const DIFF_OUTPUT_TOOLS: ReadonlySet<string> = new Set(["edit_file", "write_file"]);

/** Normalizes an AMSP origin chain so an empty array reads as absent (main Session). */
export function normalizeOrigin(
  origin?: readonly MessageOrigin[],
): readonly MessageOrigin[] | undefined {
  return origin && origin.length > 0 ? origin : undefined;
}

/** Takes the last 3 characters of an id as the compact pairing number. */
export function shortId(id: string): string {
  return id.slice(-3);
}

/** Stable string key for an AMSP origin chain (empty string = main Session). */
export function originKey(origin?: readonly MessageOrigin[]): string {
  return origin && origin.length > 0 ? origin.join("/") : "";
}

/**
 * Pairing and dedup key for a tool call across main and nested Sessions:
 * `originKey(origin) + ":" + toolCallId` so parent and child ids never collide.
 */
export function callKey(toolCallId: string, origin?: readonly MessageOrigin[]): string {
  return `${originKey(origin)}:${toolCallId}`;
}

/**
 * Compact pairing tag for a tool call/output: main-session tools ->
 * `tool-<last 3 chars of id>`; nested (subagent) tools ->
 * `agent-<last 3 chars of direct child Session>-tool-<last 3 chars of id>`.
 */
export function callTag(toolCallId: string, origin?: readonly MessageOrigin[]): string {
  const tid = `tool-${shortId(toolCallId)}`;
  return origin && origin.length > 0 ? `agent-${shortId(origin[origin.length - 1]!)}-${tid}` : tid;
}

/** Parses a positive finite context window from `session_meta` or `task_state`; undefined for `"unknown"` / invalid values. */
export function parseContextWindow(raw: number | string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const window = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(window) && window > 0 ? window : undefined;
}

/** Parses an ISO 8601 timestamp into epoch milliseconds; undefined if absent or invalid. */
export function parseTimestampMs(timestamp: string | undefined): number | undefined {
  if (!timestamp) return undefined;
  const ms = Date.parse(timestamp);
  return Number.isFinite(ms) ? ms : undefined;
}

/** Keeps one decimal place while dropping a trailing `.0`. */
function trimZero(v: number): string {
  const s = v.toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** Adds an explicit sign to a delta string (non-negative gets `+`; negative keeps its `-`). */
export function signedDelta(formatted: string): string {
  return formatted.startsWith("-") ? formatted : `+${formatted}`;
}

/** Converts milliseconds into a compact human-readable duration (`820ms`, `2.3s`, `1m3s`). */
export function humanizeDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${trimZero(s)}s`;
  // Round the whole total before splitting so 119.7s renders as `2m0s` rather than `1m60s`.
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}m${whole % 60}s`;
}

/** Whether `text` is a generated `[context_summary]` (or legacy `<context_summary>`) opening block. */
export function isContextSummaryOpening(text: string): boolean {
  return (
    (text.startsWith("[context_summary]") && text.endsWith("[/context_summary]")) ||
    (text.startsWith("<context_summary>") && text.endsWith("</context_summary>"))
  );
}

/**
 * Tracks compaction spans and rotated-context openings per origin chain.
 *
 * A successful summarize compaction rotates the Trace file: the next file opens with
 * `session_meta`, bootstrap events, and a generated `[context_summary]` user text before
 * the first real input. Tracking `"active" | "rotating" | "opening"` per origin ensures
 * compaction internals and generated openings stay distinct from ordinary user text (even
 * when a user quotes `[context_summary]` literally).
 */
export class CompactionSpanTracker {
  private readonly states = new Map<string, "active" | "rotating" | "opening">();

  isActive(origin?: readonly MessageOrigin[]): boolean {
    return this.states.get(originKey(origin)) === "active";
  }

  onSessionMeta(origin?: readonly MessageOrigin[]): void {
    const key = originKey(origin);
    if (this.states.get(key) === "rotating") this.states.set(key, "opening");
    else this.states.delete(key);
  }

  onCompactionBegin(origin?: readonly MessageOrigin[]): void {
    this.states.set(originKey(origin), "active");
  }

  onCompactionEnd(
    mode: CompactionMode,
    status: StopReason,
    origin?: readonly MessageOrigin[],
  ): void {
    const key = originKey(origin);
    if (mode === "summarize" && status === "completed") this.states.set(key, "rotating");
    else this.states.delete(key);
  }

  onRequestBegin(origin?: readonly MessageOrigin[]): void {
    const key = originKey(origin);
    // A request in the old context reopens it before rotation takes place.
    if (this.states.get(key) === "rotating") this.states.delete(key);
  }

  /** Consumes the rotated-context opening slot on the first `model_msg` after `session_meta`. */
  consumeOpening(origin?: readonly MessageOrigin[]): boolean {
    const key = originKey(origin);
    if (this.states.get(key) !== "opening") return false;
    this.states.delete(key);
    return true;
  }

  /** Defensive reset for an active span cut off at task end (preserves `"rotating"`/`"opening"`). */
  clearActive(origin?: readonly MessageOrigin[]): void {
    const key = originKey(origin);
    if (this.states.get(key) === "active") this.states.delete(key);
  }

  clear(): void {
    this.states.clear();
  }
}

/** Updates a set of tool names whose assembled schema includes a `description` argument. */
export function updateDescribedTools(tools: readonly ToolDefinition[], target: Set<string>): void {
  for (const tool of tools) {
    const properties = (tool.parameters as { properties?: Record<string, unknown> } | undefined)
      ?.properties;
    if (properties && Object.hasOwn(properties, "description")) target.add(tool.name);
    else target.delete(tool.name);
  }
}

/** Retryable terminal statuses (`retryable` is live; `failed`/`timeout`/`malformed` are legacy Trace spellings). */
export type ReconnectStatus = "retryable" | "failed" | "timeout" | "malformed";

/** How a non-compaction `request_end` affects retry/error state. */
export type RequestEndClassification =
  | { kind: "settled" }
  | { kind: "fatal"; errorCode?: ErrorCode; errorMessage?: string; attempt?: number }
  | { kind: "exhausted"; attempt: number; errorCode?: ErrorCode; errorMessage?: string }
  | {
      kind: "retryable";
      status: ReconnectStatus;
      attempt?: number;
      errorCode?: ErrorCode;
      errorMessage?: string;
      retryInMs?: number;
    };

/** Classifies a `request_end` payload into settled, fatal, exhausted retries, or pending retry. */
export function classifyRequestEnd(p: RequestEndPayload): RequestEndClassification {
  const endStatus = p.status as string;
  if (endStatus === "fatal") {
    return {
      kind: "fatal",
      ...(p.error_code !== undefined ? { errorCode: p.error_code } : {}),
      ...(p.error_message !== undefined ? { errorMessage: p.error_message } : {}),
      ...(p.attempt !== undefined ? { attempt: p.attempt } : {}),
    };
  }
  if (endStatus === "retryable" && p.retry_in_ms === undefined) {
    // Live-protocol retryable without planned wait is the retry ladder giving up.
    return {
      kind: "exhausted",
      attempt: p.attempt ?? 1,
      ...(p.error_code !== undefined ? { errorCode: p.error_code } : {}),
      ...(p.error_message !== undefined ? { errorMessage: p.error_message } : {}),
    };
  }
  if (
    endStatus === "retryable" ||
    endStatus === "failed" ||
    endStatus === "timeout" ||
    endStatus === "malformed"
  ) {
    return {
      kind: "retryable",
      status: endStatus,
      ...(p.attempt !== undefined ? { attempt: p.attempt } : {}),
      ...(p.error_code !== undefined ? { errorCode: p.error_code } : {}),
      ...(p.error_message !== undefined ? { errorMessage: p.error_message } : {}),
      ...(p.retry_in_ms !== undefined ? { retryInMs: p.retry_in_ms } : {}),
    };
  }
  return { kind: "settled" };
}

/**
 * Whether a completed `compaction_end` degraded (opened next context without a full summary),
 * and whether the cause was lack of room (`rejected` / `output_truncated`).
 */
export function compactionDegradedInfo(p: CompactionEndPayload): { room: boolean } | undefined {
  if (p.status !== "completed" || (p.error_code === undefined && p.error_message === undefined)) {
    return undefined;
  }
  return { room: p.error_code === "rejected" || p.error_code === "output_truncated" };
}

/** Extracts per-server MCP connect failures from `mcp_connect_end`, tolerating legacy `failed`/`error` spellings. */
export function mcpConnectFailures(
  p: McpConnectEndPayload,
): Array<{ server: string; error: string }> {
  return p.results
    .filter((r) => r.status === "fatal" || (r.status as string) === "failed")
    .map((r) => ({
      server: r.server,
      error: r.error_message ?? (r as { error?: string }).error ?? "unknown error",
    }));
}

/** Terminal outcomes a goal hook can settle with. */
export type GoalOutcomeStatus = "complete" | "blocked" | "budget_limited" | "aborted";

const GOAL_OUTCOMES: ReadonlySet<string> = new Set([
  "complete",
  "blocked",
  "budget_limited",
  "aborted",
]);

export function isGoalOutcomeStatus(status: string): status is GoalOutcomeStatus {
  return GOAL_OUTCOMES.has(status);
}

/** Structured reading of a `goal` stop-hook event payload (`HookPayload`). */
export interface GoalHookProgress {
  decision: "continue" | "stop";
  status: string;
  round: number;
  tokensUsed: number;
  budget?: number;
}

/** Extracts structured goal progress from a `goal` stop-hook payload, or null for any other hook. */
export function goalHookProgressOf(p: HookPayload): GoalHookProgress | null {
  if (p.name !== "goal" || !p.output) return null;
  if (p.decision !== "continue" && p.decision !== "stop") return null;
  const o = p.output;
  const rawBudget = o.budget;
  const budget =
    typeof rawBudget === "number" && Number.isFinite(rawBudget) ? rawBudget : undefined;
  return {
    decision: p.decision,
    status: String(o.status ?? ""),
    round: Number(o.round ?? 0),
    tokensUsed: Number(o.tokens_used ?? 0),
    ...(budget !== undefined ? { budget } : {}),
  };
}
