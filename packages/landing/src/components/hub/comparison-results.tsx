import type { LeaderboardComparison } from "../../lib/hub/types";
import { S } from "../../lib/strings";
import { ExternalLink } from "../external-link";
import { boardColours } from "./charts/entry-colour";
import { ParetoPlot } from "./charts/pareto-chart";
import { RankBadge, ScoreBar } from "./charts/score-table";

const linkClass = "text-brand-700 hover:underline dark:text-brand-300";

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const { model, effort, taskCount, rounds, submissionComparison } = comparison;
  const t = S.hub.leaderboards.comparison;
  const rows = comparison.rows
    .map((row) => ({ ...row, passRate: (100 * row.passed) / row.trials }))
    .sort((a, b) => b.passRate - a.passRate);
  const points = rows.flatMap((row) =>
    row.meanCostUsd === null || row.costTrials !== row.trials
      ? []
      : [
          {
            key: row.id,
            value: row.passRate,
            cost: row.meanCostUsd,
            name: row.name,
          },
        ],
  );
  const colours = boardColours(points);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {model} ({effort}), {t.scope(taskCount, rounds)}
        </p>
        <p className="text-xs text-gray-600 dark:text-gray-400">
          {t.submitted}{" "}
          {submissionComparison && (
            <ExternalLink className={linkClass} href={comparison.candidateUrl}>
              {t.submissionRank(submissionComparison.date, submissionComparison.rank)}
            </ExternalLink>
          )}
        </p>
      </div>
      {points.length > 0 && (
        <figure>
          <div className="mx-auto max-w-3xl">
            <ParetoPlot
              entries={points}
              axes={[{ id: "cost", label: t.meanCost, value: (entry) => entry.cost }]}
              scoreLabel={`${t.passRate} (%)`}
              nameOf={(entry) => ({ method: entry.name, model })}
              colourOf={colours.of}
              colourPoints={colours.scatter}
              compact
            />
          </div>
          <figcaption className="mt-2 text-xs text-gray-600 dark:text-gray-400">
            {t.costNote(points.length, rows.length)}
          </figcaption>
        </figure>
      )}
      <div className="relative overflow-x-auto">
        <p className="pb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          {t.snapshot(comparison.snapshot)}
        </p>
        <table className="site-table">
          <thead>
            <tr>
              <th scope="col" className="w-px">
                {S.hub.leaderboards.rank}
              </th>
              <th scope="col">{S.hub.leaderboards.columnNames.harness}</th>
              <th scope="col">{t.passRate}</th>
              <th scope="col" data-num>
                {t.meanCost}
              </th>
              <th scope="col" data-num>
                {t.coverage}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={row.candidate ? "bg-brand-50 dark:bg-brand-950/30" : undefined}
              >
                <td>
                  <RankBadge
                    rank={1 + rows.filter((other) => other.passRate > row.passRate).length}
                  />
                </td>
                <th scope="row" className="font-medium">
                  {row.name}
                  {!row.name.endsWith(` ${row.version}`) && (
                    <span className="ml-1.5 text-xs text-gray-500 tabular-nums dark:text-gray-400">
                      {row.version}
                    </span>
                  )}
                </th>
                <td>
                  <div className="flex items-center gap-2.5 tabular-nums">
                    <span className="font-semibold">{row.passRate.toFixed(2)}%</span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {row.passed}/{row.trials}
                    </span>
                    <ScoreBar value={row.passRate} std={null} />
                  </div>
                </td>
                <td data-num>
                  {row.meanCostUsd !== null && row.costTrials === row.trials
                    ? "$" + row.meanCostUsd.toFixed(4)
                    : "—"}
                </td>
                <td data-num>
                  {row.costTrials}/{row.trials}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
        <p>{t.methodNote}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <ExternalLink className={linkClass} href={comparison.evidenceUrl}>
            {t.traces}
          </ExternalLink>
          <ExternalLink className={linkClass} href={comparison.sourceUrl}>
            {t.upstream}
          </ExternalLink>
        </p>
      </div>
    </div>
  );
}
