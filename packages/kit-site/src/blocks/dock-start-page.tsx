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
  ScrollArea,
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
    en: "Start page of an empty Dock",
    zh: "空 Dock 的起始页",
  },
  category: "chat",
  height: 640,
  replaces: "PenguinHarness DockPicker and LaunchGrid",
} as const

type AppId = "terminal" | "builtin-browser" | "workspace" | "tasks" | "memory" | "trace"

const apps: AppId[] = ["terminal", "builtin-browser", "workspace", "tasks", "memory", "trace"]

const copy = {
  en: {
    session: sessions.fixFlaky.title.en,
    body: `The agent edited ${changes.files} files and is waiting for you to approve a shell command.`,
    dock: "Side panel",
    open: "Open in the panel",
    newTab: "New tab",
    apps: { terminal: "Terminal", "builtin-browser": "Browser", workspace: "Files", tasks: "Tasks", memory: "Memory", trace: "Trace" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      "builtin-browser": "localhost:5173 is serving the app.",
      workspace: `${changes.files} files changed, ${changes.added} insertions, ${changes.removed} deletions`,
      tasks: "One task is running: pnpm test --watch",
      memory: "Ask about the retry budget before merging.",
      trace: "12 steps, 3 of them edits",
    } as Record<AppId, string>,
  },
  zh: {
    session: sessions.fixFlaky.title.zh,
    body: `Agent 改了 ${changes.files} 个文件，正在等你批准一条 shell 命令。`,
    dock: "侧边面板",
    open: "在面板中打开",
    newTab: "新标签页",
    apps: { terminal: "终端", "builtin-browser": "浏览器", workspace: "文件", tasks: "任务", memory: "记忆", trace: "Trace" } as Record<AppId, string>,
    bodies: {
      terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
      "builtin-browser": "localhost:5173 正在提供应用。",
      workspace: `${changes.files} 个文件有改动，新增 ${changes.added} 行，删除 ${changes.removed} 行`,
      tasks: "正在运行一个任务：pnpm test --watch",
      memory: "合并之前先问一下重试预算。",
      trace: "共 12 步，其中 3 步是编辑",
    } as Record<AppId, string>,
  },
}

function StartPage({ label, names, onOpen }: { label: string; names: Record<AppId, string>; onOpen: (id: AppId) => void }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <DestinationGrid aria-label={label} className="p-4">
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
    </ScrollArea>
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
        style={{ "--dock-size": side === "right" ? "24rem" : "20rem" } as React.CSSProperties}
      >
        <DockResizeHandle />
        <DockHeader>
          {tabs.length === 0 ? (
            <Text variant="caption" className="flex-1 truncate px-2">
              {t.open}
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
        {value === null ? <StartPage label={t.open} names={t.apps} onOpen={launch} /> : null}
        {tabs.map((id) => (
          <DockContent key={id} value={id} className="p-4 text-sm whitespace-pre-wrap">
            {t.bodies[id]}
          </DockContent>
        ))}
      </Dock>
    </main>
  )
}
