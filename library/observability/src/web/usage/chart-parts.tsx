/**
 * What the cost center's four charts share on the kit's Chart (Recharts plus the kit's parts):
 * the empty line, the right-hand rate axis, the axis-break marks, the rate lines and the legend.
 *
 * - A **rate line** (a requests chart's success rates, the Token chart's cache hit rate) is drawn
 *   only where there is a rate. Neighbouring rates are joined by a stroke, a lone rate is a point,
 *   and a bucket with nothing to rate (or an axis break) leaves the line open: `rateRuns` cuts the
 *   rates into runs, and each run is one Recharts `Line` over its own data key, so Recharts never
 *   joins two runs. A run of one draws as its dot alone.
 * - An **axis break** (compactSeries dropped an empty interval there) is a dashed hairline at the
 *   end of the bucket before the gap.
 * - The **legend** is the kit's look of a chart legend with the usage charts' one interaction:
 *   hovering an item singles that series out (the rest fade).
 */
import type { KeyboardEvent, ReactNode } from "react";
import { Line, ReferenceLine, YAxis } from "recharts";
import { Empty as KitEmpty, EmptyDescription, cn } from "@prismshadow/penguin-kit";

import { S, formatPercent, rateRuns } from "@prismshadow/penguin-web/internal";

/** Empty state for a chart card (defaults to "no usage records yet"; the errors panel passes its own copy). */
export function Empty({ text }: { text?: string }) {
  return (
    <KitEmpty className="py-6">
      <EmptyDescription>{text ?? S.usage.empty}</EmptyDescription>
    </KitEmpty>
  );
}

/** The id of the right-hand 0–100% axis every rate line is drawn against. */
export const RATE_AXIS = "rate";

/** The right-hand 0–100% axis of a chart that carries a rate. */
export function rateAxis() {
  return (
    <YAxis
      yAxisId={RATE_AXIS}
      orientation="right"
      domain={[0, 100]}
      ticks={[0, 50, 100]}
      tickFormatter={(v: number) => `${v}%`}
      tickLine={false}
      axisLine={false}
      width={36}
    />
  );
}

/** A measured zero prints 0%; an unavailable ratio prints a dash. */
export function formatRate(v: number | null | undefined): string {
  return formatPercent(v == null ? null : v / 100);
}

/** One rate line's data keys and how each run draws, for a chart's data rows and its `Line`s. */
export interface RateRuns {
  /** The data key of each run, in order. */
  keys: string[];
  /** The bucket indices of each run (a run of one is a lone point). */
  runs: number[][];
}

/**
 * Cut `rates` into runs (rateRuns) and write each run's values into `rows` under its own key
 * (`<prefix>:<run>`), null outside the run — so a `Line` per key joins only that run's points.
 */
export function writeRateRuns(
  rows: Record<string, unknown>[],
  prefix: string,
  rates: readonly (number | null)[],
  breaks: readonly number[] | undefined,
): RateRuns {
  const runs = rateRuns(rates, breaks);
  const keys = runs.map((_, r) => `${prefix}:${r}`);
  runs.forEach((run, r) => {
    for (const row of rows) row[keys[r]!] = null;
    for (const i of run) rows[i]![keys[r]!] = rates[i];
  });
  return { keys, runs };
}

/**
 * The `Line`s of one rate series: a stroke per run, a lone rate as a point. `className` marks
 * the layer (`usage-rate-run`, `usage-rate-point`) so a test can tell the two apart.
 */
export function rateLines({
  runs,
  color,
  dash,
  opacity = 1,
  name,
}: {
  runs: RateRuns;
  color: string;
  dash: string;
  opacity?: number;
  /** The series' name in the tooltip payload. */
  name: string;
}) {
  return runs.keys.map((key, r) => {
    const lone = runs.runs[r]!.length === 1;
    return (
      <Line
        key={key}
        yAxisId={RATE_AXIS}
        dataKey={key}
        name={name}
        type="linear"
        connectNulls={false}
        isAnimationActive={false}
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray={dash}
        strokeOpacity={lone ? 0 : opacity}
        className={lone ? "usage-rate-point" : "usage-rate-run"}
        dot={
          lone ? { r: 3, fill: color, stroke: color, strokeWidth: 0, fillOpacity: opacity } : false
        }
        activeDot={{ r: 3, fill: color, stroke: "var(--background)", strokeWidth: 1 }}
        legendType="none"
      />
    );
  });
}

