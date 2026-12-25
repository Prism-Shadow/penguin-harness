import * as React from "react"
import { cn } from "../lib/utils"

type Corner = "top-end" | "top-start" | "bottom-end" | "bottom-start"

const CORNERS: Record<Corner, string> = {
  "top-end": "end-0 top-0",
  "top-start": "start-0 top-0",
  "bottom-end": "end-0 bottom-0",
  "bottom-start": "start-0 bottom-0",
}

/** In a folded row: inside its rounded corner, which would cut it, and beside the icon in its middle, however tall the row is. */
const IN_ROW = "end-0.5 top-[calc(50%-var(--spacing)*2.75)]"

const MARK =
  "pointer-events-none absolute transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)"

/**
 * A small icon on the corner of what stands in the same `relative` box: an avatar, a tile, a
 * button. A round ground of the page's colour parts the two. `on="row"` is for a row folded to its
 * icon. Hidden from assistive technology: what wears it says the same in its own name.
 */
function CornerMark({
  corner = "top-end",
  size = "default",
  on = "box",
  className,
  ...props
}: React.ComponentProps<"span"> & { corner?: Corner; size?: "default" | "sm" | "lg"; on?: "box" | "row" }) {
  return (
    <span
      aria-hidden
      data-slot="corner-mark"
      data-corner={corner}
      className={cn(
        "flex rounded-full bg-background p-px",
        size === "sm" ? "[&>svg]:size-2" : size === "lg" ? "p-0 [&>svg]:size-4" : "[&>svg]:size-2.75",
        MARK,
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
      aria-hidden
      data-slot="corner-count"
      className={cn(
        "start-[calc(50%+var(--spacing))] -top-1 min-w-4 rounded-full px-1 text-center text-xs leading-4 font-semibold text-foreground tabular-nums ring-1 ring-background",
        MARK,
        // Opaque over a coloured icon, and pale enough for the text's own colour.
        tone === "attention"
          ? "bg-[color-mix(in_oklab,var(--warning)_45%,var(--background))]"
          : "bg-[color-mix(in_oklab,var(--muted-foreground)_25%,var(--background))]",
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
      aria-hidden
      data-slot="corner-dot"
      className={cn(
        "size-[round(calc(var(--spacing)*1.5),1px)] rounded-full",
        MARK,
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
