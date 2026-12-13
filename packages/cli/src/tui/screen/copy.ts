import type { HelpShortcut, ScreenLocale, ToolRunStatus } from "./types.js";

/** Localized copy table for the TUI screen. */
export interface ScreenCopy {
  readonly locale: ScreenLocale;
  readonly bannerTitle: (version?: string) => string;
  readonly bannerAgent: string;
  readonly bannerModel: string;
  readonly bannerWorkspace: string;
  readonly bannerConnection: string;
  readonly bannerRemoteTag: string;
  readonly userLabel: string;
  readonly steerLabel: string;
  readonly assistantStreaming: string;
  readonly thinkingTitle: string;
  readonly thinkingStreaming: string;
  readonly thinkingCollapsed: (lineCount: number) => string;
  readonly thinkingHideHint: string;
  readonly toolStatus: (status: ToolRunStatus) => string;
  readonly toolOutputElided: (hidden: number) => string;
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
  readonly approvalTitle: string;
  readonly approvalAllow: string;
  readonly approvalDeny: string;
  readonly approvalHints: string;
  readonly approvalPayloadElided: (hidden: number) => string;
  readonly footerContext: (value: string) => string;
  readonly footerTokens: (value: string) => string;
  readonly footerRemote: string;
  readonly footerExitConfirm: string;
  readonly footerHintsIdle: string;
  readonly footerHintsBusy: string;
  readonly footerHintsApproval: string;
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
  bannerModel: "Model",
  bannerWorkspace: "Workspace",
  bannerConnection: "Server",
  bannerRemoteTag: "remote",
  userLabel: "You",
  steerLabel: "Steer",
  assistantStreaming: "streaming",
  thinkingTitle: "Thinking",
  thinkingStreaming: "Thinking...  Ctrl+T to show",
  thinkingCollapsed: (n) => `Thinking (${n} ${n === 1 ? "line" : "lines"})  Ctrl+T to show`,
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
  toolOutputElided: (hidden) =>
    `... (+${hidden} ${hidden === 1 ? "line" : "lines"}, Ctrl+O to expand)`,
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
  approvalTitle: "Approval required",
  approvalAllow: "Allow",
  approvalDeny: "Deny",
  approvalHints: "Enter confirm   y allow   n or Esc deny   Ctrl+O tools",
  approvalPayloadElided: (hidden) =>
    `... (+${hidden} more ${hidden === 1 ? "line" : "lines"} not shown)`,
  footerContext: (value) => `ctx ${value}`,
  footerTokens: (value) => `tokens ${value}`,
  footerRemote: "remote",
  footerExitConfirm: "Press Ctrl+C again to leave",
  footerHintsIdle:
    "Enter send   Shift+Enter newline   / commands   @ files   Ctrl+L model   Ctrl+O tools   Ctrl+T thinking   F1 help",
  footerHintsBusy:
    "Enter steer   Alt+Enter followup   Alt+Up recall   Esc interrupt   Ctrl+O tools   Ctrl+T thinking",
  footerHintsApproval: "Up/Down choose   Enter confirm   y allow   n/Esc deny   Draft preserved",
  pickerSearchPlaceholder: "Filter...",
  pickerEmpty: "No options available.",
  pickerNoMatch: "No matching items.",
  pickerCurrent: "current",
  pickerUnavailable: "unavailable",
  pickerHints: "Up/Down move   Enter select   Esc cancel",
  modelPickerTitle: "Switch model",
  modelPickerSubtitle: "Select a configured model for this Session",
  modelPickerEmpty: "No configured models.",
  helpTitle: "Keyboard shortcuts",
  helpSubtitle: "Main-screen terminal controls",
  helpCloseHint: "Esc or F1 to close",
  helpSections: [
    {
      title: "Compose and send",
      items: [
        { keys: "Enter", description: "Send message (or steer while running)" },
        { keys: "Alt+Enter", description: "Queue follow-up message for after the current run" },
        { keys: "Shift+Enter", description: "Insert newline (also Ctrl+J or trailing \\)" },
        { keys: "Alt+Up", description: "Recall queued message or previous prompt into draft" },
        { keys: "/ or @", description: "Complete slash commands or local Workspace paths" },
        { keys: "Ctrl+G", description: "Edit current draft in external editor" },
      ],
    },
    {
      title: "Transcript and pickers",
      items: [
        { keys: "Ctrl+O", description: "Expand or collapse tool outputs" },
        { keys: "Ctrl+T", description: "Show or hide assistant thinking" },
        { keys: "Ctrl+L", description: "Open model picker" },
        { keys: "F1", description: "Show or close this help" },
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
        { keys: "Ctrl+D", description: "Leave session when input is empty" },
      ],
    },
  ],
  helpExtraSection: "Additional shortcuts",
};

