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
    readonly scopedModelsDesc: string;
    readonly loginDesc: string;
    readonly logoutDesc: string;
    readonly defaultDesc: string;
    readonly settingsDesc: string;
    readonly permissionsDesc: string;
    readonly tasksDesc: string;
    readonly sessionDesc: string;
    readonly switchModelDesc: string;
    readonly thinkingDesc: string;
    readonly agentDesc: string;
    readonly resumeDesc: string;
    readonly forkDesc: string;
    readonly cloneDesc: string;
    readonly treeDesc: string;
    readonly copyDesc: string;
    readonly nameDesc: string;
    readonly exportDesc: string;
    readonly reloadDesc: string;
    readonly compactDesc: string;
    readonly newDesc: string;
    readonly clearDesc: string;
    readonly verboseDesc: string;
    readonly goalDesc: string;
    readonly helpDesc: string;
    readonly hotkeysDesc: string;
    readonly exitDesc: string;
    readonly pluginModeDesc: string;
  };
  readonly pickers: {
    readonly modelTitle: string;
    readonly modelSubtitle: string;
    readonly modelEmptySubtitle: string;
    readonly modelDefaultBadge: string;
    readonly modelSaveDefaultHint: string;
    readonly modelUnavailableBadge: string;
    readonly modelAddLabel: string;
    readonly modelAddDescription: string;
    readonly modelAddDetail: string;
    readonly modelConfigureDetail: (envKey?: string) => string;
    readonly scopedTitle: string;
    readonly scopedSubtitle: (selected: number, total: number, isCustomScoped: boolean) => string;
    readonly scopedToggleOffDetail: string;
    readonly scopedToggleOnDetail: string;
    readonly scopedResetLabel: string;
    readonly scopedResetActiveDesc: string;
    readonly scopedResetAllDesc: string;
    readonly scopedResetDetail: string;
    readonly scopedDoneLabel: string;
    readonly scopedDoneDetail: string;
    readonly scopedKeepOneHint: string;
    readonly settingsTitle: string;
    readonly settingsSubtitle: string;
    readonly settingsModelLabel: string;
    readonly settingsModelDetail: string;
    readonly settingsSetupLabel: string;
    readonly settingsSetupDetail: string;
    readonly settingsSetupReady: string;
    readonly settingsSetupUnavailable: string;
    readonly settingsSetupMissing: string;
    readonly settingsDefaultLabel: string;
    readonly settingsDefaultDetail: string;
    readonly settingsDefaultNone: string;
    readonly settingsLogoutLabel: string;
    readonly settingsLogoutDetail: string;
    readonly settingsThinkingLabel: string;
    readonly settingsThinkingDetail: string;
    readonly settingsToolsLabel: string;
    readonly settingsToolsDetail: string;
    readonly settingsToolsExpanded: string;
    readonly settingsToolsCollapsed: string;
    readonly settingsReasoningLabel: string;
    readonly settingsReasoningDetail: string;
    readonly settingsReasoningShown: string;
    readonly settingsReasoningHidden: string;
    readonly settingsSessionsLabel: string;
    readonly settingsSessionsDetail: string;
    readonly settingsSessionLazy: string;
    readonly settingsPermissionsLabel: string;
    readonly settingsPermissionsDetail: string;
    readonly settingsPermissionsDefault: string;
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
    readonly modelReady: (label: string) => string;
    readonly modelNotChatEligible: (label: string) => string;
    readonly loginUsage: string;
    readonly loginSecretRejected: string;
    readonly defaultUsage: string;
    readonly reloadDone: (models: number, pluginCommands: number) => string;
    readonly reloadModelsOnly: (models: number) => string;
    readonly scopedModelsUsage: string;
    readonly scopedModelsUpdated: (selected: number, total: number) => string;
    readonly scopedModelsReset: string;
    readonly scopedModelsAlreadyAll: string;
    readonly scopedModelsNoneReady: string;
    readonly noReadyModels: string;
    readonly onlyOneReadyModel: (label: string) => string;
    readonly onlyOneScopedModel: (label: string) => string;
    readonly reasoningShown: string;
    readonly reasoningHidden: string;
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
  readonly sessionInfo: {
    readonly title: string;
    readonly sessionLabel: string;
    readonly notStarted: string;
    readonly titleLabel: string;
    readonly statusLabel: string;
    readonly statusIdle: string;
    readonly statusRunning: string;
    readonly statusCompacting: string;
    readonly projectLabel: string;
    readonly agentLabel: string;
    readonly modelLabel: string;
    readonly thinkingLabel: string;
    readonly approvalLabel: string;
    readonly workspaceLabel: string;
    readonly connectionLabel: string;
    readonly connectionRemoteTag: string;
    readonly modesLabel: string;
    readonly usageLabel: string;
    readonly usageNone: string;
    readonly usageContext: (value: string) => string;
    readonly usageTokens: (value: string) => string;
    readonly usageElapsed: (value: string) => string;
    readonly resumeLabel: string;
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
    scopedModelsDesc: "Choose ready models for Ctrl+P cycling (this session)",
    loginDesc: "Connect a provider, model, or API key",
    logoutDesc: "Remove a stored API key or model",
    defaultDesc: "Set the Project default model",
    settingsDesc: "Open quick settings menu",
    permissionsDesc: "View or change tool approval mode",
    tasksDesc: "Inspect subagent tasks (read-only)",
    sessionDesc: "Show current Session, Workspace, and usage details",
    switchModelDesc: "Switch model (<provider> <model_id>, compacts first)",
    thinkingDesc: "Show or set the thinking level",
    agentDesc: "Switch to another Agent",
    resumeDesc: "Resume another Session",
    forkDesc: "Fork the Session from an earlier reply",
    cloneDesc: "Clone the Session from the latest reply",
    treeDesc: "Browse and switch Session branches",
    copyDesc: "Copy the latest assistant reply",
    nameDesc: "Rename the current Session",
    exportDesc: "Export transcript to Markdown or HTML",
    reloadDesc: "Reload models and plugin commands",
    compactDesc: "Compact the current context",
    newDesc: "Start a fresh conversation (alias for /clear)",
    clearDesc: "Start a fresh conversation",
    verboseDesc: "Toggle expanded tool output",
    goalDesc: "Run an objective to completion",
    helpDesc: "Show keyboard shortcuts",
    hotkeysDesc: "Show keyboard shortcuts (alias for /help)",
    exitDesc: "Leave TUI (running tasks keep running)",
    pluginModeDesc: "Toggle plugin composer mode",
  },
  pickers: {
    modelTitle: "Switch model",
    modelSubtitle: "Select a ready model to switch, or press Ctrl+S to save Project default",
    modelEmptySubtitle:
      "No ready models yet. Press Enter below or run /login to connect a provider or API key.",
    modelDefaultBadge: "project default",
    modelSaveDefaultHint: "Ctrl+S save project default",
    modelUnavailableBadge: "unavailable",
    modelAddLabel: "Add or connect model",
    modelAddDescription: "Set up a provider or API key (/login)",
    modelAddDetail: "Opens /login to connect a provider account, API key, or local endpoint.",
    modelConfigureDetail: (envKey) =>
      envKey
        ? `No API key (${envKey}). Press Enter to configure.`
        : "No API key configured. Press Enter to configure.",
    scopedTitle: "Scoped models (Ctrl+P cycle)",
    scopedSubtitle: (selected, total, isCustomScoped) =>
      isCustomScoped
        ? `${selected} of ${total} ready models in cycle (this TUI session only)`
        : `All ${total} ready models in cycle (this TUI session only)`,
    scopedToggleOffDetail: "Press Enter to remove from Ctrl+P cycling for this session.",
    scopedToggleOnDetail: "Press Enter to include in Ctrl+P cycling for this session.",
    scopedResetLabel: "Reset to all ready models",
    scopedResetActiveDesc: "clear session scope",
    scopedResetAllDesc: "already using all",
    scopedResetDetail: "Include every ready chat model in Ctrl+P cycling for this TUI session.",
    scopedDoneLabel: "Done",
    scopedDoneDetail: "Close and keep this session's cycle scope (same as Esc).",
    scopedKeepOneHint: "Keep at least one model in scope, or select Reset for all ready models.",
    settingsTitle: "Settings",
    settingsSubtitle: "Model, credentials, thinking, display, and Sessions",
    settingsModelLabel: "Model",
    settingsModelDetail: "Switch active model or connect a provider (/model)",
    settingsSetupLabel: "Model setup",
    settingsSetupDetail: "Add a provider, model, or API key (/login)",
    settingsSetupReady: "ready",
    settingsSetupUnavailable: "needs API key",
    settingsSetupMissing: "not configured",
    settingsDefaultLabel: "Default model",
    settingsDefaultDetail: "Set the default model for this Project (/default)",
    settingsDefaultNone: "not set",
    settingsLogoutLabel: "Remove API key",
    settingsLogoutDetail: "Clear stored provider credentials or remove a model (/logout)",
    settingsThinkingLabel: "Thinking level",
    settingsThinkingDetail: "Set reasoning level from the next request (/thinking)",
    settingsToolsLabel: "Tool output",
    settingsToolsDetail: "Toggle expanded or collapsed tool output (Ctrl+O / /verbose)",
    settingsToolsExpanded: "expanded",
    settingsToolsCollapsed: "collapsed",
    settingsReasoningLabel: "Reasoning visibility",
    settingsReasoningDetail: "Show or hide assistant reasoning blocks (Ctrl+T)",
    settingsReasoningShown: "shown",
    settingsReasoningHidden: "hidden",
    settingsSessionsLabel: "Sessions",
    settingsSessionsDetail: "Resume another Session for this Agent (/resume)",
    settingsSessionLazy: "new conversation",
    settingsPermissionsLabel: "Permissions",
    settingsPermissionsDetail: "Change tool approval mode (/permissions)",
    settingsPermissionsDefault: "server default",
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
    modelReady: (label) => `Model ${label} is ready.`,
    modelNotChatEligible: (label) => `${label} is a tool-only model and cannot be used for chat.`,
    loginUsage: "Usage: /login [provider/model_id]",
    loginSecretRejected:
      "Do not enter API keys on the command line. Run /login and enter your key in the masked prompt.",
    defaultUsage: "Usage: /default [provider/model_id]",
    reloadDone: (models, pluginCommands) =>
      `Reloaded ${models} ${models === 1 ? "model" : "models"} and ${pluginCommands} plugin ${pluginCommands === 1 ? "command" : "commands"}.`,
    reloadModelsOnly: (models) => `Reloaded ${models} ${models === 1 ? "model" : "models"}.`,
    scopedModelsUsage: "Usage: /scoped-models [reset]",
    scopedModelsUpdated: (selected, total) =>
      `Ctrl+P cycle scope updated for this session: ${selected} of ${total} ready models.`,
    scopedModelsReset: "Ctrl+P cycle scope reset to all ready models for this session.",
    scopedModelsAlreadyAll: "Ctrl+P cycling already includes all ready models for this session.",
    scopedModelsNoneReady:
      "No models in this session's cycle scope are ready. Run /scoped-models reset to use all ready models.",
    noReadyModels: "No ready models are configured. Run /login or /model to connect one.",
    onlyOneReadyModel: (label) => `Only one ready model is configured: ${label}.`,
    onlyOneScopedModel: (label) =>
      `Only one model is in this session's cycle scope: ${label}. Run /scoped-models to adjust or reset.`,
    reasoningShown: "Reasoning blocks are now shown (Ctrl+T to hide).",
    reasoningHidden: "Reasoning blocks are now hidden (Ctrl+T to show).",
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
  sessionInfo: {
    title: "Session details",
    sessionLabel: "Session",
    notStarted: "Not started yet (created on first message)",
    titleLabel: "Title",
    statusLabel: "Status",
    statusIdle: "idle",
    statusRunning: "running",
    statusCompacting: "compacting",
    projectLabel: "Project",
    agentLabel: "Agent",
    modelLabel: "Model",
    thinkingLabel: "Thinking",
    approvalLabel: "Approval",
    workspaceLabel: "Workspace",
    connectionLabel: "Server",
    connectionRemoteTag: "remote",
    modesLabel: "Modes",
    usageLabel: "Usage",
    usageNone: "No token usage yet",
    usageContext: (value) => `context ${value}`,
    usageTokens: (value) => `${value} total tokens`,
    usageElapsed: (value) => `elapsed ${value}`,
    resumeLabel: "Resume",
  },
  placeholders: {
    idle: "/ for commands",
    busy: "Enter to steer, Alt+Enter to queue",
  },
  subagentLabel: (id) => `Subagent ${id}`,
  imagePlaceholder: "[image]",
};

const ZH_TUI_COPY: TuiCopy = {
  locale: "zh",
  commands: {
    modelDesc: "选择或切换模型",
    scopedModelsDesc: "选择 Ctrl+P 轮换模型范围（仅本次会话）",
    loginDesc: "连接供应商、模型或配置 API Key",
    logoutDesc: "移除已保存的 API Key 或模型",
    defaultDesc: "设置当前 Project 的默认模型",
    settingsDesc: "打开快捷设置菜单",
    permissionsDesc: "查看或切换工具审批模式",
    tasksDesc: "查看子 Agent 任务状态（只读）",
    sessionDesc: "查看当前 Session、Workspace 与用量详情",
    switchModelDesc: "切换模型（<provider> <model_id>，先压缩上下文）",
    thinkingDesc: "查看或设置思考等级",
    agentDesc: "切换到其他 Agent",
    resumeDesc: "恢复其他 Session",
    forkDesc: "从历史回复分叉出新 Session",
    cloneDesc: "从最新回复克隆出新 Session",
    treeDesc: "浏览并切换 Session 分支",
    copyDesc: "复制最新助手回复",
    nameDesc: "重命名当前 Session",
    exportDesc: "导出对话记录为 Markdown 或 HTML",
    reloadDesc: "重新加载模型与插件命令",
    compactDesc: "压缩当前上下文",
    newDesc: "开启新对话（同 /clear）",
    clearDesc: "开启新对话",
    verboseDesc: "切换展开或折叠工具输出",
    goalDesc: "以目标模式运行至完成",
    helpDesc: "查看快捷键说明",
    hotkeysDesc: "查看快捷键说明（同 /help）",
    exitDesc: "离开 TUI（运行中的任务会在服务端继续）",
    pluginModeDesc: "切换插件输入模式",
  },
  pickers: {
    modelTitle: "切换模型",
    modelSubtitle: "选择可用模型切换，或按 Ctrl+S 保存为 Project 默认模型",
    modelEmptySubtitle: "尚无可用模型。按 Enter 选择下方入口，或运行 /login 连接供应商与 API Key。",
    modelDefaultBadge: "项目默认",
    modelSaveDefaultHint: "Ctrl+S 设为项目默认",
    modelUnavailableBadge: "不可用",
    modelAddLabel: "添加或连接模型",
    modelAddDescription: "配置供应商或 API Key（/login）",
    modelAddDetail: "打开 /login 连接供应商账号、API Key 或本地端点。",
    modelConfigureDetail: (envKey) =>
      envKey ? `未配置 API Key（${envKey}），按 Enter 配置。` : "未配置 API Key，按 Enter 配置。",
    scopedTitle: "模型轮换范围（Ctrl+P）",
    scopedSubtitle: (selected, total, isCustomScoped) =>
      isCustomScoped
        ? `已选 ${selected}/${total} 个可用模型参与轮换（仅限本次 TUI 会话）`
        : `全部 ${total} 个可用模型参与轮换（仅限本次 TUI 会话）`,
    scopedToggleOffDetail: "按 Enter 从本次会话的 Ctrl+P 轮换中移除。",
    scopedToggleOnDetail: "按 Enter 加入本次会话的 Ctrl+P 轮换。",
    scopedResetLabel: "重置为全部可用模型",
    scopedResetActiveDesc: "清除本次会话范围",
    scopedResetAllDesc: "当前已包含全部",
    scopedResetDetail: "让本次 TUI 会话的 Ctrl+P 轮换恢复包含全部可用对话模型。",
    scopedDoneLabel: "完成",
    scopedDoneDetail: "关闭并保留本次会话的轮换范围（同 Esc）。",
    scopedKeepOneHint: "轮换范围至少保留一个模型；如需恢复全部，请选择重置。",
    settingsTitle: "设置",
    settingsSubtitle: "模型、凭证、思考等级、显示选项与会话",
    settingsModelLabel: "模型",
    settingsModelDetail: "切换当前模型或连接供应商（/model）",
    settingsSetupLabel: "模型配置",
    settingsSetupDetail: "添加供应商、模型或 API Key（/login）",
    settingsSetupReady: "已就绪",
    settingsSetupUnavailable: "缺少 API Key",
    settingsSetupMissing: "未配置",
    settingsDefaultLabel: "默认模型",
    settingsDefaultDetail: "设置当前 Project 的默认模型（/default）",
    settingsDefaultNone: "未设置",
    settingsLogoutLabel: "移除 API Key",
    settingsLogoutDetail: "清除已保存的供应商密钥或移除模型（/logout）",
    settingsThinkingLabel: "思考等级",
    settingsThinkingDetail: "设置自下一轮请求起生效的思考等级（/thinking）",
    settingsToolsLabel: "工具输出",
    settingsToolsDetail: "切换展开或折叠工具输出（Ctrl+O / /verbose）",
    settingsToolsExpanded: "已展开",
    settingsToolsCollapsed: "已折叠",
    settingsReasoningLabel: "思考过程显示",
    settingsReasoningDetail: "显示或隐藏助手的思考过程（Ctrl+T）",
    settingsReasoningShown: "显示",
    settingsReasoningHidden: "隐藏",
    settingsSessionsLabel: "会话",
    settingsSessionsDetail: "恢复当前 Agent 的其他 Session（/resume）",
    settingsSessionLazy: "新对话",
    settingsPermissionsLabel: "权限与审批",
    settingsPermissionsDetail: "切换工具审批模式（/permissions）",
    settingsPermissionsDefault: "服务端默认",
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
    modelReady: (label) => `模型 ${label} 已就绪。`,
    modelNotChatEligible: (label) => `${label} 为工具专用模型，无法用于对话。`,
    loginUsage: "用法：/login [provider/model_id]",
    loginSecretRejected: "请勿在命令行直接输入 API Key，请运行 /login 并在隐藏输入框中填写。",
    defaultUsage: "用法：/default [provider/model_id]",
    reloadDone: (models, pluginCommands) =>
      `已刷新 ${models} 个模型和 ${pluginCommands} 个插件命令。`,
    reloadModelsOnly: (models) => `已刷新 ${models} 个模型。`,
    scopedModelsUsage: "用法：/scoped-models [reset]",
    scopedModelsUpdated: (selected, total) =>
      `本次会话的 Ctrl+P 轮换范围已更新：已选 ${selected}/${total} 个可用模型。`,
    scopedModelsReset: "本次会话的 Ctrl+P 轮换范围已重置为全部可用模型。",
    scopedModelsAlreadyAll: "本次会话的 Ctrl+P 轮换已包含全部可用模型。",
    scopedModelsNoneReady:
      "本次会话轮换范围内的模型当前均不可用。运行 /scoped-models reset 恢复全部可用模型。",
    noReadyModels: "当前没有可用模型。运行 /login 或 /model 进行配置。",
    onlyOneReadyModel: (label) => `当前仅配置了一个可用模型：${label}。`,
    onlyOneScopedModel: (label) =>
      `本次会话的轮换范围仅包含一个模型：${label}。运行 /scoped-models 调整或重置。`,
    reasoningShown: "已显示思考过程（按 Ctrl+T 收起）。",
    reasoningHidden: "已隐藏思考过程（按 Ctrl+T 显示）。",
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
  sessionInfo: {
    title: "当前会话详情",
    sessionLabel: "Session",
    notStarted: "尚未创建（发出第一条消息时创建）",
    titleLabel: "标题",
    statusLabel: "状态",
    statusIdle: "空闲",
    statusRunning: "运行中",
    statusCompacting: "压缩中",
    projectLabel: "Project",
    agentLabel: "Agent",
    modelLabel: "模型",
    thinkingLabel: "思考等级",
    approvalLabel: "审批模式",
    workspaceLabel: "Workspace",
    connectionLabel: "服务连接",
    connectionRemoteTag: "远程",
    modesLabel: "输入模式",
    usageLabel: "用量",
    usageNone: "暂无用量",
    usageContext: (value) => `上下文 ${value}`,
    usageTokens: (value) => `累计 ${value} tokens`,
    usageElapsed: (value) => `耗时 ${value}`,
    resumeLabel: "恢复命令",
  },
  placeholders: {
    idle: "/ 查看命令",
    busy: "Enter 插话，Alt+Enter 续发",
  },
  subagentLabel: (id) => `子 Agent ${id}`,
  imagePlaceholder: "[图片]",
};

/** Resolve TUI integration copy for a display locale. */
export function getTuiCopy(locale: ScreenLocale): TuiCopy {
  return locale === "zh" ? ZH_TUI_COPY : EN_TUI_COPY;
}
