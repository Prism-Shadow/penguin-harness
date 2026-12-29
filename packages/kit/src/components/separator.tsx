"use client"

import { Separator as SeparatorPrimitive } from "@base-ui/react/separator"
import { cn } from "../lib/utils"

/** A height the caller set on a vertical rule (`h-4`, `data-vertical:h-4`, `size-4`, `h-[18px]`),
    as opposed to one that follows the row (`h-full`, `h-auto`) or none. */
function hasOwnHeight(className: unknown, style: unknown): boolean {
  if (style && typeof style === "object" && (style as React.CSSProperties).height != null) return true
  if (typeof className !== "string") return false
  return className.split(/\s+/).some((token) => {
    const utility = token.replace(/\[[^\]]*\]/g, "[]").split(":").pop() ?? ""
    return /^!?(h|size)-/.test(utility) && !/^!?h-(full|auto)!?$/.test(utility)
  })
}

/**
 * A hairline between two things. A vertical one stretches to its row's height; given a height of
 * its own (`className="h-4"`), it centres on the row instead, so call sites never add
 * `self-center`.
 */
function Separator({
  className,
  orientation = "horizontal",
  style,
  ...props
}: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      data-sized={orientation === "vertical" && hasOwnHeight(className, style) ? "" : undefined}
      orientation={orientation}
      className={cn(
        "pk-separator shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px",
        className
      )}
      style={style}
      {...props}
    />
  )
}

export { Separator }
