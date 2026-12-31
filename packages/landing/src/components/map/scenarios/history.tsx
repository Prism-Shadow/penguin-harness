/** Everything measured of a scenario: one of the three numbers over the versions, and every run. */
import { useState } from "react";
import {
  LineChart,
  Modal,
  SiteSegmented,
  useChartWidth,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type { Measure, NodeSummary } from "../../../../../docs/map/src/types";
import { parts } from "../../../lib/map/parts-data";
import { changeOf, METRICS, valueOf, writerOf } from "../../../lib/map/metrics";
import type { Metric } from "../../../lib/map/metrics";
import { S } from "../../../lib/strings";
import { versionName } from "./metric";

function Chart({ metric, measured }: { metric: Metric; measured: readonly Measure[] }) {
  const words = S.map.scenarios;
  const { title } = words.metrics[metric];
  const [frame, width] = useChartWidth();
  return (
    <div ref={frame} className="sh-chart">
      {width > 0 && (
        <LineChart
          key={metric}
          area
          categories={measured.map(({ version }) => versionName(version))}
          series={[{ label: title, values: measured.map((measure) => valueOf(metric, measure)) }]}
          width={width}
          height={240}
          max={metric === "quality" ? 100 : undefined}
          fmtValue={writerOf(metric, measured, words.seconds)}
          label={title}
        />
      )}
    </div>
  );
}

/** The newest value and how far it is from the one before, with what the tile says by colour. */
function Newest({ metric, measured }: { metric: Metric; measured: readonly Measure[] }) {
  const words = S.map.scenarios;
  const write = writerOf(metric, measured, words.seconds);
  const change = changeOf(metric, measured, write, words.points);
  const before = measured.at(-2);
  return (
    <p className="sh-newest">
      {versionName(measured.at(-1)!.version)}
      <b>{write(valueOf(metric, measured.at(-1)!))}</b>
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
  measured,
  first,
  onClose,
}: {
  scenario: NodeSummary;
  measured: readonly Measure[];
  /** The number that was clicked. */
  first: Metric;
  onClose(): void;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.scenarios;
  const [metric, setMetric] = useState(first);
  const cost = writerOf("cost", measured, words.seconds);
  const time = writerOf("speed", measured, words.seconds);
  const newest = [...measured].reverse();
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
          options={METRICS.map((id) => ({ id, label: words.metrics[id].title }))}
          value={metric}
          onChange={setMetric}
        />
        <p>{words.metrics[metric].means}</p>
      </div>
      <Newest metric={metric} measured={measured} />
      <Chart metric={metric} measured={measured} />
      <div className="sh-runs">
        <table>
          <thead>
            <tr>
              <th scope="col">{words.runs.version}</th>
              <th scope="col">{words.runs.date}</th>
              <th scope="col">{words.runs.steps}</th>
              <th scope="col">{words.runs.cost}</th>
              <th scope="col">{words.runs.time}</th>
            </tr>
          </thead>
          {newest.map(({ version, date, of, runs }) => (
            <tbody key={version}>
              {runs.map(({ steps, usd, seconds }, at) => (
                <tr key={at}>
                  {at === 0 && (
                    <>
                      <th scope="rowgroup" rowSpan={runs.length}>
                        {versionName(version)}
                      </th>
                      <td rowSpan={runs.length}>{date}</td>
                    </>
                  )}
                  <td>
                    {steps}/{of}
                  </td>
                  <td>{cost(usd)}</td>
                  <td>{time(seconds)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {parts.measurement && <p className="sh-how">{words.how(parts.measurement.model)}</p>}
    </Modal>
  );
}
