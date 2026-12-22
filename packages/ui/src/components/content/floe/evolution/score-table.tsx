/** The points behind the chart: each criterion with its full marks, every version, and the change. */
import { formatChange } from "@prismshadow/floe";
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
import { ScoreMark, figure } from "./score-chart";
import type { ScoreSeries } from "./score-chart";

export function ScoreTable({
  versions,
  series,
  rejected,
  shownIndex,
}: {
  versions: readonly string[];
  series: readonly ScoreSeries[];
  rejected: ReadonlySet<number>;
  /** The version the change is measured to; 0 when there is none to compare. */
  shownIndex: number;
}) {
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const compared = shownIndex > 0;
  return (
    <Table size="sm" framed={false} caption={t.evolution.chart} className="floe-table">
      <TableHead>
        <TableHeaderCell>{t.evolution.criterion}</TableHeaderCell>
        {versions.map((name, i) => (
          <TableHeaderCell key={i} align="right">
            {name}
            {rejected.has(i) && (
              <span className="block font-normal text-fg-subtle">{t.evolution.notAdopted}</span>
            )}
          </TableHeaderCell>
        ))}
        {compared && <TableHeaderCell align="right">{t.evolution.change}</TableHeaderCell>}
      </TableHead>
      <TableBody>
        {series.map(({ name, score, look }) => {
          const from = score.values[0];
          const to = score.values[shownIndex];
          const change =
            compared && typeof from === "number" && typeof to === "number"
              ? formatChange(from, to, {}, lang)
              : undefined;
          const remarks = [
            ...(score.judged ? [t.evolution.judged] : []),
            ...(score.unverified ? [t.evolution.unverified] : []),
          ];
          return (
            <TableRow key={name} className={score.total ? "font-semibold" : ""}>
              <TableCell>
                <span className="flex items-center gap-2">
                  <ScoreMark look={look} bold={score.total} />
                  {/* Each remark wraps whole, so a narrow card never breaks one in the middle. */}
                  <span className="flex min-w-0 flex-wrap gap-x-2">
                    <span>
                      {name}{" "}
                      <span className="font-normal whitespace-nowrap text-fg-muted">
                        {t.evolution.outOf(figure(score.max))}
                      </span>
                    </span>
                    {remarks.map((remark) => (
                      <span key={remark} className="font-normal text-fg-muted">
                        {remark}
                      </span>
                    ))}
                  </span>
                </span>
              </TableCell>
              {versions.map((_, i) => {
                const value = score.values[i];
                return (
                  <TableCell key={i} numeric className={rejected.has(i) ? "text-fg-muted" : ""}>
                    {typeof value === "number" ? figure(value) : t.noReading}
                  </TableCell>
                );
              })}
              {compared && (
                <TableCell numeric>
                  {change === undefined ? (
                    t.noReading
                  ) : (
                    <Change
                      text={change.text}
                      direction={change.direction}
                      {...(!rejected.has(shownIndex) || change.direction === "down"
                        ? { good: change.direction === "up" }
                        : {})}
                    />
                  )}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
