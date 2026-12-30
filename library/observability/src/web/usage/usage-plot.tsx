/**
 * The plot of a usage chart: axes, grid, bars, rate lines and the bubble. Recharts comes with this
 * file, so usage-charts.tsx loads it when a page with a chart opens, not with the app.
 */
import type { ComponentProps, ReactNode } from "react";
import { CartesianGrid, ComposedChart, Line, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  cn,
  ChartBar,
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@prismshadow/penguin-kit";

import { useLocale } from "@prismshadow/penguin-web/internal";
import { BucketTooltip, RATE_AXIS, axisBreaks, bucketAxis, rateAxis } from "./chart-axes";
import { PointedLine } from "./chart-marks";
import { CHART_CLASS, PLOT_HEIGHT, closeOnEscape } from "./chart-parts";

/** The corners of a stack's topmost bar. */
const TOP_RADIUS: [number, number, number, number] = [3, 3, 0, 0];

/** The room a bar takes of its bucket: more where there are many, so they still read as bars. */
const barRoom = (buckets: number) => ({
  barCategoryGap: buckets > 14 ? "10%" : "20%",
  maxBarSize: 96,
});

/** The radius of a rate line's point: every measured rate has one, joined or alone. */
const RATE_POINT = { radius: 2, activeRadius: 3 };

/** Opacity for bars and rate lines outside the hovered or focused series. */
const DIM_OPACITY = 0.25;

/** One part of every stack, bottom-up in list order: a field of the rows. */
export interface PlotBar {
  key: string;
  name: string;
  fill: string;
}

/** One rate over the buckets. */
export interface PlotRate {
  key: string;
  values: readonly (number | null)[];
  runs: readonly (readonly number[])[];
  dash: string;
  /** The legend's entries that keep it lit. */
  litBy: readonly string[];
}

export default function UsagePlot({
  label,
  config,
  series,
  rows,
  buckets,
  granularity,
  breaks,
  yAxis,
  rateKey,
  formatter,
  bars,
  rates,
  rateColor,
  active,
  onPoint,
  onLeave,
}: {
  label: string;
  config: ChartConfig;
  series: UsageSeriesPoint[];
  rows: Record<string, unknown>[];
  buckets: string[];
  granularity: UsageGranularity;
  breaks: number[] | undefined;
  yAxis: ComponentProps<typeof YAxis>;
  /** The rows' field that gives the percentage axis its scale; no such axis without it. */
  rateKey: string | undefined;
  /** One series' rows in the tooltip, by its field and its place, for bucket `i`. */
  formatter: (key: string, value: unknown, place: number, i: number) => ReactNode;
  bars: PlotBar[];
  rates: PlotRate[];
  rateColor: string;
  /** The entry that is pointed at, in the plot or in the legend. */
  active: string | null;
  onPoint: (key: string) => void;
  /** With no key: the pointer left the plot. */
  onLeave: (key?: string) => void;
}) {
  const { locale } = useLocale();
  const opacity = (...keys: string[]) =>
    active === null || keys.includes(active) ? 1 : DIM_OPACITY;
  return (
    <ChartContainer
      config={config}
      className={cn(PLOT_HEIGHT, CHART_CLASS)}
      aria-label={label}
      role="group"
      onKeyDown={closeOnEscape}
      onMouseLeave={() => onLeave()}
    >
      <ComposedChart
        accessibilityLayer
        aria-label={label}
        data={rows}
        margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        {...barRoom(buckets.length)}
      >
        <CartesianGrid vertical={false} />
        {bucketAxis(granularity, locale)}
        {/* As wide as its longest label. */}
        <YAxis {...yAxis} tickLine={false} axisLine={false} width="auto" />
        {rateKey && rateAxis()}
        {axisBreaks(buckets, breaks)}
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={
            <BucketTooltip
              series={series}
              granularity={granularity}
              formatter={(value, _name, item, place) => {
                const { bucket } = (item.payload ?? {}) as { bucket?: string };
                return formatter(
                  String(item.dataKey),
                  value,
                  place,
                  buckets.indexOf(String(bucket)),
                );
              }}
            />
          }
        />
        <g className="usage-marks">
          {/* Only the top of a stack rounds. */}
          {bars.map(({ key, name, fill }, i) => (
            <ChartBar
              key={key}
              dataKey={key}
              name={name}
              stackId="stack"
              fill={fill}
              fillOpacity={opacity(key)}
              radius={i === bars.length - 1 ? TOP_RADIUS : 0}
              onMouseEnter={() => onPoint(key)}
              onMouseLeave={() => onLeave(key)}
            />
          ))}
          {/* After the bars, so a tall segment never hides a line. */}
          {rates.map(({ key, values, runs, dash, litBy }) => (
            <PointedLine
              key={key}
              buckets={buckets}
              values={values}
              runs={runs}
              yAxisId={RATE_AXIS}
              color={rateColor}
              dash={dash}
              opacity={opacity(...litBy)}
              {...RATE_POINT}
            />
          ))}
        </g>
        {/* Not drawn: its values are what gives the percentage axis a scale. */}
        {rateKey && (
          <Line dataKey={rateKey} yAxisId={RATE_AXIS} stroke="none" tooltipType="none" hide />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}
