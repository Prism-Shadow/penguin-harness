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
  // data display build-out
  /** StatusIcon and StatusMark words, also each icon's default accessible name. */
  statusRunning: string
  statusPending: string
  statusSuccess: string
  statusWarning: string
  statusError: string
  statusStopped: string
  statusIdle: string
  /** ClampedText's toggle. */
  showMore: string
  showLess: string
  /** Image's fallback when its source fails to load. */
  imageError: string
  /** Name of the button that opens an image larger, and of the lightbox dialog. */
  viewImage: string
  /** Toc's default heading and landmark name. */
  onThisPage: string
  /** Citation marker's accessible name; `{index}` is replaced. */
  citationSource: string
  openSource: string
  /** SortableList's drag handle, and its screen reader announcements. `{item}`, `{position}` and `{count}` are replaced. */
  dragToReorder: string
  sortableGrabbed: string
  sortableMoved: string
  sortableDropped: string
  sortableCanceled: string
  /** Stepper's sr-only state of a finished or failed step. */
  stepCompleted: string
  stepFailed: string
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
  // data display build-out
  statusRunning: "Running",
  statusPending: "Waiting",
  statusSuccess: "Done",
  statusWarning: "Needs attention",
  statusError: "Failed",
  statusStopped: "Stopped",
  statusIdle: "Not started",
  showMore: "Show more",
  showLess: "Show less",
  imageError: "Image failed to load",
  viewImage: "View image",
  onThisPage: "On this page",
  citationSource: "Source {index}",
  openSource: "Open source",
  dragToReorder: "Drag to reorder",
  sortableGrabbed: "Picked up {item}. Use the arrow keys to move it, Space to drop it, Escape to cancel.",
  sortableMoved: "{item} moved to position {position} of {count}.",
  sortableDropped: "{item} dropped at position {position} of {count}.",
  sortableCanceled: "Reorder canceled. {item} is back at position {position}.",
  stepCompleted: "Completed",
  stepFailed: "Failed",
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
  // data display build-out
  statusRunning: "运行中",
  statusPending: "等待中",
  statusSuccess: "已完成",
  statusWarning: "需要处理",
  statusError: "失败",
  statusStopped: "已停止",
  statusIdle: "未开始",
  showMore: "展开",
  showLess: "收起",
  imageError: "图片加载失败",
  viewImage: "查看图片",
  onThisPage: "本页内容",
  citationSource: "来源 {index}",
  openSource: "打开来源",
  dragToReorder: "拖动以排序",
  sortableGrabbed: "已拿起{item}。用方向键移动，按空格键放下，按 Esc 取消。",
  sortableMoved: "{item}已移到第 {position} 位，共 {count} 项。",
  sortableDropped: "{item}已放在第 {position} 位，共 {count} 项。",
  sortableCanceled: "已取消排序。{item}回到第 {position} 位。",
  stepCompleted: "已完成",
  stepFailed: "失败",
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
