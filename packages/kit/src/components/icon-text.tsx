"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/**
 * An icon with a few words or a figure beside it, on one line: a count, a link out, a reason. The
 * icon takes its size from the text's (`size`), whatever drew it, so the caller sets none. `label`
 * says what a bare figure counts: in a tooltip, and to a screen reader after the figure.
 */
function IconText({
  className,
  icon,
  size = "sm",
  label,
  render,
  children,
  ...props
}: useRender.ComponentProps<"span"> & {
  icon: React.ReactNode
  /** The icon at 14px beside small text, or at 16px beside body text. */
  size?: "sm" | "default"
  label?: string
}) {
  const element = useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(
          "inline-flex min-w-0 items-center [&_svg]:shrink-0",
          size === "sm"
            ? "gap-1 [&_svg:not([class*='size-'])]:size-3.5"
            : "gap-1.5 [&_svg:not([class*='size-'])]:size-4",
          label !== undefined && "shrink-0 tabular-nums",
          className
        ),
        children: (
          <>
            {icon}
            <span className="min-w-0">{children}</span>
            {label !== undefined && <span className="sr-only"> {label} </span>}
          </>
        ),
      },
      props
    ),
    render,
    state: { slot: "icon-text", size },
  })
  if (label === undefined) return element
  return (
    <Tooltip>
      <TooltipTrigger render={element} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export { IconText }
