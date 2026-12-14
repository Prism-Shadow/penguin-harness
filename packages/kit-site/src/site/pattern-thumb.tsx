import type * as React from "react"

import { cn } from "@prismshadow/penguin-kit"

/**
 * The one frame of a /patterns thumbnail (src/pages/patterns-index.tsx): a 176 × 132 card with the
 * drawing's rows centred in it, so every card of the index carries the same picture box whatever
 * its drawing holds. `flush` is for a drawing that reaches the frame's edges (a window with a
 * title bar, a list of ruled rows): no padding, and the rows start at the top.
 */
export function ThumbCard({
  children,
  className,
  flush = false,
}: {
  children?: React.ReactNode
  className?: string
  flush?: boolean
}) {
  return (
    <div
      className={cn(
        "bg-card ring-foreground/10 relative flex h-33 w-44 flex-none flex-col overflow-hidden rounded-lg ring-1",
        flush ? "justify-start" : "justify-center gap-2 p-2.5",
        className
      )}
    >
      {children}
    </div>
  )
}
