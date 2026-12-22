/**
 * The scores of an evolution, version by version: every criterion as a share of its own full
 * marks on one axis from 0 to 100, the total in the body ink and heavier than the rest.
 *
 * Two versions are the usual case, so the plot is drawn as a slope between them: the columns sit
 * well inside the frame, and the total is written at both ends. Scores that tie run side by side
 * (`spread`) instead of hiding one another; the table gives the exact points. A version that was
 * not adopted keeps its points, hollow, at the end of a dashed line, and its column says so; the
 * next attempt starts again from the version the Agent stayed on.
 *
 * The values are read by pointing, by touch, or with the arrow keys once the chart has the focus.
 */
import { useCallback, useState } from "react";
import type { FloeEvolutionScore } from "@prismshadow/floe";
import { ChartFrame, useChartWidth } from "../../../charts/chart-frame/chart-frame";
import { makeRangeGeom } from "../../../charts/chart-frame/chart-geom";
import { Legend } from "../../../charts/legend/legend";
import { ChartLabel, ChartLine, ChartPoint } from "../../../charts/marks/marks";
import { useFloeStrings } from "../host";
import { shareOf, spreadColumns } from "./evolution-model";
import { TOTAL_PAINT, criterionPaint } from "./score-paint";
import type { ScorePaint } from "./score-paint";

const HEIGHT = 208;
const PAD_LEFT = 34;
const TICKS = [0, 25, 50, 75, 100];
const AXIS_FONT = 12;
/** Between two scores that tie, px: a line's width and the air that keeps it a line of its own. */
const TIE_GAP = 6;
const TOTAL_WEIGHT = 1.5;
const FADE = 0.2;

export interface ScoreSeries {
  name: string;
  score: FloeEvolutionScore;
  look: ScorePaint;
}

/** The total first, then the criteria in the report's order. */
export function scoreSeries(
  scores: readonly FloeEvolutionScore[],
  totalName: string,
): ScoreSeries[] {
  const total = scores.filter((score) => score.total).slice(0, 1);
  const criteria = scores.filter((score) => !total.includes(score));
  return [
    ...total.map((score) => ({ name: score.name || totalName, score, look: TOTAL_PAINT })),
    ...criteria.map((score, i) => ({ name: score.name, score, look: criterionPaint(i) })),
  ];
}

/** A line and its point: what a series looks like in the plot, small. */
export function ScoreMark({ look, bold = false }: { look: ScorePaint; bold?: boolean }) {
  return (
    <svg width={20} height={12} aria-hidden="true" className="shrink-0">
      <ChartLine
        points={[
          [1, 6],
          [19, 6],
        ]}
        paint={look.paint}
        scale={bold ? TOTAL_WEIGHT : 1}
      />
      <ChartPoint cx={10} cy={6} paint={look.paint} shape={look.shape} />
    </svg>
  );
}

