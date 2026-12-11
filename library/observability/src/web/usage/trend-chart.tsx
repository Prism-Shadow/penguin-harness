/**
 * Cost trend chart, on the kit's Chart: one series, so it takes the first chart colour — a line
 * with a dot on every data point over a faint area down to the baseline, which reinforces the
 * trend over time. Hovering (or walking the buckets with the arrow keys, Recharts' accessibility
 * layer) opens the bucket's tooltip.
 *
 * The chart fills its card and never scrolls. The caller hands over a series whose empty buckets
 * have already been dropped (usage-controls' compactSeries), so the points sit left to right over
 * only the intervals that recorded something. A bucket that ran but has no priced model still
 * counts: it reads as a cost of 0, not a dash. `breaks` marks where the axis skipped an interval.
 */
import { Area, CartesianGrid, ComposedChart, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@prismshadow/penguin-kit";

import { formatMoney, bucketFullLabel, type Currency } from "@prismshadow/penguin-web/internal";
import { Empty, TooltipBox, TooltipRow, axisBreaks, closeOnEscape } from "./chart-parts";
import { CHART_CLASS, bucketAxis } from "./usage-charts";

const COST_COLOR = "var(--chart-1)";

/**
 * Buckets past which per-point dots stop being drawn: a dot needs room or the row fuses into a
 * rope (61 minute buckets in a half-width card). Past it only the hovered point gets its dot.
 */
const MAX_DOTTED_POINTS = 40;

export function TrendChart({
  label,
  series,
  granularity,
  currency = "USD",
  breaks,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  granularity: UsageGranularity;
  currency?: Currency;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
}) {
  // Nothing was recorded anywhere in the range: an empty grid would read as a flat zero cost,
  // so say there is nothing rather than draw nothing.
  if (series.length === 0) return <Empty />;

  const rows = series.map((p) => ({ bucket: p.bucket, cost: p.cost ?? 0 }));
  const buckets = series.map((p) => p.bucket);
  const config: ChartConfig = { cost: { label, color: COST_COLOR } };
  const dotted = series.length <= MAX_DOTTED_POINTS;

  return (
    <ChartContainer
      config={config}
      className={CHART_CLASS}
      aria-label={label}
      role="group"
      onKeyDown={closeOnEscape}
    >
      <ComposedChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        {bucketAxis(granularity, { left: 12, right: 12 })}
        <YAxis
          tickFormatter={(v: number) => formatMoney(v, currency)}
          tickLine={false}
          axisLine={false}
          width={56}
        />
        {axisBreaks(buckets, breaks)}
        <ChartTooltip
          cursor={{ stroke: "var(--border)" }}
          content={({ active, label: bucket }) => {
            const i = buckets.indexOf(String(bucket));
            if (!active || i < 0) return null;
            return (
              <TooltipBox title={bucketFullLabel(granularity, buckets[i]!)}>
                <TooltipRow
                  color={COST_COLOR}
                  label={label}
                  values={[formatMoney(rows[i]!.cost, currency)]}
                />
              </TooltipBox>
            );
          }}
        />
        <Area
          dataKey="cost"
          type="linear"
          stroke={COST_COLOR}
          strokeWidth={1.5}
          fill={COST_COLOR}
          fillOpacity={0.12}
          isAnimationActive={false}
          dot={
            dotted
              ? { r: 2.5, fill: COST_COLOR, fillOpacity: 1, stroke: COST_COLOR, strokeWidth: 0 }
              : false
          }
          activeDot={{ r: 4, fill: COST_COLOR, stroke: "var(--background)", strokeWidth: 1 }}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
