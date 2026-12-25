"use client"

import type * as React from "react"
import { AppIcon, type AppIconHue } from "@prismshadow/penguin-kit"
import { CalendarDaysIcon, FileSearchIcon, ImageIcon, QuoteIcon, ReceiptIcon, RssIcon, SquareKanbanIcon } from "lucide-react"

/** The hues a manifest may name, each with an icon an app of that kind might name, and the tile it lands on. */
const hues = [
  { hue: "red", tile: "red", icon: CalendarDaysIcon },
  { hue: "amber", tile: "orange", icon: SquareKanbanIcon },
  { hue: "green", tile: "green", icon: ReceiptIcon },
  { hue: "teal", tile: "teal", icon: RssIcon },
  { hue: "blue", tile: "blue", icon: FileSearchIcon },
  { hue: "violet", tile: "purple", icon: QuoteIcon },
  { hue: "pink", tile: "red", icon: ImageIcon },
] as const satisfies readonly { hue: string; tile: AppIconHue; icon: unknown }[]

function Row({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <figure className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-3">{children}</div>
      <figcaption className="text-muted-foreground text-xs">{caption}</figcaption>
    </figure>
  )
}

/** Our own apps' drawings, then a declared icon on each hue's tile. */
export function DesignAppIconTiles() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <Row caption="Apps we ship · their own drawings">
        {["models", "plugins", "machines", "usage", "terminal", "workspace", "schedules"].map((app) => (
          <AppIcon key={app} app={app} size={48} />
        ))}
      </Row>
      <Row caption="A declared icon on each hue · iconHue">
        {hues.map((entry) => (
          <div key={entry.hue} className="flex w-14 flex-col items-center gap-1.5">
            <AppIcon mark={entry.icon} hue={entry.tile} size={48} />
            <code className="text-muted-foreground text-xs">{entry.hue}</code>
          </div>
        ))}
      </Row>
    </div>
  )
}
