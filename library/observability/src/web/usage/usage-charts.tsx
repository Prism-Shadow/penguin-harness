/**
 * The cost center's charts, one at a time over every bucket of the range:
 * - RequestsChart: one dimension's cost, Tokens or requests, stacked by Agent or by model; by
 *   requests also a success rate per entity.
 * - TokenBarChart: Tokens by kind, with the cache hit rate.
 *
 * A rate is a dashed line in front of the bars, on the right-hand 0–100% axis. It has a point on
 * every rate measured and breaks where a bucket has nothing to rate (`rateRuns`). The arrow keys walk
 * the buckets. The legend stands under the plot, so it may wrap without meeting the dates.
 *
 * The plot itself (usage-plot.tsx) brings Recharts and is loaded with the first page that shows a chart;
 * until it is there its room is kept, over the legend.
 */
import { useMemo, useState, type ComponentProps, useEffect } from "react";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { ChartKey, type ChartKeyItem } from "@prismshadow/penguin-kit";

import {
  S,
  CHART_SLOTS,
  humanizeTokens,
  formatMoney,
  countTicks,
  moneyTicks,
  LatePart,
  foldEntitySeries,
  hitRateValues,
  rateRuns,
  rateSeries,
  sumCounts,
  type Currency,
  type EntityCounts,
  type EntitySeries,
} from "@prismshadow/penguin-web/internal";
import { Empty, PLOT_HEIGHT, SettledWidth, TooltipItem, formatRate } from "./chart-parts";
import type UsagePlot from "./usage-plot";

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

/**
 * A drawn entity's colour: its own slot (EntityCounts.slot, keyed to the entity, so a filter
 * never repaints the series that stay), or the neutral for the folded tail. A series without a
 * slot falls back to its place among the drawn ones.
 */
export function entityColor(s: Pick<EntitySeries, "other" | "slot">, i: number): string {
  return s.other ? NEUTRAL_COLOR : `var(--kind-${((s.slot ?? i) % CHART_SLOTS) + 1})`;
}

let plot: typeof UsagePlot | null = null;
const loadPlot = async () => (plot ??= (await import("./usage-plot")).default);

/** For a page that will show a chart: the plot's code comes while the page reads its figures. */
export function chartsSoon(): void {
  loadPlot().catch(() => undefined); // The chart asks again, and says so.
}

/**
 * The plot, once its code is there; until then its room. Not `React.lazy`: that keeps the room empty
 * for 300 ms, though the code is there after twenty.
 */
function LatePlot(props: ComponentProps<typeof UsagePlot>) {
  const [Plot, setPlot] = useState(() => plot);
  useEffect(() => {
    if (Plot !== null) return;
    const fail = (error: unknown) =>
      setPlot(() => {
        throw error; // In the render, for the part around it to tell.
      });
    loadPlot().then((loaded) => setPlot(() => loaded), fail);
  }, [Plot]);
  return Plot === null ? <div className={PLOT_HEIGHT} /> : <Plot {...props} />;
}

/** What both charts are drawn in: the plot, and the legend under it. */
function BucketChart({
  legend,
  showKey = true,
  ...drawing
}: Omit<
  ComponentProps<typeof UsagePlot>,
  "config" | "rateColor" | "active" | "onPoint" | "onLeave"
> & { legend: ChartKeyItem[]; showKey?: boolean }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const active = legend.some(({ key }) => key === hovered) ? hovered : null;
  const leave = (key?: string) =>
    setHovered((now) => (key === undefined || now === key ? null : now));
  const config = Object.fromEntries(
    legend.map(({ key, label, color, shape }) => [
      key,
      shape === "dash" ? { label } : { label, color },
    ]),
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <SettledWidth>
        <LatePart room={PLOT_HEIGHT}>
          <LatePlot
            {...drawing}
            config={config}
            rateColor={HIT_RATE_COLOR}
            active={active}
            onPoint={setHovered}
            onLeave={leave}
          />
        </LatePart>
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
  /** Indices after which the series skipped at least one empty bucket. */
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
      bars={drawn.map((e, si) => ({ key: `req${si}`, name: e.label, fill: entityColor(e, si) }))}
      rates={
        rated
          ? drawn.map((_, si) => ({
              key: `rate${si}`,
              values: rates[si]!,
              runs: runs[si]!,
              dash: "4 3",
              litBy: ["rateLegend", `req${si}`],
            }))
          : []
      }
    />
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
  /** Indices after which the series skipped at least one empty bucket. */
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
      bars={TOKEN_KEYS.map((k) => ({ key: k, name: bucketLabel(k), fill: TOKEN_COLOR[k] }))}
      rates={[{ key: "rate", values: rates, runs, dash: "5 4", litBy: ["hitRateLegend"] }]}
    />
  );
}
