"use client"

import * as React from "react"
import { restOutOfSight } from "../lib/out-of-sight"

type KitLocale = "en" | "zh"

/**
 * Every default string the kit renders on its own: sr-only labels, aria-labels and default button
 * text. Props that take the same text (`title`, `text`, children) still win.
 */
const en = {
  close: "Close",
  closeToast: "Close notification",
  notifications: "Notifications",
  loading: "Loading",
  somethingWentWrong: "Something went wrong",
  copy: "Copy",
  copied: "Copied",
  commandPalette: "Command palette",
  commandPaletteDescription: "Type to search; Enter runs the selected command.",
  sidebar: "Sidebar",
  sidebarDescription: "Press Escape to close.",
  toggleSidebar: "Toggle sidebar",
  breadcrumb: "Breadcrumb",
  showHiddenCrumbs: "Show hidden path",
  more: "More",
  moreActions: "More actions",
  pagination: "Pagination",
  previous: "Previous",
  next: "Next",
  goToPreviousPage: "Go to previous page",
  goToNextPage: "Go to next page",
  morePages: "More pages",
  goToPage: "Go to page",
  ofPages: "of {count}",
  scrollToEnd: "Scroll to end",
  messages: "Messages",
  scrollToStart: "Scroll to start",
  submit: "Submit",
  showOptions: "Show options",
  clear: "Clear",
  remove: "Remove",
  removeItem: "Remove {label}",
  closeItem: "Close {label}",
  // Between items read aloud; `nameSeparator` between names on screen.
  listSeparator: ", ",
  nameSeparator: ", ",
  modalityText: "Text",
  modalityImage: "Images",
  modalityVideo: "Video",
  modalityAudio: "Audio",
  modalityFile: "Files",
  modalityEmbedding: "Embedding",
  usageBarSummary: "{label}: {parts}",
  // actions & forms build-out
  search: "Search",
  clearSearch: "Clear search",
  showPassword: "Show password",
  hidePassword: "Hide password",
  increment: "Increase",
  decrement: "Decrease",
  // ColorPicker's trigger without a label.
  pickColor: "Pick a color",
  colorArea: "Saturation and brightness",
  hue: "Hue",
  hexColor: "Hex color",
  dropFiles: "Drop files here",
  dropFilesDescription: "or click to browse",
  pickDate: "Pick a date",
  pickTime: "Pick a time",
  pickDateTime: "Pick a date and time",
  pickDateRange: "Pick a date range",
  today: "Today",
  done: "Done",
  cancel: "Cancel",
  apply: "Apply",
  hour: "Hour",
  minute: "Minute",
  dayPeriod: "AM or PM",
  time: "Time",
  startDate: "Start date",
  endDate: "End date",
  // chat & agent build-out
  send: "Send",
  stop: "Stop",
  addAttachments: "Add photos or files",
  dictate: "Dictate",
  finishRecording: "Finish recording",
  transcribing: "Transcribing",
  microphoneLevel: "Microphone level",
  // What the microphone meter says of its level.
  quiet: "Quiet",
  soundDetected: "Sound detected",
  // Where no level can be read.
  recording: "Recording",
  toolPending: "Pending",
  toolRunning: "Running",
  toolAwaitingApproval: "Awaiting approval",
  toolApproved: "Approved",
  toolCompleted: "Completed",
  toolError: "Failed",
  toolDenied: "Denied",
  toolCancelled: "Cancelled",
  toolExited: "Ended with an error code",
  toolParameters: "Parameters",
  toolResult: "Result",
  approvalScope: "Allow for",
  approvalsWaiting: "{count} waiting for approval",
  contextUsage: "Context {percent} used, {used} of {max} tokens",
  searchModels: "Search models",
  noModelsFound: "No models found",
  message: "Message",
  chooseModel: "Choose a model",
  chooseModelDescription: "Type to search; Enter picks the highlighted model.",
  // Read after the chosen model's name.
  modelSuffix: ", model",
  contextWindow: "Context window",
  contextInput: "Input",
  contextOutput: "Output",
  contextReasoning: "Reasoning",
  contextCache: "Cache",
  resizeSidebar: "Resize sidebar",
  // InfoPopover, without and with a subject.
  moreInfo: "More info",
  moreInfoAbout: "More info: {subject}",
  discardTitle: "Discard unsaved changes?",
  discardBody: "What you typed will be lost.",
  discardChanges: "Discard changes",
  keepEditing: "Keep editing",
  optional: "(optional)",
  allTabs: "All tabs",
  // A DockTab without text.
  closeTab: "Close tab",
  resizePanel: "Resize panel",
  // FloatingBall: tucks it into the edge, and takes it out again.
  hideToEdge: "Hide to edge",
  showFloatingBall: "Show",
  // data display build-out
  statusRunning: "Running",
  statusPending: "Waiting",
  statusSuccess: "Completed",
  statusWarning: "Needs attention",
  statusError: "Failed",
  statusStopped: "Stopped",
  statusIdle: "Not started",
  expandText: "Show more",
  collapseText: "Show less",
  expandInput: "Expand message box",
  collapseInput: "Shrink message box",
  imageError: "Image failed to load",
  viewImage: "View image",
  actualSize: "Actual size",
  citationSource: "Source {index}",
  openSource: "Open source",
  // A CitationContent without number and title.
  citation: "Source",
  stepCompleted: "Completed",
  stepFailed: "Failed",
  // content build-out
  diagram: "Diagram",
  diagramError: "The diagram couldn’t be drawn",
  find: "Find",
  previousMatch: "Previous match",
  nextMatch: "Next match",
  closeFind: "Close find",
  noResults: "No results",
  matchCount: "{index} of {count}",
  jumpToLatest: "Jump to latest",
  source: "Source",
  qrCode: "QR code",
  qrCodeExpired: "QR code expired",
  play: "Play",
  pause: "Pause",
  mute: "Mute",
  unmute: "Unmute",
  volume: "Volume",
  seek: "Seek",
  fullscreen: "Full screen",
  exitFullscreen: "Exit full screen",
  playbackSpeedRate: "Playback speed: {rate}×",
  videoError: "The video couldn’t load. Check the link, then try again.",
  matchCase: "Match case",
  // Read before a task list item's text.
  taskDone: "Done:",
  taskToDo: "To do:",
}

