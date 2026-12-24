"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import * as RechartsPrimitive from "recharts"
import type { TooltipValueType } from "recharts"

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: "", dark: ".dark" } as const

const INITIAL_DIMENSION = { width: 320, height: 200 } as const
type TooltipNameType = number | string

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode
    icon?: React.ComponentType
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
>

type ChartContextProps = {
  config: ChartConfig
}

const ChartContext = React.createContext<ChartContextProps | null>(null)

function useChart() {
  const context = React.useContext(ChartContext)

  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />")
  }

  return context
}

function ChartContainer({
  id,
  className,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig
  children: React.ComponentProps<
    typeof RechartsPrimitive.ResponsiveContainer
  >["children"]
  initialDimension?: {
    width: number
    height: number
  }
}) {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "pk-chart flex aspect-video justify-center text-xs [&_[class*='-axis-tick-value']]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector]:outline-hidden [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-surface]:outline-hidden [&_[class*='recharts-zIndex-layer']]:outline-hidden",
          className
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer
          initialDimension={initialDimension}
        >
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => {
  const colorConfig = Object.entries(config).filter(
    ([, config]) => config.theme ?? config.color
  )

  if (!colorConfig.length) {
    return null
  }

  return (
    <style
      dangerouslySetInnerHTML={{
        __html: Object.entries(THEMES)
          .map(
            ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, itemConfig]) => {
    const color =
      itemConfig.theme?.[theme as keyof typeof itemConfig.theme] ??
      itemConfig.color
    return color ? `  --color-${key}: ${color};` : null
  })
  .join("\n")}
}
`
          )
          .join("\n"),
      }}
    />
  )
}

const ChartTooltip = RechartsPrimitive.Tooltip

function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = "dot",
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  color,
  nameKey,
  labelKey,
  valueFormatter,
}: React.ComponentProps<typeof RechartsPrimitive.Tooltip> &
  React.ComponentProps<"div"> & {
    hideLabel?: boolean
    hideIndicator?: boolean
    indicator?: "line" | "dot" | "dashed"
    nameKey?: string
    labelKey?: string
    /**
     * Writes a row's value, keeping the row's swatch and name (`formatter` replaces the whole row).
     * Token counts read `formatTokenCount(value)`: 399K, not 399,000.
     */
    valueFormatter?: (value: TooltipValueType, name: TooltipNameType | undefined) => React.ReactNode
  } & Omit<
    RechartsPrimitive.DefaultTooltipContentProps<
      TooltipValueType,
      TooltipNameType
    >,
    "accessibilityLayer"
  >) {
  const { config } = useChart()

  const tooltipLabel = React.useMemo(() => {
    if (hideLabel || !payload?.length) {
      return null
    }

    const [item] = payload
    const key = `${labelKey ?? item?.dataKey ?? item?.name ?? "value"}`
    const itemConfig = getPayloadConfigFromPayload(config, item, key)
    const value =
      !labelKey && typeof label === "string"
        ? (config[label]?.label ?? label)
        : itemConfig?.label

    if (labelFormatter) {
      return (
        <div className={cn("font-medium whitespace-nowrap", labelClassName)}>
          {labelFormatter(value, payload)}
        </div>
      )
    }

    if (!value) {
      return null
    }

    return <div className={cn("font-medium whitespace-nowrap", labelClassName)}>{value}</div>
  }, [
    label,
    labelFormatter,
    payload,
    hideLabel,
    labelClassName,
    config,
    labelKey,
  ])

  if (!active || !payload?.length) {
    return null
  }

  const nestLabel = payload.length === 1 && indicator !== "dot"

  return (
    <div
      data-slot="chart-tooltip"
      className={cn("pk-chart-tooltip grid w-max max-w-[min(var(--container-xs),90vw)] min-w-32 items-start", className)}
    >
      {!nestLabel ? tooltipLabel : null}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== "none")
          .map((item, index) => {
            const key = `${nameKey ?? item.name ?? item.dataKey ?? "value"}`
            const itemConfig = getPayloadConfigFromPayload(config, item, key)
            const indicatorColor = color ?? item.payload?.fill ?? item.color

            return (
              // A caller's formatter may return several rows (a fragment): they stack, one per line,
              // instead of sitting side by side and widening the tooltip to both.
              formatter && item?.value !== undefined && item.name ? (
                <div key={index} data-slot="chart-tooltip-row" className="grid w-full gap-1.5">
                  {formatter(item.value, item.name, item, index, item.payload)}
                </div>
              ) : (
              <div
                key={index}
                data-slot="chart-tooltip-row"
                className={cn(
                  "flex w-full items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground",
                  indicator === "dot" && "items-center"
                )}
              >
                  <>
                    {itemConfig?.icon ? (
                      <itemConfig.icon />
                    ) : (
                      !hideIndicator && (
                        <div
                          className={cn(
                            "shrink-0 rounded-[calc(var(--radius-xs)/2)] border-(--color-border) bg-(--color-bg)",
                            {
                              "h-2.5 w-2.5": indicator === "dot",
                              "w-1": indicator === "line",
                              // ui-allow hand-size: two borders side by side, as strong as the line in the chart
                              "w-0 border-[1.5px] border-dashed bg-transparent":
                                indicator === "dashed",
                              "my-0.5": nestLabel && indicator === "dashed",
                            }
                          )}
                          style={
                            {
                              "--color-bg": indicatorColor,
                              "--color-border": indicatorColor,
                            } as React.CSSProperties
                          }
                        />
                      )
                    )}
                    <div
                      className={cn(
                        "flex flex-1 justify-between gap-4 leading-none",
                        nestLabel ? "items-end" : "items-center"
                      )}
                    >
                      <div className="grid gap-1.5">
                        {nestLabel ? tooltipLabel : null}
                        <span data-slot="chart-tooltip-name" className="whitespace-nowrap text-muted-foreground">
                          {itemConfig?.label ?? item.name}
                        </span>
                      </div>
                      {item.value != null && (
                        <span data-slot="chart-tooltip-value" className="pk-chart-tooltip-value whitespace-nowrap">
                          {valueFormatter
                            ? valueFormatter(item.value, item.name)
                            : typeof item.value === "number"
                              ? item.value.toLocaleString()
                              : String(item.value)}
                        </span>
                      )}
                    </div>
                  </>
              </div>
              )
            )
          })}
      </div>
    </div>
  )
}

const ChartLegend = RechartsPrimitive.Legend

/** What stands for a series beside its name: a square for bars and areas, two dashes for a dashed line. */
function ChartSwatch({
  color,
  shape = "square",
  className,
  style,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> & {
  /** Any CSS color; `var(--kind-1)` … `var(--kind-7)` for kinds. */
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
      style={{ color, ...style }}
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
function legendEntryProps(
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
interface ChartKeyItem {
  /** Stable across renders; names the entry to `activeKey` and the callbacks. */
  key: string
  label: React.ReactNode
  /** Any CSS color; `var(--kind-1)` … `var(--kind-7)` for kinds. */
  color: string
  /** `dash` for a dashed line. */
  shape?: "square" | "dash"
}

/**
 * A chart's legend as a list of its own, under or over the plot: for a chart that isn't Recharts',
 * and wherever the entries may wrap, since it takes the room it needs and none of the plot's. With
 * `onItemEnter` and `onItemLeave` an entry is lit by pointer and keyboard, and the others fade.
 */
function ChartKey({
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

function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  verticalAlign = "bottom",
  nameKey,
  activeKey,
  onItemEnter,
  onItemLeave,
}: React.ComponentProps<"div"> & {
  hideIcon?: boolean
  nameKey?: string
  /** The chart series highlighted by a mark or a legend item. */
  activeKey?: string | null
  /** Item callbacks use the same key as the chart config, including a custom nameKey. */
  onItemEnter?: (key: string) => void
  onItemLeave?: (key: string) => void
} & RechartsPrimitive.DefaultLegendContentProps) {
  const { config } = useChart()

  if (!payload?.length) {
    return null
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center gap-4",
        verticalAlign === "top" ? "pb-3" : "pt-3",
        className
      )}
    >
      {payload
        .filter((item) => item.type !== "none")
        .map((item, index) => {
          const key = `${nameKey ?? item.dataKey ?? "value"}`
          const itemKey = getPayloadConfigKey(config, item, key)
          const itemConfig = config[itemKey]

          return (
            <div
              key={index}
              {...legendEntryProps(itemKey, { activeKey, onItemEnter, onItemLeave })}
            >
              {itemConfig?.icon && !hideIcon ? (
                <itemConfig.icon />
              ) : (
                <ChartSwatch color={item.color ?? "currentColor"} />
              )}
              {itemConfig?.label}
            </div>
          )
        })}
    </div>
  )
}

function getPayloadConfigKey(
  config: ChartConfig,
  payload: unknown,
  key: string
) {
  if (typeof payload !== "object" || payload === null) {
    return key
  }

  const payloadPayload =
    "payload" in payload &&
    typeof payload.payload === "object" &&
    payload.payload !== null
      ? payload.payload
      : undefined

  let configLabelKey: string = key

  if (
    key in payload &&
    typeof payload[key as keyof typeof payload] === "string"
  ) {
    configLabelKey = payload[key as keyof typeof payload] as string
  } else if (
    payloadPayload &&
    key in payloadPayload &&
    typeof payloadPayload[key as keyof typeof payloadPayload] === "string"
  ) {
    configLabelKey = payloadPayload[
      key as keyof typeof payloadPayload
    ] as string
  }

  return configLabelKey in config ? configLabelKey : key
}

function getPayloadConfigFromPayload(
  config: ChartConfig,
  payload: unknown,
  key: string
) {
  if (typeof payload !== "object" || payload === null) {
    return undefined
  }

  return config[getPayloadConfigKey(config, payload, key)]
}

// Props for a Recharts series that draws settled on mount and tweens a later change of what it
// shows (DESIGN.md §Motion: a series toggle, new figures). Pass the value that changes (the active
// series' key, a range) and spread the result on the series: `<Bar {...useChartTween(key)} />`.
// Until `key` first changes the series does not animate, so the chart never draws itself in on
// load; from then on a change tweens from the old marks over `--duration-enter`. Under reduced
// motion it never animates.
/** Spread on a series: settled on mount, it tweens each later change of `key`. */
function useChartTween(key: unknown): {
  isAnimationActive: boolean
  animationDuration: number
  animationEasing: "ease-out"
} {
  const first = React.useRef(key)
  const [changed, setChanged] = React.useState(false)
  if (!changed && !Object.is(first.current, key)) setChanged(true)
  const duration = React.useMemo(() => {
    if (!changed || typeof window === "undefined") return 0
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0
    const value = getComputedStyle(document.documentElement).getPropertyValue("--duration-enter").trim()
    const n = parseFloat(value)
    if (Number.isNaN(n)) return 0
    return value.endsWith("ms") ? n : n * 1000
  }, [changed])
  return { isAnimationActive: duration > 0, animationDuration: duration, animationEasing: "ease-out" }
}

export {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  ChartKey,
  type ChartKeyItem,
  ChartSwatch,
  ChartStyle,
  useChartTween,
}
