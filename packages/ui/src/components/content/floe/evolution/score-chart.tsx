/**
 * The scores of an evolution, result by result, on one axis from 0 to 100: a score stands at its
 * share of its own full marks, and at no other height. What was counted (`counted`) has an axis in
 * its own unit, from 0 to the number there were, so that a point and its value say the same.
 *
 * Criteria tie all the time (full marks before and after), and lines that lie on one another
 * cannot all be seen. So the chart answers one question, how the total went, and the reader adds
 * one criterion at a time to hold against it (`Compare with`). Two lines can share a path and both
 * be seen: the total is the wide one underneath. Every point of every criterion is in the table.
 *
 * The strong line is the best result so far, up to the one in use. It never falls, because a weaker
 * round is put aside and the next one starts from the best again. Every round keeps its point: one that did not carry
 * the line stands off it, small and muted, and hollow when it was turned down. So six rounds read
 * as one rise with its tries, not as a zigzag.
 *
 * The columns of a few results sit well inside the frame, and the total is written at both ends.
 * The values are read by pointing, by touch, or with the arrow keys once the chart has the focus.
 */
import { useCallback, useState } from "react";
import type { FloeEvolutionScore, FloeEvolutionVersion } from "@prismshadow/floe";
import { ChartFrame, useChartWidth } from "../../../charts/chart-frame/chart-frame";
import { PAD_B, makeRangeGeom } from "../../../charts/chart-frame/chart-geom";
import { ChartAxis, ChartLabel, ChartLine, ChartPoint } from "../../../charts/marks/marks";
import { Select } from "../../../forms/select/select";
import { useFloeStrings } from "../host";
import { attemptNumber, shareOf } from "./evolution-model";
import { bestSoFar, countTicks, placeOf } from "./score-path";
import type { LabelPlace } from "./score-path";
import { TOTAL_PAINT, criterionPaint } from "./score-paint";
import type { ScorePaint } from "./score-paint";

