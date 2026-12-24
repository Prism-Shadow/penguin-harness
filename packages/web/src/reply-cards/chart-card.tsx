/** A chart, or, for a gauge, its one reading as the readings card draws it. */
import { Suspense, lazy } from "react";
import type { A2uiChart } from "@prismshadow/a2ui";
import { CardContent } from "@prismshadow/penguin-kit";
import { ReplyCard, useWords } from "./card";
import { chartSummary } from "./chart-words";
import { Readings } from "./metrics-card";

const ChartPlot = lazy(() => import("./chart-plot"));

/** The plot's height, px. Lying bars grow with their number, the others don't. */
function heightOf(spec: A2uiChart): number {
  if (spec.kind === "pie") return 160;
  if (spec.kind !== "bar" || spec.horizontal !== true) return 220;
  const bars = spec.stacked === true ? 1 : (spec.series?.length ?? 1);
  return (spec.categories?.length ?? 1) * (bars * 18 + 14) + 40 + (bars > 1 ? 28 : 0);
}

/** A plot that keeps its room while its code arrives. */
export function Chart({ spec, height = heightOf(spec) }: { spec: A2uiChart; height?: number }) {
  const words = useWords();
  return (
    <Suspense fallback={<div style={{ height }} />}>
      <ChartPlot spec={spec} lang={words.lang} label={chartSummary(spec, words)} height={height} />
    </Suspense>
  );
}

export function ChartCard({ spec }: { spec: A2uiChart }) {
  const words = useWords();
  return (
    <ReplyCard
      kind="chart"
      label={spec.title ?? spec.item?.label ?? words.chartKind[spec.kind]}
      title={spec.title}
      asOf={spec.asOf}
    >
      <CardContent>
        {spec.kind === "gauge" ? (
          spec.item !== undefined && <Readings items={[spec.item]} />
        ) : (
          <Chart spec={spec} />
        )}
      </CardContent>
    </ReplyCard>
  );
}
