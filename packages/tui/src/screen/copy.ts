import type { HelpShortcut, ScreenLocale, ToolRunStatus } from "./types.js";

/** Localized copy table for the TUI screen. */
export interface ScreenCopy {
  readonly locale: ScreenLocale;
  readonly bannerTitle: (version?: string) => string;
  readonly bannerAgent: string;
  readonly bannerRemoteTag: string;
  readonly bannerSetupTag: string;
  readonly welcomeModelUnset: string;
  readonly welcomeModelUnavailable: string;
  readonly welcomeReadyHint: string;
  readonly steerLabel: string;
  readonly assistantStreaming: string;
  readonly thinkingTitle: string;
  readonly thinkingHideHint: string;
  readonly toolStatus: (status: ToolRunStatus) => string;
  readonly toolOutputTruncated: (hidden: number) => string;
  readonly toolOutputCollapseHint: string;
  readonly queuedHeader: (count: number) => string;
  readonly queuedSteer: string;
  readonly queuedFollowup: string;
  readonly queuedRecallHint: string;
  readonly activityRunning: string;
  readonly activityCompacting: string;
  readonly activityConnecting: string;
  readonly activityInterruptHint: string;
  readonly footerContext: (value: string) => string;
  readonly footerTokens: (value: string) => string;
  readonly footerRemote: string;
  readonly footerExitConfirm: string;
  readonly footerHintsIdle: string;
  readonly footerHintsIdleWithModel: string;
  readonly footerHintsBusy: string;
  readonly pickerSearchPlaceholder: string;
  readonly pickerEmpty: string;
  readonly pickerNoMatch: string;
  readonly pickerCurrent: string;
  readonly pickerUnavailable: string;
  readonly pickerHints: string;
  readonly modelPickerTitle: string;
  readonly modelPickerSubtitle: string;
  readonly modelPickerEmpty: string;
  readonly helpTitle: string;
  readonly helpSubtitle: string;
  readonly helpCloseHint: string;
  readonly helpSections: readonly {
    readonly title: string;
    readonly items: readonly HelpShortcut[];
  }[];
  readonly helpExtraSection: string;
}

