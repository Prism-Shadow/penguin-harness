/**
 * The scenarios: a way an Agent takes, told in a sentence, and what a real model needs for it.
 * The texts and the numbers are the atlas's (packages/docs/map/content/scenarios.ts and
 * scenario-results.json beside it).
 */
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Measure, NodeSummary, Walk } from "../../../../../docs/map/src/types";
import { writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import "./scenarios.css";

const scenarios = world.nodes.filter(
  (node): node is NodeSummary & { walk: Walk } => node.kind === "scenario" && !!node.walk,
);
const METRICS = ["quality", "cost", "speed"] as const;

function valueOf(metric: (typeof METRICS)[number], { right, runs, usd, seconds }: Measure) {
  if (metric === "quality") return `${right}/${runs}`;
  if (metric === "cost") return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(3)}`;
  return S.map.scenarios.seconds(Math.round(seconds));
}

const showMap = () => document.getElementById("world")!.scrollIntoView();

export function Scenarios() {
  const { locale } = useSiteLocale();
  const words = S.map.scenarios;
  const measured = world.measurement;
  return (
    <div className="map-card sc">
      <table>
        <thead>
          <tr>
            <th scope="col">{words.scenario}</th>
            <th scope="col">{words.path}</th>
            {METRICS.map((metric) => (
              <th key={metric} scope="col">
                {words.metrics[metric].title}
                <small>{words.metrics[metric].aim}</small>
              </th>
            ))}
            <th>
              <span className="sr-only">{words.copy}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {scenarios.map(({ id, title, walk }) => (
            <tr key={id} data-scenario={id}>
              <th scope="row">
                <Link to={writeAddress({ mark: id })} title={words.route} onClick={showMap}>
                  {title[locale]}
                </Link>
              </th>
              <td>
                {walk.path[locale]}
                {walk.missing && (
                  <small>
                    {words.missing} {walk.missing[locale]}
                  </small>
                )}
              </td>
              {walk.measured ? (
                METRICS.map((metric) => (
                  <td key={metric} data-metric={words.metrics[metric].title}>
                    <b>{valueOf(metric, walk.measured!.now)}</b>
                    {walk.measured!.before && (
                      <small>
                        {words.before} {valueOf(metric, walk.measured!.before)}
                      </small>
                    )}
                  </td>
                ))
              ) : (
                <td colSpan={METRICS.length} data-unmeasured="">
                  {words.unmeasured}
                </td>
              )}
              <td>
                <CopyButton className="sc-copy" label={words.copy} text={walk.prompt[locale]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {measured && <p>{words.how(measured.model, measured.date)}</p>}
    </div>
  );
}
