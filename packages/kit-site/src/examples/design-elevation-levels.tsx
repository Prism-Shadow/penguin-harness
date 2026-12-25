"use client"

import { Button, Input } from "@prismshadow/penguin-kit"

const levels = [
  // ui-allow hand-box: the level this picture shows
  { className: "bg-card ring-1 ring-foreground/10", spec: "ring", use: "Card" },
  { className: "bg-card shadow-2", spec: "shadow-2", use: "Tab pill, thumb" },
  // ui-allow hand-box: the level this picture shows
  { className: "bg-card shadow-4 ring-1 ring-foreground/10", spec: "shadow-4", use: "Small floating control" },
  // ui-allow hand-box: the level this picture shows
  { className: "bg-popover shadow-8 ring-1 ring-foreground/10", spec: "shadow-8", use: "Tooltip, toast" },
  // ui-allow hand-box: the level this picture shows
  { className: "bg-popover shadow-16 ring-1 ring-foreground/10", spec: "shadow-16", use: "Popover, menu" },
  // ui-allow hand-box: the level this picture shows
  { className: "bg-popover shadow-28 ring-1 ring-foreground/10", spec: "shadow-28", use: "Sheet, drawer" },
  // ui-allow hand-box: the level this picture shows
  { className: "bg-popover shadow-64 ring-1 ring-foreground/10", spec: "shadow-64", use: "Dialog" },
]

/**
 * Fluent 2's two layers and its shadow ramp: the grey chrome (title bar and sidebar), the sheet on
 * it with its faint edge, and on the sheet the surfaces that float, each with its one shadow.
 */
export function DesignElevationLevels() {
  return (
    // ui-allow hand-box: the grey layer this picture shows
    <div className="bg-chrome w-full max-w-xl rounded-xl p-2 sm:p-3">
      {/* ui-allow hand-box: the sheet on it, with its own edge */}
      <div className="bg-background shadow-sheet ring-edge-soft grid grid-cols-2 gap-x-4 gap-y-6 rounded-xl p-4 ring-1 sm:grid-cols-4 sm:p-5">
        {levels.map((l) => (
          <figure key={l.spec} className="flex flex-col gap-2">
            <div className={`h-16 rounded-xl ${l.className}`} />
            <figcaption className="text-xs">
              <code className="font-mono whitespace-nowrap">{l.spec}</code>
              <span className="text-muted-foreground block break-keep">{l.use}</span>
            </figcaption>
          </figure>
        ))}
        {/* A field and a button sit on the sheet and cast nothing. */}
        <div className="col-span-full flex items-center gap-2">
          <Input aria-label="Chat name" defaultValue="Bump Base UI to 1.6" className="max-w-56 min-w-0 flex-1" />
          <Button variant="outline">Save</Button>
          <span className="text-muted-foreground text-xs">No shadow</span>
        </div>
      </div>
    </div>
  )
}
