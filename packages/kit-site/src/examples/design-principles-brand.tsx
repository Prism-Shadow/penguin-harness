"use client"

import { Button } from "@prismshadow/penguin-kit"

/** The same header row in English and in Chinese; the Chinese page's copy swaps the two. */
const rows = [
  { title: "3 agents running", action: "New agent" },
  { title: "3 个 Agent 正在运行", action: "新建 Agent" },
]

/** A window's label names its language, whichever row the page's copy put in it. */
const languageName = (zh: boolean) => (zh ? "中文" : "English")

/** A pin; the number is the principle it shows. */
function Pin({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      className="bg-foreground text-background ms-auto grid size-4 place-items-center rounded-full text-[10px] font-medium tabular-nums"
    >
      {n}
    </span>
  )
}

/**
 * Two small windows, one per language, each its own view with one gold button. The pins in the
 * title bars: 4, the brand's gold; 5, the same layout in both languages.
 */
export function DesignPrinciplesBrand() {
  return (
    <div className="grid w-full max-w-xl gap-4 sm:grid-cols-2">
      {rows.map((r, i) => {
        const zh = /[一-鿿]/.test(r.title)
        return (
          <figure key={i} lang={zh ? "zh-CN" : "en"} className="bg-background overflow-hidden rounded-lg border">
            <figcaption className="bg-muted text-muted-foreground flex h-7 items-center gap-2 border-b px-3 text-xs">
              {languageName(zh)}
              <Pin n={i === 0 ? 4 : 5} />
            </figcaption>
            <div className="flex items-center gap-2 p-3">
              <img src="/penguin-logo.svg" alt="" className="size-5 shrink-0 rounded-[5px]" />
              <span className="min-w-0 text-sm font-medium">{r.title}</span>
              <Button size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90 ms-auto shrink-0">
                {r.action}
              </Button>
            </div>
          </figure>
        )
      })}
    </div>
  )
}
