"use client"

import * as React from "react"
import { restOutOfSight } from "../lib/out-of-sight"

/**
 * Every user-visible default string the kit renders on its own: sr-only labels, aria-labels and
 * default button text. Props that take the same text (`title`, `text`, children) still win.
 * The site's i18n page lists them in both languages. The notes on single ones are for who writes or
 * translates them here, so they are plain comments, which the emitted types leave out.
 */
interface KitStrings {
  // Close button of dialogs, sheets and the dialog footer.
  close: string
  // Close button of a toast.
  closeToast: string
  // Landmark name of the toast region.
  notifications: string
  // Spinner's accessible name.
  loading: string
  // Default title of a `toast.promise` that rejects without an `error` option.
  somethingWentWrong: string
  copy: string
  copied: string
  commandPalette: string
  commandPaletteDescription: string
  sidebar: string
  sidebarDescription: string
  toggleSidebar: string
  breadcrumb: string
  // BreadcrumbTrail's "…" button, which opens the folded crumbs.
  showHiddenCrumbs: string
  more: string
  moreActions: string
  pagination: string
  previous: string
  next: string
  goToPreviousPage: string
  goToNextPage: string
  morePages: string
  // PaginationPageField's name, and the total it reads after the number; `{count}` is replaced.
  goToPage: string
  ofPages: string
  // `aria-roledescription` of a Carousel. Not its name: pass `aria-label` to say what it shows.
  carousel: string
  slide: string
  // Name of each carousel slide; `{index}` and `{count}` are replaced.
  slideLabel: string
  previousSlide: string
  nextSlide: string
  scrollToEnd: string
  // MessageScrollerViewport: the name of the scrolling region.
  messages: string
  scrollToStart: string
  skip: string
  submit: string
  // Questionnaire progress text; `{current}` and `{total}` are filled in.
  // QuestionnairePrevious / QuestionnaireNext: a reader moves between questions, not pages.
  questionnairePrevious: string
  questionnaireNext: string
  questionnaireProgress: string
  questionnaireProgressLabel: string
  // Questionnaire error under a required question left blank.
  questionnaireRequired: string
  // Questionnaire error under an optional question left blank.
  questionnaireOptional: string
  // Icon-only button that opens a combobox's list.
  showOptions: string
  // Button that clears a combobox's value.
  clear: string
  // Button that removes a combobox chip; followed by the chip's text when it is plain text.
  remove: string
  // Name of a button that removes one named item; `{label}` is replaced.
  removeItem: string
  // Name of a button that closes one named tab; `{label}` is replaced.
  closeItem: string
  // Joins the items of a list read aloud, with the language's own punctuation: ", " in English,
  // 「，」 in Chinese.
  listSeparator: string
  // Joins names on screen: ", " in English, 「、」 in Chinese.
  nameSeparator: string
  // What a model takes in or gives back (Modalities).
  modalityText: string
  modalityImage: string
  modalityVideo: string
  modalityAudio: string
  modalityFile: string
  modalityEmbedding: string
  // A UsageBar's name with its parts read out; `{label}` and `{parts}` are replaced.
  usageBarSummary: string
  // actions & forms build-out
  // Accessible name of a SearchInput without its own label.
  search: string
  // SearchInput's clear button.
  clearSearch: string
  // PasswordInput's reveal button, in each state.
  showPassword: string
  hidePassword: string
  // NumberInput's plus button.
  increment: string
  // NumberInput's minus button.
  decrement: string
  // HotkeyInput's placeholder while it holds no shortcut.
  recordHotkey: string
  // HotkeyInput's text while it listens for a shortcut.
  pressKeys: string
  // ColorPicker trigger's name when it has no label.
  pickColor: string
  // The ColorPicker's saturation and brightness area.
  colorArea: string
  hue: string
  // The ColorPicker's hex box.
  hexColor: string
  // FileUploadDropzone's default title.
  dropFiles: string
  // FileUploadDropzone's default description.
  dropFilesDescription: string
  // EditableText's button that starts editing.
  edit: string
  // Name of one Rating step; `{value}` and `{max}` are replaced.
  ratingLabel: string
  pickDate: string
  pickTime: string
  pickDateTime: string
  pickDateRange: string
  today: string
  done: string
  cancel: string
  apply: string
  hour: string
  minute: string
  dayPeriod: string
  time: string
  startDate: string
  endDate: string
  // TagInput's placeholder.
  addTag: string
  // TagInput's announcements; `{tag}` is replaced.
  tagAdded: string
  tagRemoved: string
  // chat & agent build-out
  // PromptInputSubmit while there is something to send.
  send: string
  // PromptInputSubmit while a reply streams and can be stopped.
  stop: string
  // PromptInputActionAddAttachments and the attach button's name.
  addAttachments: string
  // PromptInputSpeechButton at rest.
  dictate: string
  // PromptInputSpeechButton while it records: a press finishes.
  finishRecording: string
  // PromptInputSpeechButton while the microphone opens or the recording is transcribed.
  transcribing: string
  // PromptInputMicrophoneMeter's name.
  microphoneLevel: string
  // The meter's value text while the latest reading is silence.
  quiet: string
  // The meter's value text while it is not.
  soundDetected: string
  // Shown instead of the meter when no level can be read.
  recording: string
  // ReasoningTrigger while the model thinks.
  thinking: string
  // ReasoningTrigger once done, with a duration; `{duration}` is replaced.
  thoughtFor: string
  // ReasoningTrigger once done, with no duration.
  thought: string
  // Tool states, the status icon's name.
  toolPending: string
  toolRunning: string
  toolAwaitingApproval: string
  toolApproved: string
  toolCompleted: string
  toolError: string
  toolDenied: string
  toolCancelled: string
  toolExited: string
  // ToolInput's heading.
  toolParameters: string
  // ToolOutput's heading.
  toolResult: string
  // ConfirmationScope's name.
  approvalScope: string
  // ConfirmationQueueNext's label; `{count}` is replaced.
  approvalsWaiting: string
  // PermissionRuleEffect's text for each effect.
  permissionAllow: string
  permissionAsk: string
  permissionDeny: string
  // PermissionRuleExample's hidden word for a command the rule matches, and one it doesn't.
  permissionMatches: string
  permissionNoMatch: string
  // ContextTrigger's name; `{percent}`, `{used}` and `{max}` are replaced.
  contextUsage: string
  // ModelSelectorInput's placeholder.
  searchModels: string
  // ModelSelectorEmpty's text.
  noModelsFound: string
  // A folded list's toggle; `{count}` is replaced.
  showMore: string
  showLess: string
  // PlanTrigger's progress; `{done}` and `{total}` are replaced.
  planProgress: string
  // PromptInputTextarea's default accessible name.
  message: string
  // ModelSelectorContent and ModelSelectorDialog's name.
  chooseModel: string
  // ModelSelectorDialog's description, read after its name.
  chooseModelDescription: string
  // Read after the chosen model's name in ModelSelectorTrigger ("GPT-5, model").
  modelSuffix: string
  // ContextContent's name.
  contextWindow: string
  // The Context usage rows' labels.
  contextInput: string
  contextOutput: string
  contextReasoning: string
  contextCache: string
  // app shell build-out
  // TitleBar window controls.
  minimizeWindow: string
  maximizeWindow: string
  restoreWindow: string
  closeWindow: string
  // SidebarResizeHandle's accessible name.
  resizeSidebar: string
  // AppShellSkipLink's text.
  skipToContent: string
  // InfoPopover's accessible name, and with a subject; `{subject}` is replaced.
  moreInfo: string
  moreInfoAbout: string
  // UnsavedChangesPrompt: the question, what is lost, and its two answers.
  discardTitle: string
  discardBody: string
  discardChanges: string
  keepEditing: string
  // FieldLabel's `optional` marker, after the label's text.
  optional: string
  // The menu of every tab at the end of a TabsList that is too narrow for them.
  allTabs: string
  // DockTab's close button when the tab has no text (with text it is "Close README.md").
  closeTab: string
  // FloatingPanel's resize grip.
  resizePanel: string
  // FloatingBall's × that tucks the ball into the edge.
  hideToEdge: string
  // The handle a tucked FloatingBall leaves on its edge.
  showFloatingBall: string
  // data display build-out
  // StatusIcon and StatusMark words, also each icon's default accessible name.
  statusRunning: string
  statusPending: string
  statusSuccess: string
  statusWarning: string
  statusError: string
  statusStopped: string
  statusIdle: string
  // ClampedText's toggle.
  expandText: string
  collapseText: string
  // PromptInputExpand: the message box fills its room, and back.
  expandInput: string
  collapseInput: string
  // Image's fallback when its source fails to load.
  imageError: string
  // Name of the button that opens an image larger, and of the lightbox dialog.
  viewImage: string
  // The enlarged picture as a switch: pressed, it is shown at its own size.
  actualSize: string
  // Toc's default heading and landmark name.
  onThisPage: string
  // Citation marker's accessible name; `{index}` is replaced.
  citationSource: string
  openSource: string
  // CitationContent's name when the citation has no number and no CitationTitle.
  citation: string
  // SortableList's drag handle, and its screen reader announcements. `{item}`, `{position}` and `{count}` are replaced.
  dragToReorder: string
  // The handle of a named item; `{item}` is replaced.
  dragToReorderItem: string
  sortableGrabbed: string
  sortableMoved: string
  sortableDropped: string
  sortableCanceled: string
  // Stepper's sr-only state of a finished or failed step.
  stepCompleted: string
  stepFailed: string

