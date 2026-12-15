/**
 * Pure projection adapter translating `TranscriptState` (from `../transcript/`) and TUI-local
 * notices into the declarative `tui/screen` view-model types (`TranscriptItem`, `QueuedMessage`,
 * `ScreenActivity`, `UsageSummary`, `ApprovalRequest`).
 *
 * Keeps zero AMSP reduction logic of its own — `Transcript` is the single source of truth for
 * record parsing, overlap deduplication, tool pairing, and usage accounting.
 */
import type { AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { humanizeTokens, type Messages } from "@prismshadow/penguin-server/cli";
import {
  extractPartialCommandArgs,
  renderFileToolApprovalPayload,
  renderPartialToolCall,
  type PartialCommandArgs,
} from "@prismshadow/penguin-cli-runtime/tool-render";
import {
  callKey,
  humanizeDuration,
  signedDelta,
  type AssistantTextEntry,
  type PendingApproval,
  type ToolCallEntry,
  type ToolCallMetrics,
  type Transcript,
  type TranscriptEntry,
  type TranscriptState,
  type UsageSnapshot,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { childDisplayId } from "./child-label.js";
import type { TuiCopy } from "./copy.js";
import { formatElapsedSeconds } from "./elapsed.js";
import type {
  ApprovalRequest,
  NoticeTone,
  QueuedMessage,
  ScreenActivity,
  ToolRunStatus,
  TranscriptItem,
  UsageSummary,
} from "./screen/types.js";

/** A TUI-only notice (slash command feedback, error notice) anchored to a transcript position. */
export interface LocalNotice {
  readonly id: string;
  readonly text: string;
  readonly tone: NoticeTone;
  /** Number of `TranscriptState.entries` present when this notice was recorded. */
  readonly afterIndex: number;
}

const COMMAND_TOOL_NAMES = new Set(["exec_command", "bash", "shell", "run_command"]);
const MAX_PARTIAL_EXEC_ARGS_SCAN_CHARS = 65_536;

const execArgsCache = new WeakMap<
  ToolCallEntry,
  { readonly argumentsText: string; readonly extracted: PartialCommandArgs }
>();

function ownNonBlankString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = Object.hasOwn(obj, key) ? obj[key] : undefined;
  return typeof val === "string" && val.trim().length > 0 ? val : undefined;
}

function extractExecCommandArgs(entry: ToolCallEntry): PartialCommandArgs {
  const argsText = entry.argumentsText;
  if (!argsText) return {};
  const cached = execArgsCache.get(entry);
  if (cached && cached.argumentsText === argsText) return cached.extracted;

  const trimmed = argsText.trim();
  let extracted: PartialCommandArgs = {};
  if (trimmed.length > 0) {
    if (trimmed.startsWith("{")) {
      const parsed = trimmed.endsWith("}") ? parseJsonArgs(argsText) : undefined;
      if (parsed !== undefined) {
        const obj = asRecord(parsed);
        const command = obj
          ? (ownNonBlankString(obj, "cmd") ?? ownNonBlankString(obj, "command"))
          : undefined;
        const description = obj ? ownNonBlankString(obj, "description") : undefined;
        extracted = { ...(command ? { command } : {}), ...(description ? { description } : {}) };
      } else {
        extracted = extractPartialCommandArgs(trimmed, MAX_PARTIAL_EXEC_ARGS_SCAN_CHARS);
      }
    }
    if (extracted.command === undefined && extracted.description === undefined) {
      extracted = { command: "" };
    }
  }
  execArgsCache.set(entry, { argumentsText: argsText, extracted });
  return extracted;
}

/**
 * Strips the leading tool name (and `<-` arrow, when present) from `renderPartialToolCall`'s
 * preview so `ToolCallComponent` (which already renders `item.name` ahead of `item.summary`)
 * never repeats the tool name.
 */
export function formatToolSummary(name: string, preview: string | null): string | undefined {
  if (!preview) return undefined;
  const trimmed = preview.trim();
  if (!trimmed) return undefined;
  if (!name) return trimmed;
  if (trimmed === name) return undefined;
  if (trimmed.startsWith(`${name} <- `)) {
    const rest = trimmed.slice(name.length + 4).trim();
    return rest || undefined;
  }
  if (trimmed.startsWith(`${name} `)) {
    const rest = trimmed.slice(name.length + 1).trim();
    if (COMMAND_TOOL_NAMES.has(name.toLowerCase()) && !/^\$(?:\s|$)/.test(rest)) {
      return trimmed;
    }
    return rest || undefined;
  }
  if (trimmed.startsWith(`${name}(`)) {
    return trimmed.slice(name.length);
  }
  return trimmed;
}

function mapToolStatus(entry: ToolCallEntry): ToolRunStatus {
  if (entry.decision === "forbidden") return "forbidden";
  if (entry.decision === "deny") return "denied";
  if (entry.approvalPending) return "pending";
  if (entry.outputComplete) {
    if (entry.outputStatus === "fatal" || entry.outputStatus === "aborted") return "error";
    return "done";
  }
  if (entry.decision === "allow" && !entry.outputStreaming && entry.output.length === 0) {
    return "approved";
  }
  if (entry.outputStreaming || entry.callStreaming || entry.callComplete) {
    return "running";
  }
  return "pending";
}

function readEntryMetrics(
  entry: ToolCallEntry,
  owner?: Transcript,
  root?: Transcript,
): ToolCallMetrics | undefined {
  const src =
    root && (owner === undefined || owner === root || (entry.origin?.length ?? 0) > 0)
      ? root
      : owner;
  return src?.getToolMetricsForEntry(entry);
}

function mapToolEntry(
  entry: ToolCallEntry,
  copy: TuiCopy,
  owner?: Transcript,
  root?: Transcript,
): TranscriptItem {
  const imageCount = Math.max(entry.imageCount ?? 0, entry.images?.length ?? 0);
  const imageLines =
    imageCount > 0
      ? Array.from({ length: imageCount }, () => copy.imagePlaceholder).join("\n")
      : "";
  const combinedOutput =
    entry.output && imageLines
      ? `${entry.output.replace(/\n$/, "")}\n${imageLines}`
      : entry.output || imageLines;
  const summary = formatToolSummary(entry.name, entry.preview);
  const execArgs = COMMAND_TOOL_NAMES.has(entry.name.trim().toLowerCase())
    ? extractExecCommandArgs(entry)
    : undefined;
  const rawOrigin = entry.origin && entry.origin.length > 0 ? entry.origin : undefined;
  const origin = rawOrigin
    ? `agent-${childDisplayId(rawOrigin[rawOrigin.length - 1]!)}`
    : undefined;
  const originKey = rawOrigin ? JSON.stringify(rawOrigin) : undefined;
  const metrics = readEntryMetrics(entry, owner, root);
  const live =
    !entry.outputComplete || metrics?.isLive === true || metrics?.subagent?.running === true;
  const getMetrics =
    (owner || root) && live ? () => readEntryMetrics(entry, owner, root) : undefined;

  return {
    id: `t-${entry.id}`,
    kind: "tool",
    name: entry.name || entry.tag,
    ...(summary !== undefined ? { summary } : {}),
    ...(execArgs?.command !== undefined ? { command: execArgs.command } : {}),
    ...(execArgs?.description !== undefined ? { description: execArgs.description } : {}),
    ...(origin !== undefined ? { origin } : {}),
    ...(originKey !== undefined ? { originKey } : {}),
    status: mapToolStatus(entry),
    ...(combinedOutput.length > 0 ? { output: combinedOutput } : {}),
    ...(entry.outputTotalLines !== undefined ? { totalLines: entry.outputTotalLines } : {}),
    ...(entry.outputHeadLines !== undefined ? { headLines: entry.outputHeadLines } : {}),
    ...(metrics !== undefined ? { metrics } : {}),
    ...(getMetrics !== undefined ? { getMetrics } : {}),
  };
}

function mapSingleEntry(
  entry: TranscriptEntry,
  t: Messages,
  copy: TuiCopy,
  transcript?: Transcript,
): TranscriptItem | null {
  switch (entry.kind) {
    case "user_text":
      // Internal harness prompt injections (e.g. goal-round protocol messages) stay off screen.
      if (entry.sender === "harness") return null;
      return {
        id: `t-${entry.id}`,
        kind: "user",
        text: entry.text,
      };
    case "user_steering": {
      const imageSuffix =
        entry.images && entry.images.length > 0
          ? `\n${entry.images.map(() => copy.imagePlaceholder).join(" ")}`
          : "";
      return {
        id: `t-${entry.id}`,
        kind: "user",
        text: `${entry.text}${imageSuffix}`,
        steering: true,
      };
    }
    case "user_image":
      return {
        id: `t-${entry.id}`,
        kind: "user",
        text: copy.imagePlaceholder,
      };
    case "background_notice":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: entry.body.trim() || entry.rawText,
        tone: "info",
      };
    case "model_switch":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.switchModelHandedOver(entry.tracePath),
        tone: "info",
      };
    case "thinking":
      return {
        id: `t-${entry.id}`,
        kind: "assistant",
        text: "",
        thinking: entry.text,
        thinkingStreaming: entry.streaming,
      };
    case "assistant_text":
      return {
        id: `t-${entry.id}`,
        kind: "assistant",
        text: entry.displayText,
        streaming: entry.streaming,
      };
    case "tool_call":
      return entry.approvalPending ? null : mapToolEntry(entry, copy, transcript, transcript);
    case "subagent":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: copy.subagentLabel(childDisplayId(entry.sessionId)),
        tone: "muted",
      };
    case "compaction": {
      if (entry.running) {
        return {
          id: `t-${entry.id}`,
          kind: "notice",
          text: t.compactionStart(entry.mode, entry.reason),
          tone: "info",
        };
      }
      const tokens =
        entry.tokensUsed !== undefined && entry.totalTokensAfter !== undefined
          ? {
              total: humanizeTokens(entry.totalTokensAfter),
              delta: signedDelta(humanizeTokens(entry.tokensUsed)),
            }
          : undefined;
      const status = entry.status ?? "completed";
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.compactionStop(entry.mode, status, tokens, entry.errorMessage, entry.degraded),
        tone: status === "completed" ? "muted" : status === "aborted" ? "warning" : "error",
      };
    }
    case "mcp_connect": {
      if (entry.running) {
        return {
          id: `t-${entry.id}`,
          kind: "notice",
          text: t.mcpConnectStart([...entry.servers]),
          tone: "info",
        };
      }
      const failures = [...(entry.failures ?? [])];
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.mcpConnectStop(entry.durationMs ?? 0, failures, entry.status === "aborted"),
        tone: failures.length > 0 ? "warning" : "muted",
      };
    }
    case "reconnect":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: entry.gaveUp
          ? t.reconnectGaveUpLabel(entry.attempt, entry.errorMessage)
          : t.reconnectLabel(entry.status, entry.attempt, entry.errorCode),
        tone: entry.gaveUp ? "error" : "warning",
      };
    case "llm_error":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.llmFatalLabel(entry.errorMessage),
        tone: "error",
      };
    case "abort":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.abortLabel({
          ...(entry.errorCode !== undefined ? { errorCode: entry.errorCode } : {}),
          ...(entry.errorMessage !== undefined ? { errorMessage: entry.errorMessage } : {}),
          ...(entry.reason != null ? { reason: entry.reason } : {}),
        }),
        tone: "warning",
      };
    case "hook":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.hookEvent(entry.name, entry.decision, entry.reason),
        tone: "muted",
      };
    case "goal_round":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.goalRound(entry.round),
        tone: "info",
      };
    case "goal_finished":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: t.goalFinished(entry.outcome, entry.rounds, humanizeTokens(entry.used)),
        tone: entry.outcome === "complete" ? "success" : "warning",
      };
    case "task_stats":
      // Footer already displays live context, tokens, and elapsed usage.
      return null;
    case "notice":
      return {
        id: `t-${entry.id}`,
        kind: "notice",
        text: entry.noticeKind === "resync" ? t.client.streamResynced() : entry.text,
        tone: entry.noticeKind === "resync" ? "warning" : "info",
      };
  }
}

