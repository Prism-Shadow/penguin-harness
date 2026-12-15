/**
 * Read-only TUI `/tasks` command: projects the shared authoritative subagent state
 * (`collectSubagentSnapshots`, keyed by full child Session id, active first) into a localized
 * subagent status list and child detail inspector. Accessible even while the main turn is busy;
 * never infers success from an idle state and exposes no kill or message actions.
 */
import { humanizeTokens } from "@prismshadow/penguin-server/cli";
import { formatModelLabel } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import {
  humanizeDuration,
  type PendingApproval,
  type ToolCallEntry,
  type Transcript,
  type TranscriptEntry,
  type UsageSnapshot,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { childDisplayId } from "./child-label.js";
import {
  clipSingleLine,
  collectSubagentSnapshots,
  formatToolDescriptor,
  isToolInFlight,
  type SubagentSnapshot,
  type SubagentTaskStatus,
} from "./footer-agents.js";
import { formatToolSummary } from "./projection.js";
import { sanitizeSingleLine } from "./screen/sanitize.js";
import type { PenguinTuiScreen, PickerItem, PickerOptions, ScreenLocale } from "./screen/types.js";

export type { SubagentTaskStatus };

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
  readonly action?: string;
  readonly usageSummary?: string;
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
  readonly readOnlyTag: string;
  readonly subagentPrefix: (id: string) => string;
  readonly statusWaiting: string;
  readonly statusRunning: string;
  readonly statusIdle: string;
  readonly waitingAction: (tool: string, extraCount: number) => string;
  readonly runningTool: (tool: string) => string;
  readonly lastTool: (tool: string) => string;
  readonly toolErrorTag: string;
  readonly toolAbortedTag: string;
  readonly toolDeniedTag: string;
  readonly toolForbiddenTag: string;
  readonly compactingAction: string;
  readonly mcpConnectingAction: (servers: string) => string;
  readonly reconnectingAction: (attempt: number) => string;
  readonly thinkingAction: string;
  readonly respondingAction: string;
  readonly abortedAction: (reason?: string) => string;
  readonly errorAction: (detail?: string) => string;
  readonly contextLabel: (text: string) => string;
  readonly tokensLabel: (text: string) => string;
  readonly detailSessionLabel: string;
  readonly detailHandleLabel: string;
  readonly detailParentLabel: string;
  readonly detailStatusLabel: string;
  readonly detailIdleNote: string;
  readonly detailModelLabel: string;
  readonly detailTaskLabel: string;
  readonly detailWaitingLabel: string;
  readonly detailActionLabel: string;
  readonly detailUsageLabel: string;
  readonly detailRecentToolLabel: (name: string) => string;
  readonly detailRecentErrorLabel: string;
  readonly detailRecentAbortLabel: string;
  readonly detailRecentReplyLabel: string;
  readonly backLabel: string;
  readonly backDetail: string;
}

const EN_TASKS_COPY: TasksCopy = {
  title: "Subagent tasks",
  emptySubtitle: "Read-only subagent view",
  emptyMessage: "No subagents observed in this Session yet.",
  subtitle: (active, total) => `${active} active, ${total} total (read-only) — Enter to inspect`,
  readOnlyTag: "read-only",
  subagentPrefix: (id) => `Subagent ${id}`,
  statusWaiting: "waiting approval",
  statusRunning: "running",
  statusIdle: "idle",
  waitingAction: (tool, extra) =>
    extra > 0 ? `Waiting approval: ${tool} (+${extra})` : `Waiting approval: ${tool}`,
  runningTool: (tool) => `Running ${tool}`,
  lastTool: (tool) => `Last tool: ${tool}`,
  toolErrorTag: "error",
  toolAbortedTag: "aborted",
  toolDeniedTag: "denied",
  toolForbiddenTag: "forbidden",
  compactingAction: "Compacting context",
  mcpConnectingAction: (servers) => (servers ? `Connecting MCP (${servers})` : "Connecting MCP"),
  reconnectingAction: (attempt) => `Reconnecting (attempt ${attempt})`,
  thinkingAction: "Thinking",
  respondingAction: "Responding",
  abortedAction: (reason) => (reason ? `Aborted: ${reason}` : "Aborted"),
  errorAction: (detail) => (detail ? `Error: ${detail}` : "LLM error"),
  contextLabel: (text) => `ctx ${text}`,
  tokensLabel: (text) => `${text} tokens`,
  detailSessionLabel: "Session ID",
  detailHandleLabel: "Subagent handle",
  detailParentLabel: "Parent Session",
  detailStatusLabel: "Status",
  detailIdleNote: "Idle in runtime; outcome is not inferred from idle status.",
  detailModelLabel: "Model",
  detailTaskLabel: "Task",
  detailWaitingLabel: "Waiting approval",
  detailActionLabel: "Activity",
  detailUsageLabel: "Usage",
  detailRecentToolLabel: (name) => `Tool: ${name}`,
  detailRecentErrorLabel: "LLM error",
  detailRecentAbortLabel: "Aborted",
  detailRecentReplyLabel: "Latest output",
  backLabel: "<- Back to subagents",
  backDetail: "Return to the subagent list (Esc closes).",
};

