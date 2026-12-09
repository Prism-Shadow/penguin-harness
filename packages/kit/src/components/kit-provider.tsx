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
  // content build-out
  /** Name of a Mermaid diagram. */
  diagram: string
  /** Shown over a diagram's source when Mermaid cannot draw it and gives no message. */
  diagramError: string
  /** Name of a citation marker; `{marker}` is replaced by its number or label. */
  citationSource: string
  /** FindField: the input's placeholder and name. */
  find: string
  previousMatch: string
  nextMatch: string
  closeFind: string
  /** FindField: no match for the query. */
  noResults: string
  /** FindField: the counter read aloud; `{index}` and `{count}` are replaced. */
  matchCount: string
  /** Diff: the change summary read aloud; `{added}` and `{removed}` are replaced. */
  diffStat: string
  /** Diff: a fold of unchanged lines; `{count}` is replaced. */
  unchangedLines: string
  /** LogView: the button that scrolls back to the newest line and follows it again. */
  jumpToLatest: string
  codeEditor: string
  /** HtmlPreview: the two views and the frame's name. */
  preview: string
  source: string
  htmlPreview: string
  qrCode: string
  qrCodeExpired: string
  refresh: string
  /** Video controls. */
  play: string
  pause: string
  mute: string
  unmute: string
  volume: string
  seek: string
  fullscreen: string
  exitFullscreen: string
  playbackSpeed: string
  videoError: string
  /** EmojiPicker. */
  searchEmoji: string
  noEmojiFound: string
  skinTone: string
  /** ClampedText. */
  expandText: string
  collapseText: string
  matchCase: string
  /** Diff: two identical texts. */
  noChanges: string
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
  // content build-out
  diagram: "Diagram",
  diagramError: "The diagram could not be drawn",
  citationSource: "Source {marker}",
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
  refresh: "Refresh",
  play: "Play",
  pause: "Pause",
  mute: "Mute",
  unmute: "Unmute",
  volume: "Volume",
  seek: "Seek",
  fullscreen: "Full screen",
  exitFullscreen: "Exit full screen",
  playbackSpeed: "Playback speed",
  videoError: "The video could not be played",
  searchEmoji: "Search emoji",
  noEmojiFound: "No emoji found",
  skinTone: "Skin tone",
  expandText: "Expand",
  collapseText: "Collapse",
  matchCase: "Match case",
  noChanges: "No changes",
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
  // content build-out
  diagram: "图表",
  diagramError: "图表无法绘制",
  citationSource: "来源 {marker}",
  find: "查找",
  previousMatch: "上一个匹配项",
  nextMatch: "下一个匹配项",
  closeFind: "关闭查找",
  noResults: "无结果",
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
  refresh: "刷新",
  play: "播放",
  pause: "暂停",
  mute: "静音",
  unmute: "取消静音",
  volume: "音量",
  seek: "播放进度",
  fullscreen: "全屏",
  exitFullscreen: "退出全屏",
  playbackSpeed: "播放速度",
  videoError: "视频无法播放",
  searchEmoji: "搜索表情",
  noEmojiFound: "没有找到表情",
  skinTone: "肤色",
  expandText: "展开",
  collapseText: "收起",
  matchCase: "区分大小写",
  noChanges: "没有改动",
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