function appendNestedToolCalls(
  child: Transcript | undefined,
  items: TranscriptItem[],
  copy: TuiCopy,
  idPrefix: string,
  root?: Transcript,
): void {
  if (!child) return;
  for (const childEntry of child.entries) {
    if (childEntry.kind === "tool_call") {
      if (!childEntry.approvalPending) {
        const mapped = mapToolEntry(childEntry, copy, child, root);
        items.push({ ...mapped, id: `${idPrefix}-${childEntry.id}` });
      }
      if (childEntry.subagentSessionId !== undefined) {
        appendNestedToolCalls(
          child.subagents.get(childEntry.subagentSessionId),
          items,
          copy,
          `${idPrefix}-${childEntry.subagentSessionId}`,
          root,
        );
      }
    } else if (childEntry.kind === "subagent") {
      appendNestedToolCalls(
        child.subagents.get(childEntry.sessionId),
        items,
        copy,
        `${idPrefix}-${childEntry.sessionId}`,
        root,
      );
    }
  }
}

/** Minimum settled per-turn duration (ms) before emitting a subtle separator above the final answer. */
export const LONG_TURN_THRESHOLD_MS = 10_000;

function hasLongTurnDuration(entry: AssistantTextEntry): boolean {
  return (
    !entry.streaming &&
    entry.displayText.trim().length > 0 &&
    entry.turnDurationMs !== undefined &&
    Number.isFinite(entry.turnDurationMs) &&
    entry.turnDurationMs >= LONG_TURN_THRESHOLD_MS
  );
}

