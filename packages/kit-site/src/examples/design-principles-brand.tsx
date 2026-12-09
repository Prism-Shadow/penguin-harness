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

export function DesignPrinciplesBrand() {
  return (
    <div className="relative flex w-full max-w-md flex-col gap-3 pe-10">
      {rows.map((r, i) => (
        <div
          key={i}
          lang={/[一-鿿]/.test(r.title) ? "zh-CN" : "en"}
          className="relative flex min-h-12 items-center gap-2 rounded-xl border px-3"
        >
          <img src="/penguin-logo.svg" alt="" className="size-5 rounded-[5px]" />
          <span className="min-w-0 text-sm font-medium">{r.title}</span>
          <Button size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90 ms-auto">{r.action}</Button>
          {i === 0 ? <Pin n={4} className="top-1/2 left-[calc(100%+0.5rem)] -translate-y-1/2" /> : null}
        </div>
      ))}
      {/* 5 brackets both rows: one layout, two languages. */}
      <span aria-hidden className="absolute inset-y-3 right-1.5 w-2 rounded-r-sm border-y border-r" />
      <Pin n={5} className="top-1/2 right-0 -translate-y-1/2" />
    </div>
  )
}