const ZH_TASKS_COPY: TasksCopy = {
  title: "子 Agent 任务",
  emptySubtitle: "只读子 Agent 状态视图",
  emptyMessage: "当前 Session 尚未记录到子 Agent。",
  subtitle: (active, total) => `${active} 个活跃，共 ${total} 个（只读）— 按 Enter 查看详情`,
  readOnlyTag: "只读",
  subagentPrefix: (id) => `子 Agent ${id}`,
  statusWaiting: "等待审批",
  statusRunning: "运行中",
  statusIdle: "空闲",
  waitingAction: (tool, extra) =>
    extra > 0 ? `等待审批：${tool}（另有 ${extra} 项）` : `等待审批：${tool}`,
  runningTool: (tool) => `正在执行 ${tool}`,
  lastTool: (tool) => `最近工具：${tool}`,
  toolErrorTag: "失败",
  toolAbortedTag: "已中止",
  toolDeniedTag: "已拒绝",
  toolForbiddenTag: "已禁止",
  compactingAction: "正在压缩上下文",
  mcpConnectingAction: (servers) => (servers ? `正在连接 MCP（${servers}）` : "正在连接 MCP"),
  reconnectingAction: (attempt) => `正在重连（第 ${attempt} 次）`,
  thinkingAction: "正在思考",
  respondingAction: "正在回复",
  abortedAction: (reason) => (reason ? `已中止：${reason}` : "已中止"),
  errorAction: (detail) => (detail ? `错误：${detail}` : "模型调用错误"),
  contextLabel: (text) => `上下文 ${text}`,
  tokensLabel: (text) => `${text} tokens`,
  detailSessionLabel: "完整 Session ID",
  detailHandleLabel: "子 Agent 标识",
  detailParentLabel: "父 Session",
  detailStatusLabel: "状态",
  detailIdleNote: "当前处于空闲状态，不据此推断任务是否成功。",
  detailModelLabel: "模型",
  detailTaskLabel: "任务描述",
  detailWaitingLabel: "等待审批",
  detailActionLabel: "当前/最近动作",
  detailUsageLabel: "用量",
  detailRecentToolLabel: (name) => `工具：${name}`,
  detailRecentErrorLabel: "模型错误",
  detailRecentAbortLabel: "中止记录",
  detailRecentReplyLabel: "最近输出",
  backLabel: "<- 返回子 Agent 列表",
  backDetail: "返回任务列表（按 Esc 关闭）。",
};

function getTasksCopy(locale: ScreenLocale): TasksCopy {
  return locale === "zh" ? ZH_TASKS_COPY : EN_TASKS_COPY;
}

const MAX_SNIPPET_CHARS = 72;
const MAX_RECENT_ENTRIES = 6;

function formatApprovalDescriptor(approval: PendingApproval): string {
  const name = approval.toolCall.payload.name;
  return (
    formatToolDescriptor(name, approval.preview, MAX_SNIPPET_CHARS) ??
    clipSingleLine(name, MAX_SNIPPET_CHARS)
  );
}

