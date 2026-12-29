/**
 * The cost center's charts, one at a time over every bucket of the range:
 * - RequestsChart: one dimension's cost, Tokens or requests, stacked by Agent or by model; by
 *   requests also a success rate per entity.
 * - TokenBarChart: Tokens by kind, with the cache hit rate.
 *
 * A rate is a dashed line in front of the bars, on the right-hand 0–100% axis. It has a point on
 * every rate measured and breaks where a bucket has nothing to rate (`rateRuns`). The arrow keys walk
 * the buckets. The legend stands under the plot, so it may wrap without meeting the dates.
 */
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  cn,
  ChartBar,
  ChartContainer,
  ChartKey,
  ChartTooltip,
  type ChartKeyItem,
} from "@prismshadow/penguin-kit";

import {
  S,
  CHART_SLOTS,
  useLocale,
  humanizeTokens,
  formatMoney,
  countTicks,
  moneyTicks,
  bucketAxisLabel,
  foldEntitySeries,
  hitRateValues,
  rateRuns,
  rateSeries,
  sumCounts,
  type Currency,
  type EntityCounts,
  type EntitySeries,
} from "@prismshadow/penguin-web/internal";
import {
  BucketTooltip,
  Empty,
  RATE_AXIS,
  SettledWidth,
  TooltipItem,
  axisBreaks,
  closeOnEscape,
  formatRate,
  rateAxis,
} from "./chart-parts";
import { PointedLine } from "./chart-marks";

export { Empty } from "./chart-parts";

/** The Token kinds a Token bar stacks, bottom to top. */
export type TokenBucketKey = "output" | "cacheWrite" | "cacheRead";
export const TOKEN_KEYS: readonly TokenBucketKey[] = ["output", "cacheWrite", "cacheRead"];

/** Bucket name copy: S is a runtime live binding (switching language remounts the whole tree), so it must be read at render time and never cached at module scope. */
export function bucketLabel(key: TokenBucketKey): string {
  if (key === "cacheRead") return S.usage.colCacheRead;
  if (key === "cacheWrite") return S.usage.colCacheWrite;
  return S.usage.colOutput;
}