function formatTurnDurationSeparator(durationMs: number, locale: "en" | "zh"): string {
  const formatted = formatElapsedSeconds(Math.round(durationMs / 1000));
  return locale === "zh" ? `── 耗时 ${formatted} ──` : `── Worked for ${formatted} ──`;
}

/**
 * Projects `TranscriptState.entries` interleaved with anchored `LocalNotice`s into `TranscriptItem[]`.
 * Adjacent `thinking` + `assistant_text` entries (with no local notice or long-turn separator between
 * them) merge into one `AssistantTranscriptItem` keyed by the thinking entry's id so streaming updates
 * reconcile in place without layout flicker.
 */
export function projectTranscriptItems(
  entries: readonly TranscriptEntry[],
  localNotices: readonly LocalNotice[],
  t: Messages,
  copy: TuiCopy,
  subagents?: ReadonlyMap<string, Transcript>,
  transcript?: Transcript,
): TranscriptItem[] {
  const resolvedSubagents = subagents ?? transcript?.subagents;
  const noticesByAnchor = new Map<number, LocalNotice[]>();
  for (const notice of localNotices) {
    const anchor = Math.max(0, Math.min(notice.afterIndex, entries.length));
    const bucket = noticesByAnchor.get(anchor);
    if (bucket) bucket.push(notice);
    else noticesByAnchor.set(anchor, [notice]);
  }

  const items: TranscriptItem[] = [];
  const flushNotices = (anchor: number): void => {
    const bucket = noticesByAnchor.get(anchor);
    if (!bucket) return;
    for (const notice of bucket) {
      items.push({
        id: notice.id,
        kind: "notice",
        text: notice.text,
        tone: notice.tone,
      });
    }
  };

  flushNotices(0);
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const next = entries[i + 1];
    const hasNoticeBetween = noticesByAnchor.has(i + 1);
    if (
      entry.kind === "thinking" &&
      next?.kind === "assistant_text" &&
      !hasNoticeBetween &&
      !hasLongTurnDuration(next)
    ) {
      items.push({
        id: `t-${entry.id}`,
        kind: "assistant",
        text: next.displayText,
        thinking: entry.text,
        streaming: next.streaming,
        thinkingStreaming: entry.streaming,
      });
      i += 1;
      flushNotices(i + 1);
      continue;
    }

    if (entry.kind === "assistant_text" && hasLongTurnDuration(entry)) {
      items.push({
        id: `turn-duration-${entry.id}`,
        kind: "notice",
        text: formatTurnDurationSeparator(entry.turnDurationMs!, copy.locale),
        tone: "muted",
      });
    }

    const mapped = mapSingleEntry(entry, t, copy, transcript);
    if (mapped !== null) items.push(mapped);
    if (resolvedSubagents) {
      if (entry.kind === "tool_call" && entry.subagentSessionId !== undefined) {
        appendNestedToolCalls(
          resolvedSubagents.get(entry.subagentSessionId),
          items,
          copy,
          `sub-${entry.subagentSessionId}`,
          transcript,
        );
      } else if (entry.kind === "subagent") {
        appendNestedToolCalls(
          resolvedSubagents.get(entry.sessionId),
          items,
          copy,
          `sub-${entry.sessionId}`,
          transcript,
        );
      }
    }
    flushNotices(i + 1);
  }

  return items;
}