type KitStrings = Record<keyof typeof en, string>

const zh: KitStrings = {
  close: "关闭",
  closeToast: "关闭通知",
  notifications: "通知",
  loading: "加载中",
  somethingWentWrong: "出错了",
  copy: "复制",
  copied: "已复制",
  commandPalette: "命令面板",
  commandPaletteDescription: "输入以搜索，按 Enter 运行选中的命令。",
  sidebar: "侧边栏",
  sidebarDescription: "按 Esc 关闭。",
  toggleSidebar: "展开或收起侧边栏",
  breadcrumb: "面包屑",
  showHiddenCrumbs: "显示隐藏的路径",
  more: "更多",
  moreActions: "更多操作",
  pagination: "分页",
  previous: "上一页",
  next: "下一页",
  goToPreviousPage: "转到上一页",
  goToNextPage: "转到下一页",
  morePages: "更多页",
  goToPage: "页码",
  ofPages: "共 {count} 页",
  scrollToEnd: "滚动到底部",
  messages: "消息",
  scrollToStart: "滚动到顶部",
  submit: "提交",
  showOptions: "显示选项",
  clear: "清除",
  remove: "移除",
  removeItem: "移除「{label}」",
  closeItem: "关闭「{label}」",
  listSeparator: "，",
  nameSeparator: "、",
  modalityText: "文字",
  modalityImage: "图片",
  modalityVideo: "视频",
  modalityAudio: "音频",
  modalityFile: "文件",
  modalityEmbedding: "嵌入",
  usageBarSummary: "{label}：{parts}",
  // actions & forms build-out
  search: "搜索",
  clearSearch: "清除搜索",
  showPassword: "显示密码",
  hidePassword: "隐藏密码",
  increment: "增加",
  decrement: "减少",
  pickColor: "选择颜色",
  colorArea: "饱和度和亮度",
  hue: "色相",
  hexColor: "十六进制颜色值",
  dropFiles: "把文件拖到这里",
  dropFilesDescription: "或点击选择文件",
  pickDate: "选择日期",
  pickTime: "选择时间",
  pickDateTime: "选择日期和时间",
  pickDateRange: "选择日期范围",
  today: "今天",
  done: "完成",
  cancel: "取消",
  apply: "确定",
  hour: "时",
  minute: "分",
  dayPeriod: "上午或下午",
  time: "时间",
  startDate: "开始日期",
  endDate: "结束日期",
  // chat & agent build-out
  send: "发送",
  stop: "停止",
  addAttachments: "添加图片或文件",
  dictate: "听写",
  finishRecording: "完成录音",
  transcribing: "正在转写",
  microphoneLevel: "麦克风音量",
  quiet: "安静",
  soundDetected: "有声音",
  recording: "录音中",
  toolPending: "等待中",
  toolRunning: "运行中",
  toolAwaitingApproval: "等待审批",
  toolApproved: "已批准",
  toolCompleted: "已完成",
  toolError: "失败",
  toolDenied: "已拒绝",
  toolCancelled: "已取消",
  toolExited: "以错误码结束",
  toolParameters: "参数",
  toolResult: "结果",
  approvalScope: "允许范围",
  approvalsWaiting: "{count} 项等待审批",
  contextUsage: "上下文已用 {percent}，{used} / {max} Token",
  searchModels: "搜索模型",
  noModelsFound: "没有找到模型",
  message: "消息",
  chooseModel: "选择模型",
  chooseModelDescription: "输入以搜索，按 Enter 选择高亮的模型。",
  modelSuffix: "，模型",
  contextWindow: "上下文窗口",
  contextInput: "输入",
  contextOutput: "输出",
  contextReasoning: "推理",
  contextCache: "缓存",
  resizeSidebar: "调整侧边栏宽度",
  moreInfo: "说明",
  moreInfoAbout: "说明：{subject}",
  discardTitle: "放弃未保存的修改？",
  discardBody: "未保存的内容将丢失。",
  discardChanges: "放弃修改",
  keepEditing: "继续编辑",
  optional: "（可选）",
  allTabs: "全部标签页",
  closeTab: "关闭标签页",
  resizePanel: "调整面板大小",
  hideToEdge: "收到边缘",
  showFloatingBall: "显示",
  // data display build-out
  statusRunning: "运行中",
  statusPending: "等待中",
  statusSuccess: "已完成",
  statusWarning: "需要处理",
  statusError: "失败",
  statusStopped: "已停止",
  statusIdle: "未开始",
  expandText: "展开",
  collapseText: "收起",
  expandInput: "展开输入框",
  collapseInput: "收起输入框",
  imageError: "图片加载失败",
  viewImage: "查看图片",
  actualSize: "实际大小",
  citationSource: "来源 {index}",
  openSource: "打开来源",
  citation: "来源",
  stepCompleted: "已完成",
  stepFailed: "失败",

  // content build-out
  diagram: "图表",
  diagramError: "图表无法绘制",
  find: "查找",
  previousMatch: "上一个匹配项",
  nextMatch: "下一个匹配项",
  closeFind: "关闭查找",
  noResults: "没有结果",
  matchCount: "第 {index} 项，共 {count} 项",
  jumpToLatest: "跳到最新",
  source: "源代码",
  qrCode: "二维码",
  qrCodeExpired: "二维码已过期",
  play: "播放",
  pause: "暂停",
  mute: "静音",
  unmute: "取消静音",
  volume: "音量",
  seek: "播放进度",
  fullscreen: "全屏",
  exitFullscreen: "退出全屏",
  playbackSpeedRate: "播放速度：{rate}×",
  videoError: "视频加载失败，请检查链接后重试。",
  matchCase: "区分大小写",
  taskDone: "已完成：",
  taskToDo: "待办：",
}