  // content build-out
  // Name of a Mermaid diagram.
  diagram: string
  // Shown over a diagram's source when Mermaid cannot draw it and gives no message.
  diagramError: string
  // Name of a citation marker; `{marker}` is replaced by its number or label.
  // FindField: the input's placeholder and name.
  find: string
  previousMatch: string
  nextMatch: string
  closeFind: string
  // FindField: no match for the query.
  noResults: string
  // FindField: the counter read aloud; `{index}` and `{count}` are replaced.
  matchCount: string
  // Diff: the change summary read aloud; `{added}` and `{removed}` are replaced.
  diffStat: string
  // Diff: a fold of unchanged lines; `{count}` is replaced.
  unchangedLines: string
  // LogView: the button that scrolls back to the newest line and follows it again.
  jumpToLatest: string
  codeEditor: string
  // HtmlPreview: the two views and the frame's name.
  preview: string
  source: string
  htmlPreview: string
  qrCode: string
  qrCodeExpired: string
  // Video controls.
  play: string
  pause: string
  mute: string
  unmute: string
  volume: string
  seek: string
  fullscreen: string
  exitFullscreen: string
  // The speed button's name with the current rate; `{rate}` is replaced.
  playbackSpeedRate: string
  videoError: string
  // EmojiPicker.
  searchEmoji: string
  // EmojiPicker: the grid's name.
  emoji: string
  noEmojiFound: string
  skinTone: string
  matchCase: string
  // Diff: two identical texts.
  noChanges: string
  // Markdown: a task list item's state, read before its text.
  taskDone: string
  taskToDo: string
  // Compaction: the line a compaction leaves, its figures ({before}, {after}) and its groups.
  compacting: string
  compacted: string
  compactionFailed: string
  compactionFigures: string
  compactionPinned: string
  compactionKept: string
  compactionSummarized: string
  compactionDropped: string
  // SubagentTree: the tree's default name.
  subagents: string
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
  carousel: "carousel",
  slide: "slide",
  slideLabel: "{index} of {count}",
  previousSlide: "Previous slide",
  nextSlide: "Next slide",
  scrollToEnd: "Scroll to end",
  messages: "Messages",
  scrollToStart: "Scroll to start",
  skip: "Skip",
  submit: "Submit",
  questionnairePrevious: "Previous",
  questionnaireNext: "Next",
  questionnaireProgress: "Question {current} of {total}",
  questionnaireProgressLabel: "Questionnaire progress",
  questionnaireRequired: "Choose an answer to continue.",
  questionnaireOptional: "Choose an answer or skip this question.",
  showOptions: "Show options",
  clear: "Clear",
  remove: "Remove",
  removeItem: "Remove {label}",
  closeItem: "Close {label}",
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
  recordHotkey: "Record a shortcut",
  pressKeys: "Press keys…",
  pickColor: "Pick a color",
  colorArea: "Saturation and brightness",
  hue: "Hue",
  hexColor: "Hex color",
  dropFiles: "Drop files here",
  dropFilesDescription: "or click to browse",
  edit: "Edit",
  ratingLabel: "{value} of {max}",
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
  addTag: "Add…",
  tagAdded: "Added {tag}",
  tagRemoved: "Removed {tag}",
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
  toolError: "Failed",
  toolDenied: "Denied",
  toolCancelled: "Cancelled",
  toolExited: "Ended with an error code",
  toolParameters: "Parameters",
  toolResult: "Result",
  approvalScope: "Allow for",
  approvalsWaiting: "{count} waiting for approval",
  permissionAllow: "Allow",
  permissionAsk: "Ask",
  permissionDeny: "Deny",
  permissionMatches: "Matches:",
  permissionNoMatch: "Doesn’t match:",
  contextUsage: "Context {percent} used, {used} of {max} tokens",
  searchModels: "Search models",
  noModelsFound: "No models found",
  showMore: "Show {count} more",
  showLess: "Show less",
  planProgress: "{done} of {total} done",
  message: "Message",
  chooseModel: "Choose a model",
  chooseModelDescription: "Type to search; Enter picks the highlighted model.",
  modelSuffix: ", model",
  contextWindow: "Context window",
  contextInput: "Input",
  contextOutput: "Output",
  contextReasoning: "Reasoning",
  contextCache: "Cache",
  // app shell build-out
  minimizeWindow: "Minimize",
  maximizeWindow: "Maximize",
  restoreWindow: "Restore",
  closeWindow: "Close window",
  resizeSidebar: "Resize sidebar",
  skipToContent: "Skip to content",
  moreInfo: "More info",
  moreInfoAbout: "More info: {subject}",
  discardTitle: "Discard unsaved changes?",
  discardBody: "What you typed will be lost.",
  discardChanges: "Discard changes",
  keepEditing: "Keep editing",
  optional: "(optional)",
  allTabs: "All tabs",
  closeTab: "Close tab",
  resizePanel: "Resize panel",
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
  onThisPage: "On this page",
  citationSource: "Source {index}",
  openSource: "Open source",
  citation: "Source",
  dragToReorder: "Drag to reorder",
  dragToReorderItem: "Drag to reorder: {item}",
  sortableGrabbed: "Picked up {item}. Use the arrow keys to move it, Space to drop it, Escape to cancel.",
  sortableMoved: "{item} moved to position {position} of {count}.",
  sortableDropped: "{item} dropped at position {position} of {count}.",
  sortableCanceled: "Reorder canceled. {item} is back at position {position}.",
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
  diffStat: "{added} added, {removed} removed",
  unchangedLines: "{count} unchanged lines",
  jumpToLatest: "Jump to latest",
  codeEditor: "Code editor",
  preview: "Preview",
  source: "Source",
  htmlPreview: "HTML preview",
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
  searchEmoji: "Search emoji",
  emoji: "Emoji",
  noEmojiFound: "No emoji found",
  skinTone: "Skin tone",
  matchCase: "Match case",
  noChanges: "No changes",
  taskDone: "Done:",
  taskToDo: "To do:",
  compacting: "Compacting the context",
  compacted: "Compacted the context",
  compactionFailed: "Couldn’t compact the context",
  compactionFigures: "{before} → {after} tokens",
  compactionPinned: "Pinned",
  compactionKept: "Kept",
  compactionSummarized: "Summarized",
  compactionDropped: "Dropped",
  subagents: "Sub-agents",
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
  carousel: "轮播",
  slide: "幻灯片",
  slideLabel: "第 {index} 张，共 {count} 张",
  previousSlide: "上一张",
  nextSlide: "下一张",
  scrollToEnd: "滚动到底部",
  messages: "消息",
  scrollToStart: "滚动到顶部",
  skip: "跳过",
  submit: "提交",
  questionnairePrevious: "上一题",
  questionnaireNext: "下一题",
  questionnaireProgress: "第 {current} 题，共 {total} 题",
  questionnaireProgressLabel: "问卷进度",
  questionnaireRequired: "请选择一个答案后继续。",
  questionnaireOptional: "请选择一个答案，或跳过这一题。",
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
  recordHotkey: "录制快捷键",
  pressKeys: "请按下按键…",
  pickColor: "选择颜色",
  colorArea: "饱和度和亮度",
  hue: "色相",
  hexColor: "十六进制颜色值",
  dropFiles: "把文件拖到这里",
  dropFilesDescription: "或点击选择文件",
  edit: "编辑",
  ratingLabel: "{value} 分，满分 {max}",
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
  addTag: "添加…",
  tagAdded: "已添加 {tag}",
  tagRemoved: "已移除 {tag}",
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
  permissionAllow: "允许",
  permissionAsk: "询问",
  permissionDeny: "拒绝",
  permissionMatches: "匹配：",
  permissionNoMatch: "不匹配：",
  contextUsage: "上下文已用 {percent}，{used} / {max} Token",
  searchModels: "搜索模型",
  noModelsFound: "没有找到模型",
  showMore: "再显示 {count} 项",
  showLess: "收起",
  planProgress: "{done} / {total} 步已完成",
  message: "消息",
  chooseModel: "选择模型",
  chooseModelDescription: "输入以搜索，按 Enter 选择高亮的模型。",
  modelSuffix: "，模型",
  contextWindow: "上下文窗口",
  contextInput: "输入",
  contextOutput: "输出",
  contextReasoning: "推理",
  contextCache: "缓存",
  // app shell build-out
  minimizeWindow: "最小化",
  maximizeWindow: "最大化",
  restoreWindow: "还原",
  closeWindow: "关闭窗口",
  resizeSidebar: "调整侧边栏宽度",
  skipToContent: "跳到主要内容",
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
  onThisPage: "本页内容",
  citationSource: "来源 {index}",
  openSource: "打开来源",
  citation: "来源",
  dragToReorder: "拖动以排序",
  dragToReorderItem: "拖动以排序：{item}",
  sortableGrabbed: "已拿起 {item}。用方向键移动，按空格键放下，按 Esc 取消。",
  sortableMoved: "{item} 已移到第 {position} 位，共 {count} 项。",
  sortableDropped: "{item} 已放在第 {position} 位，共 {count} 项。",
  sortableCanceled: "已取消排序。{item} 回到第 {position} 位。",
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
  diffStat: "新增 {added} 行，删除 {removed} 行",
  unchangedLines: "{count} 行未改动",
  jumpToLatest: "跳到最新",
  codeEditor: "代码编辑器",
  preview: "预览",
  source: "源代码",
  htmlPreview: "HTML 预览",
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
  searchEmoji: "搜索表情",
  emoji: "表情",
  noEmojiFound: "没有找到表情",
  skinTone: "肤色",
  matchCase: "区分大小写",
  noChanges: "没有改动",
  taskDone: "已完成：",
  taskToDo: "待办：",
  compacting: "正在压缩上下文",
  compacted: "已压缩上下文",
  compactionFailed: "上下文压缩失败",
  compactionFigures: "{before} → {after} Token",
  compactionPinned: "已固定",
  compactionKept: "原样保留",
  compactionSummarized: "已概括",
  compactionDropped: "已丢弃",
  subagents: "子 Agent",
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
