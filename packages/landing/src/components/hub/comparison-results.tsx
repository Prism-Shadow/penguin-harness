import { useState } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { LeaderboardComparison } from "../../lib/hub/types";
import { S } from "../../lib/strings";
import { ExternalLink } from "../external-link";
import { medalOf } from "./charts/entry-colour";

type ComparisonRow = LeaderboardComparison["rows"][number];
type SortKey = "passRate" | "meanCost";

const compareCost = (a: ComparisonRow, b: ComparisonRow, descending = false): number => {
  if (a.meanCostUsd === null || b.meanCostUsd === null) {
    return Number(a.meanCostUsd === null) - Number(b.meanCostUsd === null);
  }
  return (descending ? -1 : 1) * (a.meanCostUsd - b.meanCostUsd);
};

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const t = S.hub.leaderboards;
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "passRate",
    desc: true,
  });
  const ranked = comparison.rows
    .map((row) => ({ ...row, passRate: (100 * row.passed) / row.trials }))
    .sort((a, b) => b.passRate - a.passRate || compareCost(a, b) || a.name.localeCompare(b.name));
  const rows = ranked.map((row) => ({
    ...row,
    rank: 1 + ranked.findIndex((entry) => entry.passRate === row.passRate),
  }));
  if (sort.key === "meanCost") {
    rows.sort((a, b) => compareCost(a, b, sort.desc));
  } else if (!sort.desc) {
    rows.sort((a, b) => a.passRate - b.passRate);
  }

  const header = (key: SortKey) => {
    const selected = sort.key === key;
    const label = t.comparison[key];
    return (
      <th
        scope="col"
        data-num
        aria-sort={selected ? (sort.desc ? "descending" : "ascending") : undefined}
      >
        <button
          type="button"
          onClick={() => setSort({ key, desc: selected ? !sort.desc : key === "passRate" })}
          title={t.sortBy(label)}
          className={`inline-flex items-center gap-1 rounded hover:text-gray-900 dark:hover:text-gray-100 ${selected ? "text-gray-900 dark:text-gray-100" : ""}`}
        >
          {label}
          <SiteGlyph
            name={selected ? (sort.desc ? "arrowDown" : "arrowUp") : "arrowUpDown"}
            className="size-3 shrink-0"
          />
        </button>
      </th>
    );
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <span className="text-sm text-gray-600 dark:text-gray-400">
          {t.modelThinking(comparison.model, comparison.effort)}
        </span>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-brand-700 dark:text-brand-300">
          <ExternalLink href={comparison.sourceUrl} className="hover:underline">
            FrontierHarness
          </ExternalLink>
          <ExternalLink href={comparison.evidenceUrl} className="hover:underline">
            {t.comparison.traces}
          </ExternalLink>
        </div>
      </div>
      <div className="relative overflow-x-auto">
        <table className="site-table" aria-label={t.results}>
          <thead>
            <tr>
              <th scope="col" className="w-px">
                {t.rank}
              </th>
              <th scope="col">{t.columnNames.harness}</th>
              {header("passRate")}
              {header("meanCost")}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs font-semibold tabular-nums ${medalOf(row.rank) ?? "text-gray-500 dark:text-gray-400"}`}
                  >
                    {row.rank}
                  </span>
                </td>
                <td>
                  <span
                    className="block max-w-[36vw] truncate font-medium text-gray-900 dark:text-gray-100 sm:inline-block sm:max-w-none sm:align-middle"
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  {!row.name.endsWith(` ${row.version}`) && (
                    <span
                      className="block max-w-[36vw] truncate text-xs text-gray-500 tabular-nums dark:text-gray-400 sm:ml-1.5 sm:inline-block sm:max-w-none sm:align-middle"
                      title={row.version}
                    >
                      {row.version}
                    </span>
                  )}
                </td>
                <td data-num>
                  <span className="font-semibold">{row.passRate.toFixed(2)}%</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 sm:ml-2 sm:inline">
                    {row.passed}/{row.trials}
                  </span>
                </td>
                <td data-num>
                  {row.meanCostUsd === null ? "—" : `$${row.meanCostUsd.toFixed(4)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