/**
 * Esc closes the bubble the arrow keys opened: Recharts walks buckets from the keyboard but has
 * no key to put the bubble away, and it hides the bubble when the chart loses focus.
 */
export function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Escape") return;
  const target = event.target;
  if (target instanceof SVGElement || target instanceof HTMLElement) target.blur();
}

/** Dashed hairlines where the axis skipped an empty interval: at the end of the bucket before it. */
export function axisBreaks(buckets: readonly string[], breaks: readonly number[] | undefined) {
  return (breaks ?? [])
    .filter((i) => buckets[i] !== undefined)
    .map((i) => (
      <ReferenceLine
        key={`break-${i}`}
        x={buckets[i]}
        position="end"
        stroke="var(--border)"
        strokeDasharray="2 3"
        ifOverflow="extendDomain"
      />
    ));
}

/** A legend item: what it names, how its mark looks, and whether hovering it singles it out. */
export interface LegendEntry {
  key: string;
  label: string;
  /** The series' colour: a CSS colour (a `var(--chart-n)`). */
  color: string;
  /** A square for bars, a dash for a line on the right-hand axis. */
  shape?: "square" | "dash";
  interactive?: boolean;
}

/** The swatch of a legend item or a tooltip row. */
export function Swatch({ color, shape = "square" }: { color: string; shape?: "square" | "dash" }) {
  return shape === "dash" ? (
    <span
      aria-hidden
      className="inline-block h-0 w-3 shrink-0 border-t-[1.5px] border-dashed"
      style={{ borderColor: color }}
    />
  ) : (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-[2px]"
      style={{ backgroundColor: color }}
    />
  );
}

/** A chart's legend: hovering an interactive item singles that series out. */
export function ChartLegendRow({
  items,
  active,
  onHover,
  mono = false,
  className,
}: {
  items: LegendEntry[];
  active: string | null;
  onHover?: (key: string | null) => void;
  /** Labels are identifiers (Agent ids): set in the code face. */
  mono?: boolean;
  className?: string;
}) {
  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground",
        className,
      )}
      onMouseLeave={() => onHover?.(null)}
    >
      {items.map((item) => {
        const interactive = item.interactive !== false && onHover !== undefined;
        return (
          <li
            key={item.key}
            className={cn(
              "flex min-w-0 items-center gap-1.5 transition-opacity",
              active !== null && interactive && active !== item.key && "opacity-40",
            )}
            onMouseEnter={interactive ? () => onHover(item.key) : undefined}
          >
            <Swatch color={item.color} shape={item.shape} />
            <span className={cn("truncate", mono && interactive && "font-mono")}>{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The bubble a chart's tooltip shows: the bucket's full name over its rows. */
export function TooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      role="tooltip"
      className="grid min-w-40 gap-1 rounded-lg bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10"
    >
      <p className="font-medium">{title}</p>
      {children}
    </div>
  );
}

/** One tooltip row: swatch, name, then one or two figures right-aligned. */
export function TooltipRow({
  color,
  shape,
  label,
  values,
  strong = false,
  mono = false,
}: {
  color?: string;
  shape?: "square" | "dash";
  label: string;
  values: string[];
  strong?: boolean;
  mono?: boolean;
}) {
  return (
    <p className={cn("flex items-center gap-1.5", strong && "font-medium")}>
      {color !== undefined ? (
        <Swatch color={color} shape={shape} />
      ) : (
        <span aria-hidden className="inline-block size-2.5 shrink-0" />
      )}
      <span className={cn("max-w-40 truncate text-muted-foreground", mono && "font-mono")}>
        {label}
      </span>
      {values.map((v, i) => (
        <span
          key={i}
          className={cn("min-w-8 text-end tabular-nums text-foreground", i === 0 && "ml-auto pl-2")}
        >
          {v}
        </span>
      ))}
    </p>
  );
}
