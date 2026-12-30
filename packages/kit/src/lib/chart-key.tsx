/**
 * The parts of a chart that need no Recharts: its key, for a chart drawn by hand and for a plot that is
 * still on its way. In a file of their own, so that a screen with one of them doesn't load Recharts.
 */
import * as React from "react"
import { kindPaint } from "./kind-color"
import { cn } from "./utils"

/** What stands for a series beside its name: a square for bars and areas, two dashes for a dashed line. */
export function ChartSwatch({
  color,
  shape = "square",
  className,
  style,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> & {
  /** A color for kinds by name (`"violet"`), or any CSS color. */
  color: string
  shape?: "square" | "dash"
}) {
  const dash = <span className="h-0.5 w-2 rounded-full bg-current" />
  return (
    <span
      aria-hidden
      data-slot="chart-swatch"
      data-shape={shape}
      className={cn(
        "inline-flex shrink-0",
        shape === "dash" ? "items-center gap-1" : "h-2 w-2 rounded-[calc(var(--radius-xs)/2)] bg-current",
        className
      )}
      style={{ color: kindPaint(color), ...style }}
      {...props}
    >
      {shape === "dash" && (
        <>
          {dash}
          {dash}
        </>
      )}
    </span>
  )
}

/** What a legend shares with a key: an entry's look, and which one is lit. */
export function legendEntryProps(
  key: string,
  {
    activeKey,
    onItemEnter,
    onItemLeave,
  }: {
    activeKey?: string | null
    onItemEnter?: (key: string) => void
    onItemLeave?: (key: string) => void
  }
) {
  const interactive = Boolean(onItemEnter || onItemLeave)
  const isDimmed = activeKey != null && activeKey !== key
  return {
    "data-active": (activeKey != null && activeKey === key) || undefined,
    "data-dimmed": isDimmed || undefined,
    tabIndex: interactive ? 0 : undefined,
    onMouseEnter: onItemEnter && (() => onItemEnter(key)),
    onMouseLeave: onItemLeave && (() => onItemLeave(key)),
    onFocus: onItemEnter && (() => onItemEnter(key)),
    onBlur: onItemLeave && (() => onItemLeave(key)),
    className: cn(
      "flex items-center gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:text-muted-foreground",
      interactive && "rounded-sm transition-opacity focus-visible:ring-2 focus-visible:ring-ring",
      isDimmed && "opacity-30"
    ),
  }
}

/** One entry of a `ChartKey`. */
export interface ChartKeyItem {
  /** Stable across renders; names the entry to `activeKey` and the callbacks. */
  key: string
  label: React.ReactNode
  /** A color for kinds by name (`"violet"`), or any CSS color. */
  color: string
  /** `dash` for a dashed line. */
  shape?: "square" | "dash"
}

/**
 * A chart's legend as a list of its own, under or over the plot: for a chart that isn't Recharts',
 * and wherever the entries may wrap, since it takes the room it needs and none of the plot's. With
 * `onItemEnter` and `onItemLeave` an entry is lit by pointer and keyboard, and the others fade.
 */
export function ChartKey({
  items,
  activeKey,
  onItemEnter,
  onItemLeave,
  className,
  ...props
}: Omit<React.ComponentProps<"ul">, "children"> & {
  items: readonly ChartKeyItem[]
  /** The entry that is lit, by a mark of the chart or by the key itself. */
  activeKey?: string | null
  onItemEnter?: (key: string) => void
  onItemLeave?: (key: string) => void
}) {
  return (
    <ul
      data-slot="chart-key"
      className={cn("flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs", className)}
      {...props}
    >
      {items.map(({ key, label, color, shape }) => (
        <li key={key} {...legendEntryProps(key, { activeKey, onItemEnter, onItemLeave })}>
          <ChartSwatch color={color} shape={shape} />
          {label}
        </li>
      ))}
    </ul>
  )
}
