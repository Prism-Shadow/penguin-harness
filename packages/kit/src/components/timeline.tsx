import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

/* MARK: Timeline: events in order */

/**
 * Events in order, each on a rail: what happened in a session, a release's history, a day's
 * agenda. An ordered list; each `TimelineItem` is one event.
 */
const Timeline = part("ol", "pk-timeline", "flex flex-col")

const TimelineItem = part("li", "pk-timeline-item", "group/timeline-item relative grid grid-cols-[auto_minmax(0,1fr)]")

/**
 * The event's mark on the rail: a dot by default, or an icon (or an avatar) as its child. The rail
 * runs from it to the next event's mark.
 */
function TimelineIndicator({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="timeline-indicator"
      aria-hidden={props.children ? undefined : true}
      className={cn("pk-timeline-indicator relative flex items-center justify-center", className)}
      {...props}
    />
  )
}

const TimelineContent = part("div", "pk-timeline-content", "flex min-w-0 flex-col")

/** A row for the title and its time: the time sits at the end and wraps under a long title. */
const TimelineHeader = part("div", "pk-timeline-header", "flex min-w-0 flex-wrap items-baseline justify-between")

const TimelineTitle = part("div", "pk-timeline-title", "min-w-0 wrap-break-word")

const TimelineTime = part("time", "pk-timeline-time", "shrink-0")

const TimelineDescription = part("div", "pk-timeline-description", "wrap-break-word")

/* MARK: Timeline lanes: spans on a time axis */

/**
 * Spans of time laid out in lanes, as a trace's tool calls or a run's stages: one `TimelineLane`
 * per row, a label column and a track. Wider than its box, it scrolls sideways while the labels
 * stay in place. Set the label column with `--timeline-label` (6rem) and the track's least width
 * with `--timeline-width` (by default the track takes the room that is left). The labels cover bars scrolled under them with `--timeline-surface`
 * (the page background); set it to `var(--card)` inside a card.
 */
function TimelineLanes({ className, ref, tabIndex, ...props }: React.ComponentProps<"div">) {
  const scrollRef = useScrollFocusable<HTMLDivElement>(tabIndex)
  const composedRef = useComposedRefs(ref, scrollRef)
  return (
    <div
      ref={composedRef}
      tabIndex={tabIndex}
      data-slot="timeline-lanes"
      className={cn("pk-timeline-lanes scroll-fade-x flex flex-col overflow-x-auto overscroll-x-contain outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring", className)}
      {...props}
    />
  )
}

function TimelineLane({ className, children, ...props }: React.ComponentProps<"div">) {
  const hasLabel = hasChildElement(children, (el) => el.type === TimelineLaneLabel, true)
  return (
    <div
      data-slot="timeline-lane"
      data-has-label={hasLabel ? "" : undefined}
      className={cn("pk-timeline-lane flex w-max min-w-full items-center", className)}
      {...props}
    >
      {children}
    </div>
  )
}

/** The lane's name. It stays at the start while the lanes scroll, and truncates with a title. */
function TimelineLaneLabel({ className, children, title, ref, ...props }: React.ComponentProps<"div">) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="timeline-lane"]', "data-has-label")
  return (
    <div
      ref={composedRef}
      data-slot="timeline-lane-label"
      title={title ?? (typeof children === "string" ? children : undefined)}
      className={cn(
        "pk-timeline-lane-label sticky start-0 z-10 w-(--timeline-label,6rem) shrink-0 truncate",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

/** The lane's track, where its bars sit. With no label before it, it is an axis for `TimelineTick`s. */
const TimelineLaneTrack = part("div", "pk-timeline-lane-track", "relative min-w-(--timeline-width,0px) flex-1 self-stretch transition-none")

const timelineBarVariants = cva("pk-timeline-bar absolute inset-y-0 min-w-0.5", {
  variants: {
    variant: {
      default: "pk-timeline-bar-variant-default",
      secondary: "pk-timeline-bar-variant-secondary",
      success: "pk-timeline-bar-variant-success",
      warning: "pk-timeline-bar-variant-warning",
      destructive: "pk-timeline-bar-variant-destructive",
      live: "pk-timeline-bar-variant-live",
      range: "pointer-events-none rounded-none border-x border-primary bg-primary/20",
    },
  },
  defaultVariants: { variant: "default" },
})

/**
 * One span along its track, from `start` to `end`, both fractions of the track (0 to 1). Give it
 * an `aria-label` (and a `title` for the pointer) saying what it is and how long it took.
 * `variant="live"` is a span still open, drawn in `primary`. `variant="range"` is no span but the
 * part of the axis the pointer is framing, laid over the ticks.
 */
function TimelineBar({
  start,
  end,
  variant = "default",
  className,
  style,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof timelineBarVariants> & {
    /** Where the span starts, from 0 (the track's start) to 1 (its end). */
    start: number
    /** Where it ends, from 0 to 1. */
    end: number
  }) {
  const a = Math.min(1, Math.max(0, start))
  const b = Math.min(1, Math.max(a, end))
  return (
    <div
      data-slot="timeline-bar"
      data-variant={variant}
      role={props["aria-label"] ? "img" : undefined}
      className={cn(timelineBarVariants({ variant }), className)}
      style={{ insetInlineStart: `${a * 100}%`, width: `${(b - a) * 100}%`, ...style }}
      {...props}
    />
  )
}

/** A mark on an axis track at `at` (0 to 1), with its label: `0s`, `30s`, `1m`. */
function TimelineTick({
  at,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { at: number }) {
  return (
    <div
      data-slot="timeline-tick"
      className={cn(
        "pk-timeline-tick absolute top-0",
        // The ends align inward, so the first and last labels stay inside the track.
        at <= 0 ? "" : at >= 1 ? "-translate-x-full rtl:translate-x-full" : "-translate-x-1/2 rtl:translate-x-1/2",
        className
      )}
      style={{ insetInlineStart: `${Math.min(1, Math.max(0, at)) * 100}%`, ...style }}
      {...props}
    />
  )
}

export {
  Timeline,
  TimelineItem,
  TimelineIndicator,
  TimelineContent,
  TimelineHeader,
  TimelineTitle,
  TimelineTime,
  TimelineDescription,
  TimelineLanes,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  TimelineBar,
  TimelineTick,
  timelineBarVariants,
}
