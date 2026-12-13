/**
 * Bilingual (`en` / `zh`) copy for the TUI integration layer (slash command hints, pickers,
 * queue recall, agent/session switching, external editor, and error/busy notices).
 *
 * Existing shared interactive strings stay on `Messages` (`t`); this table holds only strings
 * specific to the full-screen TUI flow.
 */
import type { ScreenLocale } from "./screen/types.js";

export interface TuiCopy {
  readonly locale: ScreenLocale;
  readonly commands: {
    readonly modelDesc: string;
    readonly switchModelDesc: string;
    readonly thinkingDesc: string;
    readonly agentDesc: string;
    readonly resumeDesc: string;
    readonly compactDesc: string;
    readonly clearDesc: string;
    readonly verboseDesc: string;
    readonly goalDesc: string;
    readonly helpDesc: string;
    readonly exitDesc: string;
    readonly pluginModeDesc: string;
  };
  readonly pickers: {
    readonly agentTitle: string;
    readonly agentSubtitle: string;
    readonly agentEmpty: string;
    readonly resumeTitle: string;
    readonly resumeSubtitle: (agentId: string) => string;
    readonly resumeEmpty: string;
    readonly thinkingTitle: string;
    readonly thinkingSubtitle: string;
    readonly modelNoConfigured: string;
    readonly sessionRunningBadge: string;
    readonly sessionCompactingBadge: string;
    readonly sessionArchivedBadge: string;
    readonly sessionUntitled: string;
    readonly modelUnavailableNoKey: string;
  };
  readonly notices: {
    readonly busyCannotRun: (command: string) => string;
    readonly approvalInProgress: string;
    readonly agentSwitched: (agentId: string) => string;
    readonly agentAlreadyCurrent: (agentId: string) => string;
    readonly agentNotFound: (agentId: string) => string;
    readonly sessionSwitched: (sessionId: string, count: number) => string;
    readonly sessionAlreadyCurrent: (sessionId: string) => string;
    readonly modelAlreadyCurrent: (label: string) => string;
    readonly queueRecalled: string;
    readonly queueRecallAlreadyStarted: string;
    readonly queueRecallFailed: (detail: string) => string;
    readonly externalEditorMissing: string;
    readonly externalEditorFailed: (detail: string) => string;
    readonly connectingSession: string;
    readonly switchingModel: string;
    readonly loadingList: string;
    readonly composerModesActive: (modes: readonly string[]) => string;
    readonly messageKeptInDraft: string;
    readonly messageKeptPreservedDraft: string;
    readonly goalActivityDetail: (round: number, used?: string, budget?: string) => string;
  };
  readonly placeholders: {
    readonly idle: string;
    readonly busy: string;
  };
  readonly subagentLabel: (shortId: string) => string;
  readonly imagePlaceholder: string;
}

const EN_TUI_COPY: TuiCopy = {
  locale: "en",
  commands: {
    modelDesc: "Pick or switch the model",
    switchModelDesc: "Switch model (<provider> <model_id>, compacts first)",
    thinkingDesc: "Show or set the thinking level",
    agentDesc: "Switch to another Agent",
    resumeDesc: "Resume another Session",
    compactDesc: "Compact the current context",
    clearDesc: "Start a fresh conversation",
    verboseDesc: "Toggle expanded tool output",
    goalDesc: "Run an objective to completion",
    helpDesc: "Show keyboard shortcuts",
    exitDesc: "Leave TUI (running tasks keep running)",
    pluginModeDesc: "Toggle plugin composer mode",
  },
  pickers: {
    agentTitle: "Switch Agent",
    agentSubtitle: "Starts a fresh conversation on the selected Agent",
    agentEmpty: "No Agents found in this Project.",
    resumeTitle: "Resume Session",
    resumeSubtitle: (agentId) => `Recent Sessions for ${agentId}`,
    resumeEmpty: "No Sessions found for this Agent.",
    thinkingTitle: "Thinking level",
    thinkingSubtitle: "Applied from the next LLM request for this Session",
    modelNoConfigured: "No models are configured for this Project.",
    sessionRunningBadge: "running",
    sessionCompactingBadge: "compacting",
    sessionArchivedBadge: "archived",
    sessionUntitled: "Untitled session",
    modelUnavailableNoKey: "No API key configured",
  },
  notices: {
    busyCannotRun: (command) =>
      `${command} is unavailable while a run is in progress. Wait for it to finish or press Esc to interrupt.`,
    approvalInProgress: "Answer the pending tool approval first.",
    agentSwitched: (agentId) =>
      `Switched to Agent ${agentId}. Your next message starts a new Session.`,
    agentAlreadyCurrent: (agentId) => `Already on Agent ${agentId}.`,
    agentNotFound: (agentId) => `Agent "${agentId}" was not found in this Project.`,
    sessionSwitched: (sessionId, count) =>
      `Resumed ${sessionId} (${count} ${count === 1 ? "message" : "messages"}).`,
    sessionAlreadyCurrent: (sessionId) => `Already viewing Session ${sessionId}.`,
    modelAlreadyCurrent: (label) => `Already using ${label}.`,
    queueRecalled: "Recalled queued message into the draft.",
    queueRecallAlreadyStarted: "The queued message has already started and could not be recalled.",
    queueRecallFailed: (detail) => `Could not recall queued message: ${detail}`,
    externalEditorMissing: "Set $VISUAL or $EDITOR to edit drafts in an external editor.",
    externalEditorFailed: (detail) => `External editor failed: ${detail}`,
    connectingSession: "Connecting to Session...",
    switchingModel: "Switching model...",
    loadingList: "Loading...",
    composerModesActive: (modes) => modes.map((m) => `/${m}`).join(" "),
    messageKeptInDraft: "Your message was not sent and has been restored to the input.",
    messageKeptPreservedDraft:
      "Your previous message was not sent; kept your current draft intact.",
    goalActivityDetail: (round, used, budget) => {
      const parts = [`goal round ${round}`];
      if (used && budget) parts.push(`${used}/${budget}`);
      else if (used) parts.push(used);
      return parts.join(" ");
    },
  },
  placeholders: {
    idle: "Type a message, / for commands, @ for files",
    busy: "Type to steer (Enter) or queue follow-up (Alt+Enter)",
  },
  subagentLabel: (id) => `Subagent ${id}`,
  imagePlaceholder: "[image]",
};