/** Three kinds of Token, so three hues of the kit's palette for kinds, never steps of a ramp. */
export const TOKEN_COLOR: Record<TokenBucketKey, string> = {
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

/**
 * A drawn entity's colour: its own slot (EntityCounts.slot, keyed to the entity, so a filter
 * never repaints the series that stay), or the neutral for the folded tail. A series without a
 * slot falls back to its place among the drawn ones.
 */
export function entityColor(s: Pick<EntitySeries, "other" | "slot">, i: number): string {
  return s.other ? NEUTRAL_COLOR : `var(--kind-${((s.slot ?? i) % CHART_SLOTS) + 1})`;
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

/** The corners of a stack's topmost bar. */
const TOP_RADIUS: [number, number, number, number] = [3, 3, 0, 0];

/** The room a bar takes of its bucket: more where there are many, so they still read as bars. */
const barRoom = (buckets: number) => ({
  barCategoryGap: buckets > 14 ? "10%" : "20%",
  maxBarSize: 96,
});

/** The chart frame: the kit container across its card; each chart names its height. */
export const CHART_CLASS = "aspect-auto w-full";

/** What points at a series: the pointer on one of its bars, or on its name in the legend. */
interface Highlight {
  /** 1 while nothing is pointed at, or one of `keys` is. */
  opacity: (...keys: string[]) => number;
  hover: (key: string) => { onMouseEnter: () => void; onMouseLeave: () => void };
}

/** What both charts are drawn in: axes, tooltip, legend and highlight around their `children`. */
function BucketChart({
  label,
  series,
  rows,
  buckets,
  granularity,
  breaks,
  yAxis,
  rateKey,
  formatter,
  legend,
  showKey = true,
  children,
}: {
  label: string;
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
  legend: ChartKeyItem[];
  showKey?: boolean;
  children: (highlight: Highlight) => ReactNode;
}) {
  const { locale } = useLocale();
  const [hovered, setHovered] = useState<string | null>(null);
  const active = legend.some(({ key }) => key === hovered) ? hovered : null;
  const leave = (key: string) => setHovered((now) => (now === key ? null : now));
  const config = Object.fromEntries(
    legend.map(({ key, label, color, shape }) => [
      key,
      shape === "dash" ? { label } : { label, color },
    ]),
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <SettledWidth>
        <ChartContainer
          config={config}
          className={cn("h-56", CHART_CLASS)}
          aria-label={label}
          role="group"
          onKeyDown={closeOnEscape}
          onMouseLeave={() => setHovered(null)}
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
              {children({
                opacity: (...keys) => (active === null || keys.includes(active) ? 1 : DIM_OPACITY),
                hover: (key) => ({
                  onMouseEnter: () => setHovered(key),
                  onMouseLeave: () => leave(key),
                }),
              })}
            </g>
            {/* Not drawn: its values are what gives the percentage axis a scale. */}
            {rateKey && (
              <Line dataKey={rateKey} yAxisId={RATE_AXIS} stroke="none" tooltipType="none" hide />
            )}
          </ComposedChart>
        </ChartContainer>
      </SettledWidth>
      {showKey && (
        <ChartKey items={legend} activeKey={active} onItemEnter={setHovered} onItemLeave={leave} />
      )}
    </div>
  );
}

// —— Requests + success rate, broken down by entity ——

/** What a chart's bars are high by. */
export type UsageMeasure = "cost" | "tokens" | "requests";

/**
 * One dimension's cost, Tokens or requests per bucket. Only the top MAX_NAMED_SERIES entities are
 * drawn by name; the rest fold into a neutral tail labelled with how many it swallowed.
 */
export function RequestsChart({
  label,
  series,
  entities,
  granularity,
  breaks,
  measure = "requests",
  currency = "USD",
  showKey = true,
}: {
  /** The chart's accessible name. */
  label: string;
  series: UsageSeriesPoint[];
  /** Per-entity counts, aligned with `series`; `values` holds the Tokens or the cost when `measure` asks for them. */
  entities: EntityCounts[];
  granularity: UsageGranularity;
  /** Indices after which the series skipped at least one empty bucket (see compactSeries). */
  breaks?: number[];
  measure?: UsageMeasure;
  /** The currency a cost reads in; amounts are USD. */
  currency?: Currency;
  /** Off for a single series that the heading over the chart already names. */
  showKey?: boolean;
}) {
  const otherLabel = S.usage.legendOther;
  const rated = measure === "requests";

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
        row[`req${si}`] = (e.values ?? e.requests)[i] ?? 0;
      });
      return row;
    });
    const runs = rates.map((rate) => rateRuns(rate, breaks));
    return { drawn, totals, totalRate, rates, buckets, rows, runs };
  }, [series, entities, breaks, otherLabel]);

  if (!chartData) return <Empty />;

  const { drawn, totals, totalRate, rates, buckets, rows, runs } = chartData;
  const counts = countTicks(Math.max(0, ...totals.requests));
  const cost = moneyTicks(Math.max(0, ...(totals.values ?? []).map((v) => v ?? 0)), currency);
  const amount = (v: number | null | undefined) =>
    measure === "cost" ? formatMoney(v, currency) : humanizeTokens(v ?? 0);
  /** A row of the bubble: its requests with their success rate, or its amount. */
  const figures = (e: Omit<EntityCounts, "label">, rate: (number | null)[], i: number) =>
    rated ? [String(e.requests[i] ?? 0), formatRate(rate[i])] : [amount(e.values?.[i])];
  const legend: ChartKeyItem[] = [
    ...drawn.map((e, si) => ({ key: `req${si}`, label: e.label, color: entityColor(e, si) })),
    // Every success-rate line is the one ink, and this is its key; which entity a line is, its hover
    // and the tooltip say.
    ...(rated
      ? [
          {
            key: "rateLegend",
            label: S.usage.legendSuccessRate,
            color: HIT_RATE_COLOR,
            shape: "dash" as const,
          },
        ]
      : []),
  ];

  return (
    <BucketChart
      label={label}
      series={series}
      rows={rows}
      buckets={buckets}
      granularity={granularity}
      breaks={breaks}
      yAxis={
        measure === "requests"
          ? { domain: [0, counts.at(-1)!], ticks: counts }
          : measure === "tokens"
            ? { tickFormatter: (v: number) => humanizeTokens(Math.round(v)) }
            : {
                domain: [0, Math.max(1e-9, cost.ticks.at(-1)!)],
                ticks: cost.ticks,
                tickFormatter: cost.label,
              }
      }
      rateKey={rated ? "rateLegend" : undefined}
      formatter={(key, _value, place, i) => {
        const si = Number(key.slice(3));
        const e = drawn[si]!;
        return (
          <>
            <TooltipItem
              color={entityColor(e, si)}
              label={e.label}
              values={figures(e, rates[si]!, i)}
            />
            {place === drawn.length - 1 && drawn.length > 1 && (
              <TooltipItem
                label={S.usage.bucketTotal}
                strong
                values={figures(totals, totalRate, i)}
              />
            )}
          </>
        );
      }}
      legend={legend}
      showKey={showKey}
    >
      {({ opacity, hover }) => (
        <>
          {/* Bottom-up in list order; only the top of a stack rounds. */}
          {drawn.map((e, si) => (
            <ChartBar
              key={`req${si}`}
              dataKey={`req${si}`}
              name={e.label}
              stackId="entities"
              fill={entityColor(e, si)}
              fillOpacity={opacity(`req${si}`)}
              radius={si === drawn.length - 1 ? TOP_RADIUS : 0}
              {...hover(`req${si}`)}
            />
          ))}
          {/* After the bars, so a tall segment never hides a line. */}
          {rated &&
            drawn.map((_, si) => (
              <PointedLine
                key={`rate${si}`}
                buckets={buckets}
                values={rates[si]!}
                runs={runs[si]!}
                yAxisId={RATE_AXIS}
                color={HIT_RATE_COLOR}
                dash="4 3"
                opacity={opacity("rateLegend", `req${si}`)}
                {...RATE_POINT}
              />
            ))}
        </>
      )}
    </BucketChart>
  );
}

