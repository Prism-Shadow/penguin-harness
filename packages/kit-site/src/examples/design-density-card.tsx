"use client"

import { Button } from "@prismshadow/penguin-kit"

const rows = [
  { title: "Fix the flaky upload test", meta: "4 min" },
  { title: "Migrate the docs site", meta: "12 min" },
  { title: "Nightly dependency audit", meta: "12:40" },
]

/**
 * A card at the kit's density, measured: the dashed line is the edge of its 16px padding, the rows
 * are 36px, and the buttons sit 8px apart.
 */
export function DesignDensityCard() {
  return (
    <figure className="flex w-full max-w-sm flex-col gap-3">
      <div className="bg-card relative flex flex-col gap-2 rounded-xl p-4 ring-1 ring-foreground/10">
        <span aria-hidden className="border-muted-foreground/40 pointer-events-none absolute inset-4 rounded-sm border border-dashed" />
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.title} className="flex h-9 items-center justify-between gap-3 text-sm">
              <span className="truncate">{r.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{r.meta}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline">Archive all</Button>
          <Button>New session</Button>
        </div>
      </div>
      <figcaption className="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs tabular-nums">
        <span>16px padding</span>
        <span>36px rows</span>
        <span>8px between buttons</span>
      </figcaption>
    </figure>
  )
}
