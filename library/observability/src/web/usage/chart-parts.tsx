/**
 * What the cost center's four charts share on the kit's Chart (Recharts plus the kit's parts):
 * the empty line, the right-hand rate axis, the axis-break marks, the rate lines and the legend.
 *
 * - A **rate line** (a requests chart's success rates, the Token chart's cache hit rate) is drawn
 *   only where there is a rate. Every rate is a point; neighbouring points are joined by a stroke,
 *   and a bucket with nothing to rate (or an axis break) leaves the line open: `rateRuns` cuts the
 *   rates into runs, and each run is one Recharts `Line` over its own data key, so Recharts never
 *   joins two runs. A run of one draws as its point alone.
 * - An **axis break** (compactSeries dropped an empty interval there) is a dashed hairline at the
 *   end of the bucket before the gap.
 * - The **tooltip** and **legend** are the kit's `ChartTooltipContent` and `ChartLegendContent`:
 *   `TooltipItem` is the row a tooltip's `formatter` returns, and `dashIcon` the legend icon of a
 *   rate line.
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
      // Room for "100%" whole at the widest tick face, so the svg's edge never cuts its percent sign.
      width={44}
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

/** The radius of a rate line's point: every measured rate has one, joined or alone. */
const RATE_POINT_R = 2;

/**
 * The `Line`s of one rate series: a stroke per run with a point on each rate, a lone rate as its
 * point alone. `className` marks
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
        // A point on every measured rate, in a run or alone: on every chart a dot means "a rate
        // was measured in this bucket", never "something happened here".
        dot={{ r: RATE_POINT_R, fill: color, stroke: color, strokeWidth: 0, fillOpacity: opacity }}
        activeDot={{
          r: 3,
          fill: color,
          stroke: "var(--background)",
          strokeWidth: 1,
          fillOpacity: opacity,
          strokeOpacity: opacity,
        }}
        legendType="none"
        // The tooltip names the rate beside its series' own row; a run has no row of its own.
        tooltipType="none"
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

/** A tooltip or legend swatch: a square for bars and areas, a short dash for a rate line. */
export function Swatch({ color, dash = false }: { color: string; dash?: boolean }) {
  // Two drawn dashes, as the line itself is dashed: a short dashed border broke into three ticks
  // that read as typed hyphens. Spans, not an svg: the chart's own svg stays the only one in it.
  return dash ? (
    <span aria-hidden data-swatch="dash" className="inline-flex shrink-0 items-center gap-1">
      <span className="h-0.5 w-2 rounded-full" style={{ backgroundColor: color }} />
      <span className="h-0.5 w-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  ) : (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-[2px]"
      style={{ backgroundColor: color }}
    />
  );
}

/**
 * The legend icon of a rate line, for a `ChartConfig` entry: `ChartLegendContent` draws a config
 * entry's `icon` in place of its square, and a line on the right-hand axis reads as a dash.
 */
export function dashIcon(color: string) {
  return function DashIcon() {
    return <Swatch color={color} dash />;
  };
}

/**
 * One row of a usage chart's tooltip, returned from `ChartTooltipContent`'s `formatter`: the
 * swatch, the series' name, and its figures (requests and rate, or one amount) at the end.
 */
export function TooltipItem({
  color,
  dash = false,
  label,
  values,
  mono = false,
  strong = false,
}: {
  color?: string;
  dash?: boolean;
  label: ReactNode;
  values: string[];
  mono?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex w-full items-center gap-2">
      {color !== undefined ? (
        <Swatch color={color} dash={dash} />
      ) : (
        <span aria-hidden className="inline-block size-2.5 shrink-0" />
      )}
      <div className="flex flex-1 items-center justify-between gap-4 leading-none">
        <span
          className={cn(
            "max-w-40 truncate",
            strong ? "font-medium text-foreground" : "text-muted-foreground",
            mono && "font-mono",
          )}
        >
          {label}
        </span>
        <span className="font-mono font-medium text-foreground tabular-nums">
          {values.join(" · ")}
        </span>
      </div>
    </div>
  );
}