const EN_COPY: ScreenCopy = {
  locale: "en",
  bannerTitle: (version) => (version ? `Penguin ${version}` : "Penguin"),
  bannerAgent: "Agent",
  bannerRemoteTag: "remote",
  bannerSetupTag: "/login to connect model",
  welcomeModelUnset: "No model configured",
  welcomeModelUnavailable: "Model unavailable",
  welcomeReadyHint: "Type a prompt below, or / for commands",
  steerLabel: "Steer",
  assistantStreaming: "streaming",
  thinkingTitle: "Thinking",
  thinkingHideHint: "Ctrl+T to hide",
  toolStatus: (status) => {
    switch (status) {
      case "pending":
        return "pending";
      case "running":
        return "running";
      case "approved":
        return "approved";
      case "denied":
        return "denied";
      case "forbidden":
        return "forbidden";
      case "done":
        return "done";
      case "error":
        return "error";
    }
  },
  toolOutputTruncated: (hidden) =>
    `... (${hidden} more ${hidden === 1 ? "line" : "lines"} omitted)`,
  toolOutputCollapseHint: "Ctrl+O to collapse",
  queuedHeader: (count) => `Queued (${count})`,
  queuedSteer: "steer",
  queuedFollowup: "followup",
  queuedRecallHint: "Alt+Up to recall",
  activityRunning: "Running...",
  activityCompacting: "Compacting context...",
  activityConnecting: "Connecting...",
  activityInterruptHint: "Esc to interrupt",
  footerContext: (value) => `ctx ${value}`,
  footerTokens: (value) => `tokens ${value}`,
  footerRemote: "remote",
  footerExitConfirm: "Press Ctrl+C again to leave",
  footerHintsIdle: "F1 help",
  footerHintsIdleWithModel: "Ctrl+L model  F1 help",
  footerHintsBusy: "F1 help",
  pickerSearchPlaceholder: "Filter...",
  pickerEmpty: "No options available.",
  pickerNoMatch: "No matching items.",
  pickerCurrent: "current",
  pickerUnavailable: "unavailable",
  pickerHints: "Up/Down move   Enter select   Esc cancel",
  modelPickerTitle: "Switch model",
  modelPickerSubtitle: "Select a configured model for this Session",
  modelPickerEmpty: "No configured models. Run /login to connect a provider.",
  helpTitle: "Keyboard shortcuts",
  helpSubtitle: "Controls and metrics",
  helpCloseHint: "Esc or F1 to close",
  helpSections: [
    {
      title: "Compose and send",
      items: [
        { keys: "Enter", description: "Send message (or steer while running)" },
        { keys: "Alt+Enter", description: "Queue follow-up message for after the current run" },
        { keys: "Shift+Enter", description: "Insert newline (also Ctrl+J or trailing \\)" },
        {
          keys: "Alt+Up  Ctrl+R",
          description: "Recall queued or previous prompt; Ctrl+R search history",
        },
        {
          keys: "/  @  Ctrl+G",
          description: "Complete commands or Workspace paths; Ctrl+G editor",
        },
      ],
    },
    {
      title: "Models, commands, and view",
      items: [
        { keys: "Ctrl+L  /model", description: "Switch model (Ctrl+P / Shift+Ctrl+P to cycle)" },
        { keys: "Shift+Tab", description: "Cycle thinking level (or /thinking)" },
        {
          keys: "/login  /logout",
          description: "Connect provider & API key, or clear credentials",
        },
        { keys: "/settings", description: "Preferences (/default, /resume, /agent, /clear)" },
        {
          keys: "Ctrl+O  Ctrl+T",
          description: "Show/hide tool output (Ctrl+O) or thinking (Ctrl+T)",
        },
        { keys: "PgUp / PgDn", description: "Scroll transcript (or wheel; pages long approvals)" },
        {
          keys: "Ctrl+Home / End",
          description: "Jump transcript to top (Ctrl+Home) or latest (Ctrl+End)",
        },
      ],
    },
    {
      title: "Session control",
      items: [
        { keys: "Esc", description: "Interrupt running turn, close picker, or deny approval" },
        {
          keys: "Ctrl+C",
          description: "Clear draft, interrupt when busy, or press twice to leave",
        },
        { keys: "Ctrl+D  F1", description: "Leave session when input is empty; F1 toggles help" },
      ],
    },
    {
      title: "Metrics and units",
      items: [
        {
          keys: "↑ ↓ R W",
          description: "Main total: ↑ incl R read + W uncached, ↓ incl reasoning",
        },
        {
          keys: "last CH / CH",
          description: "Last main request R/(R+W) cache hit, not cumulative",
        },
        {
          keys: "tok/s μ p10 p95",
          description: "Last speed; μ mean, p10/p95 over 20 measured runs (n20)",
        },
        {
          keys: "TTFT",
          description: "Last time to first payload, incl reasoning or tool args",
        },
        {
          keys: "ctx",
          description: "Main context used, kept during subagents, — if unknown",
        },
        {
          keys: "ctx ~... tok",
          description: "Estimated tool output tokens, excluding images and args",
        },
        {
          keys: "$ +",
          description: "Server session price incl subagents (may lag); + partial",
        },
        {
          keys: "~ + — last",
          description: "~ estimate, + partial, — unknown (not 0), last = latest",
        },
        {
          keys: "KiB/s",
          description: "Tool UTF-8 output received in last 1s, not process speed",
        },
        {
          keys: "no output",
          description: "Never received output yet (vs 0 B/s paused or — unknown)",
        },
        {
          keys: "Ctrl+O",
          description: "Expand or collapse tool output and grouped call details",
        },
      ],
    },
  ],
  helpExtraSection: "Additional shortcuts",
};

