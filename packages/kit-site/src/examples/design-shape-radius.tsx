"use client"

import * as React from "react"
import { ArchiveIcon, CopyIcon, PencilIcon } from "lucide-react"

import { Badge, Card, CardContent, Kbd, cn } from "@prismshadow/penguin-kit"

/**
 * A radius label in the right margin, with a thin leader from the corner it names. The surfaces
 * have fixed widths (card 224px, menu and items full width inside it), so each leader's `reach`
 * ends at the same margin line, 8px right of the card. `className` puts the leader's start on the corner.
 */
// ui-allow hand-twin: a name in the margin of a drawing, no callout in a text
function Callout({ children, className, reach }: { children: React.ReactNode; className: string; reach: string }) {
  return (
    <span aria-hidden className={`absolute flex -translate-y-1/2 items-center gap-1 ${className}`}>
      {/* ui-allow hand-box: the thin line from a corner to its name */}
      <span className={`bg-muted-foreground/50 h-px ${reach}`} />
      <span className="text-muted-foreground font-mono text-xs leading-none whitespace-nowrap">{children}</span>
    </span>
  )
}

const row = cn("flex h-7 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap")

/** One nested stack: each surface inside a deeper one takes a smaller radius, named in the margin. */
export function DesignShapeRadius() {
  return (
    <div className="w-full max-w-76 min-w-56 pe-20">
      <Card className="relative overflow-visible">
        <Callout className="top-1 left-full -ms-1" reach="w-3">
          radius-xl
        </Callout>
        <CardContent className="flex flex-col items-start gap-3">
          <span className="text-sm font-medium">Bump Vite and fix the build</span>
          {/* A pill's corner is its round end; the row runs out to the margin line, 8px past the card. */}
          <span className="relative -me-6 flex items-center self-stretch">
            <Badge variant="secondary">Running</Badge>
            {/* ui-allow hand-box: the thin line from a corner to its name */}
            <span aria-hidden className="bg-muted-foreground/50 h-px flex-1" />
            <span aria-hidden className="text-muted-foreground absolute left-full ms-1 font-mono text-xs leading-none">
              full
            </span>
          </span>
          {/* ui-allow hand-box, fixed-color: a menu at its own corner, which the label names */}
          <div className="bg-popover dark:bg-(--flyout) relative w-full rounded-lg p-1 shadow-md ring-1 ring-foreground/10">
            <Callout className="top-0.75 left-full -ms-0.75" reach="w-6.75">
              radius-lg
            </Callout>
            {/* ui-allow hand-box: a menu's row at its own corner, which the label names */}
            <div className={`bg-accent relative ${row}`}>
              <ArchiveIcon aria-hidden className="size-4" />
              Archive
              <Callout className="top-full -mt-0.5 left-full -ms-0.75" reach="w-7.75">
                radius-md
              </Callout>
            </div>
            <div className={row}>
              <PencilIcon aria-hidden className="size-4" />
              Rename
              <span className="relative ms-auto flex">
                <Kbd>F2</Kbd>
                <Callout className="top-full -mt-0.5 left-full -ms-0.5" reach="w-9.5">
                  radius-sm
                </Callout>
              </span>
            </div>
            <div className={row}>
              <CopyIcon aria-hidden className="size-4" />
              Duplicate
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
