"use client"

import { EntityIcon } from "@prismshadow/penguin-kit"

/** The seven hues an app tile takes, each with a Lucide icon an app of that kind might name. */
const hues = [
  { tone: "red", icon: "calendar-days", label: "red" },
  { tone: "amber", icon: "square-kanban", label: "amber" },
  { tone: "green", icon: "receipt", label: "green" },
  { tone: "teal", icon: "rss", label: "teal" },
  { tone: "blue", icon: "file-search", label: "blue" },
  { tone: "violet", icon: "quote", label: "violet" },
  { tone: "pink", icon: "image", label: "pink" },
] as const

/** The sizes a tile is drawn at, largest first, with where each one appears. */
const sizes = [
  { px: 48, where: "App Center" },
  { px: 24, where: "Workspace" },
  { px: 20, where: "Dialog rows" },
  { px: 16, where: "Sidebar, pickers" },
] as const

/** One app tile per hue, then one icon at every size it is drawn at. */
export function DesignAppIconTiles() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <figure className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start gap-3">
          {hues.map((hue) => (
            <div key={hue.tone} className="flex w-14 flex-col items-center gap-1.5">
              <EntityIcon icon={hue.icon} tone={hue.tone} className="size-12" />
              <code className="text-muted-foreground text-xs">{hue.label}</code>
            </div>
          ))}
        </div>
        <figcaption className="text-muted-foreground text-xs">The seven hues · iconHue</figcaption>
      </figure>
      <figure className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end gap-5">
          {sizes.map((size) => (
            <div key={size.px} className="flex flex-col items-center gap-1.5">
              <EntityIcon icon="receipt" tone="green" style={{ width: size.px, height: size.px }} />
              <span className="text-muted-foreground text-xs tabular-nums">{size.px}px</span>
              <span className="text-muted-foreground text-xs">{size.where}</span>
            </div>
          ))}
        </div>
        <figcaption className="text-muted-foreground text-xs">One icon at every size</figcaption>
      </figure>
    </div>
  )
}
