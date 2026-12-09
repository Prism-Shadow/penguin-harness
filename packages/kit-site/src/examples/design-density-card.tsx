"use client"

import { Button, cn } from "@prismshadow/penguin-kit"

const rows = [
  { title: "Fix the flaky upload test", meta: "4 min" },
  { title: "Migrate the docs site", meta: "12 min" },
  { title: "Nightly dependency audit", meta: "12:40" },
]

const band = cn("bg-chart-1/15 pointer-events-none absolute")
const mark = cn("text-foreground text-[10px] leading-none font-medium tabular-nums")

/**
 * A card at the kit's density, redlined: the tinted bands are its 16px padding, the bracket is one
 * 36px row, and the mark between the buttons is their 8px gap.
 */
export function DesignDensityCard() {
  return (
    <div className="w-full max-w-sm pe-9">
      <div className="bg-card relative flex flex-col gap-2 rounded-xl p-4 ring-1 ring-foreground/10">
        <span aria-hidden className={`${band} inset-x-0 top-0 grid h-4 place-items-center rounded-t-xl`}>
          <span className={mark}>16</span>
        </span>
        <span aria-hidden className={`${band} inset-x-0 bottom-0 h-4 rounded-b-xl`} />
        <span aria-hidden className={`${band} inset-y-4 left-0 grid w-4 place-items-center`}>
          <span className={mark}>16</span>
        </span>
        <span aria-hidden className={`${band} inset-y-4 right-0 w-4`} />
        <ul className="divide-y">
          {rows.map((r, i) => (
            <li key={r.title} className="relative flex h-9 items-center justify-between gap-3 text-sm">
              <span className="truncate">{r.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{r.meta}</span>
              {i === 0 ? (
                <span aria-hidden className="absolute inset-y-0 left-[calc(100%+1.375rem)] flex items-center gap-1">
                  <span className="border-chart-1 h-full w-1.5 border-y border-r" />
                  <span className={mark}>36</span>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline">
            Archive all
          </Button>
          <span className="relative flex">
            <span aria-hidden className={`${band} inset-y-0 right-full w-2`} />
            <span aria-hidden className={`${mark} absolute top-[calc(100%+0.25rem)] right-full w-2 text-center`}>8</span>
            <Button>New session</Button>
          </span>
        </div>
      </div>
    </div>
  )
}
