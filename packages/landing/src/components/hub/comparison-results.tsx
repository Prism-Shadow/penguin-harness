import type { LeaderboardComparison } from "../../lib/hub/types";
import { S } from "../../lib/strings";
import { ExternalLink } from "../external-link";
import { boardColours } from "./charts/entry-colour";
import { ParetoPlot } from "./charts/pareto-chart";
import { RankBadge, ScoreBar } from "./charts/score-table";

const linkClass = "text-brand-700 hover:underline dark:text-brand-300";

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const { model, effort, taskCount, rounds } = comparison;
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
            name: row.candidate ? `${row.name} (${t.candidate})` : row.name,
          },
        ],
  );
  const colours = boardColours(points);

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {model} ({effort}), {t.scope(taskCount, rounds)}
      </p>
      <figure>
        <ParetoPlot
          entries={points}
          axes={[{ id: "cost", label: t.meanCost, value: (entry) => entry.cost }]}
          scoreLabel={`${t.passRate} (%)`}
          nameOf={(entry) => ({ method: entry.name, model })}
          colourOf={colours.of}
          colourPoints={colours.scatter}
        />
        <figcaption className="mt-2 text-sm text-gray-600 dark:text-gray-300">{t.note}</figcaption>
      </figure>
      <div className="relative overflow-x-auto">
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
              <tr key={row.id}>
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
                  {row.candidate && (
                    <ExternalLink href={comparison.candidateUrl} className={`ml-2 ${linkClass}`}>
                      {t.candidate}
                    </ExternalLink>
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
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <ExternalLink className={linkClass} href={comparison.evidenceUrl}>
          {t.traces}
        </ExternalLink>
        <ExternalLink className={linkClass} href={comparison.sourceUrl}>
          {t.upstream} ({comparison.snapshot})
        </ExternalLink>
      </p>
    </div>
  );
}