const ZH_COPY: ScreenCopy = {
  locale: "zh",
  bannerTitle: (version) => (version ? `Penguin ${version}` : "Penguin"),
  bannerAgent: "Agent",
  bannerRemoteTag: "远程",
  bannerSetupTag: "/login 配置模型",
  welcomeModelUnset: "尚未配置模型",
  welcomeModelUnavailable: "当前模型不可用",
  welcomeReadyHint: "在下方输入消息，或输入 / 查看命令",
  steerLabel: "插话",
  assistantStreaming: "生成中",
  thinkingTitle: "思考过程",
  thinkingHideHint: "Ctrl+T 收起",
  toolStatus: (status) => {
    switch (status) {
      case "pending":
        return "等待中";
      case "running":
        return "运行中";
      case "approved":
        return "已批准";
      case "denied":
        return "已拒绝";
      case "forbidden":
        return "策略禁止";
      case "done":
        return "完成";
      case "error":
        return "出错";
    }
  },
  toolOutputTruncated: (hidden) => `……（其余 ${hidden} 行已省略）`,
  toolOutputCollapseHint: "Ctrl+O 折叠",
  queuedHeader: (count) => `待发送（${count}）`,
  queuedSteer: "插话",
  queuedFollowup: "续发",
  queuedRecallHint: "Alt+Up 撤回编辑",
  activityRunning: "运行中……",
  activityCompacting: "正在压缩上下文……",
  activityConnecting: "正在连接……",
  activityInterruptHint: "Esc 中断",
  footerContext: (value) => `上下文 ${value}`,
  footerTokens: (value) => `tokens ${value}`,
  footerRemote: "远程",
  footerExitConfirm: "再按一次 Ctrl+C 离开",
  footerHintsIdle: "F1 帮助",
  footerHintsIdleWithModel: "Ctrl+L 模型  F1 帮助",
  footerHintsBusy: "F1 帮助",
  pickerSearchPlaceholder: "筛选……",
  pickerEmpty: "没有可选项。",
  pickerNoMatch: "没有匹配项。",
  pickerCurrent: "当前",
  pickerUnavailable: "不可用",
  pickerHints: "上下移动   Enter 选择   Esc 取消",
  modelPickerTitle: "切换模型",
  modelPickerSubtitle: "为当前 Session 选择已配置的模型",
  modelPickerEmpty: "尚无已配置的模型。输入 /login 连接提供商。",
  helpTitle: "快捷键",
  helpSubtitle: "控制与指标说明",
  helpCloseHint: "按 Esc 或 F1 关闭",
  helpSections: [
    {
      title: "输入与发送",
      items: [
        { keys: "Enter", description: "发送消息（运行中则插话引导）" },
        { keys: "Alt+Enter", description: "将后续消息排入队列，在当前运行结束后发送" },
        { keys: "Shift+Enter", description: "插入换行（也支持 Ctrl+J 或行尾 \\）" },
        { keys: "Alt+Up  Ctrl+R", description: "撤回队列消息或上条输入；Ctrl+R 搜索历史" },
        { keys: "/  @  Ctrl+G", description: "补全斜杠命令或本地路径；Ctrl+G 外部编辑器" },
      ],
    },
    {
      title: "模型、命令与视图",
      items: [
        { keys: "Ctrl+L  /model", description: "切换模型（Ctrl+P / Shift+Ctrl+P 轮换）" },
        { keys: "Shift+Tab", description: "循环切换思考等级（或 /thinking）" },
        { keys: "/login  /logout", description: "连接模型提供商与 API Key，或清除凭据" },
        { keys: "/settings", description: "偏好设置（/default、/resume、/agent、/clear）" },
        {
          keys: "Ctrl+O  Ctrl+T",
          description: "展开/折叠工具输出（Ctrl+O）或显示/隐藏思考（Ctrl+T）",
        },
        { keys: "PgUp / PgDn", description: "滚动对话记录（也支持滚轮；长审批时翻页）" },
        {
          keys: "Ctrl+Home / End",
          description: "跳到对话顶部（Ctrl+Home）或回到最新输出（Ctrl+End）",
        },
      ],
    },
    {
      title: "会话控制",
      items: [
        { keys: "Esc", description: "中断运行、关闭选择器或拒绝确认" },
        { keys: "Ctrl+C", description: "清空草稿、运行中中断，空闲时连按两次离开" },
        { keys: "Ctrl+D  F1", description: "输入框为空时离开会话；F1 打开或关闭帮助" },
      ],
    },
    {
      title: "指标与单位",
      items: [
        {
          keys: "↑ ↓ R W",
          description: "主会话累计；↑ 含缓存读取 R 与未缓存输入 W，↓ 含推理",
        },
        {
          keys: "最近 CH / CH",
          description: "最近有效主请求 R/(R+W) 缓存命中率，不同于整场累计",
        },
        {
          keys: "tok/s μ p10 p95",
          description: "最近生成速率；μ 均值与 p10/p95 取近 20 次实测（n20）",
        },
        {
          keys: "TTFT",
          description: "最近请求首包延迟，计至首个有效载荷（含推理或工具参数）",
        },
        {
          keys: "ctx",
          description: "主会话上下文占用，子 Agent 运行时保留，未知显示 —",
        },
        {
          keys: "ctx ~... tok",
          description: "估算的工具输出 Token 数，不含图片和参数",
        },
        {
          keys: "$ +",
          description: "服务端会话总价，含子 Agent 且可能滞后；+ 为部分计费",
        },
        {
          keys: "~ + — last/最近",
          description: "~ 估算，+ 部分计费，— 未知（非 0），最近/last 指最新",
        },
        {
          keys: "KiB/s",
          description: "近 1 秒客户端收到的工具 UTF-8 输出速率，非进程速度",
        },
        {
          keys: "未收到输出",
          description: "工具从未收到输出，区别于停顿 0 B/s、0 命中与 —",
        },
        {
          keys: "Ctrl+O",
          description: "展开或折叠工具输出，逐条查看合并调用详情",
        },
      ],
    },
  ],
  helpExtraSection: "其他快捷键",
};

/** Resolve localized copy table for `locale`. */
export function getScreenCopy(locale: ScreenLocale): ScreenCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}
