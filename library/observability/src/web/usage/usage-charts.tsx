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
 * A rate line breaks wherever a bucket has nothing to rate and draws a lone rate as a point
 * (chart-parts' rate runs); the tooltip prints a dash for such a bucket.
 *
 * Every chart can be inspected without a mouse: Recharts' accessibility layer makes the chart a
 * tab stop whose arrow keys walk the buckets and open each one's tooltip.
 *
 * Highlight = fade out the rest: hovering a legend item singles that series out, and so does
 * hovering one of its bars.
 */
import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, XAxis, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@prismshadow/penguin-kit";

import {
  S,
  humanizeTokens,
  bucketAxisLabel,
  bucketFullLabel,
  foldEntitySeries,
  hitRateValues,
  rateSeries,
  sumCounts,
  type EntityCounts,
  type EntitySeries,
} from "@prismshadow/penguin-web/internal";
import {
  ChartLegendRow,
  Empty,
  TooltipBox,
  TooltipRow,
  axisBreaks,
  closeOnEscape,
  formatRate,
  rateAxis,
  rateLines,
  writeRateRuns,
  type LegendEntry,
} from "./chart-parts";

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

/** One ramp, darkest at the bottom of the stack: neighbours stay apart in lightness. */
const TOKEN_COLOR: Record<TokenBucketKey, string> = {
  output: "var(--chart-4)",
  cacheWrite: "var(--chart-3)",
  cacheRead: "var(--chart-5)",
};

/** The cache-hit-rate curve: the chart's ink, so it reads apart from the ramp under it. */
const HIT_RATE_COLOR = "var(--foreground)";

/** The folded tail of a requests chart, and the legend items that name a shape: the neutral. */
const NEUTRAL_COLOR = "var(--muted-foreground)";

/** The i-th drawn entity's colour: chart slot i, or the neutral for the folded tail. */
function entityColor(s: EntitySeries, i: number): string {
  return s.other ? NEUTRAL_COLOR : `var(--chart-${(i % 5) + 1})`;
}

/** Smallest multiple of 4 that covers the data (at least 4), so quartered gridlines land on integers. */
function niceCountMax(...values: number[]): number {
  return Math.max(4, Math.ceil(Math.max(0, ...values) / 4) * 4);
}

/** The x axis every usage chart shares: the bucket's short label. */
export function bucketAxis(
  granularity: UsageGranularity,
  padding?: { left: number; right: number },
) {
  return (
    <XAxis
      dataKey="bucket"
      padding={padding}
      tickLine={false}
      axisLine={false}
      tickMargin={6}
      minTickGap={12}
      tickFormatter={(b: string) => bucketAxisLabel(granularity, b)}
    />
  );
}

/** The chart frame: the kit container at the usage charts' height. */
export const CHART_CLASS = "aspect-auto h-52 w-full";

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
  mono = false,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  /** Per-entity counts, already re-indexed onto `series` by compactCounts — the stack and its rate lines read them by position. */
  entities: EntityCounts[];
  granularity: UsageGranularity;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
  /** The entity labels are identifiers (Agent ids): set in the code face. */
  mono?: boolean;
}) {
  // The singled-out entity (legend or bar hover); null = none.
  const [mark, setMark] = useState<number | null>(null);
  const drawn = foldEntitySeries(entities, S.usage.legendOther);
  if (series.length === 0 || drawn.length === 0) return <Empty />;

  const totals = sumCounts(drawn);
  const totalRate = rateSeries(totals);
  const rates = drawn.map((e) => rateSeries(e));
  const buckets = series.map((p) => p.bucket);
  const rows: Record<string, unknown>[] = series.map((p, i) => {
    const row: Record<string, unknown> = { bucket: p.bucket };
    drawn.forEach((e, si) => {
      row[`req${si}`] = e.requests[i] ?? 0;
    });
    return row;
  });
  const runs = drawn.map((_, si) => writeRateRuns(rows, `rate${si}`, rates[si]!, breaks));
  const config: ChartConfig = Object.fromEntries(
    drawn.map((e, si) => [`req${si}`, { label: e.label, color: entityColor(e, si) }]),
  );
  const lit = (si: number) => mark === null || mark === si;
  const legend: LegendEntry[] = [
    ...drawn.map((e, si) => ({ key: String(si), label: e.label, color: entityColor(e, si) })),
    {
      key: "requests",
      label: S.usage.legendRequestCount,
      color: NEUTRAL_COLOR,
      interactive: false,
    },
    // The lines wear each entity's own colour, so their legend item is about shape, not colour:
    // a neutral dash saying "the lines are the success rate, on the right axis".
    {
      key: "successRate",
      label: S.usage.legendSuccessRate,
      color: NEUTRAL_COLOR,
      shape: "dash",
      interactive: false,
    },
  ];

  return (
    <div>
      <ChartContainer
        config={config}
        className={CHART_CLASS}
        aria-label={label}
        role="group"
        onKeyDown={closeOnEscape}
      >
        <ComposedChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          {bucketAxis(granularity)}
          <YAxis
            domain={[0, niceCountMax(...totals.requests)]}
            tickCount={5}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={32}
          />
          {rateAxis()}
          {axisBreaks(buckets, breaks)}
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={({ active, label: bucket }) => {
              const i = buckets.indexOf(String(bucket));
              if (!active || i < 0) return null;
              return (
                <TooltipBox title={bucketFullLabel(granularity, buckets[i]!)}>
                  {drawn.map((e, si) => (
                    <TooltipRow
                      key={`${e.label}:${si}`}
                      color={entityColor(e, si)}
                      label={e.label}
                      mono={mono && !e.other}
                      strong={mark === si}
                      values={[String(e.requests[i] ?? 0), formatRate(rates[si]![i])]}
                    />
                  ))}
                  {drawn.length > 1 && (
                    <TooltipRow
                      label={S.usage.bucketTotal}
                      values={[String(totals.requests[i] ?? 0), formatRate(totalRate[i])]}
                    />
                  )}
                </TooltipBox>
              );
            }}
          />
          {/* Stacked request bars, bottom-up in list order; only the top of a stack rounds. */}
          {drawn.map((e, si) => (
            <Bar
              key={`req${si}`}
              dataKey={`req${si}`}
              name={e.label}
              stackId="requests"
              fill={entityColor(e, si)}
              fillOpacity={lit(si) ? 1 : 0.15}
              maxBarSize={24}
              radius={si === drawn.length - 1 ? [3, 3, 0, 0] : 0}
              isAnimationActive={false}
              onMouseEnter={() => setMark(si)}
              onMouseLeave={() => setMark(null)}
            />
          ))}
          {/* One success-rate line per entity on the right-hand scale, in that entity's colour,
              drawn after the bars so a line is never hidden behind a tall segment. Dashed, like
              the Token chart's hit-rate curve: the dash is what tells the reader a stroke belongs
              to the right-hand percentage axis rather than to the bars. */}
          {drawn.flatMap((e, si) =>
            rateLines({
              runs: runs[si]!,
              color: entityColor(e, si),
              dash: "4 3",
              opacity: lit(si) ? 1 : 0.15,
              name: e.label,
            }),
          )}
        </ComposedChart>
      </ChartContainer>
      <ChartLegendRow
        className="mt-1.5"
        items={legend}
        mono={mono}
        active={mark === null ? null : String(mark)}
        onHover={(key) => setMark(key === null ? null : Number(key))}
      />
    </div>
  );
}

