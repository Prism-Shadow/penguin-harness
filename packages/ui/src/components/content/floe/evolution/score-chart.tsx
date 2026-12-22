/**
 * The scores of an evolution, version by version, on one axis from 0 to 100: a score stands at its
 * share of its own full marks, and at no other height.
 *
 * Criteria tie all the time (full marks before and after), and lines that lie on one another
 * cannot all be seen. So the chart answers one question, how the total went, and the reader adds
 * one criterion at a time to hold against it (`Compare with`). Two lines can share a path and both
 * be seen: the total is the wide one underneath. Every point of every criterion is in the table.
 *
 * Two versions are the usual case, so the plot is drawn as a slope between them: the columns sit
 * well inside the frame, and the total is written at both ends. An attempt that was not adopted
 * keeps its points, hollow, at the end of a dashed line, and its column says so; the next attempt
 * starts again from the version the Agent stayed on.
 *
 * The values are read by pointing, by touch, or with the arrow keys once the chart has the focus.
 */
import { useCallback, useId, useState } from "react";
import type { FloeEvolutionScore, FloeEvolutionVersion } from "@prismshadow/floe";
import { ChartFrame, useChartWidth } from "../../../charts/chart-frame/chart-frame";
import { PAD_B, makeRangeGeom } from "../../../charts/chart-frame/chart-geom";
import { ChartAxis, ChartLabel, ChartLine, ChartPoint } from "../../../charts/marks/marks";
import { ChoiceGroup } from "../../../forms/choice-group/choice-group";
import { useFloeStrings } from "../host";
import { shareOf } from "./evolution-model";
import { TOTAL_PAINT, criterionPaint } from "./score-paint";
import type { ScorePaint } from "./score-paint";

const HEIGHT = 208;
const PAD_LEFT = 34;
const TICKS = [0, 25, 50, 75, 100];
const AXIS_FONT = 12;
/** A second line under the axis, for the attempts that were not adopted. */
const NOTE_LINE = 15;
/** Wide enough to show on both sides of a criterion that runs along it. */
const TOTAL_WEIGHT = 2;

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
}: {
  versions: readonly FloeEvolutionVersion[];
  series: readonly ScoreSeries[];
}) {
  const t = useFloeStrings();
  const [ref, width] = useChartWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const compareId = useId();
  const lead = series[0]!;
  const criteria = series.slice(1);
  const added = criteria.find(({ name }) => name === picked);

  const bubble = useCallback(
    (i: number) => (
      <div className="flex flex-col gap-1">
        <div className="font-medium text-fg">
          {versions[i]!.name}
          {versions[i]!.rejected && (
            <span className="font-normal text-fg-muted">, {t.evolution.notAdopted}</span>
          )}
        </div>
        {series.map(({ name, score }) => {
          const value = score.values[i];
          return (
            <div
              key={name}
              className={`flex justify-between gap-4 ${score.total ? "font-medium text-fg" : "text-fg-muted"}`}
            >
              <span>{name}</span>
              <span className="text-fg tabular-nums">
                {typeof value === "number"
                  ? `${figure(value)} / ${figure(score.max)}`
                  : t.noReading}
              </span>
            </div>
          );
        })}
      </div>
    ),
    [versions, series, t],
  );

  const noted = versions.some(({ rejected }) => rejected) ? NOTE_LINE : 0;
  const height = HEIGHT + noted;
  const geom = makeRangeGeom(versions.length, 0, 100, width, 12, {
    h: height,
    padL: PAD_LEFT,
    padB: PAD_B + noted,
  });

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="floe-note">{t.evolution.axis}</div>
      <div ref={ref} style={{ height }}>
        {width > 0 && (
          <ChartFrame
            geom={geom}
            fmtY={String}
            yTicks={TICKS}
            dates={versions.map(({ name }) => name)}
            labels={[]}
            hover={hover}
            onHover={setHover}
            bubble={bubble}
            label={`${t.evolution.chart}. ${t.chartKeys}`}
            inspectable
            axisFont={AXIS_FONT}
          >
            {versions.map(({ name, rejected }, i) => (
              <g key={i}>
                <ChartAxis x={geom.x(i)} y={height - noted - 6} anchor="middle" size={AXIS_FONT}>
                  {name}
                </ChartAxis>
                {rejected && (
                  <ChartAxis x={geom.x(i)} y={height - 6} anchor="middle" size={AXIS_FONT}>
                    {t.evolution.notAdopted}
                  </ChartAxis>
                )}
              </g>
            ))}
            {[lead, ...(added !== undefined ? [added] : [])].map(({ name, score, look }) => {
              const at = versions.flatMap((version, i) => {
                const share = shareOf(score.values[i], score.max);
                return share === null
                  ? []
                  : [{ i, x: geom.x(i), y: geom.y(share), rejected: version.rejected }];
              });
              return (
                <g key={name} data-score={name}>
                  {at.slice(1).map((to, k) => {
                    // Every attempt starts from the version the Agent was on, so an attempt after
                    // a rejected one is drawn from the version before both.
                    const from = at.slice(0, k + 1).findLast((mark) => !mark.rejected);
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
                        {...(to.rejected ? { dash: score.total ? "8 6" : "5 4" } : {})}
                      />
                    );
                  })}
                  {at.map(({ i, x, y, rejected }) => (
                    <ChartPoint
                      key={i}
                      cx={x}
                      cy={y}
                      paint={look.paint}
                      shape={look.shape}
                      grow={score.total || hover === i}
                      hollow={rejected}
                    />
                  ))}
                  {score.total &&
                    at.map(({ i, x, y, rejected }) => (
                      <TotalLabel
                        key={i}
                        x={x}
                        y={y}
                        aside={rejected}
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <ScoreMark look={lead.look} bold={lead.score.total} />
          {lead.name}
        </span>
        {criteria.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span id={compareId} className="text-fg-muted">
              {t.evolution.compare}
            </span>
            <ChoiceGroup
              shape="chip"
              size="sm"
              aria-labelledby={compareId}
              className="min-w-0"
              options={criteria.map(({ name, look }) => ({
                value: name,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <ScoreMark look={look} />
                    {name}
                  </span>
                ),
              }))}
              value={added?.name ?? null}
              onChange={(name) => setPicked(name === picked ? null : name)}
            />
          </div>
        )}
      </div>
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
