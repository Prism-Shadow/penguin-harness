"use client"

import * as React from "react"
import { MotionChildren } from "../lib/motion-children"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"

/**
 * A row of follow-ups the person can send with one press. It stays one line and scrolls
 * sideways, fading at the edge it can scroll toward; add `flex-wrap` to let it wrap instead. A
 * suggestion removed from the row fades out while the rest close up (DESIGN.md §Motion).
 */
function Suggestions({ className, ref, children, ...props }: React.ComponentProps<"div">) {
  // A row that scrolls sideways is a tab stop while it overflows.
  const scrollRef = useScrollFocusable<HTMLDivElement>(props.tabIndex)
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="suggestions"
      className={cn(
        "pk-suggestions relative flex min-w-0 overflow-x-auto overscroll-x-contain scroll-fade-x scrollbar-none outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring",
        className
      )}
      {...props}
    >
      <MotionChildren itemClassName="flex shrink-0 snap-start">{children}</MotionChildren>
    </div>
  )
}

/** One follow-up. `onClick` receives the suggestion's text; children replace the label. */
function Suggestion({
  suggestion,
  onClick,
  variant = "outline",
  size = "sm",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  suggestion: string
  onClick?: (suggestion: string, event: React.MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <Button
      data-slot="suggestion"
      type="button"
      variant={variant}
      size={size}
      className={cn("pk-suggestion shrink-0", className)}
      title={children ? undefined : suggestion}
      onClick={(event) => onClick?.(suggestion, event)}
      {...props}
    >
      {children ?? <span className="truncate">{suggestion}</span>}
    </Button>
  )
}

export { Suggestions, Suggestion }
