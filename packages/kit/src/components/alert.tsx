"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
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

function hasDirectIconChild(children: React.ReactNode) {
  return hasChildElement(
    children,
    (el) =>
      el.type === "svg" ||
      (el.type !== AlertTitle &&
        el.type !== AlertDescription &&
        el.type !== AlertAction &&
        typeof el.type !== "string"),
  )
}

function useAlertIconSync(ref: React.RefObject<HTMLDivElement | null>, children: React.ReactNode) {
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.toggleAttribute("data-has-icon", el.querySelector(":scope > svg") !== null)
  }, [ref, children])
}

function Alert(allProps: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  const { className, variant, children, ref, ...props } = allProps
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  const hasIcon = hasDirectIconChild(children)
  const hasAction = hasChildElement(children, (el) => el.type === AlertAction, true)
  useAlertIconSync(localRef, children)
  return (
    <div
      ref={composedRef}
      data-slot="alert"
      data-has-icon={hasIcon ? "" : undefined}
      data-has-action={hasAction ? "" : undefined}
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      {children}
    </div>
  )
}

/**
 * A notice that owns a row of the page rather than sitting in its content: edge to edge across
 * an app or a column (an initial-password warning, a lost connection, a read-only mode), square,
 * with a rule under it, on the muted surface; only its icon takes the status hue. Takes Alert's `variant`s and parts
 * (an icon, AlertTitle, AlertDescription, AlertAction). It is `role="status"`, not `"alert"`: a
 * banner present when the page loads is context, not an interruption.
 */
function AlertBanner(allProps: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  const { className, variant, children, ref, ...props } = allProps
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  const hasIcon = hasDirectIconChild(children)
  const hasAction = hasChildElement(children, (el) => el.type === AlertAction, true)
  useAlertIconSync(localRef, children)
  return (
    <div
      ref={composedRef}
      data-slot="alert-banner"
      data-has-icon={hasIcon ? "" : undefined}
      data-has-action={hasAction ? "" : undefined}
      role="status"
      className={cn(alertVariants({ variant }), "pk-alert-banner", className)}
      {...props}
    >
      {children}
    </div>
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
function AlertAction(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const actionsRef = React.useRef<HTMLDivElement>(null)
  useStackWhenWide(actionsRef, { title: "[data-slot=alert-title]" })
  useAncestorFlag(actionsRef, '[data-slot="alert"], [data-slot="alert-banner"]', "data-has-action")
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
