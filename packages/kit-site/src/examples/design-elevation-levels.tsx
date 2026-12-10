"use client"

import { Button, Input } from "@prismshadow/penguin-kit"

const levels = [
  { level: "0", className: "border border-dashed border-foreground/20", spec: "none", use: "Canvas, fields" },
  { level: "1", className: "bg-card ring-1 ring-foreground/10", spec: "ring", use: "Card" },
  { level: "2", className: "bg-card shadow-sm", spec: "shadow-sm", use: "Active tab, switch thumb" },
  { level: "3", className: "bg-popover shadow-md ring-1 ring-foreground/10", spec: "shadow-md, ring", use: "Popover, menu" },
  { level: "4", className: "bg-popover shadow-lg", spec: "shadow-lg", use: "Sheet, toast" },
]

/** The levels on the muted canvas, so the ring and the shadows read against it. */
export function DesignElevationLevels() {
  return (
    <div className="bg-muted grid w-full max-w-xl grid-cols-2 gap-x-4 gap-y-6 rounded-xl p-4 sm:grid-cols-5 sm:p-5">
      {levels.map((l) => (
        <figure key={l.level} className="flex flex-col gap-2">
          <div className={`flex h-20 items-center justify-center rounded-xl text-sm font-medium ${l.className}`}>{l.level}</div>
          <figcaption className="text-xs">
            <code className="font-mono whitespace-nowrap">{l.spec}</code>
            <span className="text-muted-foreground block break-keep">{l.use}</span>
          </figcaption>
        </figure>
      ))}
      {/* Level 0 in use: a field and a button sit on the canvas and cast nothing. */}
      <div className="col-span-full flex items-center gap-2">
        <Input aria-label="Session name" defaultValue="Draft release notes for 0.3" className="bg-background max-w-56 min-w-0 flex-1" />
        <Button variant="outline">Save</Button>
        <span className="text-muted-foreground text-xs">No shadow</span>
      </div>
    </div>
  )
}
