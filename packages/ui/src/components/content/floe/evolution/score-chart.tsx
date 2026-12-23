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
 * well inside the frame, and the total is written at both ends.
 *
 * The strongest mark is the version in use: the slope up to an adopted version, or the level of
 * the one the Agent stayed on. An attempt that was not adopted is held against that level, not
 * joined to it by a slope: two slopes from one point run into each other as soon as one attempt
 * lies near the way to the next. Each stands off the level in its own column, thin and muted, its
 * point hollow, so no two share a line even when they tie and none outshines the result.
 *
 * The values are read by pointing, by touch, or with the arrow keys once the chart has the focus.
 */
import { useCallback, useState } from "react";
import type { FloeEvolutionScore, FloeEvolutionVersion } from "@prismshadow/floe";
import { ChartFrame, useChartWidth } from "../../../charts/chart-frame/chart-frame";
import { PAD_B, makeRangeGeom } from "../../../charts/chart-frame/chart-geom";
import { ChartAxis, ChartLabel, ChartLine, ChartPoint } from "../../../charts/marks/marks";
import { Select } from "../../../forms/select/select";
import { useFloeStrings } from "../host";
import { shareOf } from "./evolution-model";
import { TOTAL_PAINT, criterionPaint } from "./score-paint";
import type { ScorePaint } from "./score-paint";

const HEIGHT = 188;
const PAD_LEFT = 34;
const TICKS = [0, 25, 50, 75, 100];
/** The top of the plot: past full marks by the height of a value written above its point. */
const TOP = 110;
const AXIS_FONT = 12;
/** A second line under the axis, for the attempts that were not adopted. */
const NOTE_LINE = 15;
/** The widest a character of that line gets, in the theme with a monospaced axis. */
const NOTE_CHAR = 10;
/** Wide enough to show on both sides of a criterion that runs along it. */
const TOTAL_WEIGHT = 2;
/** What was tried and not kept: half a line, in the ink of a note. */
const ATTEMPT_WEIGHT = 0.5;
const ATTEMPT_INK = { ink: "text-fg-muted", swatch: "bg-fg-muted" };

/** From a point to the value written beside it at either end. */
const LABEL_GAP = 11;
/** The widest a figure of that value gets, in any theme's face. */
const FIGURE_WIDTH = 9;
/** What a value written beside its point takes. */
const labelRoom = (value: number | null | undefined) =>
  typeof value === "number" ? LABEL_GAP + figure(value).length * FIGURE_WIDTH + 4 : 0;

