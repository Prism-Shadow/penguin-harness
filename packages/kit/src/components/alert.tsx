"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { useComposedRefs } from "../lib/text"
import { useStackWhenWide } from "../lib/stack-when-wide"
import { cn } from "../lib/utils"

const alertVariants = cva("pk-alert group/alert relative w-full", {
  variants: {
    variant: {
      default: "pk-alert-variant-default",
      destructive: "pk-alert-variant-destructive",
      success: "pk-alert-variant-success",
      warning: "pk-alert-variant-warning",
      info: "pk-alert-variant-info",
    },
  },
  defaultVariants: {
    variant: "default",
  },
})

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

/**
 * A notice that owns a row of the page rather than sitting in its content: edge to edge across
 * an app or a column (an initial-password warning, a lost connection, a read-only mode), square,
 * with a rule under it, on the muted surface; only its icon takes the status hue. Takes Alert's `variant`s and parts
 * (an icon, AlertTitle, AlertDescription, AlertAction). It is `role="status"`, not `"alert"`: a
 * banner present when the page loads is context, not an interruption.
 */
function AlertBanner({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert-banner"
      role="status"
      className={cn(alertVariants({ variant }), "pk-alert-banner", className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "pk-alert-title [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "pk-alert-description [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

/**
 * The alert's own buttons, one row beside the title while that row fits half the alert and the title
 * still fits on one line beside it. Otherwise the alert gets `data-stacked` and the row moves under
 * the description, starting at the text column.
 */
function AlertAction({ className, ref, ...props }: React.ComponentProps<"div">) {
  const actionsRef = React.useRef<HTMLDivElement>(null)
  useStackWhenWide(actionsRef, { title: "[data-slot=alert-title]" })
  return (
    <div
      ref={useComposedRefs(actionsRef, ref)}
      data-slot="alert-action"
      className={cn("pk-alert-action flex flex-wrap items-center", className)}
      {...props}
    />
  )
}

export { Alert, AlertBanner, AlertTitle, AlertDescription, AlertAction, alertVariants }
