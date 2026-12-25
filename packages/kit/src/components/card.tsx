"use client"

import * as React from "react"
import { useComposedRefs } from "../lib/text"
import { useStackWhenWide } from "../lib/stack-when-wide"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

/**
 * A card. Flat by default: the 1px ring is its edge. `interactive` is for a card that is one
 * target as a whole (a stretched link or button inside it): under the pointer its ground takes
 * the hover wash. It has no shadow and doesn't lift. An EntityCard with a stretched title and an
 * `interactive` Item take the same recipe. `variant="floating"` is a panel over
 * the page that stays while the work goes on (find, downloads): a flyout's surface, without the
 * card's inner spacing and never past the window. Place it with `fixed` or `absolute` and a layer.
 *
 * `flush` is for a list or a table that reaches the card's edges: the card keeps no room around it
 * and cuts it at its own corner.
 */
function Card({
  className,
  size = "default",
  variant = "default",
  interactive,
  flush,
  ...props
}: React.ComponentProps<"div"> & {
  size?: "default" | "sm"
  variant?: "default" | "floating"
  interactive?: boolean
  flush?: boolean
}) {
  return (
    <div
      data-slot="card"
      data-size={size}
      data-interactive={interactive ? "" : undefined}
      data-flush={flush ? "" : undefined}
      className={cn("pk-card group/card flex flex-col", variant === "floating" && "pk-card-variant-floating", className)}
      {...props}
    />
  )
}

const CardHeader = part("div", "pk-card-header", "group/card-header @container/card-header grid grid-cols-[minmax(0,1fr)] *:min-w-0 auto-rows-min items-start has-data-[slot=card-action]:not-data-stacked:grid-cols-[minmax(0,1fr)_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]")

const CardTitle = part("div", "pk-card-title", "pk-font-heading")

const CardDescription = part("div", "pk-card-description")

/**
 * The header's controls, beside the title on its first line while their one row fits half the
 * header. Wider, the header gets `data-stacked` and they move to a row under the title and
 * description, starting at the title's edge; the header grows to hold them.
 */
function CardAction({ className, ref, ...props }: React.ComponentProps<"div">) {
  const actionsRef = React.useRef<HTMLDivElement>(null)
  useStackWhenWide(actionsRef)
  return (
    <div
      ref={useComposedRefs(actionsRef, ref)}
      data-slot="card-action"
      className={cn(
        "pk-card-action min-w-0",
        className
      )}
      {...props}
    />
  )
}

const CardContent = part("div", "pk-card-content", "min-w-0")

const CardFooter = part("div", "pk-card-footer", "flex flex-wrap items-center")

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