/** The built-in dictionaries. Spread one to start a custom set: `{ ...kitStrings.en, close: "Dismiss" }`. */
const kitStrings: Record<KitLocale, KitStrings> = { en, zh }

const KitStringsContext = React.createContext<KitStrings>(en)
const KitLocaleContext = React.createContext<KitLocale>("en")

/**
 * Sets the language of the kit's own strings. Without a provider the kit speaks English.
 *
 * ```tsx
 * <KitProvider locale="zh">…</KitProvider>
 * <KitProvider locale="en" strings={{ close: "Dismiss" }}>…</KitProvider>
 * ```
 */
function KitProvider({
  locale = "en",
  strings,
  children,
}: {
  locale?: KitLocale
  /** Overrides on top of the `locale` dictionary. */
  strings?: Partial<KitStrings>
  children?: React.ReactNode
}) {
  const value = React.useMemo(
    () => (strings ? { ...kitStrings[locale], ...strings } : kitStrings[locale]),
    [locale, strings]
  )
  React.useEffect(restOutOfSight, [])
  return (
    <KitLocaleContext.Provider value={locale}>
      <KitStringsContext.Provider value={value}>{children}</KitStringsContext.Provider>
    </KitLocaleContext.Provider>
  )
}

/** The kit strings in effect: the nearest `KitProvider`'s, or English. */
function useKitStrings(): KitStrings {
  return React.useContext(KitStringsContext)
}

/** The locale in effect: the nearest `KitProvider`'s, or `"en"`. Calendar formats dates with it. */
function useKitLocale(): KitLocale {
  return React.useContext(KitLocaleContext)
}

export { KitProvider, kitStrings, useKitLocale, useKitStrings, type KitLocale, type KitStrings }
