import * as React from "react"
import { cn } from "../lib/utils"

/** In a folded row: inside its corner, whose rounding cuts, and beside the icon, however tall the row is. */
const IN_ROW = "end-0.5 top-1/2 -mt-2.75"

const CORNERS = { "top-end": "end-0 top-0", "bottom-end": "end-0 bottom-0", "top-start": "start-0 top-0" }

const MARK =
  "pointer-events-none absolute rounded-full transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)"

/** What every mark is: out of the reading order and out of the pointer's way. */
const mark = (slot: string, ...classes: (string | undefined)[]) => ({
  "aria-hidden": true,
  "data-slot": slot,
  className: cn(MARK, ...classes),
})

/**
 * A small icon on the corner of what stands in the same `relative` box: an avatar, a tile, a
 * button. A round ground of the page's colour parts the two. `on="row"` is for a row folded to its
 * icon. `size="lg"` tells how something stands, such as a running install: a whole icon, half outside. Hidden from assistive technology: what wears it says the same in its own name.
 */
function CornerMark({
  corner = "top-end",
  on = "box",
  size = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & {
  corner?: keyof typeof CORNERS
  on?: "box" | "row"
  size?: "default" | "lg"
}) {
  return (
    <span
      {...mark(
        "corner-mark",
        "flex bg-background",
        size === "lg" ? "-m-1.5 [&>svg]:size-4" : "p-px [&>svg]:size-2.75",
        on === "row" ? IN_ROW : CORNERS[corner],
        className
      )}
      {...props}
    />
  )
}

/** A count as it is shown: past `max` it is "99+". */
const cappedCount = (count: number, max = 99) => (count > max ? `${max}+` : String(count))

/**
 * How many things wait behind an icon, up to the `max` shown in full. It starts at the icon's corner
 * and a longer number grows outwards, so the icon under it can still be told: leave it that room.
 * `tone="attention"`: someone asks for the reader.
 */
function CornerCount({
  count,
  max = 99,
  tone = "neutral",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  count: number
  max?: number
  tone?: "neutral" | "attention"
}) {
  return (
    <span
      {...mark(
        "corner-count",
        "start-1/2 ms-1 -top-1 min-w-4 px-1 text-center text-xs leading-4 font-semibold text-foreground tabular-nums ring-1 ring-background",
        // Opaque over a coloured icon, and pale enough for the text's own colour.
        tone === "attention" ? "bg-count-attention" : "bg-count",
        className
      )}
      {...props}
    >
      {cappedCount(count, max)}
    </span>
  )
}

/**
 * Something waits behind an icon, which its button's name and tooltip tell. It stands on the
 * drawing's own corner, however large the button is; `on="row"` is for a row folded to its icon,
 * clear of a coloured drawing. Whole pixels: any other size is drawn wider than high.
 */
function CornerDot({
  tone = "neutral",
  on = "icon",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  tone?: "neutral" | "attention"
  on?: "icon" | "row"
}) {
  return (
    <span
      {...mark(
        "corner-dot",
        "size-[round(calc(var(--spacing)*1.5),1px)]",
        on === "row"
          ? IN_ROW
          : "start-[calc(50%+var(--spacing)*0.875)] bottom-[calc(50%+var(--spacing)*0.875)]",
        tone === "attention" ? "bg-warning" : "bg-info",
        className
      )}
      {...props}
    />
  )
}

export { CornerMark, CornerCount, CornerDot, cappedCount }
