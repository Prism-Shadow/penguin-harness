"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { KIND_COLORS, kindPaint, type KindColor } from "../lib/kind-color"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

/** One part of the total. */
interface UsageBarItem {
  /** Stable across renders; names the part to the highlight. */
  key: string
  label: string
  /** Its quantity; zero or less takes no room and is not listed. */
  value: number
  /** The value as the reader sees it ("1.6 GB"); the raw number when left out. */
  display?: string
  /** A color for kinds by name (`"violet"`), or any CSS color; by place when left out, and the muted ink past the seventh. */
  color?: KindColor | (string & {})
}

/** Where a part sits along the track, in percent. */
interface UsageBarPlace {
  key: string
  left: number
  width: number
}

/**
 * The parts' places along the track: proportional to their values, end to end in order, filling
 * `fill` percent of it. A part of zero or less takes no place; one whose share would fall under
 * `minShare` is held at it, and the others share what is left.
 */
function usageBarPlaces(
  items: readonly Pick<UsageBarItem, "key" | "value">[],
  minShare = 0,
  fill = 100
): UsageBarPlace[] {
  const shown = items.filter((s) => Number.isFinite(s.value) && s.value > 0)
  if (shown.length === 0 || !(fill > 0)) return []
  const floor = Math.min(Math.max(0, minShare), 100 / shown.length)
  const pinned = new Set<number>()
  let widths: number[] = []
  for (;;) {
    const free = shown.reduce((n, s, i) => (pinned.has(i) ? n : n + s.value), 0)
    const room = 100 - pinned.size * floor
    widths = shown.map((s, i) => (pinned.has(i) ? floor : (s.value / free) * room))
    const under = widths.flatMap((w, i) => (!pinned.has(i) && w < floor ? [i] : []))
    if (under.length === 0) break
    for (const i of under) pinned.add(i)
  }
  const scale = Math.min(100, fill) / 100
  let left = 0
  return shown.map((s, i) => {
    const width = widths[i] * scale
    const place = { key: s.key, left, width }
    left += width
    return place
  })
}

const usageBarVariants = cva("pk-usage-bar flex w-full min-w-0 flex-col", {
  variants: {
    size: {
      default: "pk-usage-bar-size-default",
      sm: "pk-usage-bar-size-sm",
    },
  },
  defaultVariants: { size: "default" },
})

const MIN_SHARE = { default: 0.75, sm: 2 }

type UsageBarContextValue = {
  label: string
  /** Every part given, with its color; `listed` are those that take room. */
  every: (UsageBarItem & { color: string })[]
  listed: (UsageBarItem & { color: string })[]
  places: UsageBarPlace[]
  active: string | null
  setActive: (key: string | null) => void
  hasLegend: boolean
  setHasLegend: (on: boolean) => void
}

const UsageBarContext = React.createContext<UsageBarContextValue | null>(null)

function useUsageBar(part: string) {
  const ctx = React.useContext(UsageBarContext)
  if (!ctx) throw new Error(`${part} must be inside <UsageBar>`)
  return ctx
}

// Pointing at a segment or a legend entry fades the other parts.
/**
 * How one total splits into parts, as one stacked bar: storage by kind, spend by agent, a context
 * window by source. Each part takes a share proportional to its value in the order given; a part
 * too small to see is held at a sliver, and a part of zero is left out. `max` sets what the whole
 * track stands for, so bars in a list compare (the rest of each track stays empty).
 *
 * Children are its parts: `UsageBarTrack` (the default when there are none) and `UsageBarLegend`.
 * With a legend, the legend is the text screen readers get; without one the track is an image named
 * by `label` and its parts.
 */
