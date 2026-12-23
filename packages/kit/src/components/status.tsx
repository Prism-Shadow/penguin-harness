"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import {
  CheckCircle2Icon,
  CircleDashedIcon,
  CircleStopIcon,
  HourglassIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings, type KitStrings } from "./kit-provider"

/**
 * The states a piece of work can be in. Each has its own shape, so the states part without color:
 * a spinner while it runs, an hourglass while it waits for someone, a check once it is done, a
 * triangle when it needs attention, an octagon when it failed, a square in a circle when it was stopped (never a bare square,
 * which reads as a checkbox), and a
 * dashed circle before it starts.
 */
type RunStatus = "running" | "pending" | "success" | "warning" | "error" | "stopped" | "idle"

const ICONS: Record<RunStatus, React.ComponentType<React.ComponentProps<"svg">>> = {
  running: Loader2Icon,
  pending: HourglassIcon,
  success: CheckCircle2Icon,
  warning: TriangleAlertIcon,
  error: OctagonXIcon,
  stopped: CircleStopIcon,
  idle: CircleDashedIcon,
}

const WORDS: Record<RunStatus, keyof KitStrings> = {
  running: "statusRunning",
  pending: "statusPending",
  success: "statusSuccess",
  warning: "statusWarning",
  error: "statusError",
  stopped: "statusStopped",
  idle: "statusIdle",
}

/** The word for a status in the current language (`useKitStrings`). */
function useStatusLabel(status: RunStatus) {
  return useKitStrings()[WORDS[status]] as string
}

const StatusContext = React.createContext<RunStatus | null>(null)

/** Names an indicator that stands alone: `aria-label` makes it an image, else it is decoration. */
function a11y(props: { "aria-label"?: string; "aria-labelledby"?: string }) {
  const named = props["aria-label"] != null || props["aria-labelledby"] != null
  return { role: named ? "img" : undefined, "aria-hidden": named ? undefined : true }
}

/**
 * A run's state as one icon. Beside words that already say the state it is decoration, hidden
 * from assistive technology; pass `aria-label` to make it an image that names itself, for an icon
 * that stands alone. Inside a `Status` it takes the status from there. Pass `glyph` to swap the
 * shape while keeping the status tone.
 */
function StatusIcon({
  status,
  glyph,
  className,
  ...props
}: React.ComponentProps<"svg"> & {
  status?: RunStatus
  glyph?: React.ComponentType<React.ComponentProps<"svg">>
}) {
  const inherited = React.useContext(StatusContext)
  const value = status ?? inherited ?? "idle"
  const Icon = glyph ?? ICONS[value]
  return (
    <Icon
      data-slot="status-icon"
      data-status={value}
      {...a11y(props)}
      className={cn(
        "pk-status-icon shrink-0",
        `pk-status-tone-${value}`,
        value === "running" && "animate-spin",
        className
      )}
      {...props}
    />
  )
}

/**
 * A state as a small solid dot, beside words that say the state. Never alone: a dot says nothing
 * but its color, so where no word fits, `StatusIcon` says it by its shape. It pulses while the
 * status is `running`, the one loop a live thing may have.
 */
function StatusDot({
  status,
  className,
  ...props
}: React.ComponentProps<"span"> & { status?: RunStatus }) {
  const inherited = React.useContext(StatusContext)
  const value = status ?? inherited ?? "idle"
  return (
    <span
      data-slot="status-dot"
      data-status={value}
      {...a11y(props)}
      className={cn(
        "pk-status-dot inline-block shrink-0 rounded-full",
        `pk-status-tone-${value}`,
        value === "running" && "animate-pulse",
        className
      )}
      {...props}
    />
  )
}

/** The word of a `Status`. Without children it is the kit's word for the status. */
function StatusLabel({ className, children, ...props }: React.ComponentProps<"span">) {
  const status = React.useContext(StatusContext) ?? "idle"
  const word = useStatusLabel(status)
  const ref = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  return (
    <span
      ref={ref}
      data-slot="status-label"
      className={cn("pk-status-label min-w-0 truncate", className)}
      {...props}
    >
      {children ?? word}
    </span>
  )
}

const statusVariants = cva("pk-status inline-flex max-w-full min-w-0 items-center", {
  variants: {
    variant: {
      icon: "pk-status-variant-icon",
      dot: "pk-status-variant-dot",
    },
  },
  defaultVariants: { variant: "icon" },
})

/**
 * A status as a mark and a word, inline on a facts line or in a row. The mark carries the color;
 * the word stays in the line's muted ink, so a column of statuses reads as words with a colored
 * mark rather than as colored text. With no children it renders its mark (an icon, or a dot with
 * `variant="dot"`) and the kit's word; a plain string replaces only the word; elements
 * (`StatusIcon`, `StatusDot`, `StatusLabel`) compose it yourself.
 */
function Status({
  status = "idle",
  variant = "icon",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { status?: RunStatus } & VariantProps<typeof statusVariants>) {
  const composed = React.Children.toArray(children).some((c) => React.isValidElement(c))
  return (
    <StatusContext.Provider value={status}>
      <span
        data-slot="status"
        data-status={status}
        data-variant={variant}
        className={cn(statusVariants({ variant }), className)}
        {...props}
      >
        {composed ? (
          children
        ) : (
          <>
            {variant === "dot" ? <StatusDot /> : <StatusIcon />}
            <StatusLabel>{children ?? undefined}</StatusLabel>
          </>
        )}
      </span>
    </StatusContext.Provider>
  )
}

export {
  Status,
  StatusIcon,
  StatusDot,
  StatusLabel,
  statusVariants,
  useStatusLabel,
  type RunStatus,
}
