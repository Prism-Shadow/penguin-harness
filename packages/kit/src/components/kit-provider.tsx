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
  sidebar: "Sidebar",
  sidebarDescription: "Press Escape to close.",
  toggleSidebar: "Toggle sidebar",
  submit: "Submit",
  clear: "Clear",
  remove: "Remove",
  // Between items read aloud; `nameSeparator` between names on screen.
  listSeparator: ", ",
  usageBarSummary: "{label}: {parts}",
  // actions & forms build-out
  search: "Search",
  clearSearch: "Clear search",
  showPassword: "Show password",
  hidePassword: "Hide password",
  increment: "Increase",
  decrement: "Decrease",
  done: "Done",
  cancel: "Cancel",
  time: "Time",
  message: "Message",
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
  stepCompleted: "Completed",
  stepFailed: "Failed",
  find: "Find",
  qrCode: "QR code",
  qrCodeExpired: "QR code expired",
}

type KitStrings = Record<keyof typeof en, string>

const zh: KitStrings = {
  close: "关闭",
  closeToast: "关闭通知",
  notifications: "通知",
  loading: "加载中",
  somethingWentWrong: "出错了",
  sidebar: "侧边栏",
  sidebarDescription: "按 Esc 关闭。",
  toggleSidebar: "展开或收起侧边栏",
  submit: "提交",
  clear: "清除",
  remove: "移除",
  listSeparator: "，",
  usageBarSummary: "{label}：{parts}",
  // actions & forms build-out
  search: "搜索",
  clearSearch: "清除搜索",
  showPassword: "显示密码",
  hidePassword: "隐藏密码",
  increment: "增加",
  decrement: "减少",
  done: "完成",
  cancel: "取消",
  time: "时间",
  message: "消息",
  resizeSidebar: "调整侧边栏宽度",
  moreInfo: "说明",
  moreInfoAbout: "说明：{subject}",
  discardTitle: "放弃未保存的修改？",
  discardBody: "未保存的内容将丢失。",
  discardChanges: "放弃修改",
  keepEditing: "继续编辑",
  optional: "（可选）",
  allTabs: "全部标签页",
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
  stepCompleted: "已完成",
  stepFailed: "失败",

  find: "查找",
  qrCode: "二维码",
  qrCodeExpired: "二维码已过期",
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
