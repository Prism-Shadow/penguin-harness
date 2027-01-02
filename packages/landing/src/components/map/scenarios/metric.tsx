/** One number of a scenario: its newest value, the change, and its line; a click opens it all. */
import { Sparkline, useChartWidth } from "@prismshadow/penguin-ui/site";
import { changeOf } from "../../../lib/map/metrics";
import type { Metric, Numbers } from "../../../lib/map/metrics";
import { S } from "../../../lib/strings";

/** A small line shows no change smaller than this: in points, or as a part of the largest value. */
const LEAST = { points: 20, part: 0.4 };

export const versionName = (version: string): string =>
  version === "next" ? S.map.scenarios.next : version;

export function MetricTile({
  metric,
  numbers,
  onOpen,
}: {
  metric: Metric;
  numbers: Numbers;
  onOpen(): void;
}) {
  const words = S.map.scenarios;
  const { title, means, versions, write } = numbers;
  const [frame, width] = useChartWidth();
  if (versions.length === 0)
    return (
      <div className="sc-metric" data-metric={metric}>
        <span>{title}</span>
        <em>{words.unmeasured}</em>
      </div>
    );
  const values = versions.map(({ value }) => value);
  const value = write(values.at(-1)!);
  const change = changeOf(numbers, words.points);
  const changed = change && (change.is === "same" ? words.same : words.change(change.by));
  /** What the colour of the change says as well. */
  const clear = change && change.is !== "same" && words.clear[change.is];
  const said = [changed, clear].filter(Boolean).join(S.map.comma);
  return (
    <button
      type="button"
      className="sc-metric"
      data-metric={metric}
      title={[means, said].filter(Boolean).join("\n")}
      aria-label={words.open([`${title} ${value}`, said].filter(Boolean).join(S.map.comma))}
      onClick={onOpen}
    >
      <span>{title}</span>
      <b>{value}</b>
      {change && <em data-change={change.is}>{changed}</em>}
      <span ref={frame} className="sc-spark">
        {width > 0 && (
          <Sparkline
            area
            marker
            tone="info"
            scale="range"
            minSpan={numbers.inPoints ? LEAST.points : LEAST.part * Math.max(...values)}
            width={width}
            height={48}
            values={values}
            label={words.history(
              title,
              versions
                .map(({ version, value }) => `${versionName(version)} ${write(value)}`)
                .join(S.map.comma),
            )}
          />
        )}
      </span>
    </button>
  );
}