/** Projects server-reported steering and follow-up queues into the composer queue bar. */
export function projectQueuedMessages(state: TranscriptState): QueuedMessage[] {
  const out: QueuedMessage[] = [];
  for (const steer of state.pendingSteering) {
    out.push({ id: steer.id, text: steer.text, mode: "steer" });
  }
  for (const followUp of state.pendingFollowUps) {
    out.push({ id: followUp.id, text: followUp.text, mode: "followup" });
  }
  return out;
}

/** Projects session run state (and active goal progress, if any) into the activity indicator. */
export function projectActivity(
  state: TranscriptState,
  copy: TuiCopy,
  override?: ScreenActivity | null,
): ScreenActivity {
  if (override) return override;
  const startedAtMs =
    state.activeTurnStartedAtMs !== null && Number.isFinite(state.activeTurnStartedAtMs)
      ? state.activeTurnStartedAtMs
      : undefined;
  if (state.status === "compacting") {
    return {
      status: "compacting",
      interruptible: true,
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    };
  }
  if (state.status === "running") {
    const goal = state.goal;
    if (goal && goal.status === "active" && goal.round > 0) {
      const used = goal.used > 0 ? humanizeTokens(goal.used) : undefined;
      const budget = goal.budget > 0 ? humanizeTokens(goal.budget) : undefined;
      return {
        status: "running",
        detail: copy.notices.goalActivityDetail(goal.round, used, budget),
        interruptible: true,
        ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      };
    }
    return {
      status: "running",
      interruptible: true,
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    };
  }
  return { status: "idle" };
}

