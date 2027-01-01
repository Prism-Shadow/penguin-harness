/** Everything measured of a scenario: one of the three numbers over the versions, and every run. */
import { useState } from "react";
import {
  LineChart,
  Modal,
  SiteSegmented,
  useChartWidth,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import { parts } from "../../../lib/map/parts-data";
import { changeOf, METRICS } from "../../../lib/map/metrics";
import type { Metric, Numbers } from "../../../lib/map/metrics";
import type { Scenario } from "../../../lib/map/source";
import { S } from "../../../lib/strings";
import { versionName } from "./metric";

function Chart({ metric, numbers }: { metric: Metric; numbers: Numbers }) {
  const { title, versions, max, write } = numbers;
  const [frame, width] = useChartWidth();
  return (
    <div ref={frame} className="sh-chart">
      {width > 0 && (
        <LineChart
          key={metric}
          area
          categories={versions.map(({ version }) => versionName(version))}
          series={[{ label: title, values: versions.map(({ value }) => value) }]}
          width={width}
          height={240}
          max={max}
          fmtValue={write}
          label={title}
        />
      )}
    </div>
  );
}

/** The newest value and how far it is from the one before, with what the tile says by colour. */
function Newest({ numbers }: { numbers: Numbers }) {
  const words = S.map.scenarios;
  const { versions, write } = numbers;
  const change = changeOf(numbers, words.points);
  const [now, before] = [versions.at(-1)!, versions.at(-2)];
  return (
    <p className="sh-newest">
      {versionName(now.version)}
      <b>{write(now.value)}</b>
      {change && before && (
        <em data-change={change.is}>
          {words.change(change.is === "same" ? words.same : change.by, versionName(before.version))}
          {change.is !== "same" && `${S.map.comma}${words.clear[change.is]}`}
        </em>
      )}
    </p>
  );
}

export default function History({
  scenario,
  numbers,
  first,
  onClose,
}: {
  scenario: Scenario;
  numbers: Record<Metric, Numbers>;
  /** The number that was clicked. */
  first: Metric;
  onClose(): void;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.scenarios;
  const [metric, setMetric] = useState(first);
  const { walk } = scenario;
  const newest = (walk.measured ?? []).map((measure, at) => ({ ...measure, at })).reverse();
  const how =
    "metrics" in walk
      ? walk.how?.[locale]
      : parts.measurement && words.how(parts.measurement.model);
  return (
    <Modal
      open
      title={scenario.title[locale]}
      closeLabel={words.close}
      scopeClass="site-ui sh"
      widthClass="sm:max-w-3xl"
      onClose={onClose}
    >
      <div className="sh-top">
        <SiteSegmented
          role="tablist"
          label={words.metric}
          options={METRICS.filter((id) => numbers[id].versions.length > 0).map((id) => ({
            id,
            label: words.metrics[id].title,
          }))}
          value={metric}
          onChange={setMetric}
        />
        <p>{numbers[metric].means}</p>
      </div>
      <Newest numbers={numbers[metric]} />
      <Chart metric={metric} numbers={numbers[metric]} />
      <div className="sh-runs">
        <table>
          <thead>
            <tr>
              <th scope="col">{words.runs.version}</th>
              <th scope="col">{words.runs.date}</th>
              {METRICS.map((id) => (
                <th key={id} scope="col">
                  {numbers[id].column}
                </th>
              ))}
            </tr>
          </thead>
          {newest.map(({ version, date, runs, at: measure }) => (
            <tbody key={version}>
              {runs.map((_, at) => (
                <tr key={at}>
                  {at === 0 && (
                    <>
                      <th scope="rowgroup" rowSpan={runs.length}>
                        {versionName(version)}
                      </th>
                      <td rowSpan={runs.length}>{date}</td>
                    </>
                  )}
                  {METRICS.map((id) => (
                    <td key={id}>{numbers[id].cell(measure, at)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {how && <p className="sh-how">{how}</p>}
    </Modal>
  );
}
