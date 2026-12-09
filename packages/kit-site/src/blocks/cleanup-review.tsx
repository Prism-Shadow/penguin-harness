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

const groups: Group[] = [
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
]

const fmt = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`)

export default function CleanupReview() {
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
            <h1>Free up disk space</h1>
          </CardTitle>
          <CardDescription>Check what to delete. Nothing is removed until you confirm.</CardDescription>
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
                    {g.items.length} items, {fmt(size)}
                  </span>
                  <Button
                    variant="link"
                    size="sm"
                    className="ml-auto h-auto px-0"
                    onClick={() => choosable.forEach((i) => toggle(i.key, !allOn))}
                  >
                    {allOn ? "Deselect all" : "Select all"}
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
                              <TooltipContent>A session is running in this worktree.</TooltipContent>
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
                                  Running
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
            {selected.size} selected, <span className="text-foreground font-medium">{fmt(total)}</span>
          </p>
          <Button variant="destructive" disabled={selected.size === 0}>
            <Trash2Icon />
            Delete {selected.size} items
          </Button>
        </CardFooter>
      </Card>
    </main>
  )
}