const ZH_COPY: ScreenCopy = {
  locale: "zh",
  bannerTitle: (version) => (version ? `Penguin ${version}` : "Penguin"),
  bannerAgent: "Agent",
  bannerModel: "模型",
  bannerWorkspace: "Workspace",
  bannerConnection: "服务端",
  bannerRemoteTag: "远程",
  userLabel: "你",
  steerLabel: "插话",
  assistantStreaming: "生成中",
  thinkingTitle: "思考过程",
  thinkingStreaming: "思考中……  Ctrl+T 展开",
  thinkingCollapsed: (n) => `思考过程（${n} 行）  Ctrl+T 展开`,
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
  toolOutputElided: (hidden) => `……（另有 ${hidden} 行，Ctrl+O 展开）`,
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
  approvalTitle: "需要确认工具调用",
  approvalAllow: "允许",
  approvalDeny: "拒绝",
  approvalHints: "Enter 确认   y 允许   n 或 Esc 拒绝   Ctrl+O 展开工具",
  approvalPayloadElided: (hidden) => `……（另有 ${hidden} 行未显示）`,
  footerContext: (value) => `上下文 ${value}`,
  footerTokens: (value) => `tokens ${value}`,
  footerRemote: "远程",
  footerExitConfirm: "再按一次 Ctrl+C 离开",
  footerHintsIdle:
    "Enter 发送   Shift+Enter 换行   / 命令   @ 文件   Ctrl+L 模型   Ctrl+O 工具   Ctrl+T 思考   F1 帮助",
  footerHintsBusy:
    "Enter 插话   Alt+Enter 续发   Alt+Up 撤回   Esc 中断   Ctrl+O 工具   Ctrl+T 思考",
  footerHintsApproval: "上下选择   Enter 确认   y 允许   n/Esc 拒绝   草稿已保留",
  pickerSearchPlaceholder: "筛选……",
  pickerEmpty: "没有可选项。",
  pickerNoMatch: "没有匹配项。",
  pickerCurrent: "当前",
  pickerUnavailable: "不可用",
  pickerHints: "上下移动   Enter 选择   Esc 取消",
  modelPickerTitle: "切换模型",
  modelPickerSubtitle: "为当前 Session 选择已配置的模型",
  modelPickerEmpty: "没有已配置的模型。",
  helpTitle: "快捷键",
  helpSubtitle: "终端主屏控制",
  helpCloseHint: "按 Esc 或 F1 关闭",
  helpSections: [
    {
      title: "输入与发送",
      items: [
        { keys: "Enter", description: "发送消息（运行中则插话引导）" },
        { keys: "Alt+Enter", description: "将后续消息排入队列，在当前运行结束后发送" },
        { keys: "Shift+Enter", description: "插入换行（也支持 Ctrl+J 或行尾 \\）" },
        { keys: "Alt+Up", description: "将队列中的消息或上一条输入撤回草稿" },
        { keys: "/ 或 @", description: "补全斜杠命令或本地 Workspace 路径" },
        { keys: "Ctrl+G", description: "使用外部编辑器编辑当前草稿" },
      ],
    },
    {
      title: "对话与选择器",
      items: [
        { keys: "Ctrl+O", description: "展开或折叠工具输出" },
        { keys: "Ctrl+T", description: "显示或隐藏思考过程" },
        { keys: "Ctrl+L", description: "打开模型选择器" },
        { keys: "F1", description: "打开或关闭此帮助" },
      ],
    },
    {
      title: "会话控制",
      items: [
        { keys: "Esc", description: "中断运行、关闭选择器或拒绝确认" },
        { keys: "Ctrl+C", description: "清空草稿、运行中中断，空闲时连按两次离开" },
        { keys: "Ctrl+D", description: "输入框为空时离开会话" },
      ],
    },
  ],
  helpExtraSection: "其他快捷键",
};

/** Resolve localized copy table for `locale`. */
export function getScreenCopy(locale: ScreenLocale): ScreenCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}