const ZH_TUI_COPY: TuiCopy = {
  locale: "zh",
  commands: {
    modelDesc: "选择或切换模型",
    switchModelDesc: "切换模型（<provider> <model_id>，先压缩上下文）",
    thinkingDesc: "查看或设置思考等级",
    agentDesc: "切换到其他 Agent",
    resumeDesc: "恢复其他 Session",
    compactDesc: "压缩当前上下文",
    clearDesc: "开启新对话",
    verboseDesc: "切换展开或折叠工具输出",
    goalDesc: "以目标模式运行至完成",
    helpDesc: "查看快捷键说明",
    exitDesc: "离开 TUI（运行中的任务会在服务端继续）",
    pluginModeDesc: "切换插件输入模式",
  },
  pickers: {
    agentTitle: "切换 Agent",
    agentSubtitle: "在所选 Agent 下开启新对话",
    agentEmpty: "当前 Project 下没有 Agent。",
    resumeTitle: "恢复 Session",
    resumeSubtitle: (agentId) => `${agentId} 最近的 Session`,
    resumeEmpty: "当前 Agent 还没有 Session。",
    thinkingTitle: "思考等级",
    thinkingSubtitle: "自下一轮模型请求起对本 Session 生效",
    modelNoConfigured: "当前 Project 尚未配置任何模型。",
    sessionRunningBadge: "运行中",
    sessionCompactingBadge: "压缩中",
    sessionArchivedBadge: "已归档",
    sessionUntitled: "未命名会话",
    modelUnavailableNoKey: "尚未配置 API Key",
  },
  notices: {
    busyCannotRun: (command) => `当前任务运行中，无法执行 ${command}。请等任务结束或按 Esc 中断。`,
    approvalInProgress: "请先处理当前待确认的工具调用。",
    agentSwitched: (agentId) => `已切换到 Agent ${agentId}，发出下一条消息时将创建新 Session。`,
    agentAlreadyCurrent: (agentId) => `当前已在使用 Agent ${agentId}。`,
    agentNotFound: (agentId) => `当前 Project 中未找到 Agent「${agentId}」。`,
    sessionSwitched: (sessionId, count) => `已恢复 ${sessionId}（共 ${count} 条消息）。`,
    sessionAlreadyCurrent: (sessionId) => `当前已在查看 Session ${sessionId}。`,
    modelAlreadyCurrent: (label) => `当前已在使用 ${label}。`,
    queueRecalled: "已将排队消息撤回至草稿。",
    queueRecallAlreadyStarted: "排队消息已开始执行，无法撤回。",
    queueRecallFailed: (detail) => `撤回排队消息失败：${detail}`,
    externalEditorMissing: "请先设置 $VISUAL 或 $EDITOR 环境变量，再使用外部编辑器。",
    externalEditorFailed: (detail) => `外部编辑器启动失败：${detail}`,
    connectingSession: "正在连接 Session……",
    switchingModel: "正在切换模型……",
    loadingList: "正在加载……",
    composerModesActive: (modes) => modes.map((m) => `/${m}`).join(" "),
    messageKeptInDraft: "消息未发送，已还原到输入框。",
    messageKeptPreservedDraft: "上一条消息未发送，已保留当前输入框内容。",
    goalActivityDetail: (round, used, budget) => {
      const parts = [`目标第 ${round} 轮`];
      if (used && budget) parts.push(`${used}/${budget}`);
      else if (used) parts.push(used);
      return parts.join(" ");
    },
  },
  placeholders: {
    idle: "输入消息，/ 查看命令，@ 引用文件",
    busy: "输入内容：Enter 插话，Alt+Enter 排队续发",
  },
  subagentLabel: (id) => `子 Agent ${id}`,
  imagePlaceholder: "[图片]",
};

/** Resolve TUI integration copy for a display locale. */
export function getTuiCopy(locale: ScreenLocale): TuiCopy {
  return locale === "zh" ? ZH_TUI_COPY : EN_TUI_COPY;
}
