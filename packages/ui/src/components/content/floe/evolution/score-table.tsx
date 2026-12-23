/**
 * The points behind the chart: each criterion with its full marks, every version, and the change.
 * A point is measured only where the report says so. What trials measured stands under one
 * heading, their count first, and what people decided under another; where nothing was measured,
 * one heading over the whole table says that every point is an opinion.
 */
import { Fragment } from "react";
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
import { useFloeHost, useFloeStrings } from "../host";
import { Change } from "../stat";
import { figure } from "./score-chart";
import type { ScoreSeries } from "./score-chart";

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
    <Table size="sm" framed={false} caption={e.chart(rounds)} className="floe-table">
      <TableHead>
        <TableHeaderCell>{e.criterion}</TableHeaderCell>
        {versions.map(({ name, rejected }, i) => (
          <TableHeaderCell key={i} align="right">
            {name}
            {rejected && !rounds && (
              <span className="block font-normal text-fg-subtle">{e.notAdopted}</span>
            )}
          </TableHeaderCell>
        ))}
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
                    colSpan={versions.length + (compared ? 2 : 1)}
                    data-whole={whole}
                    className="floe-table-group"
                  >
                    {title}
                  </th>
                </TableRow>
              )}
              {rows.map((row) => (
                <ScoreRow key={row.name} row={row} versions={versions} shownIndex={shownIndex} />
              ))}
            </Fragment>
          ),
        )}
      </TableBody>
    </Table>
  );
}

function ScoreRow({
  row: { name, notes, values, of, strong = false },
  versions,
  shownIndex,
}: {
  row: Row;
  versions: readonly FloeEvolutionVersion[];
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
        <span className="flex min-w-0 flex-wrap gap-x-2">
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
      {versions.map((version, i) => {
        const value = values[i];
        return (
          <TableCell key={i} numeric nowrap className={version.rejected ? "text-fg-muted" : ""}>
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
