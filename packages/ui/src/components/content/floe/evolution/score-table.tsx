/**
 * The points behind the chart: each criterion with its full marks, every version, and the change.
 * A point is measured only where the report says so. What trials measured stands under one
 * heading, their count first, and what people decided under another; where nothing was measured,
 * one heading over the whole table says that every point is an opinion.
 *
 * Many rounds do not fit a narrow card. Rather than scroll, the table then keeps the first result,
 * the one in use and the change, and says that the rounds in between are in the chart.
 */
import { Fragment, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import { formatChange } from "@prismshadow/floe";
import type { FloeEvolutionTrials, FloeEvolutionVersion } from "@prismshadow/floe";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../data/table/table";
import { useChartWidth } from "../../../charts/chart-frame/chart-frame";
import { useFloeHost, useFloeStrings } from "../host";
import { Change } from "../stat";
import { attemptNumber } from "./evolution-model";
import { figure } from "./score-chart";
import type { ScoreSeries } from "./score-chart";

/**
 * Whether the table with every column is wider than its place. It is drawn whole and measured
 * before it is seen, so the answer holds for any font, language and number of rounds; once too
 * wide, it is tried again when the place has grown to what it needed.
 */
function useTooWide(able: boolean): [RefObject<HTMLDivElement | null>, boolean] {
  const [ref, width] = useChartWidth();
  const [needed, setNeeded] = useState(0);
  const tooWide = able && width < needed;
  useLayoutEffect(() => {
    if (!able || tooWide || width === 0) return;
    const table = ref.current?.querySelector("table")?.offsetWidth ?? 0;
    setNeeded(table > width ? table : 0);
  }, [able, tooWide, width, ref]);
  return [ref, tooWide];
}

interface Row {
  name: string;
  /** What stands beside the name: the full marks, and what to know about them. */
  notes: readonly string[];
  values: readonly (number | null)[];
  /** Written under every value: a count of trials reads as "14/16". */
  of?: number;
  strong?: boolean;
}

export function ScoreTable({
  versions,
  series,
  shownIndex,
  kept,
  rounds,
  trials,
}: {
  versions: readonly FloeEvolutionVersion[];
  series: readonly ScoreSeries[];
  /** The version the change is measured to; 0 when there is none to compare. */
  shownIndex: number;
  /** The run ended with its reviewers; no judges scored a second version. */
  kept: boolean;
  /** The columns are rounds: which ones came to nothing is said with their reasons below. */
  rounds: boolean;
  trials?: FloeEvolutionTrials;
}) {
  const t = useFloeStrings();
  const e = t.evolution;
  const [ref, tooWide] = useTooWide(versions.length > 2);
  const columns = versions.flatMap((_, i) => (tooWide && i !== 0 && i !== shownIndex ? [] : [i]));
  const compared = shownIndex > 0;
  const rowOf = ({ name, score }: ScoreSeries): Row => ({
    name,
    notes: [e.outOf(figure(score.max)), ...(score.unverified ? [e.unverified] : [])],
    values: score.values,
    strong: score.total,
  });
  const rows = (keep: (score: ScoreSeries["score"]) => boolean): Row[] =>
    series.filter(({ score }) => keep(score)).map(rowOf);
  const measured = rows((score) => !score.total && score.measured);
  const groups: { title?: string; whole?: boolean; rows: Row[] }[] =
    trials === undefined && measured.length === 0
      ? [{ title: e.allOpinion(kept), whole: true, rows: series.map(rowOf) }]
      : [
          { rows: rows((score) => score.total) },
          {
            title: e.measured(rounds, trials?.total),
            rows: [
              ...(trials !== undefined
                ? [{ name: e.trialsPassed, notes: [], values: trials.passed, of: trials.total }]
                : []),
              ...measured,
            ],
          },
          { title: e.byJudges(kept), rows: rows((score) => !score.total && !score.measured) },
        ];

  return (
    <div
      ref={ref}
      data-can-drop={versions.length > 2 && !tooWide ? "" : undefined}
      className="flex min-w-0 flex-col gap-2"
    >
      <Table size="sm" framed={false} caption={e.chart(rounds)} className="floe-table">
        <TableHead>
          <TableHeaderCell>{e.criterion}</TableHeaderCell>
          {columns.map((i) => {
            const { name, rejected } = versions[i]!;
            const attempt = rejected && !rounds;
            return (
              <TableHeaderCell key={i} align="right">
                {/* Where the chart has no room for the whole name either, both use the short one. */}
                <span className={rounds || tooWide ? "whitespace-nowrap" : ""}>
                  {attempt && tooWide ? e.attemptShort(attemptNumber(versions, i)) : name}
                </span>
                {attempt && !tooWide && (
                  <span className="block font-normal text-fg-subtle">{e.notAdopted}</span>
                )}
              </TableHeaderCell>
            );
          })}
          {compared && <TableHeaderCell align="right">{e.change}</TableHeaderCell>}
        </TableHead>
        <TableBody>
          {groups.map(({ title, whole, rows }, g) =>
            rows.length === 0 ? null : (
              <Fragment key={g}>
                {title !== undefined && (
                  <TableRow>
                    <th
                      scope="colgroup"
                      colSpan={columns.length + (compared ? 2 : 1)}
                      data-whole={whole}
                      className="floe-table-group"
                    >
                      {title}
                    </th>
                  </TableRow>
                )}
                {rows.map((row) => (
                  <ScoreRow
                    key={row.name}
                    row={row}
                    versions={versions}
                    columns={columns}
                    shownIndex={shownIndex}
                  />
                ))}
              </Fragment>
            ),
          )}
        </TableBody>
      </Table>
      {columns.length < versions.length && <div className="floe-note">{e.between}</div>}
    </div>
  );
}

function ScoreRow({
  row: { name, notes, values, of, strong = false },
  versions,
  columns,
  shownIndex,
}: {
  row: Row;
  versions: readonly FloeEvolutionVersion[];
  columns: readonly number[];
  shownIndex: number;
}) {
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const from = values[0];
  const to = values[shownIndex];
  const change =
    shownIndex > 0 && typeof from === "number" && typeof to === "number"
      ? formatChange(from, to, {}, lang)
      : undefined;
  return (
    <TableRow className={strong ? "font-semibold" : ""}>
      <TableCell>
        {/* Each note wraps whole, so a narrow card never breaks one in the middle. */}
        <span className="floe-table-name">
          <span>
            {name}{" "}
            {notes[0] !== undefined && (
              <span className="font-normal whitespace-nowrap text-fg-muted">{notes[0]}</span>
            )}
          </span>
          {notes.slice(1).map((note) => (
            <span key={note} className="font-normal text-fg-muted">
              {note}
            </span>
          ))}
        </span>
      </TableCell>
      {columns.map((i) => {
        const value = values[i];
        return (
          <TableCell
            key={i}
            numeric
            nowrap
            className={versions[i]!.rejected ? "text-fg-muted" : ""}
          >
            {typeof value === "number" ? figure(value) : t.noReading}
            {typeof value === "number" && of !== undefined && (
              <span className="floe-table-of text-fg-muted">/{of}</span>
            )}
          </TableCell>
        );
      })}
      {shownIndex > 0 && (
        <TableCell numeric>
          {change === undefined ? (
            t.noReading
          ) : (
            <Change
              text={change.text}
              direction={change.direction}
              {...(!versions[shownIndex]?.rejected || change.direction === "down"
                ? { good: change.direction === "up" }
                : {})}
            />
          )}
        </TableCell>
      )}
    </TableRow>
  );
}
