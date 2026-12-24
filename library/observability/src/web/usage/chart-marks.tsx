/**
 * The marks of the cost center's charts (bars, rate lines, points), one path to a series.
 *
 * Recharts draws a component for every bar and every point, and builds all of them anew for every
 * width: the page's four charts over 30 days took a frame of 130 ms as the sidebar folded. So the
 * series stand in the chart as hidden ones, which keeps their place in the stack, the tooltip, the
 * legend and the keyboard's walk, and what one sees of them is drawn here from the axes' scales.
 */
import { useMemo } from "react";
import { useActiveTooltipLabel, useIsTooltipActive, useXAxisScale, useYAxisScale } from "recharts";

/** To a hundredth of a px: what one sees is the same, and the path is half as long. */
const px = (n: number) => Math.round(n * 100) / 100;

/** The share of a band its bar takes: more where the bands are narrow, so many days still read as bars. */
const BAR_SHARE = 0.6;
const NARROW_BAND = 32;
const NARROW_SHARE = 0.8;
/** The widest a bar gets, however few the bands. */
const MAX_BAR = 96;

/** A bar from `top` to `bottom`, the corners at its top rounded by `radius`. */
function barPath(x: number, top: number, width: number, bottom: number, radius: number): string {
  const r = Math.min(radius, width / 2, (bottom - top) / 2);
  const [left, right, foot] = [px(x), px(x + width), px(bottom)];
  if (r <= 0) return `M${left},${px(top)}H${right}V${foot}H${left}Z`;
  const [arc, under] = [`A${px(r)},${px(r)},0,0,1`, px(top + r)];
  return `M${left},${under}${arc},${px(x + r)},${px(top)}H${px(x + width - r)}${arc},${right},${under}V${foot}H${left}Z`;
}

/** A dot for each point: a stroke of no length with a round end. It stays round in a chart that is
 * stretched to its card's width (SettledWidth). */
const pointsPath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y]) => `M${px(x)},${px(y)}h0`).join("");

const linePath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${px(x)},${px(y)}`).join("");

export interface BarSeries {
  key: string;
  color: string;
  opacity: number;
}

/** Bars stacked bottom-up in the order of `series`; only the top of a stack is rounded. */
export function StackedBars({
  rows,
  series,
  onEnter,
  onLeave,
}: {
  rows: readonly Record<string, unknown>[];
  series: readonly BarSeries[];
  onEnter: (key: string) => void;
  onLeave: (key: string) => void;
}) {
  const xOf = useXAxisScale();
  const yOf = useYAxisScale();
  const keys = series.map(({ key }) => key).join(" ");
  const paths = useMemo(() => {
    const names = keys.split(" ");
    const parts = names.map(() => "");
    for (const row of rows) {
      const start = xOf?.(row.bucket, { position: "start" });
      const end = xOf?.(row.bucket, { position: "end" });
      if (start === undefined || end === undefined || yOf === undefined) continue;
      const band = end - start;
      const room = Math.min(MAX_BAR, band * (band < NARROW_BAND ? NARROW_SHARE : BAR_SHARE));
      // Whole px, so no bar is blurred at its sides beside a sharp one.
      const width = room > 1 ? Math.floor(room) : room;
      const x = start + (band - width) / 2;
      let under = 0;
      names.forEach((name, i) => {
        const value = Number(row[name] ?? 0);
        const [bottom, top] = [yOf(under), yOf(under + value)];
        under += value;
        if (value === 0 || bottom === undefined || top === undefined) return;
        parts[i] += barPath(x, top, width, bottom, i === names.length - 1 ? 3 : 0);
      });
    }
    return parts;
  }, [rows, keys, xOf, yOf]);
  return (
    <g className="usage-bars">
      {series.map(({ key, color, opacity }, i) => (
        <path
          key={key}
          data-series={key}
          d={paths[i]}
          fill={color}
          fillOpacity={opacity}
          onMouseEnter={() => onEnter(key)}
          onMouseLeave={() => onLeave(key)}
        />
      ))}
    </g>
  );
}

/**
 * A line with a point on each of its values. `runs` are the values it joins, by their place in
 * `values`: neighbouring runs stay apart, and a run of one is its point alone.
 */
export function PointedLine({
  buckets,
  values,
  runs,
  yAxisId,
  color,
  width = 1.5,
  dash,
  opacity = 1,
  radius,
  activeRadius,
  area,
}: {
  buckets: readonly string[];
  values: readonly (number | null)[];
  runs: readonly (readonly number[])[];
  yAxisId?: string;
  color: string;
  width?: number;
  dash?: string;
  opacity?: number;
  /** A point's radius; none is drawn without it. */
  radius: number | undefined;
  /** The radius of the point the tooltip is about. */
  activeRadius: number;
  /** The fill between the line and the axis's zero. */
  area?: string;
}) {
  const dotted = radius !== undefined;
  const xOf = useXAxisScale();
  const yOf = useYAxisScale(yAxisId);
  const label = useActiveTooltipLabel();
  const active = useIsTooltipActive() ? label : undefined;
  const { line, points, ground } = useMemo(() => {
    const at = (i: number): [number, number][] => {
      const x = xOf?.(buckets[i], { position: "middle" });
      const y = yOf?.(values[i]);
      return x === undefined || y === undefined ? [] : [[x, y]];
    };
    const placed = runs.map((run) => run.flatMap(at));
    const zero = area === undefined ? undefined : yOf?.(0);
    const joined = placed.filter((run) => run.length > 1);
    return {
      line: joined.map(linePath).join(""),
      points: dotted ? pointsPath(placed.flat()) : "",
      ground:
        zero === undefined
          ? ""
          : joined.map((run) => `${linePath(run)}V${px(zero)}H${px(run[0]![0])}Z`).join(""),
    };
  }, [buckets, values, runs, dotted, area, xOf, yOf]);
  const i = active === undefined ? -1 : buckets.indexOf(String(active));
  const [x, y] = [i < 0 ? undefined : xOf?.(buckets[i], { position: "middle" }), yOf?.(values[i])];
  return (
    <g className="usage-line" pointerEvents="none">
      {area !== undefined && (
        // As faint as Recharts draws an area.
        <path data-mark="area" d={ground} fill={area} fillOpacity={0.6} />
      )}
      <path
        data-mark="line"
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dash}
        strokeOpacity={opacity}
        vectorEffect="non-scaling-stroke"
      />
      {dotted && (
        <path
          data-mark="points"
          d={points}
          stroke={color}
          strokeWidth={2 * radius}
          strokeLinecap="round"
          strokeOpacity={opacity}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {values[i] != null && x !== undefined && y !== undefined && (
        <circle
          data-mark="active"
          cx={px(x)}
          cy={px(y)}
          r={activeRadius}
          fill={color}
          stroke="var(--background)"
          strokeWidth={1}
          fillOpacity={opacity}
          strokeOpacity={opacity}
        />
      )}
    </g>
  );
}
