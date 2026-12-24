/**
 * Cost center stat charts, on the kit's Chart (Recharts plus the kit's parts). Every chart is a
 * time series over the page's shared date range and precision —
 * - RequestsChart: one dimension's requests and success rate on one pair of axes — per-bucket
 *   requests stacked by entity on the left count axis, one dashed success-rate line per entity
 *   on the right-hand 0–100% axis (drawn above the bars), a legend underneath. The page mounts
 *   it twice, by Agent and by Model, so both breakdowns are on screen without a toggle. Top
 *   entities keep their own chart colour and the tail folds into a neutral series labelled with
 *   how many it swallowed.
 * - TokenBarChart: per-bucket Token buckets as a three-segment stacked bar (bottom-to-top output
 *   → cacheWrite → cacheRead, one ramp, darkest at the bottom), with the cache hit rate as a
 *   dashed line **in front of the bars** on its own right-hand 0–100% axis.
 * Cost reuses TrendChart (a line over an area, with a dot per point while they stay apart).
 *
 * One x axis for the whole page: every chart is handed the same series with its empty buckets
 * already dropped (compactSeries, called once by the page), so all four run left to right over
 * the same intervals and can be read against each other. A bucket only counts as empty when
 * nothing at all was recorded in it, so an entity that was idle while another one worked keeps
 * its place in that column — as a zero and a dash, not as a missing bucket. `breaks` marks where
 * the axis skipped an interval.
 *
 * A rate line has a point on every rate it measured and breaks wherever a bucket has nothing to
 * rate (`rateRuns`); the tooltip prints a dash for such a bucket.
 *
 * Every chart can be inspected without a mouse: Recharts' accessibility layer makes the chart a
 * tab stop whose arrow keys walk the buckets and open each one's tooltip.
 *
 * The tooltip and legend are the kit's ChartTooltipContent and ChartLegendContent.
 */
import { useCallback, useMemo, useState, type CSSProperties } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@prismshadow/penguin-kit";

import {
  S,
  CHART_SLOTS,
  useLocale,
  humanizeTokens,
  bucketAxisLabel,
  bucketFullLabel,
  foldEntitySeries,
  hitRateValues,
  rateRuns,
  rateSeries,
  sumCounts,
  type EntityCounts,
  type EntitySeries,
} from "@prismshadow/penguin-web/internal";
import {
  Empty,
  RATE_AXIS,
  SettledWidth,
  TooltipItem,
  axisBreaks,
  closeOnEscape,
  dashIcon,
  formatRate,
  rateAxis,
} from "./chart-parts";
import { PointedLine, StackedBars } from "./chart-marks";

export { Empty } from "./chart-parts";

/** The Token kinds a Token bar stacks, bottom to top. */
export type TokenBucketKey = "output" | "cacheWrite" | "cacheRead";
const TOKEN_KEYS: readonly TokenBucketKey[] = ["output", "cacheWrite", "cacheRead"];

/** Bucket name copy: S is a runtime live binding (switching language remounts the whole tree), so it must be read at render time and never cached at module scope. */
function bucketLabel(key: TokenBucketKey): string {
  if (key === "cacheRead") return S.usage.colCacheRead;
  if (key === "cacheWrite") return S.usage.colCacheWrite;
  return S.usage.colOutput;
}

/** Three kinds of Token, so three hues of the kit's palette for kinds, never steps of a ramp. */
const TOKEN_COLOR: Record<TokenBucketKey, string> = {
  output: "var(--kind-1)",
  cacheWrite: "var(--kind-2)",
  cacheRead: "var(--kind-3)",
};

/**
 * Every rate line (success rates, the cache hit rate), its points and its legend dash: the
 * chart's ink, so a line on the right-hand axis reads apart from the bars under it and its
 * points are never taken for a series' own data.
 */
const HIT_RATE_COLOR = "var(--foreground)";

/** The folded tail of a requests chart, and the legend items that name a shape: the neutral. */
const NEUTRAL_COLOR = "var(--muted-foreground)";

