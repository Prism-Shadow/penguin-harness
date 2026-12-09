"use client"

import * as React from "react"

/**
 * Every user-visible default string the kit renders on its own: sr-only labels, aria-labels and
 * default button text. Props that take the same text (`title`, `text`, children) still win.
 */
interface KitStrings {
  /** Close button of dialogs, sheets and the dialog footer. */
  close: string
  /** Close button of a toast. */
  closeToast: string
  /** Landmark name of the toast region. */
  notifications: string
  /** Spinner's accessible name. */
  loading: string
  /** Default title of a `toast.promise` that rejects without an `error` option. */
  somethingWentWrong: string
  copy: string
  copied: string
  commandPalette: string
  commandPaletteDescription: string
  sidebar: string
  sidebarDescription: string
  toggleSidebar: string
  breadcrumb: string
  more: string
  pagination: string
  previous: string
  next: string
  goToPreviousPage: string
  goToNextPage: string
  morePages: string
  /** `aria-roledescription` of a Carousel. Not its name: pass `aria-label` to say what it shows. */
  carousel: string
  slide: string
  /** Name of each carousel slide; `{index}` and `{count}` are replaced. */
  slideLabel: string
  previousSlide: string
  nextSlide: string
  scrollToEnd: string
  scrollToStart: string
  skip: string
  submit: string
  /** Icon-only button that opens a combobox's list. */
  showOptions: string
  /** Button that clears a combobox's value. */
  clear: string
  /** Button that removes a combobox chip; followed by the chip's text when it is plain text. */
  remove: string
  // chat & agent build-out
  /** PromptInputSubmit while there is something to send. */
  send: string
  /** PromptInputSubmit while a reply streams and can be stopped. */
  stop: string
  /** PromptInputActionAddAttachments and the attach button's name. */
  addAttachments: string
  /** PromptInputRecordButton at rest. */
  dictate: string
  /** PromptInputRecordButton while it records: a press finishes. */
  finishRecording: string
  /** PromptInputRecordButton while the microphone opens or the recording is transcribed. */
  transcribing: string
  /** PromptInputMicrophoneMeter's name. */
  microphoneLevel: string
  /** The meter's value text while the latest reading is silence. */
  quiet: string
  /** The meter's value text while it is not. */
  soundDetected: string
  /** Shown instead of the meter when no level can be read. */
  recording: string
  /** ReasoningTrigger while the model thinks. */
  thinking: string
  /** ReasoningTrigger once done, with a duration; `{duration}` is replaced. */
  thoughtFor: string
  /** ReasoningTrigger once done, with no duration. */
  thought: string
  /** Tool states, the status icon's name. */
  toolPending: string
  toolRunning: string
  toolAwaitingApproval: string
  toolApproved: string
  toolCompleted: string
  toolError: string
  toolDenied: string
  /** ToolInput's heading. */
  toolParameters: string
  /** ToolOutput's heading. */
  toolResult: string
  /** ContextUsageTrigger's name; `{percent}`, `{used}` and `{max}` are replaced. */
  contextUsage: string
  /** ModelSelectorInput's placeholder. */
  searchModels: string
  /** ModelSelectorEmpty's text. */
  noModelsFound: string
  /** A folded list's toggle; `{count}` is replaced. */
  showMore: string
  showLess: string
  /** PlanTrigger's progress; `{done}` and `{total}` are replaced. */
  planProgress: string
  /** LauncherTrigger's default name. */
  openLauncher: string
}

type KitLocale = "en" | "zh"

const en: KitStrings = {
  close: "Close",
  closeToast: "Close notification",
  notifications: "Notifications",
  loading: "Loading",
  somethingWentWrong: "Something went wrong",
  copy: "Copy",
  copied: "Copied",
  commandPalette: "Command palette",
  commandPaletteDescription: "Search for a command to run.",
  sidebar: "Sidebar",
  sidebarDescription: "Displays the mobile sidebar.",
  toggleSidebar: "Toggle sidebar",
  breadcrumb: "Breadcrumb",
  more: "More",
  pagination: "Pagination",
  previous: "Previous",
  next: "Next",
  goToPreviousPage: "Go to previous page",
  goToNextPage: "Go to next page",
  morePages: "More pages",
  carousel: "carousel",
  slide: "slide",
  slideLabel: "{index} of {count}",
  previousSlide: "Previous slide",
  nextSlide: "Next slide",
  scrollToEnd: "Scroll to end",
  scrollToStart: "Scroll to start",
  skip: "Skip",
  submit: "Submit",
  showOptions: "Show options",
  clear: "Clear",
  remove: "Remove",
  // chat & agent build-out
  send: "Send",
  stop: "Stop",
  addAttachments: "Add photos or files",
  dictate: "Dictate",
  finishRecording: "Finish recording",
  transcribing: "Transcribing",
  microphoneLevel: "Microphone level",
  quiet: "Quiet",
  soundDetected: "Sound detected",
  recording: "Recording",
  thinking: "Thinking",
  thoughtFor: "Thought for {duration}",
  thought: "Thought",
  toolPending: "Pending",
  toolRunning: "Running",
  toolAwaitingApproval: "Awaiting approval",
  toolApproved: "Approved",
  toolCompleted: "Completed",
  toolError: "Error",
  toolDenied: "Denied",
  toolParameters: "Parameters",
  toolResult: "Result",
  contextUsage: "Context {percent} used, {used} of {max} tokens",
  searchModels: "Search models",
  noModelsFound: "No models found.",
  showMore: "Show {count} more",
  showLess: "Show less",
  planProgress: "{done} of {total} done",
  openLauncher: "Open launcher",
}

const zh: KitStrings = {
  close: "关闭",
  closeToast: "关闭通知",
  notifications: "通知",
  loading: "加载中",
  somethingWentWrong: "出错了",
  copy: "复制",
  copied: "已复制",
  commandPalette: "命令面板",
  commandPaletteDescription: "搜索要执行的命令。",
  sidebar: "侧边栏",
  sidebarDescription: "显示移动端侧边栏。",
  toggleSidebar: "展开或收起侧边栏",
  breadcrumb: "面包屑",
  more: "更多",
  pagination: "分页",
  previous: "上一页",
  next: "下一页",
  goToPreviousPage: "转到上一页",
  goToNextPage: "转到下一页",
  morePages: "更多页",
  carousel: "轮播",
  slide: "幻灯片",
  slideLabel: "第 {index} 张，共 {count} 张",
  previousSlide: "上一张",
  nextSlide: "下一张",
  scrollToEnd: "滚动到底部",
  scrollToStart: "滚动到顶部",
  skip: "跳过",
  submit: "提交",
  showOptions: "显示选项",
  clear: "清除",
  remove: "移除",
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
  thinking: "思考中",
  thoughtFor: "思考了 {duration}",
  thought: "已思考",
  toolPending: "等待中",
  toolRunning: "运行中",
  toolAwaitingApproval: "等待批准",
  toolApproved: "已批准",
  toolCompleted: "已完成",
  toolError: "出错",
  toolDenied: "已拒绝",
  toolParameters: "参数",
  toolResult: "结果",
  contextUsage: "上下文已用 {percent}，{used} / {max} Token",
  searchModels: "搜索模型",
  noModelsFound: "没有找到模型。",
  showMore: "再显示 {count} 项",
  showLess: "收起",
  planProgress: "已完成 {done}/{total}",
  openLauncher: "打开启动器",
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
