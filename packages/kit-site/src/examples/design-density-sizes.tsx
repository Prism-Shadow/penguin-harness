"use client"

import { Button } from "@prismshadow/penguin-kit"

import { useSpacingUnit } from "../site/sizes"

const sizes = [
  { size: "xs", units: 6 },
  { size: "sm", units: 7 },
  { size: "default", units: 8 },
  { size: "lg", units: 9 },
] as const

/** Each size at rest, with the height it has in the look on screen. */
export function DesignDensitySizes() {
  const unit = useSpacingUnit()
  return (
    <div className="flex flex-wrap items-end gap-4">
      {sizes.map((s) => (
        <figure key={s.size} className="flex flex-col items-center gap-2">
          <Button size={s.size} variant="outline">
            Allow once
          </Button>
          <figcaption className="text-muted-foreground text-xs tabular-nums">
            <code className="font-mono">{s.size}</code> {Math.round(s.units * unit)}px
          </figcaption>
        </figure>
      ))}
    </div>
  )
}