/** What a name under the axis takes, at the most: a CJK character is as wide as the type. */
const nameWidth = (name: string) =>
  [...name].reduce((sum, char) => sum + (char > "\u2e80" ? AXIS_FONT + 1 : 8.5), 0);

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

  // The outer values stand outside their points. In a narrow card the outer columns move in, so
  // that the first value stays clear of the axis and the last one of the edge.
  const end = versions.length - 1;
  const half = (width - PAD_LEFT) / versions.length / 2;
  const first = PAD_LEFT + Math.max(half, labelRoom(lead.score.values[0]));
  const last = width - Math.max(half, labelRoom(lead.score.values[end]));
  const column = end > 0 ? (last - first) / end : width;
  // Where the names of two columns would meet, an attempt goes by its short one.
  const crowded = versions.some(
    ({ name }, i) => i > 0 && (nameWidth(name) + nameWidth(versions[i - 1]!.name)) / 2 + 6 > column,
  );
  const axisNames = versions.map(({ name, rejected }, i) =>
    crowded && rejected
      ? t.evolution.attemptShort(versions.slice(0, i + 1).filter((v) => v.rejected).length)
      : name,
  );

  // On a phone the longer note of a language would run into the next column's; the hollow points
  // and the table's headings say it there.
  const noteWidth = [...t.evolution.notAdopted].length * NOTE_CHAR;
  const noted = versions.some(({ rejected }) => rejected) && column > noteWidth ? NOTE_LINE : 0;
  const height = HEIGHT + noted;
  const cells = makeRangeGeom(versions.length, 0, TOP, width, 12, {
    h: height,
    padL: PAD_LEFT,
    padB: PAD_B + noted,
  });
  const geom = { ...cells, x: (i: number) => (end > 0 ? first + column * i : cells.x(i)) };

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
            {versions.map(({ rejected }, i) => (
              <g key={i}>
                <ChartAxis x={geom.x(i)} y={height - noted - 6} anchor="middle" size={AXIS_FONT}>
                  {axisNames[i]}
                </ChartAxis>
                {rejected && noted > 0 && (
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
              // Every attempt starts from the version the Agent was on, so an attempt after a
              // rejected one is held against the version before both.
              const steps = at.slice(1).flatMap((to, k) => {
                const from = at.slice(0, k + 1).findLast((mark) => !mark.rejected);
                return from === undefined ? [] : [{ from, to }];
              });
              const slopes = steps.filter(({ to }) => !to.rejected);
              const attempts = steps.filter(({ to }) => to.rejected);
              // One level for each version that attempts were held against, as far as the last.
              const levels = attempts.filter(({ from }, k) => attempts[k + 1]?.from.i !== from.i);
              const weight = score.total ? TOTAL_WEIGHT : 1;
              const tried = score.total ? ATTEMPT_INK : look.paint;
              return (
                <g key={name} data-score={name}>
                  {levels.map(({ from, to }) => {
                    // The Agent stayed on this one: its level is the result, not a guide.
                    const holds = !at.some(({ i, rejected }) => !rejected && i > from.i);
                    return (
                      <ChartLine
                        key={`level-${from.i}`}
                        points={[
                          [from.x, from.y],
                          [to.x, from.y],
                        ]}
                        paint={holds ? look.paint : tried}
                        scale={holds ? weight : ATTEMPT_WEIGHT}
                        {...(holds ? {} : { dash: "2 4" })}
                      />
                    );
                  })}
                  {attempts.map(({ from, to }) => (
                    <ChartLine
                      key={`attempt-${to.i}`}
                      points={[
                        [to.x, from.y],
                        [to.x, to.y],
                      ]}
                      paint={tried}
                      scale={ATTEMPT_WEIGHT}
                    />
                  ))}
                  {slopes.map(({ from, to }) => (
                    <ChartLine
                      key={`slope-${to.i}`}
                      points={[
                        [from.x, from.y],
                        [to.x, to.y],
                      ]}
                      paint={look.paint}
                      scale={weight}
                    />
                  ))}
                  {at.map(({ i, x, y, rejected }) => (
                    <ChartPoint
                      key={i}
                      cx={x}
                      cy={y}
                      paint={rejected ? tried : look.paint}
                      shape={look.shape}
                      grow={(score.total && !rejected) || hover === i}
                      hollow={rejected}
                    />
                  ))}
                  {score.total &&
                    at.map(({ i, x, y, rejected }) => (
                      <TotalLabel
                        key={i}
                        strong={!rejected}
                        x={x}
                        y={y}
                        // Away from the level it stands off, and from a slope that passes.
                        {...placeOf(
                          y,
                          attempts.find(({ to }) => to.i === i)?.from.y,
                          slopes
                            .filter(({ from, to }) => from.x < x && to.x > x)
                            .map(
                              ({ from, to }) =>
                                from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x),
                            ),
                        )}
                        // The compared criterion's stem runs down the same column.
                        {...(rejected && added !== undefined ? { aside: true } : {})}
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
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <ScoreMark look={lead.look} bold={lead.score.total} />
          {lead.name}
        </span>
        {criteria.length > 0 && (
          <div className="flex min-w-0 flex-1 basis-80 flex-wrap items-center gap-2">
            <span className="shrink-0 text-fg-muted">{t.evolution.compare}</span>
            {/* A line of its own in a narrow card, where a criterion's name needs the width. */}
            <div className="flex max-w-80 min-w-0 flex-1 basis-64 items-center gap-2">
              {added !== undefined && <ScoreMark look={added.look} />}
              <div className="min-w-0 flex-1">
                <Select
                  aria-label={t.evolution.compare}
                  size="sm"
                  value={added?.name ?? ""}
                  onChange={(event) => setPicked(event.target.value || null)}
                >
                  <option value="">{t.evolution.compareNone}</option>
                  {criteria.map(({ name }) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A value's height with its gap to the point: what has to be free above or under it. */
const LABEL_ROOM = 26;

/**
 * Where a middle point's value goes, given the height of the level it stands off (none when it
 * was adopted) and of the slopes that pass its column. Above or under, whichever nothing crosses;
 * between the two, under and to the side of its own stem.
 */
export function placeOf(
  y: number,
  level: number | undefined,
  passing: readonly number[],
): { under: boolean; aside: boolean } {
  const lines = level === undefined ? passing : [...passing, level];
  const above = lines.some((line) => line < y && line > y - LABEL_ROOM);
  const below = lines.some((line) => line > y && line < y + LABEL_ROOM);
  // The stem of an attempt fills the side its level is on, however far that is.
  const stemAbove = level !== undefined && level < y;
  const stemBelow = level !== undefined && level > y;
  if (!above && !stemAbove) return { under: false, aside: false };
  if (!below && !stemBelow) return { under: true, aside: false };
  return { under: stemBelow, aside: true };
}

/** The total beside its point: outside the slope at either end, above or under it in between. */
function TotalLabel({
  x,
  y,
  first,
  last,
  under,
  aside,
  strong,
  children,
}: {
  x: number;
  y: number;
  under: boolean;
  aside: boolean;
  first: boolean;
  last: boolean;
  /** The value of a version that was in use. */
  strong: boolean;
  children: string;
}) {
  const side = first ? -1 : last ? 1 : 0;
  return (
    <ChartLabel
      x={x + (side === 0 && aside ? 9 : side * LABEL_GAP)}
      y={side === 0 ? (under ? y + 19 : y - 10) : y + 5}
      anchor={side < 0 ? "end" : side > 0 || aside ? "start" : "middle"}
      strong={strong}
      {...(strong ? {} : { size: AXIS_FONT })}
    >
      {children}
    </ChartLabel>
  );
}

/** Points as they are written: whole, or to one decimal (the mean of two judges). */
export function figure(value: number): string {
  return String(Math.round(value * 10) / 10);
}
