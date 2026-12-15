"use client"

import * as React from "react"
import { useComposedRefs } from "../lib/text"
import { useStackWhenWide } from "../lib/stack-when-wide"
import { cn } from "../lib/utils"

/**
 * A card. Flat by default: the 1px ring is its edge. `interactive` is for a card that is one
 * target as a whole (a stretched link or button inside it): it floats at shadow-4 and lifts to
 * shadow-8 under the pointer. An EntityCard with a stretched title and an `interactive` Item
 * take the same recipe.
 */
function Card({
  className,
  size = "default",
  interactive,
  ...props
}: React.ComponentProps<"div"> & { size?: "default" | "sm"; interactive?: boolean }) {
  return (
    <div
      data-slot="card"
      data-size={size}
      data-interactive={interactive ? "" : undefined}
      className={cn("pk-card group/card flex flex-col", className)}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "pk-card-header group/card-header @container/card-header grid grid-cols-[minmax(0,1fr)] *:min-w-0 auto-rows-min items-start has-data-[slot=card-action]:not-data-stacked:grid-cols-[minmax(0,1fr)_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("pk-card-title pk-font-heading", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("pk-card-description", className)}
      {...props}
    />
  )
}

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

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("pk-card-content min-w-0", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("pk-card-footer flex flex-wrap items-center", className)}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