export function ScoreChart({
  versions,
  series,
  rejected,
}: {
  versions: readonly string[];
  series: readonly ScoreSeries[];
  rejected: ReadonlySet<number>;
}) {
  const t = useFloeStrings();
  const [ref, width] = useChartWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const bubble = useCallback(
    (i: number) => (
      <div className="flex flex-col gap-1">
        <div className="font-medium text-fg">
          {versions[i]}
          {rejected.has(i) && (
            <span className="font-normal text-fg-muted"> ({t.evolution.notAdopted})</span>
          )}
        </div>
        {series.map(({ name, score, look }) => {
          const value = score.values[i];
          return (
            <div key={name} className="flex items-center gap-1.5">
              <ScoreMark look={look} bold={score.total} />
              <span className="min-w-0 flex-1 text-fg-muted">{name}</span>
              <span className="pl-3 text-fg tabular-nums">
                {typeof value === "number"
                  ? `${figure(value)} / ${figure(score.max)}`
                  : t.noReading}
              </span>
            </div>
          );
        })}
      </div>
    ),
    [versions, series, rejected, t],
  );

  const geom = makeRangeGeom(versions.length, 0, 100, width, 12, { h: HEIGHT, padL: PAD_LEFT });
  // The marks of one version, moved apart where they tie.
  const columns = spreadColumns(
    versions.map((_, i) =>
      series.map(({ score }) => {
        const share = shareOf(score.values[i], score.max);
        return share === null ? null : geom.y(share);
      }),
    ),
    TIE_GAP,
    geom.y(100),
    geom.y(0),
  );
  const names = versions.map((name, i) =>
    rejected.has(i) ? `${name} (${t.evolution.notAdopted})` : name,
  );

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="floe-note">{t.evolution.axis}</div>
      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && (
          <ChartFrame
            geom={geom}
            fmtY={String}
            yTicks={TICKS}
            dates={names}
            fmtX={(name) => name}
            labels={versions.map((_, i) => i)}
            hover={hover}
            onHover={setHover}
            bubble={bubble}
            label={`${t.evolution.chart}. ${t.chartKeys}`}
            inspectable
            axisFont={AXIS_FONT}
          >
            {/* The total is drawn last, over the criteria. */}
            {series
              .map((_, k) => series.length - 1 - k)
              .map((s) => {
                const { name, score, look } = series[s]!;
                const opacity = active !== null && active !== name ? FADE : undefined;
                const at = columns.flatMap((ys, i) =>
                  ys[s] === null || ys[s] === undefined ? [] : [{ i, x: geom.x(i), y: ys[s]! }],
                );
                return (
                  <g key={name} opacity={opacity}>
                    {at.slice(1).map((to, k) => {
                      // Every attempt starts from the version the Agent was on, so an attempt after
                      // a rejected one is drawn from the version before both.
                      const from = at.slice(0, k + 1).findLast((mark) => !rejected.has(mark.i));
                      if (from === undefined) return null;
                      return (
                        <ChartLine
                          key={to.i}
                          points={[
                            [from.x, from.y],
                            [to.x, to.y],
                          ]}
                          paint={look.paint}
                          scale={score.total ? TOTAL_WEIGHT : 1}
                          {...(rejected.has(to.i) ? { dash: "5 4" } : {})}
                        />
                      );
                    })}
                    {at.map(({ i, x, y }) => (
                      <ChartPoint
                        key={i}
                        cx={x}
                        cy={y}
                        paint={look.paint}
                        shape={look.shape}
                        grow={score.total || hover === i}
                        hollow={rejected.has(i)}
                      />
                    ))}
                    {score.total &&
                      at.map(({ i, x, y }) => (
                        <TotalLabel
                          key={i}
                          x={x}
                          y={y}
                          aside={rejected.has(i)}
                          first={i === 0}
                          last={i === versions.length - 1}
                        >
                          {figure(score.values[i]!)}
                        </TotalLabel>
                      ))}
                  </g>
                );
              })}
          </ChartFrame>
        )}
      </div>
      <Legend
        items={series.map(({ name, score, look }) => ({
          key: name,
          label: name,
          mark: <ScoreMark look={look} bold={score.total} />,
        }))}
        active={active}
        onHover={setActive}
      />
    </div>
  );
}

/** The total beside its point: outside the slope at either end, above it in between. */
function TotalLabel({
  x,
  y,
  first,
  last,
  aside,
  children,
}: {
  x: number;
  y: number;
  /** An attempt that was not adopted: under its point, out of the way of the line that goes on. */
  aside: boolean;
  first: boolean;
  last: boolean;
  children: string;
}) {
  const side = first ? -1 : last ? 1 : 0;
  return (
    <ChartLabel
      x={x + side * 11}
      y={side === 0 ? (aside ? y + 19 : y - 10) : y + 5}
      anchor={side < 0 ? "end" : side > 0 ? "start" : "middle"}
      strong
    >
      {children}
    </ChartLabel>
  );
}

/** Points as they are written: whole, or to one decimal (the mean of two judges). */
export function figure(value: number): string {
  return String(Math.round(value * 10) / 10);
}