/** Projects `UsageSnapshot` into footer usage metrics; undefined until usage or speed has been observed. */
export function projectUsage(usage: UsageSnapshot): UsageSummary | undefined {
  const { sessionBuckets, speed } = usage;
  const hasMain =
    usage.hasMainUsage === true ||
    usage.sessionTotal > 0 ||
    sessionBuckets.total > 0 ||
    sessionBuckets.cacheRead > 0 ||
    sessionBuckets.cacheWrite > 0 ||
    sessionBuckets.output > 0;
  const hasMainContext = usage.hasMainContext === true || usage.contextNow > 0;

  if (
    !usage.hasUsage &&
    !hasMain &&
    !hasMainContext &&
    speed === undefined &&
    !(hasMainContext && usage.contextStale) &&
    usage.cacheHitPercent === undefined &&
    usage.totalTokens === 0 &&
    usage.contextNow === 0 &&
    usage.sessionElapsedMs === 0
  ) {
    return undefined;
  }

  const cacheRead = sessionBuckets.cacheRead;
  const cacheWrite = sessionBuckets.cacheWrite;
  const inputTokens = cacheRead + cacheWrite;
  const outputTokens = sessionBuckets.output;

  return {
    ...(hasMainContext ? { contextTokens: usage.contextNow } : {}),
    ...(usage.contextWindow !== undefined ? { contextWindow: usage.contextWindow } : {}),
    ...(hasMainContext && usage.contextPercent !== undefined
      ? { contextPercent: usage.contextPercent }
      : {}),
    ...(hasMainContext && usage.contextStale ? { contextStale: true } : {}),
    ...(usage.totalTokens > 0 || usage.hasUsage ? { totalTokens: usage.totalTokens } : {}),
    ...(hasMain ? { inputTokens, outputTokens, cacheRead, cacheWrite } : {}),
    ...(usage.cacheHitPercent !== undefined ? { cacheHitPercent: usage.cacheHitPercent } : {}),
    ...(speed?.tps !== undefined ? { tps: speed.tps } : {}),
    ...(speed?.tps !== undefined && speed.tpsEstimated !== undefined
      ? { tpsEstimated: speed.tpsEstimated }
      : {}),
    ...(speed?.tps !== undefined && speed.tpsLast === true ? { tpsLast: true } : {}),
    ...(speed?.ttftMs !== undefined ? { ttftMs: speed.ttftMs } : {}),
    ...(speed?.speedTrend !== undefined && speed.speedTrend.length > 0
      ? { speedTrend: speed.speedTrend }
      : {}),
    ...(speed?.tpsMean !== undefined ? { tpsMean: speed.tpsMean } : {}),
    ...(speed?.tpsP10 !== undefined ? { tpsP10: speed.tpsP10 } : {}),
    ...(speed?.tpsP95 !== undefined ? { tpsP95: speed.tpsP95 } : {}),
    ...(usage.sessionElapsedMs > 0 ? { elapsed: humanizeDuration(usage.sessionElapsedMs) } : {}),
  };
}

