"use client"

import { Button, Card, CardContent, cn } from "@prismshadow/penguin-kit"

import { useSpacingUnit } from "../site/sizes"

const rows = [
  { title: "Fix flaky e2e test", meta: "8 min" },
  { title: "Migrate settings forms", meta: "14 min" },
  { title: "Draft release notes", meta: "10:16" },
]

/** A redline band: a hatch in the focus-ring hue, with no solid fill, so it reads as a mark, not a surface. */
const band = cn(
  // ui-allow hand-color: a hatch that marks a measured space, in no other place
  "pointer-events-none absolute bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--ring)_45%,transparent)_0_1px,transparent_1px_5px)]"
)
/** A measurement, on the canvas beside its bracket. */
const mark = cn("text-foreground text-xs leading-none font-medium tabular-nums")

/**
 * A card at the kit's density, redlined: the hatched bands are its 16px padding, and every
 * measurement sits outside the card on the canvas, a bracket beside what it measures: the top and
 * left padding, one 36px row (left of the card, under the top bracket), and the 8px gap between the buttons.
 * Pixels are at the kit's own unit; the figures drawn are those of the look on screen.
 */
export function DesignDensityCard() {
  const unit = useSpacingUnit()
  const px = (units: number) => Math.round(units * unit)
  // The measurements hang off the left and the bottom only, so only those sides keep room for them.
  return (
    <div className="w-full max-w-md ps-12 pe-0 pb-8">
      <Card className="relative overflow-visible">
        <span aria-hidden className={`${band} inset-x-0 top-0 h-4 rounded-t-xl`} />
        <span aria-hidden className={`${band} inset-x-0 bottom-0 h-4 rounded-b-xl`} />
        <span aria-hidden className={`${band} inset-y-4 left-0 w-4`} />
        <span aria-hidden className={`${band} inset-y-4 right-0 w-4`} />
        {/* Top padding: a bracket left of the card, over the band's 16px. */}
        <span aria-hidden className="absolute top-0 right-full me-1.5 flex h-4 items-center gap-1">
          <span className={mark}>{px(4)}</span>
          {/* ui-allow hand-box: the bracket of a measure */}
          <span className="border-ring h-full w-1.5 border-y border-l" />
        </span>
        {/* Left padding: a bracket under the card, across the band's 16px. */}
        <span aria-hidden className="absolute top-full left-0 mt-1.5 flex w-4 flex-col items-center gap-1">
          {/* ui-allow hand-box: the bracket of a measure */}
          <span className="border-ring h-1.5 w-full border-x border-b" />
          <span className={mark}>{px(4)}</span>
        </span>
        <CardContent className="flex flex-col gap-2">
          <ul className="divide-y">
            {rows.map((r, i) => (
              <li key={r.title} className="relative flex h-9 items-center justify-between gap-3 text-sm">
                <span className="truncate">{r.title}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{r.meta}</span>
                {i === 0 ? (
                  <span aria-hidden className="absolute inset-y-0 right-full me-5.5 flex items-center gap-1">
                    <span className={mark}>{px(9)}</span>
                    {/* ui-allow hand-box: the bracket of a measure */}
                    <span className="border-ring h-full w-1.5 border-y border-l" />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="outline">Archive all</Button>
            <span className="relative flex">
              <span aria-hidden className={`${band} inset-y-0 right-full w-2`} />
              {/* The gap: a bracket under the card, across the 8px between the buttons. */}
              <span aria-hidden className="absolute top-full right-full mt-5.5 flex w-2 flex-col items-center gap-1">
                {/* ui-allow hand-box: the bracket of a measure */}
                <span className="border-ring h-1.5 w-full border-x border-b" />
                <span className={mark}>{px(2)}</span>
              </span>
              <Button className="whitespace-nowrap">New chat</Button>
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