/** The radius of a rate line's point: every measured rate has one, joined or alone. */
const RATE_POINT = { radius: 2, activeRadius: 3 };

/** Opacity for bars and rate lines outside the hovered or focused series. */
const DIM_OPACITY = 0.25;

/** Stable legend icons for the rate curves so rerenders on hover never remount them. */
const RATE_LEGEND_ICON = dashIcon(HIT_RATE_COLOR);
const HIT_RATE_ICON = dashIcon(HIT_RATE_COLOR);

/** A bar and its legend entry share one highlight, local to their chart. */
function useSeriesHighlight(config: ChartConfig) {
  const [hovered, setHovered] = useState<string | null>(null);
  const configKeys = useMemo(() => Object.keys(config), [config]);
  const sortLegendItems = useCallback(
    (item: { dataKey?: unknown }) => configKeys.indexOf(String(item.dataKey)),
    [configKeys],
  );
  const handleEnter = useCallback((key: string) => setHovered(key), []);
  const handleLeave = useCallback(
    (key: string) => setHovered((curr) => (curr === key ? null : curr)),
    [],
  );
  const clearHover = useCallback(() => setHovered(null), []);

  const activeKey = hovered !== null && hovered in config ? hovered : null;
  const barOpacity = (key: string) => (activeKey === null || activeKey === key ? 1 : DIM_OPACITY);
  return { activeKey, barOpacity, handleEnter, handleLeave, clearHover, sortLegendItems };
}

/**
 * A drawn entity's colour: its own slot (EntityCounts.slot, keyed to the entity, so a filter
 * never repaints the series that stay), or the neutral for the folded tail. A series without a
 * slot falls back to its place among the drawn ones.
 */
function entityColor(s: EntitySeries, i: number): string {
  return s.other ? NEUTRAL_COLOR : `var(--kind-${((s.slot ?? i) % CHART_SLOTS) + 1})`;
}

/** Smallest multiple of 4 that covers the data (at least 4), so quartered gridlines land on integers. */
function niceCountMax(...values: number[]): number {
  return Math.max(4, Math.ceil(Math.max(0, ...values) / 4) * 4);
}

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

/**
 * The legend's band under the plot, the same in every usage chart: room for two lines of legend
 * (the kit legend's top padding, two 1rem lines and their row gap). Recharts takes the legend's
 * measured height off the plot, so a fixed band keeps the plots of two charts in one row the same
 * height whether a legend runs to one line or two; a third line grows the band rather than spill
 * over the card. A chart with no legend reserves the band empty while a neighbour shares its row,
 * and not at all in one column (see TrendChart).
 */
export const LEGEND_BAND_STYLE: CSSProperties = {
  minHeight: "calc(var(--spacing) * 4 + 2rem)",
};

/** The chart frame: the kit container at the usage charts' height. */
// The chart's svg is a keyboard stop (Recharts' accessibility layer: arrows walk the buckets), and
// the kit's ChartContainer hides its outline, so the container draws the focus ring meanwhile
// (kit gap: ChartContainer has no ring for its focusable surface).
export const CHART_CLASS =
  "aspect-auto h-64 w-full rounded-md has-[.recharts-surface:focus-visible]:ring-2 has-[.recharts-surface:focus-visible]:ring-ring has-[.recharts-surface:focus-visible]:ring-offset-2 has-[.recharts-surface:focus-visible]:ring-offset-background";

// —— Requests + success rate, broken down by entity ——

/**
 * One dimension's requests and success rate on one pair of axes: per-bucket request counts
 * stacked by entity against the left count axis, and one success-rate line per entity against
 * the right-hand 0-100% axis. Only the top MAX_NAMED_SERIES entities are drawn by name; the rest
 * fold into a neutral tail labelled with how many it swallowed.
 *
 * The buckets are the page's compacted ones, and `entities` has been moved onto them by the same
 * kept list (compactCounts), so a column's bars and its rate points come from the same interval.
 */
