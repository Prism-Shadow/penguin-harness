"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, incrementFlag } from "../lib/dom-flag"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

// A stat is a size container (it steps its value down when narrow), and a size container has no
// intrinsic width: in a shrink-to-fit parent (a flex row, an auto grid track, a popover) it would
// collapse to zero and its label and value would draw over the next stat. `min-w-24` is the floor.
const statVariants = cva("pk-stat @container/stat min-w-24", {
  variants: {
    variant: {
      default: "pk-stat-variant-default",
      outline: "pk-stat-variant-outline",
    },
  },
  defaultVariants: { variant: "default" },
})

/**
 * One reading: a label, the value under it and an optional line of detail. A reading is not a
 * control, so the stat is plain elements; `variant="outline"` sets it in its own tile.
 */
function Stat({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof statVariants>) {
  const hasAction = hasChildElement(children, (el) => el.type === StatAction)
  return (
    <div
      data-slot="stat"
      data-variant={variant}
      data-has-action={hasAction ? "" : undefined}
      className={cn(statVariants({ variant }), className)}
      {...props}
    >
      {children}
    </div>
  )
}

/**
 * A row of stats. By default it fits as many columns as it can, each at least `--stat-min` (12rem)
 * wide, and leaves the rest of the row empty. With `columns` the stats share the row instead: that
 * many equal columns while each is at least `--stat-min` (9rem here), otherwise one column, so a
 * row never breaks into a short last row with an empty slot. Four or six columns step through half
 * (2 by 2, 3 by 2) before one. The gap is `--stat-gap` (16px); set the variable, not a `gap-*`
 * class, so the column maths follows it.
 */
function StatGroup({
  className,
  columns,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  /** The most columns the row takes; the stats stretch to fill it. */
  columns?: 2 | 3 | 4 | 5 | 6
}) {
  return (
    <div
      data-slot="stat-group"
      data-columns={columns}
      style={columns ? ({ "--stat-columns": columns, ...style } as React.CSSProperties) : style}
      className={cn("pk-stat-group grid", className)}
      {...props}
    />
  )
}

/** A run of label text: up to two lines, then an ellipsis, with the full text as a title while cut. */
function StatLabelText({ children, titled }: { children: string; titled: boolean }) {
  const ref = useOverflowTitle<HTMLSpanElement>({ enabled: titled, lines: true })
  return (
    <span ref={ref} data-slot="stat-label-text" className="min-w-0 line-clamp-2 wrap-break-word">
      {children}
    </span>
  )
}

/**
 * What the reading is. An icon before the text names it at a glance. The text wraps to a second
 * line rather than lose the word that says what the number is, and is cut after two, with a title.
 */
function StatLabel({ className, children, ...props }: React.ComponentProps<"div">) {
  const titled = props.title == null
  const out: React.ReactNode[] = []
  let run = ""
  const flush = () => {
    if (run.trim() !== "")
      out.push(
        <StatLabelText key={`text-${out.length}`} titled={titled}>
          {run}
        </StatLabelText>
      )
    run = ""
  }
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") run += String(child)
    else {
      flush()
      out.push(child)
    }
  }
  flush()
  return (
    <div
      data-slot="stat-label"
      className={cn("pk-stat-label flex min-w-0 items-start", className)}
      {...props}
    >
      {out}
    </div>
  )
}

/**
 * The value. Put a `StatUnit` after the number for a smaller unit or suffix. A number never wraps
 * inside itself: it steps down a size in a narrow stat, and the unit moves to the next line whole.
 */
function StatValue({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="stat-value"
      className={cn("pk-stat-value flex min-w-0 flex-wrap items-baseline whitespace-nowrap", className)}
      {...props}
    />
  )
}

function StatUnit({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="stat-unit" className={cn("pk-stat-unit min-w-0 whitespace-normal wrap-anywhere", className)} {...props} />
}

/** One quiet line under the value: what the number is measured against, or how it moved. */
function StatDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="stat-description"
      className={cn("pk-stat-description wrap-break-word", className)}
      {...props}
    />
  )
}

/**
 * A badge or a button at the top-right of a stat, beside its label: a trend (`+12.5%`) or a link
 * to the detail. It takes the trailing column of the label and value rows, as CardAction does.
 */
function StatAction({ className, ref, ...props }: React.ComponentProps<"div">) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (parent?.getAttribute("data-slot") !== "stat") return
    return incrementFlag(parent, "data-has-action")
  }, [])
  return (
    <div
      ref={composedRef}
      data-slot="stat-action"
      className={cn("pk-stat-action flex shrink-0 items-start", className)}
      {...props}
    />
  )
}

/**
 * A reading in a row of readings: an icon and a value, such as a turn's tokens, speed or cost.
 * The icon alone does not say which reading it is, so `label` names the chip, as its accessible
 * name and its tooltip.
 */
function StatChip({
  className,
  label,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  /** What the reading is: the chip's tooltip and accessible name. */
  label: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            data-slot="stat-chip"
            role="group"
            aria-label={label}
            className={cn("pk-stat-chip inline-flex shrink-0 items-center", className)}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export {
  Stat,
  StatGroup,
  StatLabel,
  StatValue,
  StatUnit,
  StatDescription,
  StatAction,
  StatChip,
  statVariants,
}
