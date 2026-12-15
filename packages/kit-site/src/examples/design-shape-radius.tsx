"use client"

import * as React from "react"
import { ArchiveIcon, CopyIcon, PencilIcon } from "lucide-react"

import { Badge, Kbd, cn } from "@prismshadow/penguin-kit"

/**
 * A radius label in the right margin, with a thin leader from the corner it names. The surfaces
 * have fixed widths (card 224px, menu and items full width inside it), so each leader's `reach`
 * ends at the same margin line, 8px right of the card. `className` puts the leader's start on the corner.
 */
function Callout({ children, className, reach }: { children: React.ReactNode; className: string; reach: string }) {
  return (
    <span aria-hidden className={`absolute flex -translate-y-1/2 items-center gap-1 ${className}`}>
      <span className={`bg-muted-foreground/50 h-px ${reach}`} />
      <span className="text-muted-foreground font-mono text-[11px] leading-none whitespace-nowrap">{children}</span>
    </span>
  )
}

const row = cn("flex h-7 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap [&_svg]:size-4")

/** One nested stack: each surface inside a deeper one takes a smaller radius, named in the margin. */
export function DesignShapeRadius() {
  return (
    <div className="w-[19rem] max-w-full">
      <div className="bg-card relative flex w-56 flex-col items-start gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
        <Callout className="top-1 left-[calc(100%-4px)]" reach="w-3">
          radius-xl
        </Callout>
        <span className="text-sm font-medium">Bump Vite and fix the build</span>
        {/* A pill's corner is its round end; the row runs out to the margin line, 8px past the card. */}
        <span className="relative flex w-[calc(100%+1.5rem)] items-center">
          <Badge variant="secondary">Running</Badge>
          <span aria-hidden className="bg-muted-foreground/50 h-px flex-1" />
          <span aria-hidden className="text-muted-foreground absolute left-[calc(100%+0.25rem)] font-mono text-[11px] leading-none">
            full
          </span>
        </span>
        <div className="bg-popover dark:bg-(--flyout) relative w-full rounded-lg p-1 shadow-md ring-1 ring-foreground/10">
          <Callout className="top-[3px] left-[calc(100%-3px)]" reach="w-[calc(1.5rem+3px)]">
            radius-lg
          </Callout>
          <div className={`bg-accent relative ${row}`}>
            <ArchiveIcon aria-hidden />
            Archive
            <Callout className="top-[calc(100%-2px)] left-[calc(100%-3px)]" reach="w-[calc(1.75rem+3px)]">
              radius-md
            </Callout>
          </div>
          <div className={row}>
            <PencilIcon aria-hidden />
            Rename
            <span className="relative ms-auto flex">
              <Kbd>F2</Kbd>
              <Callout className="top-[calc(100%-2px)] left-[calc(100%-2px)]" reach="w-[calc(2.25rem+2px)]">
                radius-sm
              </Callout>
            </span>
          </div>
          <div className={row}>
            <CopyIcon aria-hidden />
            Duplicate
          </div>
        </div>
      </div>
    </div>
  )
}