/** Tokens per bucket by kind, bottom to top output, cache writes, cache reads; with the hit rate. */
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

  if (!chartData) return <Empty />;

  const { buckets, rates, rows, runs } = chartData;
  const legend: ChartKeyItem[] = [
    ...TOKEN_KEYS.map((k) => ({ key: k, label: bucketLabel(k), color: TOKEN_COLOR[k] })),
    {
      key: "hitRateLegend",
      label: S.usage.legendHitRate,
      color: HIT_RATE_COLOR,
      shape: "dash",
    },
  ];

  return (
    <BucketChart
      label={label}
      series={series}
      rows={rows}
      buckets={buckets}
      granularity={granularity}
      breaks={breaks}
      yAxis={{ tickFormatter: (v: number) => humanizeTokens(Math.round(v)) }}
      rateKey="hitRateLegend"
      formatter={(key, value, place, i) => {
        const kind = key as TokenBucketKey;
        return (
          <>
            <TooltipItem
              color={TOKEN_COLOR[kind]}
              label={bucketLabel(kind)}
              values={[humanizeTokens(Number(value))]}
            />
            {place === TOKEN_KEYS.length - 1 && (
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
      legend={legend}
    >
      {({ opacity, hover }) => (
        <>
          {TOKEN_KEYS.map((k, i) => (
            <ChartBar
              key={k}
              dataKey={k}
              name={bucketLabel(k)}
              stackId="tokens"
              fill={TOKEN_COLOR[k]}
              fillOpacity={opacity(k)}
              radius={i === TOKEN_KEYS.length - 1 ? TOP_RADIUS : 0}
              {...hover(k)}
            />
          ))}
          <PointedLine
            buckets={buckets}
            values={rates}
            runs={runs}
            yAxisId={RATE_AXIS}
            color={HIT_RATE_COLOR}
            dash="5 4"
            opacity={opacity("hitRateLegend")}
            {...RATE_POINT}
          />
        </>
      )}
    </BucketChart>
  );
}