const HEIGHT = 188;
const PAD_LEFT = 34;
const TICKS = [0, 25, 50, 75, 100];
/** The top of the plot: past full marks by the height of a value written above its point. */
const TOP = 110;
const AXIS_FONT = 12;
/** Wide enough to show on both sides of a criterion that runs along it. */
const TOTAL_WEIGHT = 2;
/** What did not carry the line: the ink of a note. */
const QUIET_INK = { ink: "text-fg-muted", swatch: "bg-fg-muted" };
/** Columns closer than this have no room for a value at every point; the reader points at them. */
const VALUE_ROOM = 34;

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
  inUse,
  title,
  counted = false,
}: {
  versions: readonly FloeEvolutionVersion[];
  series: readonly ScoreSeries[];
  /** The index of the result in use: the line of the best one ends at its height. */
  inUse: number;
  title: string;
  /** Whether the values count something out of their maximum, and are not points. */
  counted?: boolean;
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
  // Where the names of two columns would meet, a round goes by its number, and an attempt of an
  // older report by a shorter word; the heading over the chart says what they are.
  const crowded = versions.some(
    ({ name }, i) => i > 0 && (nameWidth(name) + nameWidth(versions[i - 1]!.name)) / 2 + 6 > column,
  );
  const axisNames = versions.map(({ name, round, rejected }, i) => {
    if (!crowded) return name;
    if (round !== undefined) return String(round);
    return rejected ? t.evolution.attemptShort(attemptNumber(versions, i)) : name;
  });

  const shares = versions.map((_, i) => shareOf(lead.score.values[i], lead.score.max));
  // Every second version that is counted starts from the first result, so a refused one led nowhere.
  const aside = counted ? versions.map(({ rejected }) => rejected) : [];
  const best = lead.score.total ? bestSoFar(shares, inUse, aside) : shares;
  const cells = makeRangeGeom(versions.length, 0, TOP, width, 12, {
    h: HEIGHT,
    padL: PAD_LEFT,
    padB: PAD_B,
  });
  const geom = { ...cells, x: (i: number) => (end > 0 ? first + column * i : cells.x(i)) };

  const { max } = lead.score;
  // A result that scored higher and was refused stands above the line, which is then not the best.
  const reached = Math.max(...best.map((share) => share ?? 0));
  const above = shares.some((share, i) => share !== null && share > (best[i] ?? reached));
  const legend =
    versions.length < 3 || !lead.score.total
      ? lead.name
      : (above ? t.evolution.inUse : t.evolution.bestOf)(lead.name);
  // A lone line needs no key that only says again what stands over the chart.
  const keyed = criteria.length > 0 || legend !== lead.name;
  const refused = versions.some(({ rejected }) => rejected);

  // In the narrowest card even a number may stand too close to the first name, which has room on
  // its other side.
  const firstNameX =
    end > 0
      ? Math.min(
          geom.x(0),
          geom.x(1) - (nameWidth(axisNames[0]!) + nameWidth(axisNames[1]!)) / 2 - 6,
        )
      : geom.x(0);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="floe-note">{title}</div>
      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && (
          <ChartFrame
            geom={geom}
            fmtY={(share) => String(counted ? Math.round((share * max) / 100) : share)}
            yTicks={counted ? countTicks(max).map((tick) => (tick / max) * 100) : TICKS}
            dates={versions.map(({ name }) => name)}
            labels={[]}
            hover={hover}
            onHover={setHover}
            bubble={bubble}
            label={`${title}. ${t.chartKeys}`}
            inspectable
            axisFont={AXIS_FONT}
          >
            {axisNames.map((name, i) => (
              <ChartAxis
                key={i}
                x={i === 0 ? firstNameX : geom.x(i)}
                y={HEIGHT - 6}
                anchor="middle"
                size={AXIS_FONT}
              >
                {name}
              </ChartAxis>
            ))}
            {[lead, ...(added !== undefined ? [added] : [])].map(({ name, score, look }) => {
              const line =
                score === lead.score
                  ? best
                  : versions.map((_, i) => shareOf(score.values[i], score.max));
              return (
                <g key={name} data-score={name}>
                  <ChartLine
                    points={line.flatMap((share, i) =>
                      share === null ? [] : [[geom.x(i), geom.y(share)] as const],
                    )}
                    paint={look.paint}
                    scale={score.total ? TOTAL_WEIGHT : 1}
                  />
                  {versions.map(({ rejected }, i) => {
                    const share = shareOf(score.values[i], score.max);
                    if (share === null) return null;
                    const quiet = score.total && (rejected || share !== line[i]);
                    return (
                      <ChartPoint
                        key={i}
                        cx={geom.x(i)}
                        cy={geom.y(share)}
                        paint={quiet ? QUIET_INK : look.paint}
                        shape={look.shape}
                        grow={(score.total && !quiet) || hover === i}
                        hollow={rejected}
                      />
                    );
                  })}
                </g>
              );
            })}
            {lead.score.total &&
              shares.map((share, i) => {
                const strong = i === 0 || i === inUse;
                const inside = i > 0 && i < end;
                if (share === null || (!strong && column < VALUE_ROOM)) return null;
                return (
                  <TotalLabel
                    key={i}
                    x={geom.x(i)}
                    y={geom.y(share)}
                    place={
                      inside
                        ? placeOf(share, best[i] ?? null, best[i + 1])
                        : i === 0
                          ? "first"
                          : "last"
                    }
                    strong={strong}
                  >
                    {figure(lead.score.values[i]!)}
                  </TotalLabel>
                );
              })}
          </ChartFrame>
        )}
      </div>
      {(keyed || refused) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {keyed && (
            <span className="inline-flex shrink-0 items-center gap-1.5">
              <ScoreMark look={lead.look} bold={lead.score.total} />
              {legend}
            </span>
          )}
          {refused && (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-fg-muted">
              <svg width={12} height={12} aria-hidden="true">
                <ChartPoint cx={6} cy={6} paint={QUIET_INK} shape={lead.look.shape} hollow />
              </svg>
              {t.evolution.notAdopted}
            </span>
          )}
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
      )}
    </div>
  );
}

/** The total beside its point: outside the line at either end, clear of it in between. */
function TotalLabel({
  x,
  y,
  place,
  strong,
  children,
}: {
  x: number;
  y: number;
  place: LabelPlace | "first" | "last";
  /** The first value, and the one in use. */
  strong: boolean;
  children: string;
}) {
  const at = {
    first: { x: x - LABEL_GAP, y: y + 5, anchor: "end" },
    last: { x: x + LABEL_GAP, y: y + 5, anchor: "start" },
    above: { x, y: y - 10, anchor: "middle" },
    under: { x, y: y + 19, anchor: "middle" },
    beside: { x: x - 4, y: y - 9, anchor: "end" },
  } as const;
  return (
    <ChartLabel {...at[place]} strong={strong} {...(strong ? {} : { size: AXIS_FONT })}>
      {children}
    </ChartLabel>
  );
}

/** Points as they are written: whole, or to one decimal (the mean of two judges). */
export function figure(value: number): string {
  return String(Math.round(value * 10) / 10);
}