export function RequestsChart({
  label,
  series,
  entities,
  granularity,
  breaks,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  /** Per-entity counts, already re-indexed onto `series` by compactCounts — the stack and its rate lines read them by position. */
  entities: EntityCounts[];
  granularity: UsageGranularity;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
}) {
  const { locale } = useLocale();
  const otherLabel = S.usage.legendOther;
  const rateLegendLabel = S.usage.legendSuccessRate;

  const chartData = useMemo(() => {
    const drawn = foldEntitySeries(entities, otherLabel);
    if (series.length === 0 || drawn.length === 0) return null;

    const totals = sumCounts(drawn);
    const totalRate = rateSeries(totals);
    const rates = drawn.map((e) => rateSeries(e));
    const buckets = series.map((p) => p.bucket);
    const rows: Record<string, unknown>[] = series.map((p, i) => {
      const row: Record<string, unknown> = { bucket: p.bucket, rateLegend: totalRate[i] };
      drawn.forEach((e, si) => {
        row[`req${si}`] = e.requests[i] ?? 0;
      });
      return row;
    });
    const runs = rates.map((rate) => rateRuns(rate, breaks));
    return { drawn, totals, totalRate, rates, buckets, rows, runs };
  }, [series, entities, breaks, otherLabel]);

  const config: ChartConfig = useMemo(() => {
    if (!chartData) return {};
    return {
      ...Object.fromEntries(
        chartData.drawn.map((e, si) => [
          `req${si}`,
          {
            label: e.label,
            color: entityColor(e, si),
          },
        ]),
      ),
      // Every success-rate line is the one ink, and this is its key: "the dashed lines are the
      // success rate, on the right axis". Which entity a line is, its hover and the tooltip say.
      rateLegend: { label: rateLegendLabel, icon: RATE_LEGEND_ICON },
    };
  }, [chartData, rateLegendLabel]);

  const { activeKey, barOpacity, handleEnter, handleLeave, clearHover, sortLegendItems } =
    useSeriesHighlight(config);
  if (!chartData) return <Empty />;

  const { drawn, totals, totalRate, rates, buckets, rows, runs } = chartData;
  const rateOpacity = (si: number) =>
    activeKey === null || activeKey === "rateLegend" || activeKey === `req${si}` ? 1 : DIM_OPACITY;

  return (
    <SettledWidth>
      <ChartContainer
        config={config}
        className={CHART_CLASS}
        aria-label={label}
        role="group"
        onKeyDown={closeOnEscape}
        onMouseLeave={clearHover}
      >
        <ComposedChart
          accessibilityLayer
          aria-label={label}
          data={rows}
          margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          {bucketAxis(granularity, locale)}
          <YAxis
            domain={[0, niceCountMax(...totals.requests)]}
            tickCount={5}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={32}
            includeHidden
          />
          {rateAxis()}
          {axisBreaks(buckets, breaks)}
          <ChartTooltip
            includeHidden
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  bucketFullLabel(granularity, String(payload[0]?.payload?.bucket ?? ""), locale)
                }
                // Each entity's row carries its requests and its success rate; the last one is
                // followed by the bucket's total when there is more than one entity.
                formatter={(_value, _name, item, index) => {
                  const si = Number(String(item.dataKey).slice(3));
                  const i = buckets.indexOf(
                    String((item.payload as { bucket?: string } | undefined)?.bucket),
                  );
                  const e = drawn[si]!;
                  return (
                    <>
                      <TooltipItem
                        color={entityColor(e, si)}
                        label={e.label}
                        values={[String(e.requests[i] ?? 0), formatRate(rates[si]![i])]}
                      />
                      {index === drawn.length - 1 && drawn.length > 1 && (
                        <TooltipItem
                          label={S.usage.bucketTotal}
                          strong
                          values={[String(totals.requests[i] ?? 0), formatRate(totalRate[i])]}
                        />
                      )}
                    </>
                  );
                }}
              />
            }
          />
          {/* Stacked request bars, bottom-up in list order; only the top of a stack rounds. */}
          {drawn.map((e, si) => (
            <Bar
              key={`req${si}`}
              dataKey={`req${si}`}
              name={e.label}
              stackId="requests"
              fill={entityColor(e, si)}
              hide
            />
          ))}
          <g className="usage-marks">
            <StackedBars
              rows={rows}
              series={drawn.map((e, si) => ({
                key: `req${si}`,
                color: entityColor(e, si),
                opacity: barOpacity(`req${si}`),
              }))}
              maxBarSize={24}
              onEnter={handleEnter}
              onLeave={handleLeave}
            />
            {/* One success-rate line per entity on the right-hand scale, all in the chart's ink,
            drawn after the bars so a tall segment never hides it. Dashed, like the Token chart's
            hit-rate curve: the dash says the stroke belongs to the right-hand percentage axis. */}
            {drawn.map((e, si) => (
              <PointedLine
                key={`rate${si}`}
                buckets={buckets}
                values={rates[si]!}
                runs={runs[si]!}
                yAxisId={RATE_AXIS}
                color={HIT_RATE_COLOR}
                dash="4 3"
                opacity={rateOpacity(si)}
                {...RATE_POINT}
              />
            ))}
          </g>
          {/* The success rate's legend entry. Its values are what gives the percentage axis a scale. */}
          <Line dataKey="rateLegend" yAxisId={RATE_AXIS} stroke="none" tooltipType="none" hide />
          <ChartLegend
            // In the order the config lists them (the series, then the rate line), not by name.
            itemSorter={sortLegendItems}
            wrapperStyle={LEGEND_BAND_STYLE}
            content={
              <ChartLegendContent
                className="flex-wrap gap-x-4 gap-y-1"
                activeKey={activeKey}
                onItemEnter={handleEnter}
                onItemLeave={handleLeave}
              />
            }
          />
        </ComposedChart>
      </ChartContainer>
    </SettledWidth>
  );
}

