import * as React from "react"
import { PanelRightIcon, PlusIcon } from "lucide-react"

import {
  AppIcon,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderTitle,
  cn,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  Text,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useIsMobile,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { sessionChanges, sessions } from "./demo-data"

const changes = sessionChanges(sessions.fixFlaky)

export const meta = {
  description: {
    en: "The side panel before anything is open in it",
    zh: "侧边面板还没有打开内容时的启动页",
  },
  category: "chat",
  height: 640,
  replaces: "The Web App's dock start page (library/session/src/web/dock/dock-start-page.tsx)",
} as const

type AppId = "terminal" | "workspace" | "memory" | "trace" | "schedules" | "builtin-browser"

const apps: AppId[] = ["terminal", "workspace", "memory", "trace", "schedules", "builtin-browser"]

const copy = {
  en: {
    session: sessions.fixFlaky.title.en,
    body: `The agent edited ${changes.files} files and is waiting for you to approve a shell command.`,
    dock: "Side panel",
    start: "Start page",
    newTab: "New tab",
    apps: { terminal: "Terminal", workspace: "Files", memory: "Memory", trace: "Traces", schedules: "Scheduled tasks", "builtin-browser": "Browser" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      "builtin-browser": "localhost:5173 is serving the app.",
      workspace: `${changes.files} files changed, ${changes.added} insertions, ${changes.removed} deletions`,
      schedules: "Nightly dependency audit runs at 02:00.",
      memory: "Ask about the retry budget before merging.",
      trace: "12 steps, 3 of them edits",
    } as Record<AppId, string>,
  },
  zh: {
    session: sessions.fixFlaky.title.zh,
    body: `Agent 改了 ${changes.files} 个文件，正在等你批准一条 shell 命令。`,
    dock: "侧边面板",
    start: "启动页",
    newTab: "新标签页",
    apps: { terminal: "命令行终端", workspace: "文件浏览", memory: "记忆", trace: "Trace 观测", schedules: "定时任务", "builtin-browser": "浏览器" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      "builtin-browser": "localhost:5173 正在提供应用。",
      workspace: `${changes.files} 个文件有改动，新增 ${changes.added} 行，删除 ${changes.removed} 行`,
      schedules: "每晚依赖审计在 02:00 运行。",
      memory: "合并之前先问一下重试预算。",
      trace: "共 12 步，其中 3 步是编辑",
    } as Record<AppId, string>,
  },
}

function StartPage({ label, names, onOpen }: { label: string; names: Record<AppId, string>; onOpen: (id: AppId) => void }) {
  return (
    // In the middle of the panel, and scrolled from the top once the panel is too low for them.
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <DestinationGrid aria-label={label} className="m-auto w-full p-4">
        {apps.map((app) => (
          <DestinationItem key={app}>
            <DestinationCard onClick={() => onOpen(app)}>
              <DestinationCardTitle>{names[app]}</DestinationCardTitle>
              <DestinationCardIcon>
                <AppIcon app={app} size={40} />
              </DestinationCardIcon>
            </DestinationCard>
          </DestinationItem>
        ))}
      </DestinationGrid>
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
    <main className={cn("flex h-svh overflow-hidden", side === "bottom" ? "flex-col" : "flex-row")}>
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader>
          <ChatHeaderContent>
            <ChatHeaderTitle>{t.session}</ChatHeaderTitle>
          </ChatHeaderContent>
          <ChatHeaderActions>
            <Tooltip>
              <TooltipTrigger render={<Toggle size="sm" aria-label={t.dock} pressed={open} onPressedChange={setOpen} />}>
                <PanelRightIcon />
              </TooltipTrigger>
              <TooltipContent>{t.dock}</TooltipContent>
            </Tooltip>
          </ChatHeaderActions>
        </ChatHeader>
        <p className="flex-1 p-4 text-sm text-pretty text-muted-foreground">{t.body}</p>
      </div>
      <Dock
        side={side}
        open={open}
        onOpenChange={setOpen}
        value={value}
        onValueChange={(v) => setValue(v as AppId)}
        style={{ "--dock-size": side === "right" ? "26rem" : "24rem" } as React.CSSProperties}
      >
        <DockResizeHandle />
        <DockHeader>
          {tabs.length === 0 ? (
            <Text variant="caption" className="flex-1 truncate px-2">
              {t.start}
            </Text>
          ) : null}
          <DockTabList>
            {tabs.map((id) => (
              <DockTab key={id} value={id} onClose={() => close(id)}>
                <AppIcon app={id} size={16} />
                {t.apps[id]}
              </DockTab>
            ))}
          </DockTabList>
          <DockActions>
            {value !== null ? (
              <Button variant="ghost" size="icon-xs" aria-label={t.newTab} onClick={() => setValue(null)}>
                <PlusIcon />
              </Button>
            ) : null}
            <DockClose />
          </DockActions>
        </DockHeader>
        {value === null ? <StartPage label={t.start} names={t.apps} onOpen={launch} /> : null}
        {tabs.map((id) => (
          <DockContent key={id} value={id} className="p-4 text-sm whitespace-pre-wrap">
            {t.bodies[id]}
          </DockContent>
        ))}
      </Dock>
    </main>
  )
}