function formatChildUsage(usage: UsageSnapshot | undefined, tc: TasksCopy): string | undefined {
  if (!usage) return undefined;
  if (
    !usage.hasUsage &&
    usage.totalTokens === 0 &&
    usage.contextNow === 0 &&
    usage.sessionElapsedMs === 0
  ) {
    return undefined;
  }
  const parts: string[] = [];
  if (usage.totalTokens > 0 || usage.hasUsage) {
    parts.push(tc.tokensLabel(humanizeTokens(usage.totalTokens)));
  }
  if (usage.contextNow > 0) {
    const windowPart =
      usage.contextWindow !== undefined && usage.contextWindow > 0
        ? `/${humanizeTokens(usage.contextWindow)}${
            usage.contextPercent !== undefined ? ` (${usage.contextPercent}%)` : ""
          }`
        : "";
    parts.push(tc.contextLabel(`${humanizeTokens(usage.contextNow)}${windowPart}`));
  }
  if (usage.sessionElapsedMs > 0) {
    parts.push(humanizeDuration(usage.sessionElapsedMs));
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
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
      const desc =
        formatToolDescriptor(
          snap.activeTool.name || snap.activeTool.tag,
          snap.activeTool.preview,
          MAX_SNIPPET_CHARS,
        ) ?? clipSingleLine(snap.activeTool.tag, MAX_SNIPPET_CHARS);
      return tc.runningTool(desc);
    }
    if (child) {
      for (let i = child.entries.length - 1; i >= 0; i -= 1) {
        const entry = child.entries[i]!;
        if (entry.kind === "compaction" && entry.running) return tc.compactingAction;
        if (entry.kind === "mcp_connect" && entry.running) {
          return tc.mcpConnectingAction(clipSingleLine(entry.servers.join(", "), 48));
        }
        if (entry.kind === "reconnect" && entry.retrying) {
          return tc.reconnectingAction(entry.attempt);
        }
        if (entry.kind === "thinking" && entry.streaming) return tc.thinkingAction;
        if (entry.kind === "assistant_text" && entry.streaming) return tc.respondingAction;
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
      if (entry.kind === "tool_call") {
        const outcomeTag = describeToolOutcomeTag(entry, tc);
        const desc =
          formatToolDescriptor(entry.name || entry.tag, entry.preview, MAX_SNIPPET_CHARS) ??
          clipSingleLine(entry.tag, MAX_SNIPPET_CHARS);
        const base = tc.lastTool(desc);
        return outcomeTag ? `${base} (${outcomeTag})` : base;
      }
      if (entry.kind === "assistant_text" && entry.displayText.trim().length > 0) {
        return clipSingleLine(entry.displayText, MAX_SNIPPET_CHARS);
      }
    }
  }

  return taskPrompt;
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
): SubagentTaskInfo[] {
  const tc = getTasksCopy(locale);
  const snapshots = collectSubagentSnapshots(transcript);

  const indexed = snapshots.map((snap, order) => {
    const child = snap.transcript;
    const taskPrompt =
      snap.firstUserText !== undefined ? clipSingleLine(snap.firstUserText, 100) : undefined;
    const action = summarizeAction(snap, taskPrompt, tc);
    const usageSummary = formatChildUsage(child?.usage, tc);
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
      ...(action !== undefined ? { action } : {}),
      ...(usageSummary !== undefined ? { usageSummary } : {}),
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

/** Builds the localized read-only `/tasks` list overlay. */
export function buildTasksPickerOptions(
  tasks: readonly SubagentTaskInfo[],
  locale: ScreenLocale,
  initialSelectedId?: string,
): PickerOptions<SubagentTaskInfo> {
  const tc = getTasksCopy(locale);
  const shortCounts = buildShortIdCounts(tasks);
  const activeCount = tasks.filter((task) => task.status !== "idle").length;

  const items: PickerItem<SubagentTaskInfo>[] = tasks.map((task) => {
    const short = childDisplayId(task.sessionId);
    const disambiguate = (shortCounts.get(short) ?? 0) > 1;
    const label = formatTaskLabel(task, disambiguate, tc);
    const badge = statusLabel(task.status, tc);
    const descParts = [task.action, task.usageSummary].filter(
      (part): part is string => part !== undefined && part.length > 0,
    );
    const detailParts = [task.sessionId, task.modelLabel, task.action, task.usageSummary].filter(
      (part): part is string => part !== undefined && part.length > 0,
    );

    return {
      id: task.sessionId,
      label,
      badge,
      ...(descParts.length > 0 ? { description: descParts.join("  ") } : {}),
      detail: detailParts.join("  |  "),
      value: task,
      keywords: [
        task.sessionId,
        short,
        task.subagentId ?? "",
        badge,
        task.status,
        task.action ?? "",
        task.taskPrompt ?? "",
      ],
    };
  });

  return {
    title: tc.title,
    subtitle: tasks.length > 0 ? tc.subtitle(activeCount, tasks.length) : tc.emptySubtitle,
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
): PickerItem<"back" | "info">[] {
  const pendingToolIds =
    task.waitingApprovals.length > 0
      ? new Set(task.waitingApprovals.map((a) => a.toolCallId))
      : undefined;
  const taskRunning = task.status !== "idle";
  const relevant: PickerItem<"back" | "info">[] = [];
  for (let i = entries.length - 1; i >= 0 && relevant.length < MAX_RECENT_ENTRIES; i -= 1) {
    const entry = entries[i]!;
    if (entry.kind === "tool_call") {
      const name = sanitizeSingleLine(entry.name || entry.tag) || entry.tag;
      const summary = formatToolSummary(entry.name || entry.tag, entry.preview);
      const outcomeTag = pendingToolIds?.has(entry.toolCallId)
        ? tc.statusWaiting
        : taskRunning && isToolInFlight(entry)
          ? tc.statusRunning
          : describeToolOutcomeTag(entry, tc);
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentToolLabel(name),
        ...(outcomeTag ? { badge: outcomeTag } : {}),
        ...(summary
          ? { description: clipSingleLine(summary, 56), detail: clipSingleLine(summary, 180) }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "llm_error") {
      const detail = entry.errorMessage || entry.errorCode;
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentErrorLabel,
        ...(detail
          ? { description: clipSingleLine(detail, 56), detail: clipSingleLine(detail, 180) }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "abort") {
      const detail = entry.reason || entry.errorMessage || entry.errorCode;
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentAbortLabel,
        ...(detail
          ? { description: clipSingleLine(detail, 56), detail: clipSingleLine(detail, 180) }
          : {}),
        value: "info",
      });
    } else if (entry.kind === "assistant_text" && entry.displayText.trim().length > 0) {
      relevant.push({
        id: `entry-${entry.id}`,
        label: tc.detailRecentReplyLabel,
        description: clipSingleLine(entry.displayText, 56),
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
): PickerOptions<"back" | "info"> {
  const tc = getTasksCopy(locale);
  const status = statusLabel(task.status, tc);
  const title = formatTaskLabel(task, false, tc);
  const items: PickerItem<"back" | "info">[] = [
    {
      id: "session-id",
      label: tc.detailSessionLabel,
      description: task.sessionId,
      detail: task.sessionId,
      value: "info",
    },
  ];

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

  items.push({
    id: "status",
    label: tc.detailStatusLabel,
    description: status,
    ...(task.status === "idle" ? { detail: tc.detailIdleNote } : {}),
    value: "info",
  });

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
      description: clipSingleLine(task.taskPrompt, 56),
      detail: task.taskPrompt,
      value: "info",
    });
  }

  for (const approval of task.waitingApprovals) {
    const descriptor = formatApprovalDescriptor(approval);
    const cleanRule = approval.reason?.rule ? sanitizeSingleLine(approval.reason.rule) : "";
    const reasonSuffix = cleanRule ? ` (${cleanRule})` : "";
    items.push({
      id: `approval-${approval.key}`,
      label: tc.detailWaitingLabel,
      description: `${descriptor}${reasonSuffix}`,
      detail: `${descriptor}${reasonSuffix}`,
      value: "info",
    });
  }

  if (task.action && task.action !== task.taskPrompt) {
    items.push({
      id: "action",
      label: tc.detailActionLabel,
      description: clipSingleLine(task.action, 56),
      detail: task.action,
      value: "info",
    });
  }

  if (task.usageSummary) {
    items.push({
      id: "usage",
      label: tc.detailUsageLabel,
      description: task.usageSummary,
      value: "info",
    });
  }

  if (task.transcript && task.transcript.entries.length > 0) {
    items.push(...buildRecentActivityItems(task.transcript.entries, task, tc));
  }

  items.push({
    id: "__back__",
    label: tc.backLabel,
    detail: tc.backDetail,
    value: "back",
  });

  return {
    title,
    subtitle: `${status}  |  ${task.sessionId}  (${tc.readOnlyTag})`,
    items,
    initialSelectedId: initialSelectedId ?? items[0]!.id,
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
}

/**
 * Opens the read-only `/tasks` subagent inspector overlay.
 * Intentionally accessible while a run is busy; respects active approval and generation guards.
 */
export async function openTasksView(deps: TasksViewDeps): Promise<void> {
  const screen = deps.getScreen();
  if (!screen || !deps.guardOverlayAllowed()) return;

  const gen = deps.getGeneration();
  const token = deps.nextOverlayToken();
  let focusedTaskId: string | undefined;

  while (deps.isOverlayCurrent(gen, token)) {
    const tasks = collectSubagentTasks(deps.getTranscript(), deps.locale);
    const picked = await screen.openPicker(
      buildTasksPickerOptions(tasks, deps.locale, focusedTaskId),
    );
    if (!picked || !deps.isOverlayCurrent(gen, token)) return;

    const targetId = picked.value.sessionId;
    focusedTaskId = targetId;
    let focusedDetailId: string | undefined;

    while (deps.isOverlayCurrent(gen, token)) {
      const latestTasks = collectSubagentTasks(deps.getTranscript(), deps.locale);
      const latest = latestTasks.find((t) => t.sessionId === targetId) ?? picked.value;
      const detailPicked = await screen.openPicker(
        buildTaskDetailPickerOptions(latest, deps.locale, focusedDetailId),
      );
      if (!detailPicked || !deps.isOverlayCurrent(gen, token)) return;
      if (detailPicked.value === "back") break;
      focusedDetailId = detailPicked.id;
    }
  }
}
