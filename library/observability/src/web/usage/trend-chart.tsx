/**
 * Cost trend chart (hand-drawn SVG, no chart library; a single accent color +
 * gray grid, desaturated in dark mode, no clashing red/green): a straight
 * polyline with a dot on every data point + a semi-transparent area layered
 * down to the baseline to reinforce the trend over time, with a hover vertical
 * line + whole-column hit area + bubble. The coordinate system / grid / hover
 * logic is chart-svg.tsx's ChartFrame (shared with the other usage charts).
 *
 * Canvas width = the container's measured pixels (1 unit = 1 pixel, see
 * chart-svg): the chart simply fills the container and never scrolls
 * horizontally.
 *
 * The caller hands over a series whose empty buckets have already been
 * dropped (usage-controls' compactSeries), so the points sit left to right
 * over only the intervals that recorded something and the geometry spreads
 * them across the card. A bucket that ran but has no priced model still
 * counts: it reads as a cost of 0, not a dash. `breaks` marks where the axis
 * skipped an interval. The chart can be inspected without a mouse (ChartFrame's
 * `inspectable`).
 */
import { useState } from "react";
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  ChartArea,
  ChartFrame,
  ChartLine,
  ChartPoint,
  makeGeom,
  seriesPoints,
  useChartWidth,
  type ChartPaint,
} from "@prismshadow/penguin-ui";

import { formatMoney, formatMoneyAxis, type Currency } from "@prismshadow/penguin-web/internal";
import { bucketAxisLabel, bucketFullLabel } from "../lib/usage-controls";
import { Empty } from "./usage-charts";

/**
 * The cost line's paint: the chart's own ink (the frame's text colour) — one series with no
 * identity to tell apart, so it takes no palette slot.
 */
const COST_PAINT: ChartPaint = { ink: "" };

/** Cell width (CSS pixels) below which per-point dots stop being drawn: 2.5px radius plus breathing room. */
const MIN_DOT_STEP = 8;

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
  /** Indices after which the series skipped at least one empty bucket (see compactSeries): ChartFrame marks the axis there. */
  breaks?: number[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useChartWidth();
  // Nothing was recorded anywhere in the range: an empty grid would read as a
  // flat zero cost, so say there is nothing rather than draw nothing.
  if (series.length === 0) return <Empty />;

  const cost = series.map((p) => p.cost ?? 0);
  const peak = Math.max(0, ...cost);
  const max = Math.max(1e-9, peak);
  const geom = makeGeom(series.length, max, width);
  // The frame's own four equal intervals, stated here so the axis labels are made for them: their
  // decimals follow the step, so a tiny range never prints one figure on two ticks. A range that
  // cost nothing has no step to follow (its top is a placeholder): its axis is a single `$0`.
  const ticks = peak > 0 ? [0, 0.25, 0.5, 0.75, 1].map((fraction) => max * fraction) : [0];
  const fmtY =
    peak > 0 ? formatMoneyAxis(ticks, currency) : (v: number) => formatMoney(v, currency);
  const buckets = series.map((p) => p.bucket);
  // Dots are drawn only where the cells are wide enough to hold them apart: a
  // 2.5px-radius dot needs roughly this much room or the row fuses into a rope
  // (61 minute buckets in a half-width card sit ~7px apart). Below that the
  // line stands alone and only the hovered point gets its dot.
  const everyDot = geom.step >= MIN_DOT_STEP;
  const points = seriesPoints(geom, cost);

  return (
    <div ref={ref}>
      {width > 0 && (
        <ChartFrame
          label={label}
          inspectable
          geom={geom}
          yTicks={ticks}
          fmtY={fmtY}
          dates={buckets}
          fmtX={(b) => bucketAxisLabel(granularity, b)}
          hover={hover}
          onHover={setHover}
          axisBreaks={breaks}
          bubble={(i) => {
            const p = series[i]!;
            return (
              <>
                <p className="text-gray-400">{bucketFullLabel(granularity, p.bucket)}</p>
                <p className="font-mono">{formatMoney(p.cost ?? 0, currency)}</p>
              </>
            );
          }}
        >
          <g>
            {/* Area fill: the line closes down to the baseline, low opacity reinforces the trend's sense of "volume" */}
            <ChartArea
              points={points}
              baseY={geom.y(0)}
              paint={COST_PAINT}
              // Dimmed while a point is singled out.
              strength={hover !== null ? 0.6 : 1}
            />
            <ChartLine points={points} paint={COST_PAINT} opacity={hover !== null ? 0.35 : 1} />
            {everyDot &&
              series.map((p, i) => (
                <ChartPoint
                  key={p.bucket}
                  cx={geom.x(i)}
                  cy={geom.y(cost[i] ?? 0)}
                  paint={COST_PAINT}
                  grow={hover === i}
                  opacity={hover !== null && hover !== i ? 0.25 : 1}
                />
              ))}
            {!everyDot && hover !== null && (
              <ChartPoint
                cx={geom.x(hover)}
                cy={geom.y(cost[hover] ?? 0)}
                paint={COST_PAINT}
                grow
              />
            )}
          </g>
        </ChartFrame>
      )}
    </div>
  );
}
