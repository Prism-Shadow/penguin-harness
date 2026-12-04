import type { LeaderboardComparison } from "../../lib/hub/types";
import { S } from "../../lib/strings";
import { boardColours } from "./charts/entry-colour";
import { ParetoPlot } from "./charts/pareto-chart";

export function ComparisonResults({ comparison }: { comparison: LeaderboardComparison }) {
  const t = S.hub.leaderboards.comparison;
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
  return (
    <figure>
      <figcaption className="mb-4 text-sm font-medium text-gray-900 dark:text-gray-100">
        {comparison.model} ({comparison.effort})
      </figcaption>
      <ParetoPlot
        entries={points}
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
    </figure>
  );
}
