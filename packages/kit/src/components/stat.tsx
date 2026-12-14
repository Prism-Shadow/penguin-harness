"use client"

import type * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { truncateText } from "../lib/text"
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
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof statVariants>) {
  return (
    <div
      data-slot="stat"
      data-variant={variant}
      className={cn(statVariants({ variant }), className)}
      {...props}
    />
  )
}

/**
 * A row of stats. By default it fits as many columns as it can, each at least `--stat-min` (12rem)
 * wide, and leaves the rest of the row empty. With `columns` the stats share the row instead: that
 * many equal columns at most, fewer once a column would be narrower than `--stat-min` (9rem here),
 * so four tiles become a 2 by 2 grid on a phone, not four full-width blocks. The gap is
 * `--stat-gap` (16px); set the variable, not a `gap-*` class, so the column maths follows it.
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

/** What the reading is. An icon before the text names it at a glance; the text truncates with a title. */
function StatLabel({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="stat-label"
      className={cn("pk-stat-label flex min-w-0 items-center", className)}
      {...props}
    >
      {truncateText(children, undefined, { titled: props.title == null })}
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
function StatAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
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
