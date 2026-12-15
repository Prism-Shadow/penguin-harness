import * as React from "react"
import { HourglassIcon, Trash2Icon } from "lucide-react"

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { sessionAge, sessions, type Lang, type SessionId } from "./demo-data"

export const meta = {
  description: {
    en: "Cleanup review before anything is deleted",
    zh: "删除前的清理确认",
  },
  category: "lists",
  height: 760,
  replaces: "PenguinHarness ReviewList",
} as const

// Each worktree belongs to a session in the shared list (demo-data.ts): its project, when it last
// changed, and whether its session still runs or waits for an approval. A worktree whose session is
// running or waiting is in use: it gets the session's state and cannot be picked.
function worktree(key: string, id: SessionId, lang: Lang): Entry {
  const s = sessions[id]
  const age = sessionAge(s, lang, true)
  const time = lang === "zh" ? `${age}前` : `${age.replace(/ hr$/, " hours")} ago`
  return { key, title: branches[id] ?? id, meta: s.project, time, size: sizes[key], busy: s.status === "running" || s.status === "waiting" ? s.status : undefined }
}
const branches: Partial<Record<SessionId, string>> = {
  fixFlaky: "fix-flaky-e2e-session-list",
  migrate: "migrate-settings-forms-to-field",
  auditImporter: "audit-theme-pack-importer",
}
const sizes: Record<string, number> = { w1: 812e6, w2: 640e6, w3: 1.4e9 }

type Entry = { key: string; title: string; meta: string; time: string; size: number; busy?: "running" | "waiting"; state?: string }
type Group = { key: string; name: string; note?: string; items: Entry[] }

const copy = {
  en: {
    title: "Free up disk space",
    count: (n: number, size: string) => `${n} items, ${size}`,
    selectAll: "Select all",
    deselectAll: "Deselect all",
    busy: { running: "A session is running in this worktree.", waiting: "A session in this worktree is waiting for your approval." },
    states: { running: "Running", waiting: "Waiting" },
    selected: (n: number) => `${n} selected, `,
    delete: (n: number) => `Delete ${n} items`,
    groups: [
      {
        key: "worktrees",
        name: "Session worktrees",
        note: "Removing a worktree deletes its uncommitted changes. Branches stay.",
        items: [worktree("w1", "fixFlaky", "en"), worktree("w2", "migrate", "en"), worktree("w3", "auditImporter", "en")],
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
    count: (n: number, size: string) => `${n} 项，${size}`,
    selectAll: "全选",
    deselectAll: "取消全选",
    busy: { running: "有会话正在这个工作树里运行。", waiting: "这个工作树里有会话在等待审批。" },
    states: { running: "运行中", waiting: "等待中" },
    selected: (n: number) => `已选 ${n} 项，`,
    delete: (n: number) => `删除 ${n} 项`,
    groups: [
      {
        key: "worktrees",
        name: "会话工作树",
        note: "删除工作树会丢掉其中未提交的改动，分支会保留。",
        items: [worktree("w1", "fixFlaky", "zh"), worktree("w2", "migrate", "zh"), worktree("w3", "auditImporter", "zh")],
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
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(["w3", "c1"]))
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
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {groups.map((g) => {
            const choosable = g.items.filter((i) => !i.busy)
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
                        disabled={!!i.busy}
                        onCheckedChange={(on) => toggle(i.key, on)}
                      />
                    )
                    return (
                      <li key={i.key}>
                        <label
                          htmlFor={i.key}
                          className="hover:bg-muted/60 has-[:disabled]:hover:bg-transparent -mx-2 flex items-center gap-3 rounded-md px-2 py-2"
                        >
                          {i.busy ? (
                            <Tooltip>
                              <TooltipTrigger render={<span className="flex" />}>{box}</TooltipTrigger>
                              <TooltipContent>{t.busy[i.busy]}</TooltipContent>
                            </Tooltip>
                          ) : (
                            box
                          )}
                          {/* Names and paths are told apart by their ends, so both cut in the middle. The
                              badges lead the second line, where they share the text column's x. */}
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <Truncate
                              position={g.key === "worktrees" ? "middle" : "end"}
                              tail={i.title.length - i.title.lastIndexOf("-")}
                              className="text-sm font-medium"
                              title={i.title}
                            >
                              {i.title}
                            </Truncate>
                            <span className="flex min-w-0 items-center gap-2">
                              {i.state ? <Badge variant="secondary">{i.state}</Badge> : null}
                              {i.busy ? (
                                <Badge variant="outline">
                                  {i.busy === "running" ? <Spinner /> : <HourglassIcon className="text-warning" />}
                                  {t.states[i.busy]}
                                </Badge>
                              ) : null}
                              <Truncate position="middle" className="text-muted-foreground font-mono text-xs" title={i.meta}>
                                {i.meta}
                              </Truncate>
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
