/**
 * Readings: each its name, its figure, a bar when it is part of a whole, its recent course, and one
 * line of words. The model sets the marks that make a reading high or low; the card says it in a
 * word beside an icon, never by the colour alone. A lone reading is the same with one column.
 */
import { formatDelta, formatNumber, resolveMetric } from "@prismshadow/a2ui";
import type { A2uiMetric, A2uiMetrics } from "@prismshadow/a2ui";
import {
  CardContent,
  Progress,
  Sparkline,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
  Status,
} from "@prismshadow/penguin-kit";
import { ReplyCard, useWords } from "./card";

const BAR = { done: "success", attention: "warning", danger: "destructive" } as const;
const MARK = { done: "success", attention: "warning", danger: "error" } as const;

/** What the figure is part of: "of 32 GB". Nothing for a percent, which says it itself. */
function wholeOf(metric: A2uiMetric, words: ReturnType<typeof useWords>): string | undefined {
  if (metric.max === undefined || (metric.unit === "%" && metric.max === 100)) return undefined;
  const number = `${metric.prefix ?? ""}${formatNumber(metric.max, words.lang)}`;
  return words.ofWhole(metric.unit === undefined ? number : `${number} ${metric.unit}`);
}

function Reading({ metric }: { metric: A2uiMetric }) {
  const words = useWords();
  const { tone, share, worse } = resolveMetric(metric);
  const whole = metric.detail ?? wholeOf(metric, words);
  const delta = formatDelta(metric, words.lang);
  // One picture to a reading: its course says more than the bar of the moment.
  const course = metric.history !== undefined && metric.history.length > 1;
  const said =
    tone === undefined
      ? undefined
      : tone === "done"
        ? words.done
        : words[
            worse === "high"
              ? tone === "danger"
                ? "tooHigh"
                : "ratherHigh"
              : tone === "danger"
                ? "tooLow"
                : "ratherLow"
          ];
  return (
    <Stat>
      <StatLabel>{metric.label}</StatLabel>
      <StatValue>
        {`${metric.prefix ?? ""}${formatNumber(metric.value, words.lang, metric.decimals)}`}
        {metric.unit !== undefined && <StatUnit>{metric.unit}</StatUnit>}
      </StatValue>
      {share !== undefined && metric.gauge !== "none" && !course && (
        <Progress
          value={share * 100}
          variant={tone === undefined ? "default" : BAR[tone]}
          aria-label={metric.label}
          className="my-1"
        />
      )}
      {course && <Sparkline values={metric.history ?? []} label={words.course(metric.label)} />}
      {(said !== undefined || whole !== undefined || delta !== undefined) && (
        <StatDescription className="flex flex-wrap items-center gap-x-2 text-xs">
          {tone !== undefined && <Status status={MARK[tone]}>{said}</Status>}
          {whole !== undefined && <span>{whole}</span>}
          {delta !== undefined && (
            <span className="tabular-nums">
              {metric.deltaLabel === undefined ? delta : `${metric.deltaLabel} ${delta}`}
            </span>
          )}
        </StatDescription>
      )}
    </Stat>
  );
}

/** Up to four in a row; five and six stand in threes, so no row ends in one. */
const COLUMNS = [undefined, undefined, 2, 3, 4, 6, 6, 4, 4] as const;

export function Readings({ items }: { items: readonly A2uiMetric[] }) {
  return (
    <StatGroup columns={COLUMNS[items.length]} className={items.length === 1 ? "grid-cols-1" : ""}>
      {items.map((metric) => (
        <Reading key={metric.label} metric={metric} />
      ))}
    </StatGroup>
  );
}

export function MetricsCard({ spec }: { spec: A2uiMetrics }) {
  const words = useWords();
  return (
    <ReplyCard
      kind="metrics"
      label={spec.title ?? words.metrics}
      title={spec.title}
      asOf={spec.asOf}
    >
      <CardContent>
        <Readings items={spec.items} />
      </CardContent>
    </ReplyCard>
  );
}