// —— Token buckets: three-segment stacked bars + a cache-hit-rate curve in front ——

/**
 * Per-bucket Token buckets → a three-segment stacked bar, bottom-to-top output → cacheWrite →
 * cacheRead, with the cache hit rate drawn as a dashed line **in front of the bars** on its own
 * right-hand 0–100% axis. A bucket with no cache traffic has no hit rate: the line breaks there
 * rather than claiming a rate it did not measure, and the tooltip prints a dash for it.
 *
 * Hovering a column (or walking the buckets with the arrow keys) shows the whole bucket: all three
 * Token counts plus the hit rate.
 */
export function TokenBarChart({
  label,
  series,
  granularity,
  breaks,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  granularity: UsageGranularity;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
}) {
  const { locale } = useLocale();
  const outputLabel = bucketLabel("output");
  const cacheWriteLabel = bucketLabel("cacheWrite");
  const cacheReadLabel = bucketLabel("cacheRead");
  const hitRateLegendLabel = S.usage.legendHitRate;

  const chartData = useMemo(() => {
    if (series.length === 0 || series.every((p) => p.total === 0)) return null;

    const buckets = series.map((p) => p.bucket);
    const rates = hitRateValues(series);
    const rows: Record<string, unknown>[] = series.map((p, i) => ({
      bucket: p.bucket,
      hitRateLegend: rates[i],
      output: p.output,
      cacheWrite: p.cacheWrite,
      cacheRead: p.cacheRead,
    }));
    const runs = rateRuns(rates, breaks);
    return { buckets, rates, rows, runs };
  }, [series, breaks]);

  const config: ChartConfig = useMemo(
    () => ({
      output: { label: outputLabel, color: TOKEN_COLOR.output },
      cacheWrite: { label: cacheWriteLabel, color: TOKEN_COLOR.cacheWrite },
      cacheRead: { label: cacheReadLabel, color: TOKEN_COLOR.cacheRead },
      hitRateLegend: { label: hitRateLegendLabel, icon: HIT_RATE_ICON },
    }),
    [outputLabel, cacheWriteLabel, cacheReadLabel, hitRateLegendLabel],
  );

  const { activeKey, barOpacity, handleEnter, handleLeave, clearHover, sortLegendItems } =
    useSeriesHighlight(config);
  if (!chartData) return <Empty />;

  const { buckets, rates, rows, runs } = chartData;
  const hitRateOpacity = activeKey === null || activeKey === "hitRateLegend" ? 1 : DIM_OPACITY;

  return (
    <SettledWidth>
      <ChartContainer
        config={config}
        className={CHART_CLASS}
        aria-label={label}
        role="group"
        onKeyDown={closeOnEscape}
        onMouseLeave={clearHover}
      >
        <ComposedChart
          accessibilityLayer
          aria-label={label}
          data={rows}
          margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          {bucketAxis(granularity, locale)}
          <YAxis
            tickFormatter={(v: number) => humanizeTokens(Math.round(v))}
            tickLine={false}
            axisLine={false}
            width={44}
            includeHidden
          />
          {rateAxis()}
          {axisBreaks(buckets, breaks)}
          <ChartTooltip
            includeHidden
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  bucketFullLabel(granularity, String(payload[0]?.payload?.bucket ?? ""), locale)
                }
                // The three Token kinds, then the bucket's hit rate (a dash where nothing was cached).
                formatter={(value, _name, item, index) => {
                  const k = item.dataKey as TokenBucketKey;
                  const i = buckets.indexOf(
                    String((item.payload as { bucket?: string } | undefined)?.bucket),
                  );
                  return (
                    <>
                      <TooltipItem
                        color={TOKEN_COLOR[k]}
                        label={bucketLabel(k)}
                        values={[humanizeTokens(Number(value))]}
                      />
                      {index === TOKEN_KEYS.length - 1 && (
                        <TooltipItem
                          color={HIT_RATE_COLOR}
                          dash
                          label={S.usage.legendHitRate}
                          values={[formatRate(rates[i])]}
                        />
                      )}
                    </>
                  );
                }}
              />
            }
          />
          {TOKEN_KEYS.map((k) => (
            <Bar
              key={k}
              dataKey={k}
              name={bucketLabel(k)}
              stackId="tokens"
              fill={TOKEN_COLOR[k]}
              hide
            />
          ))}
          <g className="usage-marks">
            <StackedBars
              rows={rows}
              series={TOKEN_KEYS.map((k) => ({
                key: k,
                color: TOKEN_COLOR[k],
                opacity: barOpacity(k),
              }))}
              maxBarSize={25}
              onEnter={handleEnter}
              onLeave={handleLeave}
            />
            {/* Cache-hit-rate curve, dashed, in front of the bars on the right-hand 0–100% scale. */}
            <PointedLine
              buckets={buckets}
              values={rates}
              runs={runs}
              yAxisId={RATE_AXIS}
              color={HIT_RATE_COLOR}
              dash="5 4"
              opacity={hitRateOpacity}
              {...RATE_POINT}
            />
          </g>
          {/* The hit rate's legend entry. Its values are what gives the percentage axis a scale. */}
          <Line dataKey="hitRateLegend" yAxisId={RATE_AXIS} stroke="none" tooltipType="none" hide />
          <ChartLegend
            // In the order the config lists them (the series, then the rate line), not by name.
            itemSorter={sortLegendItems}
            wrapperStyle={LEGEND_BAND_STYLE}
            content={
              <ChartLegendContent
                className="flex-wrap gap-x-4 gap-y-1"
                activeKey={activeKey}
                onItemEnter={handleEnter}
                onItemLeave={handleLeave}
              />
            }
          />
        </ComposedChart>
      </ChartContainer>
    </SettledWidth>
  );
}
