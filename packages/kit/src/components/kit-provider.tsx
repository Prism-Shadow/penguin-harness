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
  // app shell build-out
  /** TitleBar window controls. */
  minimizeWindow: string
  maximizeWindow: string
  restoreWindow: string
  closeWindow: string
  /** SidebarResizeHandle's accessible name. */
  resizeSidebar: string
  /** DockTab's close button, followed by the tab's text: "Close tab: README.md". */
  closeTab: string
  /** FloatingPanel's resize grip. */
  resizePanel: string
  /** FloatingBall's × that tucks the ball into the edge. */
  hideToEdge: string
  /** The handle a tucked FloatingBall leaves on its edge. */
  showFloatingBall: string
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
  // app shell build-out
  minimizeWindow: "Minimize",
  maximizeWindow: "Maximize",
  restoreWindow: "Restore",
  closeWindow: "Close window",
  resizeSidebar: "Resize sidebar",
  closeTab: "Close tab",
  resizePanel: "Resize panel",
  hideToEdge: "Hide to edge",
  showFloatingBall: "Show",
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
  // app shell build-out
  minimizeWindow: "最小化",
  maximizeWindow: "最大化",
  restoreWindow: "还原",
  closeWindow: "关闭窗口",
  resizeSidebar: "调整侧边栏宽度",
  closeTab: "关闭标签页",
  resizePanel: "调整面板大小",
  hideToEdge: "收到边缘",
  showFloatingBall: "显示",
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
