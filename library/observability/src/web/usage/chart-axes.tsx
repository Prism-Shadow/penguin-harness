/**
 * What the cost center's charts take from Recharts: the axes, the marks where the axis skipped empty
 * intervals, and the tooltip of a bucket. It comes with a plot (usage-plot.tsx), never with the page.
 */
import type { ComponentProps } from "react";
import { ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartTooltipContent } from "@prismshadow/penguin-kit";

import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { S, bucketAxisLabel, bucketFullLabel, useLocale } from "@prismshadow/penguin-web/internal";

/**
 * The x axis every usage chart shares: the bucket's short label. Always a band scale, so a chart
 * with no Bar (the cost trend, where Recharts would pick a point scale) puts its ticks at the same
 * band centres as the bar charts beside it and shows the same labels.
 */
export function bucketAxis(granularity: UsageGranularity, locale: "zh" | "en") {
  return (
    <XAxis
      dataKey="bucket"
      scale="band"
      // The labels' own height (tick offset + one 12px line, 23.5px): Recharts' default 30 left
      // 6.5px empty under the dates, which a chart with no legend under it (finance) shows.
      height={24}
      tickLine={false}
      axisLine={false}
      tickMargin={6}
      minTickGap={12}
      // Every label or an even subset (every other, every third…): Recharts' default drops
      // whichever label collides, which leaves uneven gaps on a narrow plot.
      interval="equidistantPreserveStart"
      includeHidden
      tickFormatter={(b: string) => bucketAxisLabel(granularity, b, locale)}
    />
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
      includeHidden
      ticks={[0, 50, 100]}
      tickFormatter={(v: number) => `${v}%`}
      tickLine={false}
      axisLine={false}
      // "100%" whole at every text size: the svg's edge never cuts its percent sign.
      width="auto"
    />
  );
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

/** The kit's tooltip for one bucket of `series`; a bucket without a request says so in place of its rows. */
export function BucketTooltip({
  series,
  payload,
  formatter,
  granularity,
  ...props
}: { series: readonly UsageSeriesPoint[]; granularity: UsageGranularity } & ComponentProps<
  typeof ChartTooltipContent
>) {
  const { locale } = useLocale();
  const bucket = (payload?.[0]?.payload as { bucket?: string } | undefined)?.bucket;
  const idle = series.some((p) => p.bucket === bucket && p.requests === 0 && p.total === 0);
  return (
    <ChartTooltipContent
      {...props}
      labelFormatter={() =>
        bucket === undefined ? "" : bucketFullLabel(granularity, bucket, locale)
      }
      payload={idle ? payload?.slice(0, 1) : payload}
      formatter={
        idle ? () => <span className="text-muted-foreground">{S.usage.noUse}</span> : formatter
      }
    />
  );
}
