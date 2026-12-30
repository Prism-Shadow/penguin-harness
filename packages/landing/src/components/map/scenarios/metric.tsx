/** One number of a scenario, with its line over the versions; a click opens all of them. */
import { Sparkline } from "@prismshadow/penguin-ui/site";
import type { Measure } from "../../../../../docs/map/src/types";
import { valueOf, writerOf } from "../../../lib/map/metrics";
import type { Metric } from "../../../lib/map/metrics";
import { S } from "../../../lib/strings";

/** A small line shows no change smaller than this: in points, or as a part of the largest value. */
const LEAST = { quality: 20, part: 0.4 };

export const versionName = (version: string): string =>
  version === "next" ? S.map.scenarios.next : version;

export function MetricCell({
  metric,
  measured,
  onOpen,
}: {
  metric: Metric;
  measured: readonly Measure[] | undefined;
  onOpen(): void;
}) {
  const words = S.map.scenarios;
  const { title, means } = words.metrics[metric];
  const last = measured?.at(-1);
  if (!measured || !last)
    return (
      <div className="sc-metric" data-metric={metric}>
        <span>{title}</span>
        <em>{words.unmeasured}</em>
      </div>
    );
  const values = measured.map((measure) => valueOf(metric, measure));
  const write = writerOf(metric, measured, words.seconds);
  const value = write(values.at(-1)!);
  return (
    <button
      type="button"
      className="sc-metric"
      data-metric={metric}
      title={means}
      aria-label={words.open(title, value)}
      onClick={onOpen}
    >
      <span>{title}</span>
      <b>{value}</b>
      <Sparkline
        area
        marker
        tone="info"
        scale="range"
        minSpan={metric === "quality" ? LEAST.quality : LEAST.part * Math.max(...values)}
        width={96}
        height={28}
        values={values}
        label={words.history(
          title,
          measured
            .map((measure, at) => `${versionName(measure.version)} ${write(values[at]!)}`)
            .join(S.map.comma),
        )}
      />
    </button>
  );
}