function UsageBar({
  items,
  max,
  label,
  size = "default",
  className,
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof usageBarVariants> & {
    items: readonly UsageBarItem[]
    /** What the whole track stands for, when more than the parts' sum. */
    max?: number
    /** The bar's accessible name ("Storage used"). */
    label: string
  }) {
  const [active, setActive] = React.useState<string | null>(null)
  const [hasLegend, setHasLegend] = React.useState(false)
  const total = items.reduce((n, s) => (Number.isFinite(s.value) && s.value > 0 ? n + s.value : n), 0)
  const scale = Math.max(total, max ?? 0)
  const places = usageBarPlaces(items, MIN_SHARE[size ?? "default"], scale > 0 ? (total / scale) * 100 : 0)
  // A color goes with a part's place among all of them, so it stays when another part falls to zero.
  const every = items.map((item, i) => ({
    ...item,
    color: kindPaint(item.color ?? KIND_COLORS[i] ?? "var(--muted-foreground)"),
  }))
  const listed = places.map((p) => every.find((c) => c.key === p.key)!)
  return (
    <UsageBarContext.Provider value={{ label, every, listed, places, active, setActive, hasLegend, setHasLegend }}>
      <div
        data-slot="usage-bar"
        data-size={size}
        role="group"
        aria-label={label}
        className={cn(usageBarVariants({ size }), className)}
        {...props}
      >
        {children ?? <UsageBarTrack />}
      </div>
    </UsageBarContext.Provider>
  )
}

function UsageBarTrack({ className, ...props }: React.ComponentProps<"div">) {
  const { label, listed, places, active, setActive, hasLegend } = useUsageBar("UsageBarTrack")
  const t = useKitStrings()
  const spoken = listed.map((s) => `${s.label} ${s.display ?? s.value}`).join(t.listSeparator)
  return (
    <div
      data-slot="usage-bar-track"
      {...(hasLegend
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": spoken ? t.usageBarSummary.replace("{label}", () => label).replace("{parts}", () => spoken) : label })}
      className={cn("pk-usage-bar-track relative w-full overflow-hidden", className)}
      onPointerLeave={() => setActive(null)}
      {...props}
    >
      {places.map((place, i) => {
        const item = listed[i]
        return (
          <span
            key={place.key}
            data-slot="usage-bar-segment"
            data-dimmed={(active !== null && active !== place.key) || undefined}
            title={`${item.label} ${item.display ?? item.value}`}
            onPointerEnter={() => setActive(place.key)}
            className="pk-usage-bar-segment absolute inset-y-0"
            style={{ insetInlineStart: `${place.left}%`, width: `${place.width}%`, background: item.color }}
          />
        )
      })}
    </div>
  )
}

function UsageBarLegend({
  showEmpty = false,
  columns = false,
  className,
  ...props
}: React.ComponentProps<"ul"> & {
  /** Lists the parts of zero too, so the list keeps its length whatever the values are. */
  showEmpty?: boolean
  /**
   * A column on a phone, two in a container of 28rem, three in one of 36rem: a name stands under a
   * name, takes a second line rather than be cut and never breaks a word, and each value has the room
   * of "888.8 MB", so values that arrive later move nothing.
   */
  columns?: boolean
}) {
  const { every, listed, active, setActive, setHasLegend } = useUsageBar("UsageBarLegend")
  React.useLayoutEffect(() => {
    setHasLegend(true)
    return () => setHasLegend(false)
  }, [setHasLegend])
  return (
    <ul
      data-slot="usage-bar-legend"
      className={cn(
        "pk-usage-bar-legend",
        columns ? "grid grid-cols-1 @md:grid-cols-[repeat(2,auto)] @xl:grid-cols-[repeat(3,auto)]" : "flex flex-wrap",
        className
      )}
      onPointerLeave={() => setActive(null)}
      {...props}
    >
      {(showEmpty ? every : listed).map((item) => (
        <li
          key={item.key}
          data-slot="usage-bar-legend-item"
          data-dimmed={(active !== null && active !== item.key) || undefined}
          onPointerEnter={() => setActive(item.key)}
          className={cn("pk-usage-bar-legend-item flex items-center", columns ? "min-w-min" : "min-w-0")}
        >
          <span aria-hidden className="pk-usage-bar-swatch shrink-0" style={{ background: item.color }} />
          <span className={cn("pk-usage-bar-legend-label", columns ? "min-w-min" : "min-w-0 truncate")} title={columns ? undefined : item.label}>
            {item.label}
          </span>
          <span className={cn("pk-usage-bar-legend-value shrink-0", columns && "min-w-16")}>{item.display ?? item.value}</span>
        </li>
      ))}
    </ul>
  )
}

export {
  UsageBar,
  UsageBarLegend,
  UsageBarTrack,
  usageBarPlaces,
  usageBarVariants,
  type UsageBarItem,
  type UsageBarPlace,
}
