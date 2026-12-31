"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { useComposedRefs } from "../lib/text"
import { useStackWhenWide } from "../lib/stack-when-wide"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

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

type AlertProps = React.ComponentProps<"div"> & VariantProps<typeof alertVariants>

function AlertBox({ className, variant, children, ref, ...props }: AlertProps) {
  const localRef = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    localRef.current?.toggleAttribute("data-has-icon", localRef.current.querySelector(":scope > svg") !== null)
  }, [children])
  return (
    <div
      ref={useComposedRefs(localRef, ref)}
      data-has-icon={hasDirectIconChild(children) ? "" : undefined}
      data-has-action={hasChildElement(children, (el) => el.type === AlertAction, true) ? "" : undefined}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      {children}
    </div>
  )
}

function Alert(props: AlertProps) {
  return <AlertBox data-slot="alert" role="alert" {...props} />
}

/**
 * A notice that owns a row of the page rather than sitting in its content (an initial-password warning,
 * a lost connection, a read-only mode): edge to edge, square, with a rule under it; only its icon takes
 * the status hue. Takes Alert's `variant`s and parts. It is `role="status"`, not `"alert"`: a banner
 * present when the page loads is no interruption. `side="bottom"` is for one that comes while somebody
 * works above it.
 */
function AlertBanner({ className, side = "top", ...props }: AlertProps & { side?: "top" | "bottom" }) {
  return <AlertBox data-slot="alert-banner" data-side={side} role="status" className={cn("pk-alert-banner", className)} {...props} />
}

const AlertTitle = part("div", "pk-alert-title", "[&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground")

const AlertDescription = part("div", "pk-alert-description", "[&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground")

/**
 * Marks the alert whose actions end in a close button, an icon button after the others or by itself,
 * with `data-close` ("last" or "alone"): it closes the whole alert, so its place is the corner.
 */
function useCloseButton(actionsRef: React.RefObject<HTMLDivElement | null>) {
  React.useLayoutEffect(() => {
    const actions = actionsRef.current
    const alert = actions?.parentElement
    if (!actions || !alert) return
    if (actions.lastElementChild?.matches('[class*="pk-button-size-icon"]'))
      alert.dataset.close = actions.childElementCount === 1 ? "alone" : "last"
    else delete alert.dataset.close
  })
  React.useLayoutEffect(() => {
    const alert = actionsRef.current?.parentElement
    return () => {
      if (alert) delete alert.dataset.close
    }
  }, [actionsRef])
}

/**
 * The alert's own buttons, beside the title while they fit half the alert and the title still fits on
 * one line beside them, else under the description (`data-stacked`). A close button at the end of the
 * row stays in the alert's top corner either way.
 */
function AlertAction(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const actionsRef = React.useRef<HTMLDivElement>(null)
  useCloseButton(actionsRef)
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
