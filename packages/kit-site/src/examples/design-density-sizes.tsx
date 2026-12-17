"use client"

import { Button } from "@prismshadow/penguin-kit"

const sizes = [
  { size: "xs", px: 24 },
  { size: "sm", px: 28 },
  { size: "default", px: 32 },
  { size: "lg", px: 36 },
] as const

export function DesignDensitySizes() {
  return (
    <div className="flex flex-wrap items-end gap-4">
      {sizes.map((s) => (
        <figure key={s.size} className="flex flex-col items-center gap-2">
          <Button size={s.size} variant="outline">
            Allow once
          </Button>
          <figcaption className="text-muted-foreground text-xs tabular-nums">
            <code className="font-mono">{s.size}</code> {s.px}px
          </figcaption>
        </figure>
      ))}
    </div>
  )
}