// —— Token buckets: three-segment stacked bars + a cache-hit-rate curve in front ——

/** Legend keys of the Token chart: the three Token buckets plus the hit-rate curve. */
export type TokenLegendKey = TokenBucketKey | "hitRate";

/**
 * Per-bucket Token buckets → a three-segment stacked bar, bottom-to-top output → cacheWrite →
 * cacheRead, with the cache hit rate drawn as a dashed line **in front of the bars** on its own
 * right-hand 0–100% axis. A bucket with no cache traffic has no hit rate: the line breaks there
 * rather than claiming a rate it did not measure, and the tooltip prints a dash for it.
 *
 * Hovering a column shows the whole bucket — all three Token counts plus the hit rate; hovering
 * a segment singles out that Token kind, and the legend (`legend`, lifted to the card header)
 * singles out a kind or the curve.
 */
export function TokenBarChart({
  label,
  series,
  granularity,
  legend,
  breaks,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  granularity: UsageGranularity;
  /** The legend item currently hovered (highlights matching segments / the curve); null = none. */
  legend?: TokenLegendKey | null;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
}) {
  const [segment, setSegment] = useState<TokenBucketKey | null>(null);
  if (series.length === 0 || series.every((p) => p.total === 0)) return <Empty />;

  const buckets = series.map((p) => p.bucket);
  const rates = hitRateValues(series);
  const rows: Record<string, unknown>[] = series.map((p) => ({
    bucket: p.bucket,
    output: p.output,
    cacheWrite: p.cacheWrite,
    cacheRead: p.cacheRead,
  }));
  const runs = writeRateRuns(rows, "hitRate", rates, breaks);
  const focus: TokenLegendKey | null = segment ?? legend ?? null;
  const config: ChartConfig = Object.fromEntries(
    TOKEN_KEYS.map((k) => [k, { label: bucketLabel(k), color: TOKEN_COLOR[k] }]),
  );

  return (
    <ChartContainer
      config={config}
      className={CHART_CLASS}
      aria-label={label}
      role="group"
      onKeyDown={closeOnEscape}
    >
      <ComposedChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        {bucketAxis(granularity)}
        <YAxis
          tickFormatter={(v: number) => humanizeTokens(Math.round(v))}
          tickLine={false}
          axisLine={false}
          width={44}
        />
        {rateAxis()}
        {axisBreaks(buckets, breaks)}
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, label: bucket }) => {
            const i = buckets.indexOf(String(bucket));
            if (!active || i < 0) return null;
            const p = series[i]!;
            return (
              <TooltipBox title={bucketFullLabel(granularity, p.bucket)}>
                {(["cacheRead", "cacheWrite", "output"] as const).map((k) => (
                  <TooltipRow
                    key={k}
                    color={TOKEN_COLOR[k]}
                    label={bucketLabel(k)}
                    values={[humanizeTokens(p[k])]}
                    strong={focus === k}
                  />
                ))}
                <TooltipRow
                  color={HIT_RATE_COLOR}
                  shape="dash"
                  label={S.usage.legendHitRate}
                  values={[formatRate(rates[i])]}
                  strong={focus === "hitRate"}
                />
              </TooltipBox>
            );
          }}
        />
        {TOKEN_KEYS.map((k, n) => (
          <Bar
            key={k}
            dataKey={k}
            name={bucketLabel(k)}
            stackId="tokens"
            fill={TOKEN_COLOR[k]}
            fillOpacity={focus === null || focus === k ? 1 : 0.2}
            maxBarSize={25}
            radius={n === TOKEN_KEYS.length - 1 ? [3, 3, 0, 0] : 0}
            isAnimationActive={false}
            onMouseEnter={() => setSegment(k)}
            onMouseLeave={() => setSegment(null)}
          />
        ))}
        {/* Cache-hit-rate curve, dashed, in front of the bars on the right-hand 0–100% scale. */}
        {rateLines({
          runs,
          color: HIT_RATE_COLOR,
          dash: "5 4",
          opacity: focus === null || focus === "hitRate" ? 1 : 0.3,
          name: S.usage.legendHitRate,
        })}
      </ComposedChart>
    </ChartContainer>
  );
}

/** Token chart legend (cacheRead / cacheWrite / output + the hit-rate curve): hovering an item highlights the matching marks (fading out the rest). */
export function TokenLegend({
  active,
  onHover,
}: {
  active?: TokenLegendKey | null;
  onHover?: (key: TokenLegendKey | null) => void;
}) {
  const items: LegendEntry[] = [
    ...(["cacheRead", "cacheWrite", "output"] as const).map((k) => ({
      key: k,
      label: bucketLabel(k),
      color: TOKEN_COLOR[k],
    })),
    // The curve's item wears a line-shaped swatch: it is a line on its own axis, not a fourth
    // stack segment.
    { key: "hitRate", label: S.usage.legendHitRate, color: HIT_RATE_COLOR, shape: "dash" },
  ];
  return (
    <ChartLegendRow
      items={items}
      active={active ?? null}
      // The items' keys are the legend keys, so the key a hover reports is one of them.
      onHover={onHover && ((key) => onHover(key as TokenLegendKey | null))}
    />
  );
}
