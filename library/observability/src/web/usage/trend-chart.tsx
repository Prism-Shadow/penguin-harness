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
import { useId, useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@prismshadow/penguin-kit";

import {
  formatMoney,
  formatMoneyAxis,
  bucketFullLabel,
  useLocale,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import { Empty, SettledWidth, TooltipItem, axisBreaks, closeOnEscape } from "./chart-parts";
import { PointedLine } from "./chart-marks";
import { CHART_CLASS, bucketAxis } from "./usage-charts";

const COST_COLOR = "var(--chart-1)";

/**
 * The cost chart's legend: none, but while the charts stand two to a row (@4xl/main, the page's
 * two-column grid) it holds the band the neighbour's legend takes (LEGEND_BAND_STYLE's height),
 * so the two plots share their zero line and date labels. In one column there is no neighbour,
 * and the plot runs down to the card's padding.
 */
function NoLegend() {
  return <div aria-hidden className="@4xl/main:min-h-[calc(var(--spacing)*4+2rem)]" />;
}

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
  money: moneyProp,
  paired = false,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  granularity: UsageGranularity;
  currency?: Currency;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
  /** How an amount reads on the axis and in the tooltip; the usage page's own precision by default. */
  money?: (usd: number) => string;
  /**
   * Stands beside another chart in a two-column grid: hold the band its legend takes, so the two
   * plots share their zero line and date labels. Alone (company finance) there is no band.
   */
  paired?: boolean;
}) {
  // An id of the chart's own: two cost charts on one page must not share a gradient.
  const { locale } = useLocale();
  const fillId = `cost-fill${useId().replace(/[^\w-]/g, "")}`;
  const { rows, buckets, costs, runs } = useMemo(() => {
    const rows = series.map((p) => ({ bucket: p.bucket, cost: p.cost ?? 0 }));
    return {
      rows,
      buckets: rows.map((r) => r.bucket),
      costs: rows.map((r) => r.cost),
      runs: [rows.map((_, i) => i)],
    };
  }, [series]);
  // Nothing was recorded anywhere in the range: an empty grid would read as a flat zero cost,
  // so say there is nothing rather than draw nothing.
  if (series.length === 0) return <Empty />;
  const money = moneyProp ?? ((v: number) => formatMoney(v, currency));

  const peak = Math.max(0, ...costs);
  const max = Math.max(1e-9, peak);
  // The axis's own four equal intervals, stated here so the axis labels are made for them: their
  // decimals follow the step, so a tiny range never prints one figure on two ticks. A range that
  // cost nothing has no step to follow (its top is a placeholder): its axis is a single zero.
  const ticks = peak > 0 ? [0, 0.25, 0.5, 0.75, 1].map((fraction) => max * fraction) : [0];
  // A caller's own formatter (company finance) keeps its axis; the usage page's follows the step.
  const axisMoney = moneyProp === undefined && peak > 0 ? formatMoneyAxis(ticks, currency) : money;
  const config: ChartConfig = { cost: { label, color: COST_COLOR } };
  const dotted = series.length <= MAX_DOTTED_POINTS;

  return (
    <SettledWidth>
      <ChartContainer
        config={config}
        className={CHART_CLASS}
        aria-label={label}
        role="group"
        onKeyDown={closeOnEscape}
      >
        <ComposedChart
          accessibilityLayer
          aria-label={label}
          data={rows}
          // right 32 + the 56px money axis = the siblings' 44 + 44 (count axis + rate axis), so
          // two charts in one row share their plot width and their date ticks.
          margin={{ top: 8, right: 32, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          {bucketAxis(granularity, locale)}
          <YAxis
            domain={[0, max]}
            ticks={ticks}
            tickFormatter={(v: number) => axisMoney(v)}
            tickLine={false}
            axisLine={false}
            width={56}
            includeHidden
          />
          {axisBreaks(buckets, breaks)}
          <ChartTooltip
            includeHidden
            cursor={{ stroke: "var(--border)" }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  bucketFullLabel(granularity, String(payload[0]?.payload?.bucket ?? ""), locale)
                }
                formatter={(value) => (
                  <TooltipItem color={COST_COLOR} label={label} values={[money(Number(value))]} />
                )}
              />
            }
          />
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={COST_COLOR} stopOpacity={0.4} />
              <stop offset="95%" stopColor={COST_COLOR} stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <Area dataKey="cost" stroke={COST_COLOR} hide />
          <g className="usage-marks">
            <PointedLine
              buckets={buckets}
              values={costs}
              runs={runs}
              color={COST_COLOR}
              radius={dotted ? 2.5 : undefined}
              activeRadius={4}
              area={`url(#${fillId})`}
            />
          </g>
          {/* One series needs no key; beside a neighbour the band its legend takes stays reserved
            (NoLegend), so the two plots share their zero line and date labels. */}
          {paired && <ChartLegend content={NoLegend} />}
        </ComposedChart>
      </ChartContainer>
    </SettledWidth>
  );
}