function parseJsonArgs(argsJson: string): unknown {
  if (!argsJson) return undefined;
  try {
    return JSON.parse(argsJson) as unknown;
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

const KNOWN_FILE_TOOL_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  read_file: new Set(["file_path", "offset", "limit", "prompt", "description"]),
  edit_file: new Set(["file_path", "old_string", "new_string", "replace_all", "description"]),
  write_file: new Set(["file_path", "content", "description"]),
};

function formatInlineArgValue(value: unknown): string {
  if (typeof value === "string" && !/[\r\n]/.test(value)) return value;
  return JSON.stringify(value);
}

function extractApprovalContent(
  name: string,
  argsJson: string,
  pending?: PendingApproval,
): { readonly explanation?: string; readonly summary?: string; readonly payload?: string } {
  const parsed = parseJsonArgs(argsJson);
  const args = asRecord(parsed);

  if (name === "read_file" && args !== null) {
    const actionKeys = Object.keys(args).filter((k) => k !== "description");
    if (
      actionKeys.length === 1 &&
      actionKeys[0] === "file_path" &&
      typeof args.file_path === "string" &&
      args.file_path.length > 0
    ) {
      return { payload: args.file_path };
    }
  }

  const knownFileKeys = Object.hasOwn(KNOWN_FILE_TOOL_KEYS, name)
    ? KNOWN_FILE_TOOL_KEYS[name]
    : undefined;
  if (
    knownFileKeys !== undefined &&
    args !== null &&
    Object.keys(args).every((k) => knownFileKeys.has(k))
  ) {
    const filePayload = pending?.filePayload ?? renderFileToolApprovalPayload(name, argsJson);
    if (filePayload !== null && filePayload.length > 0) {
      return { payload: filePayload };
    }
  }

  if (name === "exec_command" && args !== null) {
    const cmdKey =
      typeof args.cmd === "string" && args.cmd.length > 0
        ? "cmd"
        : typeof args.command === "string" && args.command.length > 0
          ? "command"
          : undefined;
    if (cmdKey !== undefined) {
      const cmd = args[cmdKey] as string;
      const explanation =
        typeof args.description === "string" && args.description.trim().length > 0
          ? args.description
          : undefined;
      let workdirLine: string | undefined;
      const meta: string[] = [];
      for (const [key, value] of Object.entries(args)) {
        if (key === cmdKey || key === "description" || value === undefined) continue;
        if (key === "workdir" && typeof value === "string") {
          const trimmed = value.trim();
          if (trimmed.length > 0) workdirLine = `workdir: ${formatInlineArgValue(trimmed)}`;
          continue;
        }
        meta.push(`${key}: ${formatInlineArgValue(value)}`);
      }
      const argsLines = workdirLine !== undefined ? [workdirLine, ...meta] : meta;
      return {
        ...(explanation !== undefined ? { explanation } : {}),
        ...(argsLines.length > 0 ? { summary: argsLines.join("\n") } : {}),
        payload: cmd,
      };
    }
  }

  if (argsJson.trim().length > 0) {
    const formatted = parsed !== undefined ? JSON.stringify(parsed, null, 2) : argsJson;
    return { payload: formatted };
  }

  const preview = pending?.preview ?? renderPartialToolCall(name, argsJson, { final: true });
  const summary = formatToolSummary(name, preview);
  return summary !== undefined ? { summary } : {};
}

function resolveApprovalOrigin(
  tc: AmspRecord<ToolCallPayload>,
  pending?: PendingApproval,
): readonly string[] | undefined {
  if (pending?.origin && pending.origin.length > 0) return pending.origin;
  if (tc.origin && tc.origin.length > 0) return tc.origin;
  if (pending?.toolCall.origin && pending.toolCall.origin.length > 0) {
    return pending.toolCall.origin;
  }
  return undefined;
}

function formatApprovalOrigin(origin: readonly string[]): string {
  return origin.map((hop) => `agent-${childDisplayId(hop)}`).join(" › ");
}

/** Builds an inline `ApprovalRequest` for `ApprovalPanel` from an AMSP tool call record. */
export function projectApprovalRequest(
  tc: AmspRecord<ToolCallPayload>,
  pending?: PendingApproval,
): ApprovalRequest {
  const originChain = resolveApprovalOrigin(tc, pending);
  const origin = originChain !== undefined ? formatApprovalOrigin(originChain) : undefined;
  const id =
    pending?.key !== undefined && pending.key.length > 0
      ? pending.key
      : callKey(tc.payload.tool_call_id, originChain);
  const reason =
    pending?.reason !== undefined
      ? { kind: pending.reason.kind, rule: pending.reason.rule }
      : undefined;
  const content = extractApprovalContent(tc.payload.name, tc.payload.arguments, pending);

  return {
    id,
    toolName: tc.payload.name,
    ...(content.explanation !== undefined ? { explanation: content.explanation } : {}),
    ...(content.summary !== undefined ? { summary: content.summary } : {}),
    ...(origin !== undefined ? { origin } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(content.payload !== undefined ? { payload: content.payload } : {}),
  };
}
