import { S } from "../../lib/strings";
import type { LeaderboardComparison } from "../../lib/hub/types";

const linkClass = "text-brand-700 hover:underline dark:text-brand-300";

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const { model, effort, taskCount, rounds, rows } = comparison;
  const t = S.hub.leaderboards.comparison;

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {model} ({effort}) · {t.scope(taskCount, rounds)}
      </p>
      <figure>
        <img
          src={comparison.chartUrl}
          width={840}
          height={420}
          alt={t.chart}
          className="h-auto w-full rounded-lg border border-gray-200 dark:border-gray-700"
        />
        <figcaption className="mt-2 text-sm text-gray-600 dark:text-gray-300">{t.note}</figcaption>
      </figure>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="border-b border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300">
            <tr>
              <th scope="col" className="px-2 py-2">
                Harness
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t.passRate}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t.meanCost}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t.coverage}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {rows.map((row) => (
              <tr
                key={row.id}
                className={row.candidate ? "bg-brand-50 dark:bg-brand-950/30" : undefined}
              >
                <th scope="row" className="px-2 py-2 font-medium">
                  {row.name}{" "}
                  {row.candidate ? (
                    <a href={comparison.candidateUrl} className={linkClass}>
                      {t.candidate}
                    </a>
                  ) : (
                    <span className="text-gray-500 dark:text-gray-400">{row.version}</span>
                  )}
                </th>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  {((100 * row.passed) / row.trials).toFixed(2)}%{" "}
                  <span className="text-gray-500 dark:text-gray-400">
                    {row.passed}/{row.trials}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  {row.meanCostUsd === null ? "—" : "$" + row.meanCostUsd.toFixed(4)}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  {row.costTrials}/{row.trials}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a className={linkClass} href={comparison.evidenceUrl}>
          {t.traces}
        </a>
        <a className={linkClass} href={comparison.sourceUrl}>
          {t.upstream} · {comparison.snapshot}
        </a>
      </p>
    </div>
  );
}
