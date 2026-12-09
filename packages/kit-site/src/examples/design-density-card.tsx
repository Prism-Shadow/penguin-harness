"use client"

import { Button, cn } from "@prismshadow/penguin-kit"

const rows = [
  { title: "Fix the flaky upload test", meta: "4 min" },
  { title: "Migrate the docs site", meta: "12 min" },
  { title: "Nightly dependency audit", meta: "12:40" },
]

/** A redline band: a hatch in the focus-ring hue, with no solid fill, so it reads as a mark, not a surface. */
const band = cn(
  "pointer-events-none absolute bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--ring)_45%,transparent)_0_1px,transparent_1px_5px)]"
)
/** A measurement, on a plate of the card color so no hatch line runs through the digits. */
const mark = cn("bg-card text-foreground rounded-sm px-1 py-0.5 text-[10px] leading-none font-medium tabular-nums")

/**
 * A card at the kit's density, redlined: the hatched bands are its 16px padding, the bracket is one
 * 36px row, and the 8 in the gap between the buttons is that gap.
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
                  <span className="border-ring h-full w-1.5 border-y border-r" />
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
            <span aria-hidden className={`${band} inset-y-0 right-full grid w-2 place-items-center`}>
              <span className="bg-card text-foreground py-0.5 text-[10px] leading-none font-medium tabular-nums">8</span>
            </span>
            <Button>New session</Button>
          </span>
        </div>
      </div>
    </div>
  )
}
