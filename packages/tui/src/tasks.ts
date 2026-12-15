/**
 * Read-only TUI `/tasks` command: projects the shared authoritative subagent state
 * (`collectSubagentSnapshots`, keyed by full child Session id, active first) into a localized
 * subagent status list and child detail inspector. Accessible even while the main turn is busy;
 * never infers success from an idle state and exposes no kill or message actions.
 */
import { formatModelLabel } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type {
  PendingApproval,
  ToolCallEntry,
  Transcript,
  TranscriptEntry,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { childDisplayId } from "./child-label.js";
import {
  clipSingleLine,
  collectSubagentSnapshots,
  formatToolDescriptor,
  observeSubagentActivity,
  type SubagentSnapshot,
  type SubagentTaskStatus,
} from "./footer-agents.js";
import { formatToolSummary } from "./projection.js";
import { sanitizeSingleLine } from "./screen/sanitize.js";
import type { PenguinTuiScreen, PickerItem, PickerOptions, ScreenLocale } from "./screen/types.js";
import {
  isToolExecuting,
  type ChildCostData,
  type ChildSpeedMetrics,
  type ChildTokenMetrics,
} from "./subagent-metrics.js";
import {
  formatActivityAge,
  formatChildCost,
  formatChildSpeed,
  formatChildTokens,
  formatDurationCompact,
  formatElapsedCompact,
  formatToolCountCompact,
  formatToolsDetail,
} from "./tasks-format.js";

export type { ChildCostData, ChildSpeedMetrics, ChildTokenMetrics, SubagentTaskStatus };

/** Optional overrides for collecting `/tasks` summaries (deterministic clock or per-child costs). */
export interface CollectSubagentTasksOptions {
  readonly nowMs?: number;
  /** Optional authoritative per-child cost map keyed strictly by full child `sessionId`. */
  readonly childCosts?: ReadonlyMap<string, ChildCostData>;
}

/** Optional layout hints for building `/tasks` picker overlays. */
export interface TasksPickerRenderOptions {
  readonly compact?: boolean;
}

/** Normalized read-only summary of one subagent observed in `Transcript`. */
export interface SubagentTaskInfo {
  readonly sessionId: string;
  readonly subagentId: string | null;
  readonly parentSessionId?: string;
  readonly depth: number;
  readonly status: SubagentTaskStatus;
  readonly runtimeKnown: boolean;
  readonly modelLabel?: string;
  readonly waitingApprovals: readonly PendingApproval[];
  readonly hasTranscript: boolean;
  readonly toolCount: number;
  readonly activeToolCount: number;
  readonly activeTools: readonly string[];
  readonly elapsedMs?: number;
  readonly elapsedLive?: boolean;
  readonly lastActivityAgeMs?: number;
  readonly tokens?: ChildTokenMetrics;
  readonly speed?: ChildSpeedMetrics;
  readonly cost?: ChildCostData;
  readonly action?: string;
  readonly toolsSummary?: string;
  readonly timingSummary?: string;
  readonly usageSummary?: string;
  readonly usageDetail?: string;
  readonly speedSummary?: string;
  readonly speedDetail?: string;
  readonly costSummary?: string;
  readonly taskPrompt?: string;
  readonly transcript?: Transcript;
}

/** Parses bare `/tasks` without colliding with prefixes such as `/tasks2` or `/task`. */
export function parseTasksCommand(text: string): { readonly kind: "tasks" } | null {
  return text.trim() === "/tasks" ? { kind: "tasks" } : null;
}

interface TasksCopy {
  readonly title: string;
  readonly emptySubtitle: string;
  readonly emptyMessage: string;
  readonly subtitle: (active: number, total: number) => string;
  readonly compactSubtitle: (active: number, total: number) => string;
  readonly readOnlyTag: string;
  readonly detailRefreshHint: string;
  readonly subagentPrefix: (id: string) => string;
  readonly statusWaiting: string;
  readonly statusRunning: string;
  readonly statusIdle: string;
  readonly waitingAction: (tool: string, extraCount: number) => string;
  readonly runningTool: (tool: string, extraCount: number) => string;
  readonly lastTool: (tool: string) => string;
  readonly toolErrorTag: string;
  readonly toolAbortedTag: string;
  readonly toolDeniedTag: string;
  readonly toolForbiddenTag: string;
  readonly compactingAction: string;
  readonly mcpConnectingAction: (servers: string) => string;
  readonly reconnectingAction: (attempt: number) => string;
  readonly reconnectFailedAction: (attempt: number, detail?: string) => string;
  readonly thinkingAction: string;
  readonly respondingAction: string;
  readonly abortedAction: (reason?: string) => string;
  readonly errorAction: (detail?: string) => string;
  readonly detailSessionLabel: string;
  readonly detailHandleLabel: string;
  readonly detailParentLabel: string;
  readonly detailStatusLabel: string;
  readonly detailIdleNote: string;
  readonly detailModelLabel: string;
  readonly detailTaskLabel: string;
  readonly detailWaitingLabel: string;
  readonly detailToolsLabel: string;
  readonly detailActionLabel: string;
  readonly detailUsageLabel: string;
  readonly detailSpeedLabel: string;
  readonly detailCostLabel: string;
  readonly detailRecentToolLabel: (name: string) => string;
  readonly detailRecentErrorLabel: string;
  readonly detailRecentAbortLabel: string;
  readonly detailRecentReconnectLabel: string;
  readonly detailRecentReplyLabel: string;
  readonly backLabel: string;
  readonly backDetail: string;
}

const EN_TASKS_COPY: TasksCopy = {
  title: "Subagent tasks",
  emptySubtitle: "Read-only subagent view",
  emptyMessage: "No subagents observed in this Session yet.",
  subtitle: (active, total) => `${active} active, ${total} total (read-only) — Enter to inspect`,
  compactSubtitle: (active, total) => `${active} active, ${total} total (read-only)`,
  readOnlyTag: "read-only",
  detailRefreshHint: "Enter refreshes",
  subagentPrefix: (id) => `Subagent ${id}`,
  statusWaiting: "waiting approval",
  statusRunning: "running",
  statusIdle: "idle",
  waitingAction: (tool, extra) =>
    extra > 0 ? `Waiting approval: ${tool} (+${extra})` : `Waiting approval: ${tool}`,
  runningTool: (tool, extra) => (extra > 0 ? `Running ${tool} (+${extra})` : `Running ${tool}`),
  lastTool: (tool) => `Last tool: ${tool}`,
  toolErrorTag: "error",
  toolAbortedTag: "aborted",
  toolDeniedTag: "denied",
  toolForbiddenTag: "forbidden",
  compactingAction: "Compacting context",
  mcpConnectingAction: (servers) => (servers ? `Connecting MCP (${servers})` : "Connecting MCP"),
  reconnectingAction: (attempt) => `Reconnecting (attempt ${attempt})`,
  reconnectFailedAction: (attempt, detail) =>
    detail
      ? `Reconnect failed (attempt ${attempt}): ${detail}`
      : `Reconnect failed (attempt ${attempt})`,
  thinkingAction: "Thinking",
  respondingAction: "Responding",
  abortedAction: (reason) => (reason ? `Aborted: ${reason}` : "Aborted"),
  errorAction: (detail) => (detail ? `Error: ${detail}` : "LLM error"),
  detailSessionLabel: "Session ID",
  detailHandleLabel: "Subagent handle",
  detailParentLabel: "Parent Session",
  detailStatusLabel: "Status",
  detailIdleNote: "Idle in runtime; outcome is not inferred from idle status.",
  detailModelLabel: "Model",
  detailTaskLabel: "Task",
  detailWaitingLabel: "Waiting approval",
  detailToolsLabel: "Tools",
  detailActionLabel: "Activity",
  detailUsageLabel: "Usage",
  detailSpeedLabel: "Model speed",
  detailCostLabel: "Cost",
  detailRecentToolLabel: (name) => `Tool: ${name}`,
  detailRecentErrorLabel: "LLM error",
  detailRecentAbortLabel: "Aborted",
  detailRecentReconnectLabel: "Reconnect",
  detailRecentReplyLabel: "Latest output",
  backLabel: "<- Back to subagents",
  backDetail: "Return to the subagent list (Esc closes).",
};

const ZH_TASKS_COPY: TasksCopy = {
  title: "子 Agent 任务",
  emptySubtitle: "只读子 Agent 状态视图",
  emptyMessage: "当前 Session 尚未记录到子 Agent。",
  subtitle: (active, total) => `${active} 个活跃，共 ${total} 个（只读）— 按 Enter 查看详情`,
  compactSubtitle: (active, total) => `${active} 活跃，共 ${total} 个（只读）`,
  readOnlyTag: "只读",
  detailRefreshHint: "Enter 刷新",
  subagentPrefix: (id) => `子 Agent ${id}`,
  statusWaiting: "等待审批",
  statusRunning: "运行中",
  statusIdle: "空闲",
  waitingAction: (tool, extra) =>
    extra > 0 ? `等待审批：${tool}（另有 ${extra} 项）` : `等待审批：${tool}`,
  runningTool: (tool, extra) =>
    extra > 0 ? `正在执行 ${tool}（另有 ${extra} 个）` : `正在执行 ${tool}`,
  lastTool: (tool) => `最近工具：${tool}`,
  toolErrorTag: "失败",
  toolAbortedTag: "已中止",
  toolDeniedTag: "已拒绝",
  toolForbiddenTag: "已禁止",
  compactingAction: "正在压缩上下文",
  mcpConnectingAction: (servers) => (servers ? `正在连接 MCP（${servers}）` : "正在连接 MCP"),
  reconnectingAction: (attempt) => `正在重连（第 ${attempt} 次）`,
  reconnectFailedAction: (attempt, detail) =>
    detail ? `重连失败（第 ${attempt} 次）：${detail}` : `重连失败（第 ${attempt} 次）`,
  thinkingAction: "正在思考",
  respondingAction: "正在回复",
  abortedAction: (reason) => (reason ? `已中止：${reason}` : "已中止"),
  errorAction: (detail) => (detail ? `错误：${detail}` : "模型调用错误"),
  detailSessionLabel: "完整 Session ID",
  detailHandleLabel: "子 Agent 标识",
  detailParentLabel: "父 Session",
  detailStatusLabel: "状态",
  detailIdleNote: "当前处于空闲状态，不据此推断任务是否成功。",
  detailModelLabel: "模型",
  detailTaskLabel: "任务描述",
  detailWaitingLabel: "等待审批",
  detailToolsLabel: "工具",
  detailActionLabel: "当前/最近动作",
  detailUsageLabel: "用量",
  detailSpeedLabel: "模型速度",
  detailCostLabel: "费用",
  detailRecentToolLabel: (name) => `工具：${name}`,
  detailRecentErrorLabel: "模型错误",
  detailRecentAbortLabel: "中止记录",
  detailRecentReconnectLabel: "重连记录",
  detailRecentReplyLabel: "最近输出",
  backLabel: "<- 返回子 Agent 列表",
  backDetail: "返回任务列表（按 Esc 关闭）。",
};

function getTasksCopy(locale: ScreenLocale): TasksCopy {
  return locale === "zh" ? ZH_TASKS_COPY : EN_TASKS_COPY;
}

const MAX_SNIPPET_CHARS = 72;
const MAX_ROW_ACTION_CHARS = 36;
const MAX_COMPACT_ACTION_CHARS = 24;
const MAX_RECENT_ENTRIES = 6;

function formatApprovalDescriptor(approval: PendingApproval): string {
  const name = approval.toolCall.payload.name;
  return (
    formatToolDescriptor(name, approval.preview, MAX_SNIPPET_CHARS) ??
    clipSingleLine(name, MAX_SNIPPET_CHARS)
  );
}

function formatToolEntryDescriptor(entry: ToolCallEntry): string {
  return (
    formatToolDescriptor(entry.name || entry.tag, entry.preview, MAX_SNIPPET_CHARS) ??
    clipSingleLine(entry.tag, MAX_SNIPPET_CHARS)
  );
}

function describeToolOutcomeTag(entry: ToolCallEntry, tc: TasksCopy): string | undefined {
  if (entry.decision === "forbidden") return tc.toolForbiddenTag;
  if (entry.decision === "deny") return tc.toolDeniedTag;
  if (entry.outputStatus === "fatal") return tc.toolErrorTag;
  if (entry.outputStatus === "aborted") return tc.toolAbortedTag;
  return undefined;
}

function summarizeAction(
  snap: SubagentSnapshot,
  taskPrompt: string | undefined,
  tc: TasksCopy,
): string | undefined {
  if (snap.waitingApprovals.length > 0) {
    return tc.waitingAction(
      formatApprovalDescriptor(snap.waitingApprovals[0]!),
      snap.waitingApprovals.length - 1,
    );
  }

  const child = snap.transcript;
  if (snap.status === "running") {
    if (snap.activeTool) {
      return tc.runningTool(
        formatToolEntryDescriptor(snap.activeTool),
        Math.max(0, snap.activeToolCount - 1),
      );
    }
    if (child) {
      for (let i = child.entries.length - 1; i >= 0; i -= 1) {
        const entry = child.entries[i]!;
        if (entry.kind === "compaction" && entry.running) return tc.compactingAction;
        if (entry.kind === "mcp_connect" && entry.running) {
          return tc.mcpConnectingAction(clipSingleLine(entry.servers.join(", "), 48));
        }
        if (entry.kind === "reconnect" && !entry.gaveUp) {
          return tc.reconnectingAction(entry.attempt);
        }
        if (entry.kind === "thinking" && entry.streaming) return tc.thinkingAction;
        if (entry.kind === "assistant_text" && entry.streaming) return tc.respondingAction;
        // Stop looking for stale streaming flags once a newer settled tool/error/abort sits ahead.
        if (
          entry.kind === "tool_call" ||
          entry.kind === "abort" ||
          entry.kind === "llm_error" ||
          (entry.kind === "assistant_text" &&
            !entry.streaming &&
            entry.displayText.trim().length > 0)
        ) {
          break;
        }
      }
    }
  }

  // Latest factual observed event without inferring success or running state.
  if (child) {
    for (let i = child.entries.length - 1; i >= 0; i -= 1) {
      const entry = child.entries[i]!;
      if (entry.kind === "abort") {
        const detail = entry.reason || entry.errorMessage || entry.errorCode;
        return tc.abortedAction(detail ? clipSingleLine(detail, MAX_SNIPPET_CHARS) : undefined);
      }
      if (entry.kind === "llm_error") {
        const detail = entry.errorMessage || entry.errorCode;
        return tc.errorAction(detail ? clipSingleLine(detail, MAX_SNIPPET_CHARS) : undefined);
      }
      if (entry.kind === "reconnect" && entry.gaveUp) {
        const detail = entry.errorMessage || entry.errorCode;
        return tc.reconnectFailedAction(
          entry.attempt,
          detail ? clipSingleLine(detail, MAX_SNIPPET_CHARS) : undefined,
        );
      }
      if (entry.kind === "tool_call") {
        const outcomeTag = describeToolOutcomeTag(entry, tc);
        const base = tc.lastTool(formatToolEntryDescriptor(entry));
        return outcomeTag ? `${base} (${outcomeTag})` : base;
      }
      if (entry.kind === "assistant_text" && entry.displayText.trim().length > 0) {
        return clipSingleLine(entry.displayText, MAX_SNIPPET_CHARS);
      }
    }
  }

  return taskPrompt;
}

function formatTimingSummary(
  elapsedMs: number | undefined,
  lastActivityAgeMs: number | undefined,
  locale: ScreenLocale,
): string | undefined {
  const parts: string[] = [];
  if (elapsedMs !== undefined) {
    const dur = formatElapsedCompact(elapsedMs);
    if (dur) parts.push(dur);
  }
  if (lastActivityAgeMs !== undefined) {
    const age = formatActivityAge(lastActivityAgeMs, locale);
    if (age) parts.push(age);
  }
  if (parts.length === 0) return undefined;
  return parts.join(locale === "zh" ? "，" : ", ");
}

const STATUS_RANK: Readonly<Record<SubagentTaskStatus, number>> = {
  waiting: 0,
  running: 1,
  idle: 2,
};

function statusLabel(status: SubagentTaskStatus, tc: TasksCopy): string {
  switch (status) {
    case "waiting":
      return tc.statusWaiting;
    case "running":
      return tc.statusRunning;
    case "idle":
      return tc.statusIdle;
  }
}

/**
 * Projects the shared authoritative subagent state into localized `/tasks` summaries keyed
 * strictly by full child `sessionId`, sorted active first (`waiting` -> `running` -> `idle`).
 */
export function collectSubagentTasks(
  transcript: Transcript,
  locale: ScreenLocale,
  options: CollectSubagentTasksOptions = {},
): SubagentTaskInfo[] {
  const tc = getTasksCopy(locale);
  const snapshots = collectSubagentSnapshots(
    transcript,
    options.nowMs !== undefined ? { nowMs: options.nowMs } : {},
  );

  const indexed = snapshots.map((snap, order) => {
    const child = snap.transcript;
    const taskPrompt =
      snap.firstUserText !== undefined ? clipSingleLine(snap.firstUserText, 100) : undefined;
    const action = summarizeAction(snap, taskPrompt, tc);
    const activeTools = [...snap.activeTools].reverse().map(formatToolEntryDescriptor);
    const toolsSummary = formatToolCountCompact(snap.toolCount, snap.activeToolCount, locale);
    const timingSummary = formatTimingSummary(
      snap.timing.elapsedMs,
      snap.timing.lastActivityAgeMs,
      locale,
    );
    const usageSummary = formatChildTokens(snap.tokens, locale, "compact");
    const usageDetail = formatChildTokens(snap.tokens, locale, "detail");
    const speedSummary = formatChildSpeed(snap.speed, locale, "compact");
    const speedDetail = formatChildSpeed(snap.speed, locale, "detail");
    const cost = options.childCosts?.get(snap.sessionId);
    const costSummary = formatChildCost(cost, locale);
    const model = child?.session.model;
    const modelLabel = model ? formatModelLabel(model.provider, model.modelId) : undefined;

    const info: SubagentTaskInfo = {
      sessionId: snap.sessionId,
      subagentId: snap.subagentId,
      ...(snap.parentSessionId !== undefined ? { parentSessionId: snap.parentSessionId } : {}),
      depth: snap.depth,
      status: snap.status,
      runtimeKnown: snap.runtimeKnown,
      ...(modelLabel !== undefined ? { modelLabel } : {}),
      waitingApprovals: snap.waitingApprovals,
      hasTranscript: snap.hasTranscript,
      toolCount: snap.toolCount,
      activeToolCount: snap.activeToolCount,
      activeTools,
      ...(snap.timing.elapsedMs !== undefined ? { elapsedMs: snap.timing.elapsedMs } : {}),
      ...(snap.timing.elapsedMs !== undefined ? { elapsedLive: snap.timing.elapsedLive } : {}),
      ...(snap.timing.lastActivityAgeMs !== undefined
        ? { lastActivityAgeMs: snap.timing.lastActivityAgeMs }
        : {}),
      ...(snap.tokens !== undefined ? { tokens: snap.tokens } : {}),
      ...(snap.speed !== undefined ? { speed: snap.speed } : {}),
      ...(cost !== undefined && costSummary !== undefined ? { cost } : {}),
      ...(action !== undefined ? { action } : {}),
      ...(toolsSummary !== undefined ? { toolsSummary } : {}),
      ...(timingSummary !== undefined ? { timingSummary } : {}),
      ...(usageSummary !== undefined ? { usageSummary } : {}),
      ...(usageDetail !== undefined ? { usageDetail } : {}),
      ...(speedSummary !== undefined ? { speedSummary } : {}),
      ...(speedDetail !== undefined ? { speedDetail } : {}),
      ...(costSummary !== undefined ? { costSummary } : {}),
      ...(taskPrompt !== undefined ? { taskPrompt } : {}),
      ...(child !== undefined ? { transcript: child } : {}),
    };
    return { info, order };
  });

  indexed.sort((a, b) => {
    const rankDiff = STATUS_RANK[a.info.status] - STATUS_RANK[b.info.status];
    return rankDiff !== 0 ? rankDiff : a.order - b.order;
  });

  return indexed.map((entry) => entry.info);
}

function buildShortIdCounts(tasks: readonly SubagentTaskInfo[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    const key = childDisplayId(task.sessionId);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function formatTaskLabel(task: SubagentTaskInfo, disambiguateId: boolean, tc: TasksCopy): string {
  const rawId = disambiguateId ? task.sessionId : childDisplayId(task.sessionId);
  const idDisplay = sanitizeSingleLine(rawId) || rawId;
  const indent = task.depth > 0 ? "  ".repeat(Math.min(task.depth, 3)) : "";
  if (task.subagentId && task.subagentId !== task.sessionId) {
    return task.subagentId === idDisplay
      ? `${indent}${task.subagentId}`
      : `${indent}${task.subagentId} (${idDisplay})`;
  }
  return `${indent}${tc.subagentPrefix(idDisplay)}`;
}

function formatRowBadge(task: SubagentTaskInfo, tc: TasksCopy): string {
  const base = statusLabel(task.status, tc);
  if (task.status === "waiting" && task.waitingApprovals.length > 1) {
    return `${base} (${task.waitingApprovals.length})`;
  }
  return base;
}

function formatRowUsage(
  task: SubagentTaskInfo,
  locale: ScreenLocale,
  compact: boolean,
): string | undefined {
  if (!task.tokens) return task.usageSummary;
  if (compact) return formatChildTokens(task.tokens, locale, "narrow");
  const parts: string[] = [];
  if (task.tokens.totalTokens !== undefined) {
    const totalText = formatChildTokens(
      { totalTokens: task.tokens.totalTokens },
      locale,
      "compact",
    );
    if (totalText) parts.push(totalText);
  }
  const ctxCompact = formatChildTokens(
    {
      ...(task.tokens.contextTokens !== undefined
        ? { contextTokens: task.tokens.contextTokens }
        : {}),
      ...(task.tokens.contextWindow !== undefined
        ? { contextWindow: task.tokens.contextWindow }
        : {}),
      ...(task.tokens.contextPercent !== undefined
        ? { contextPercent: task.tokens.contextPercent }
        : {}),
      ...(task.tokens.contextStale ? { contextStale: true as const } : {}),
    },
    locale,
    task.tokens.contextPercent !== undefined ? "narrow" : "compact",
  );
  if (ctxCompact) parts.push(ctxCompact);
  return parts.length > 0 ? parts.join(locale === "zh" ? "，" : ", ") : undefined;
}

function formatRowDescription(
  task: SubagentTaskInfo,
  locale: ScreenLocale,
  compact: boolean,
): string | undefined {
  const parts: string[] = [];
  if (compact && task.status === "waiting" && task.waitingApprovals.length > 0) {
    // Badge already announces waiting approval; surface the tool name directly on narrow widths.
    parts.push(
      clipSingleLine(formatApprovalDescriptor(task.waitingApprovals[0]!), MAX_COMPACT_ACTION_CHARS),
    );
  } else if (task.action) {
    parts.push(
      clipSingleLine(task.action, compact ? MAX_COMPACT_ACTION_CHARS : MAX_ROW_ACTION_CHARS),
    );
  }
  if (task.toolsSummary) {
    parts.push(task.toolsSummary);
  }
  if (task.elapsedMs !== undefined) {
    const dur = formatElapsedCompact(task.elapsedMs);
    if (dur) parts.push(dur);
  }
  const rowUsage = formatRowUsage(task, locale, compact);
  if (rowUsage) {
    parts.push(rowUsage);
  }
  if (!compact && task.speedSummary) {
    parts.push(task.speedSummary);
  } else if (compact && !rowUsage && task.speedSummary) {
    parts.push(task.speedSummary);
  }
  if (task.costSummary) {
    parts.push(task.costSummary);
  }
  return parts.length > 0 ? parts.join("  ") : undefined;
}

function formatApprovalSummaryWithRule(approval: PendingApproval, compact = false): string {
  const cleanRule = approval.reason?.rule ? sanitizeSingleLine(approval.reason.rule) : "";
  if (compact && cleanRule) {
    const name =
      sanitizeSingleLine(approval.toolCall.payload.name) || approval.toolCall.payload.name;
    const rawSummary = formatToolSummary(approval.toolCall.payload.name, approval.preview);
    const cleanSummary = rawSummary ? sanitizeSingleLine(rawSummary) : "";
    const base = `${name} (${cleanRule})`;
    return cleanSummary ? clipSingleLine(`${base} ${cleanSummary}`, MAX_SNIPPET_CHARS) : base;
  }
  const descriptor = formatApprovalDescriptor(approval);
  return cleanRule ? `${descriptor} (${cleanRule})` : descriptor;
}

function formatCompactApprovalDetail(approval: PendingApproval, tc: TasksCopy): string {
  const name = sanitizeSingleLine(approval.toolCall.payload.name) || approval.toolCall.payload.name;
  const cleanRule = approval.reason?.rule ? sanitizeSingleLine(approval.reason.rule) : "";
  const body = cleanRule ? `${name} (${cleanRule})` : formatApprovalDescriptor(approval);
  return `${tc.detailWaitingLabel}: ${body}`;
}

/** Builds the localized read-only `/tasks` list overlay. */
export function buildTasksPickerOptions(
  tasks: readonly SubagentTaskInfo[],
  locale: ScreenLocale,
  initialSelectedId?: string,
  options: TasksPickerRenderOptions = {},
): PickerOptions<SubagentTaskInfo> {
  const tc = getTasksCopy(locale);
  const compact = options.compact === true;
  const shortCounts = buildShortIdCounts(tasks);
  const activeCount = tasks.filter((task) => task.status !== "idle").length;

  const items: PickerItem<SubagentTaskInfo>[] = tasks.map((task) => {
    const short = childDisplayId(task.sessionId);
    const disambiguate = (shortCounts.get(short) ?? 0) > 1;
    const label = formatTaskLabel(task, disambiguate, tc);
    const badge = formatRowBadge(task, tc);
    const description = formatRowDescription(task, locale, compact);
    const approvalRuleDetail =
      task.waitingApprovals.length > 0 && task.waitingApprovals[0]!.reason?.rule
        ? compact
          ? formatCompactApprovalDetail(task.waitingApprovals[0]!, tc)
          : `${tc.detailWaitingLabel}: ${formatApprovalSummaryWithRule(task.waitingApprovals[0]!)}`
        : undefined;
    const detailParts = compact
      ? [
          approvalRuleDetail ?? task.action,
          task.toolsSummary,
          task.timingSummary,
          task.usageSummary,
          task.speedSummary,
          task.costSummary,
          task.modelLabel,
          task.sessionId,
        ].filter((part): part is string => part !== undefined && part.length > 0)
      : [
          task.sessionId,
          task.modelLabel,
          approvalRuleDetail ?? task.action,
          task.toolsSummary,
          task.timingSummary,
          task.usageDetail ?? task.usageSummary,
          task.speedDetail ?? task.speedSummary,
          task.costSummary,
        ].filter((part): part is string => part !== undefined && part.length > 0);

    return {
      id: task.sessionId,
      label,
      badge,
      ...(description !== undefined ? { description } : {}),
      detail: detailParts.join("  |  "),
      value: task,
      keywords: [
        task.sessionId,
        short,
        task.subagentId ?? "",
        badge,
        task.status,
        task.modelLabel ?? "",
        task.action ?? "",
        ...task.activeTools,
        task.taskPrompt ?? "",
      ],
    };
  });

  return {
    title: tc.title,
    subtitle:
      tasks.length > 0
        ? compact
          ? tc.compactSubtitle(activeCount, tasks.length)
          : tc.subtitle(activeCount, tasks.length)
        : tc.emptySubtitle,
    emptyMessage: tc.emptyMessage,
    items,
    ...(initialSelectedId !== undefined ? { initialSelectedId } : {}),
    searchable: true,
  };
}

function buildRecentActivityItems(
  entries: readonly TranscriptEntry[],
  task: SubagentTaskInfo,
  tc: TasksCopy,
  compact: boolean,
): PickerItem<"back" | "info">[] {
  const pendingToolIds =
    task.waitingApprovals.length > 0
      ? new Set(task.waitingApprovals.map((a) => a.toolCallId))
      : undefined;
  const taskRunning = task.status !== "idle";
  const descCap = compact ? 36 : 56;
  const relevant: PickerItem<"back" | "info">[] = [];
  for (let i = entries.length - 1; i >= 0 && relevant.length < MAX_RECENT_ENTRIES; i -= 1) {
    const entry = entries[i]!;
    if (entry.kind === "tool_call") {
      const name = sanitizeSingleLine(entry.name || entry.tag) || entry.tag;
      const summary = formatToolSummary(entry.name || entry.tag, entry.preview);
      const durText =
        entry.durationMs !== undefined && Number.isFinite(entry.durationMs)
          ? formatDurationCompact(entry.durationMs)
          : "";
      const combined =
        summary && durText ? `${summary} (${durText})` : summary || (durText ? durText : undefined);
      const outcomeTag = pendingToolIds?.has(entry.toolCallId)
        ? tc.statusWaiting
        : taskRunning && isToolExecuting(entry, pendingToolIds)
          ? tc.statusRunning
          : describeToolOutcomeTag(entry, tc);
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentToolLabel(name),
        ...(outcomeTag ? { badge: outcomeTag } : {}),
        ...(combined
          ? {
              description: clipSingleLine(combined, descCap),
              detail: clipSingleLine(combined, 180),
            }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "llm_error") {
      const detail = entry.errorMessage || entry.errorCode;
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentErrorLabel,
        ...(detail
          ? { description: clipSingleLine(detail, descCap), detail: clipSingleLine(detail, 180) }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "abort") {
      const detail = entry.reason || entry.errorMessage || entry.errorCode;
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentAbortLabel,
        ...(detail
          ? { description: clipSingleLine(detail, descCap), detail: clipSingleLine(detail, 180) }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "reconnect" && (entry.gaveUp || entry.retrying)) {
      const detail = entry.errorMessage || entry.errorCode;
      const text = entry.gaveUp
        ? tc.reconnectFailedAction(entry.attempt, detail)
        : tc.reconnectingAction(entry.attempt);
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentReconnectLabel,
        description: clipSingleLine(text, descCap),
        detail: clipSingleLine(text, 180),
        value: "info",
      });
    } else if (entry.kind === "assistant_text" && entry.displayText.trim().length > 0) {
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentReplyLabel,
        description: clipSingleLine(entry.displayText, descCap),
        detail: clipSingleLine(entry.displayText, 180),
        value: "info",
      });
    }
  }
  return relevant;
}

/** Builds the read-only child detail inspector overlay (no kill or message actions). */
export function buildTaskDetailPickerOptions(
  task: SubagentTaskInfo,
  locale: ScreenLocale,
  initialSelectedId?: string,
  options: TasksPickerRenderOptions = {},
): PickerOptions<"back" | "info"> {
  const tc = getTasksCopy(locale);
  const compact = options.compact === true;
  const descCap = compact ? 38 : 64;
  const sep = locale === "zh" ? "，" : ", ";
  const status = statusLabel(task.status, tc);
  const title = formatTaskLabel(task, false, tc);
  const items: PickerItem<"back" | "info">[] = [];

  const statusParts = [status, task.timingSummary].filter(
    (part): part is string => part !== undefined && part.length > 0,
  );
  const statusDesc = statusParts.join(sep);
  items.push({
    id: "status",
    label: tc.detailStatusLabel,
    description: statusDesc,
    detail: task.status === "idle" ? `${statusDesc} — ${tc.detailIdleNote}` : statusDesc,
    value: "info",
  });

  // Pending approvals appear immediately after status so they stay visible on short/narrow screens.
  let firstApprovalId: string | undefined;
  for (const approval of task.waitingApprovals) {
    const id = `approval-${approval.key}`;
    if (firstApprovalId === undefined) firstApprovalId = id;
    const text = formatApprovalSummaryWithRule(approval, compact);
    items.push({
      id,
      label: tc.detailWaitingLabel,
      description: text,
      detail: text,
      value: "info",
    });
  }

  const toolsInfo = formatToolsDetail(
    task.toolCount,
    task.activeToolCount,
    task.activeTools,
    task.hasTranscript,
    locale,
  );
  if (toolsInfo) {
    items.push({
      id: "tools",
      label: tc.detailToolsLabel,
      description: clipSingleLine(toolsInfo.description, descCap),
      detail: toolsInfo.detail,
      value: "info",
    });
  }

  if (task.action && task.action !== task.taskPrompt) {
    items.push({
      id: "action",
      label: tc.detailActionLabel,
      description: clipSingleLine(task.action, descCap),
      detail: task.action,
      value: "info",
    });
  }

  const usageFull = task.usageDetail ?? task.usageSummary;
  if (usageFull) {
    items.push({
      id: "usage",
      label: tc.detailUsageLabel,
      description: clipSingleLine(compact ? (task.usageSummary ?? usageFull) : usageFull, descCap),
      detail: usageFull,
      value: "info",
    });
  }

  const speedFull = task.speedDetail ?? task.speedSummary;
  if (speedFull) {
    items.push({
      id: "speed",
      label: tc.detailSpeedLabel,
      description: clipSingleLine(compact ? (task.speedSummary ?? speedFull) : speedFull, descCap),
      detail: speedFull,
      value: "info",
    });
  }

  if (task.costSummary) {
    items.push({
      id: "cost",
      label: tc.detailCostLabel,
      description: task.costSummary,
      detail: task.costSummary,
      value: "info",
    });
  }

  if (task.modelLabel) {
    items.push({
      id: "model",
      label: tc.detailModelLabel,
      description: task.modelLabel,
      value: "info",
    });
  }

  if (task.taskPrompt) {
    items.push({
      id: "task",
      label: tc.detailTaskLabel,
      description: clipSingleLine(task.taskPrompt, descCap),
      detail: task.taskPrompt,
      value: "info",
    });
  }

  items.push({
    id: "session-id",
    label: tc.detailSessionLabel,
    description: task.sessionId,
    detail: task.sessionId,
    value: "info",
  });

  if (task.subagentId) {
    items.push({
      id: "subagent-id",
      label: tc.detailHandleLabel,
      description: task.subagentId,
      value: "info",
    });
  }
  if (task.parentSessionId) {
    items.push({
      id: "parent-id",
      label: tc.detailParentLabel,
      description: task.parentSessionId,
      detail: task.parentSessionId,
      value: "info",
    });
  }

  if (task.transcript && task.transcript.entries.length > 0) {
    items.push(...buildRecentActivityItems(task.transcript.entries, task, tc, compact));
  }

  items.push({
    id: "__back__",
    label: tc.backLabel,
    detail: tc.backDetail,
    value: "back",
  });

  const idDisplay = compact ? childDisplayId(task.sessionId) : task.sessionId;
  const tagPart = compact
    ? locale === "zh"
      ? `（${tc.readOnlyTag}）`
      : `(${tc.readOnlyTag})`
    : locale === "zh"
      ? `（${tc.readOnlyTag}，${tc.detailRefreshHint}）`
      : `(${tc.readOnlyTag}, ${tc.detailRefreshHint})`;

  return {
    title,
    subtitle: `${status}  |  ${idDisplay}  ${tagPart}`,
    items,
    initialSelectedId: initialSelectedId ?? firstApprovalId ?? items[0]!.id,
    searchable: false,
  };
}

export interface TasksViewDeps {
  readonly locale: ScreenLocale;
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getTranscript: () => Transcript;
  readonly getGeneration: () => number;
  readonly guardOverlayAllowed: () => boolean;
  readonly nextOverlayToken: () => number;
  readonly isOverlayCurrent: (gen: number, token: number) => boolean;
  /** Optional clock seam for deterministic timing tests (defaults to `Date.now`). */
  readonly nowMs?: () => number;
  /** Optional terminal width seam for compact narrow formatting. */
  readonly getColumns?: () => number | undefined;
}

/**
 * Opens the read-only `/tasks` subagent inspector overlay.
 * Intentionally accessible while a run is busy; respects active approval and generation guards.
 * Passively tracks live transcript activity while open without hijacking picker focus or search,
 * refreshing snapshots on open, enter-detail, detail-row Enter, and back-to-list navigation.
 */
export async function openTasksView(deps: TasksViewDeps): Promise<void> {
  const screen = deps.getScreen();
  if (!screen || !deps.guardOverlayAllowed()) return;

  const gen = deps.getGeneration();
  const token = deps.nextOverlayToken();
  const now = deps.nowMs ?? Date.now;
  const isCompact = (): boolean => {
    const cols = deps.getColumns?.();
    return cols !== undefined && Number.isFinite(cols) && cols > 0 && cols < 80;
  };
  let focusedTaskId: string | undefined;

  const sub: { transcript: Transcript | null; off: (() => void) | null } = {
    transcript: null,
    off: null,
  };
  const ensureSubscribed = (): Transcript => {
    const current = deps.getTranscript();
    if (current !== sub.transcript) {
      sub.off?.();
      sub.transcript = current;
      sub.off = current.subscribe(() => {
        if (!deps.isOverlayCurrent(gen, token)) return;
        observeSubagentActivity(current, now());
      });
    }
    return current;
  };

  try {
    while (deps.isOverlayCurrent(gen, token)) {
      const transcript = ensureSubscribed();
      const tasks = collectSubagentTasks(transcript, deps.locale, { nowMs: now() });
      const picked = await screen.openPicker(
        buildTasksPickerOptions(tasks, deps.locale, focusedTaskId, { compact: isCompact() }),
      );
      if (!picked || !deps.isOverlayCurrent(gen, token)) return;

      const targetId = picked.value.sessionId;
      focusedTaskId = targetId;
      let focusedDetailId: string | undefined;

      while (deps.isOverlayCurrent(gen, token)) {
        const latestTranscript = ensureSubscribed();
        const latestTasks = collectSubagentTasks(latestTranscript, deps.locale, { nowMs: now() });
        const latest = latestTasks.find((t) => t.sessionId === targetId) ?? picked.value;
        const detailPicked = await screen.openPicker(
          buildTaskDetailPickerOptions(latest, deps.locale, focusedDetailId, {
            compact: isCompact(),
          }),
        );
        if (!detailPicked || !deps.isOverlayCurrent(gen, token)) return;
        if (detailPicked.value === "back") break;
        focusedDetailId = detailPicked.id;
      }
    }
  } finally {
    sub.off?.();
  }
}
