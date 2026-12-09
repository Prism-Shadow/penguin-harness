import * as React from "react"
import { Trash2Icon } from "lucide-react"

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A cleanup review: what a cleanup would delete, grouped, sized and checked before anything goes.",
    zh: "清理确认：一次清理将删除的内容，分组列出大小，逐项勾选后再删除。",
  },
  category: "lists",
  height: 760,
  replaces: "PenguinHarness ReviewList",
} as const

type Entry = { key: string; title: string; meta: string; time: string; size: number; running?: boolean; state?: string }
type Group = { key: string; name: string; note?: string; items: Entry[] }

const copy = {
  en: {
    title: "Free up disk space",
    lead: "Check what to delete. Nothing is removed until you confirm.",
    count: (n: number, size: string) => `${n} items, ${size}`,
    selectAll: "Select all",
    deselectAll: "Deselect all",
    busy: "A session is running in this worktree.",
    running: "Running",
    selected: (n: number) => `${n} selected, `,
    delete: (n: number) => `Delete ${n} items`,
    groups: [
      {
        key: "worktrees",
        name: "Session worktrees",
        note: "Removing a worktree deletes its uncommitted changes. Branches stay.",
        items: [
          { key: "w1", title: "fix-flaky-e2e-session-list", meta: "penguin-harness", time: "3 days ago", size: 812e6 },
          { key: "w2", title: "migrate-settings-forms-to-field", meta: "penguin-harness", time: "2 hours ago", size: 640e6, running: true },
          { key: "w3", title: "audit-theme-pack-importer", meta: "theme-pack", time: "2 weeks ago", size: 1.4e9, state: "Merged" },
        ],
      },
      {
        key: "caches",
        name: "Caches",
        items: [
          { key: "c1", title: "Model download cache", meta: "~/Library/Caches/PenguinHarness/models", time: "Yesterday", size: 3.2e9 },
          { key: "c2", title: "Screenshot cache", meta: "~/Library/Caches/PenguinHarness/shots", time: "Today", size: 96e6 },
        ],
      },
    ] as Group[],
  },
  zh: {
    title: "释放磁盘空间",
    lead: "勾选要删除的内容。确认之前什么都不会删。",
    count: (n: number, size: string) => `${n} 项，${size}`,
    selectAll: "全选",
    deselectAll: "取消全选",
    busy: "有会话正在这个工作树里运行。",
    running: "运行中",
    selected: (n: number) => `已选 ${n} 项，`,
    delete: (n: number) => `删除 ${n} 项`,
    groups: [
      {
        key: "worktrees",
        name: "会话工作树",
        note: "删除工作树会丢掉其中未提交的改动，分支会保留。",
        items: [
          { key: "w1", title: "fix-flaky-e2e-session-list", meta: "penguin-harness", time: "3 天前", size: 812e6 },
          { key: "w2", title: "migrate-settings-forms-to-field", meta: "penguin-harness", time: "2 小时前", size: 640e6, running: true },
          { key: "w3", title: "audit-theme-pack-importer", meta: "theme-pack", time: "2 周前", size: 1.4e9, state: "已合并" },
        ],
      },
      {
        key: "caches",
        name: "缓存",
        items: [
          { key: "c1", title: "模型下载缓存", meta: "~/Library/Caches/PenguinHarness/models", time: "昨天", size: 3.2e9 },
          { key: "c2", title: "截图缓存", meta: "~/Library/Caches/PenguinHarness/shots", time: "今天", size: 96e6 },
        ],
      },
    ] as Group[],
  },
}

const fmt = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`)

export default function CleanupReview() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const groups = t.groups
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(["w1", "w3", "c1"]))
  const all = groups.flatMap((g) => g.items)
  const total = all.filter((i) => selected.has(i.key)).reduce((n, i) => n + i.size, 0)

  const toggle = (key: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })

  return (
    <main className="flex min-h-svh items-start justify-center p-4 sm:p-10">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>
            <h1>{t.title}</h1>
          </CardTitle>
          <CardDescription>{t.lead}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {groups.map((g) => {
            const choosable = g.items.filter((i) => !i.running)
            const allOn = choosable.every((i) => selected.has(i.key))
            const size = g.items.reduce((n, i) => n + i.size, 0)
            return (
              <section key={g.key} aria-label={g.name}>
                <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2">
                  <h3 className="text-sm font-medium">{g.name}</h3>
                  <span className="text-muted-foreground text-sm">
                    {t.count(g.items.length, fmt(size))}
                  </span>
                  <Button
                    variant="link"
                    size="sm"
                    className="ml-auto h-auto px-0"
                    onClick={() => choosable.forEach((i) => toggle(i.key, !allOn))}
                  >
                    {allOn ? t.deselectAll : t.selectAll}
                  </Button>
                </header>
                {g.note ? <p className="text-muted-foreground mt-2 text-sm text-pretty">{g.note}</p> : null}
                <ul className="mt-1 flex flex-col">
                  {g.items.map((i) => {
                    const box = (
                      <Checkbox
                        id={i.key}
                        checked={selected.has(i.key)}
                        disabled={i.running}
                        onCheckedChange={(on) => toggle(i.key, on)}
                      />
                    )
                    return (
                      <li key={i.key}>
                        <label
                          htmlFor={i.key}
                          className="hover:bg-muted/60 has-[:disabled]:hover:bg-transparent -mx-2 flex items-center gap-3 rounded-md px-2 py-2"
                        >
                          {i.running ? (
                            <Tooltip>
                              <TooltipTrigger render={<span className="flex" />}>{box}</TooltipTrigger>
                              <TooltipContent>{t.busy}</TooltipContent>
                            </Tooltip>
                          ) : (
                            box
                          )}
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="min-w-16 flex-1 truncate text-sm font-medium" title={i.title}>
                                {i.title}
                              </span>
                              {i.state ? <Badge variant="secondary">{i.state}</Badge> : null}
                              {i.running ? (
                                <Badge variant="outline">
                                  <Spinner />
                                  {t.running}
                                </Badge>
                              ) : null}
                            </span>
                            <span className="text-muted-foreground truncate font-mono text-xs" title={i.meta}>
                              {i.meta}
                            </span>
                          </span>
                          <span className="text-muted-foreground flex shrink-0 flex-col items-end text-xs">
                            <span className="text-foreground text-sm tabular-nums">{fmt(i.size)}</span>
                            {i.time}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </CardContent>
        <CardFooter className="justify-between gap-3 border-t">
          <p className="text-muted-foreground text-sm">
            {t.selected(selected.size)}
            <span className="text-foreground font-medium">{fmt(total)}</span>
          </p>
          <Button variant="destructive" disabled={selected.size === 0}>
            <Trash2Icon />
            {t.delete(selected.size)}
          </Button>
        </CardFooter>
      </Card>
    </main>
  )
}
