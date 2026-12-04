import { useState } from "react";
import type { LeaderboardComparison } from "../../lib/hub/types";
import { S } from "../../lib/strings";
import { boardColours } from "./charts/entry-colour";
import { ParetoPlot } from "./charts/pareto-chart";

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const t = S.hub.leaderboards.comparison;
  const [showOutliers, setShowOutliers] = useState(false);
  const featuredKey = comparison.rows.find((row) => row.candidate)?.id;
  const points = comparison.rows.flatMap((row) =>
    row.meanCostUsd === null
      ? []
      : [
          {
            key: row.id,
            value: (100 * row.passed) / row.trials,
            cost: row.meanCostUsd,
            name: row.name,
          },
        ],
  );
  const colours = boardColours(points.filter((point) => point.key === featuredKey));
  // Keep the dense part of the reference plot legible, with the two high-cost points available.
  const outliers = points.filter((point) => point.cost >= 0.25);
  const visible = showOutliers ? points : points.filter((point) => !outliers.includes(point));
  return (
    <figure className="rounded-lg border border-gray-200 px-4 py-5 dark:border-gray-800 sm:px-6">
      <figcaption className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-100">
          {S.hub.leaderboards.frontier}
        </span>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {comparison.model} ({comparison.effort})
        </span>
      </figcaption>
      <ParetoPlot
        entries={visible}
        axes={[
          {
            id: "cost",
            label: t.meanCost,
            value: (entry) => entry.cost,
            formatValue: (cost) => `$${cost.toFixed(4)}`,
          },
        ]}
        scoreLabel={`${t.passRate} (%)`}
        nameOf={(entry) => ({ method: entry.name, model: comparison.model })}
        colourOf={colours.of}
        colourPoints={false}
        featuredKey={featuredKey}
      />
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs text-gray-600 dark:text-gray-400">
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-brand-600 dark:bg-brand-300" />
          Penguin
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2 bg-gray-800 dark:bg-gray-200" />
          {S.hub.leaderboards.frontier}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2 bg-gray-300 dark:bg-gray-600" />
          {t.otherHarnesses}
        </span>
      </div>
      {outliers.length > 0 && (
        <label className="mt-4 flex w-fit items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <input
            type="checkbox"
            checked={showOutliers}
            onChange={(event) => setShowOutliers(event.currentTarget.checked)}
            className="accent-brand-600 dark:accent-brand-300"
          />
          {t.showOutliers}
        </label>
      )}
    </figure>
  );
}
