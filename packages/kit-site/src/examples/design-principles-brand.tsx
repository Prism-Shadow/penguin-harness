"use client"

import { Button } from "@prismshadow/penguin-kit"

/** The same header row in English and in Chinese; the Chinese page's copy swaps the two. */
const rows = [
  { title: "3 agents running", action: "New agent" },
  { title: "3 个 Agent 正在运行", action: "新建 Agent" },
]

/** A pin; the number is the principle it shows. */
function Pin({ n, className }: { n: number; className: string }) {
  return (
    <span
      aria-hidden
      className={`bg-foreground text-background absolute grid size-4 place-items-center rounded-full text-[10px] font-medium tabular-nums ${className}`}
    >
      {n}
    </span>
  )
}

/** A frame's label names its language, whichever row the page's copy put in it. */
const languageName = (zh: boolean) => (zh ? "中文" : "English")

export function DesignPrinciplesBrand() {
  return (
    <div className="relative flex w-full max-w-md flex-col gap-3 pe-10">
      {rows.map((r, i) => {
        const zh = /[\u4e00-\u9fff]/.test(r.title)
        // Each language is its own view, so each has one gold button.
        return (
          <figure key={i} lang={zh ? "zh-CN" : "en"} className="relative flex flex-col gap-2 rounded-xl border p-3">
            <figcaption className="text-muted-foreground text-xs">{languageName(zh)}</figcaption>
            <div className="flex items-center gap-2">
              <img src="/penguin-logo.svg" alt="" className="size-5 rounded-[5px]" />
              <span className="min-w-0 text-sm font-medium">{r.title}</span>
              <Button size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90 ms-auto">
                {r.action}
              </Button>
            </div>
            {i === 0 ? <Pin n={4} className="top-1/2 left-[calc(100%+0.5rem)] -translate-y-1/2" /> : null}
          </figure>
        )
      })}
      {/* 5 brackets both views: one layout, two languages. */}
      <span aria-hidden className="absolute inset-y-6 right-1.5 w-2 rounded-r-sm border-y border-r" />
      <Pin n={5} className="top-1/2 right-0 -translate-y-1/2" />
    </div>
  )
}
