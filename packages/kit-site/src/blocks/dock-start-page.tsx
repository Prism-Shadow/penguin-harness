import * as React from "react"
import {
  FileDiffIcon,
  FolderTreeIcon,
  GlobeIcon,
  NotebookPenIcon,
  PanelRightIcon,
  PlusIcon,
  ScrollTextIcon,
  SquareTerminalIcon,
  type LucideIcon,
} from "lucide-react"

import {
  Button,
  ChatHeader,
  ChatHeaderActions,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useIsMobile,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { sessionChanges, sessions } from "./demo-data"

// The waiting session and its changes (demo-data.ts): the same files the bento's Review card lists.
const changes = sessionChanges(sessions.fixFlaky)

export const meta = {
  description: {
    en: "Start page of an empty Dock",
    zh: "空 Dock 的起始页",
  },
  category: "chat",
  height: 640,
  replaces: "PenguinHarness DockPicker and LaunchGrid",
} as const

type AppId = "terminal" | "browser" | "files" | "diff" | "logs" | "notes"

const apps: { id: AppId; icon: LucideIcon }[] = [
  { id: "terminal", icon: SquareTerminalIcon },
  { id: "browser", icon: GlobeIcon },
  { id: "files", icon: FolderTreeIcon },
  { id: "diff", icon: FileDiffIcon },
  { id: "logs", icon: ScrollTextIcon },
  { id: "notes", icon: NotebookPenIcon },
]

const copy = {
  en: {
    session: sessions.fixFlaky.title.en,
    body: `The agent edited ${changes.files} files and is waiting for you to approve a shell command.`,
    dock: "Side panel",
    open: "Open in the panel",
    newTab: "New tab",
    apps: { terminal: "Terminal", browser: "Browser", files: "Files", diff: "Changes", logs: "Server logs", notes: "Scratchpad" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      browser: "localhost:5173 is serving the app.",
      files: "packages/kit/src — 112 files",
      diff: `${changes.files} files changed, ${changes.added} insertions, ${changes.removed} deletions`,
      logs: "[09:12:03] server listening on :7400",
      notes: "Ask about the retry budget before merging.",
    } as Record<AppId, string>,
  },
  zh: {
    session: sessions.fixFlaky.title.zh,
    body: `Agent 改了 ${changes.files} 个文件，正在等你批准一条 shell 命令。`,
    dock: "侧边面板",
    open: "在面板中打开",
    newTab: "新标签页",
    apps: { terminal: "终端", browser: "浏览器", files: "文件", diff: "改动", logs: "服务器日志", notes: "便笺" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      browser: "localhost:5173 正在提供应用。",
      files: "packages/kit/src — 112 个文件",
      diff: `${changes.files} 个文件有改动，新增 ${changes.added} 行，删除 ${changes.removed} 行`,
      logs: "[09:12:03] server listening on :7400",
      notes: "合并之前先问一下重试预算。",
    } as Record<AppId, string>,
  },
}

/**
 * The start page: a launch tile per app. A tall dock (the side panel) stacks each icon over its
 * name; a short band (the bottom dock on a phone) sets them side by side in rows.
 */
function StartPage({ label, names, onOpen, rows }: { label: string; names: Record<AppId, string>; onOpen: (id: AppId) => void; rows: boolean }) {
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <ul
        aria-label={label}
        className={cn(
          "m-auto grid w-full gap-1",
          rows ? "grid-cols-2 p-3 sm:grid-cols-3" : "max-w-80 grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] px-3 py-6"
        )}
      >
        {apps.map((app) => (
          <li key={app.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onOpen(app.id)}
              className={cn(
                "hover:bg-muted flex w-full rounded-lg transition-colors select-none",
                "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                rows ? "items-center gap-2.5 px-2 py-1.5 text-start" : "flex-col items-center gap-2 px-1 py-2 text-center"
              )}
            >
              <span
                className={cn(
                  "bg-card text-foreground flex shrink-0 items-center justify-center rounded-xl border shadow-xs",
                  rows ? "size-8 rounded-lg [&_svg]:size-4" : "size-11 [&_svg]:size-5"
                )}
              >
                <app.icon />
              </span>
              <span className={cn("text-sm", rows ? "min-w-0 flex-1 truncate" : "line-clamp-2 w-full leading-snug wrap-break-word")}>
                {names[app.id]}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function DockStartPage() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const isMobile = useIsMobile()
  const [open, setOpen] = React.useState(true)
  const [tabs, setTabs] = React.useState<AppId[]>([])
  const [value, setValue] = React.useState<AppId | null>(null)

  function launch(id: AppId) {
    setTabs((ts) => (ts.includes(id) ? ts : [...ts, id]))
    setValue(id)
  }

  function close(id: AppId) {
    const rest = tabs.filter((x) => x !== id)
    setTabs(rest)
    if (value === id) setValue(rest[rest.length - 1] ?? null)
  }

  const side = isMobile ? "bottom" : "right"

  return (
    <main className="flex h-svh flex-col p-3 sm:p-6">
      <div className={cn("bg-card flex min-h-0 flex-1 overflow-hidden rounded-xl border shadow-sm", side === "bottom" ? "flex-col" : "flex-row")}>
        <div className="flex min-w-0 flex-1 flex-col">
          {/* ChatHeader is as tall as the dock's header (--pane-header-height), so the two rules
              meet on one line at the seam. It sits on the card here, not on the canvas. */}
          <ChatHeader className="bg-transparent px-3">
            <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{t.session}</h1>
            <ChatHeaderActions>
              <Tooltip>
                <TooltipTrigger render={<Toggle size="sm" aria-label={t.dock} pressed={open} onPressedChange={setOpen} />}>
                  <PanelRightIcon />
                </TooltipTrigger>
                <TooltipContent>{t.dock}</TooltipContent>
              </Tooltip>
            </ChatHeaderActions>
          </ChatHeader>
          <p className="text-muted-foreground flex-1 p-4 text-sm text-pretty">{t.body}</p>
        </div>
        <Dock
          side={side}
          open={open}
          onOpenChange={setOpen}
          value={value}
          onValueChange={(v) => setValue(v as AppId)}
          className={side === "right" ? "border-s" : "border-t"}
          style={{ "--dock-size": side === "right" ? "22rem" : "15rem" } as React.CSSProperties}
        >
          <DockResizeHandle />
          <DockHeader>
            {tabs.length === 0 ? (
              <span className="text-muted-foreground min-w-0 flex-1 truncate px-1.5 text-xs font-medium">{t.open}</span>
            ) : null}
            <DockTabList>
              {tabs.map((id) => {
                const Icon = apps.find((a) => a.id === id)!.icon
                return (
                  <DockTab key={id} value={id} onClose={() => close(id)}>
                    <Icon />
                    {t.apps[id]}
                  </DockTab>
                )
              })}
            </DockTabList>
            <DockActions>
              {tabs.length > 0 ? (
                <Button variant="ghost" size="icon-xs" aria-label={t.newTab} onClick={() => setValue(null)}>
                  <PlusIcon />
                </Button>
              ) : null}
              <DockClose />
            </DockActions>
          </DockHeader>
          {tabs.length === 0 || value === null ? (
            <StartPage label={t.open} names={t.apps} onOpen={launch} rows={side === "bottom"} />
          ) : null}
          {tabs.map((id) => (
            <DockContent key={id} value={id} className="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {t.bodies[id]}
            </DockContent>
          ))}
        </Dock>
      </div>
    </main>
  )
}
