/**
 * The lines of the cost center's charts (rate lines, points), one path to a series.
 *
 * Recharts draws a component for every point and builds all of them anew for every width, which cost
 * the page its frames as the sidebar folded. So what one sees of a line is drawn here from the axes'
 * scales; the bars are the kit's `ChartBar`, which does the same.
 */
import { useMemo } from "react";
import { useActiveTooltipLabel, useIsTooltipActive, useXAxisScale, useYAxisScale } from "recharts";

/** To a hundredth of a px: what one sees is the same, and the path is half as long. */
const px = (n: number) => Math.round(n * 100) / 100;

/** A dot for each point: a stroke of no length with a round end. It stays round in a chart that is
 * stretched to its card's width (SettledWidth). */
const pointsPath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y]) => `M${px(x)},${px(y)}h0`).join("");

const linePath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${px(x)},${px(y)}`).join("");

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
