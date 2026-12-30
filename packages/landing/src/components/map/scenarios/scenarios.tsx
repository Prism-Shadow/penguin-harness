/**
 * The scenarios: a block to each, with its three numbers at the side and its steps below, the first
 * of them open.
 */
import { lazy, Suspense, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { walkPrompt } from "../../../../../docs/map/src/walk-prompt";
import type { Measure } from "../../../../../docs/map/src/types";
import { parts } from "../../../lib/map/parts-data";
import type { Scenario } from "../../../lib/map/parts-data";
import { METRICS } from "../../../lib/map/metrics";
import type { Metric } from "../../../lib/map/metrics";
import { stepParts } from "../../../lib/map/step-text";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MapIcon } from "../map-icon";
import { MetricCell } from "./metric";
import "./scenarios.css";

const History = lazy(() => import("./history"));

const { scenarios } = parts;

/** A sentence of a step, the words on a button drawn as one. */
function Step({ children }: { children: string }) {
  return stepParts(children).map(({ text, is }, at) =>
    is === "button" ? <kbd key={at}>{text}</kbd> : <span key={at}>{text}</span>,
  );
}

function Steps({ title, walk }: Scenario) {
  const { locale } = useSiteLocale();
  const words = S.map.scenarios;
  return (
    <div className="sc-body">
      {walk.needs && (
        <p className="sc-aside">
          <b>{words.needs}</b>
          <span>
            <Step>{walk.needs[locale]}</Step>
          </span>
        </p>
      )}
      <div className="sc-heads" aria-hidden="true">
        <span>{words.do}</span>
        <span>{words.see}</span>
      </div>
      <ol className="sc-steps">
        {walk.steps.map((step, at) => (
          <li key={at}>
            <p>
              <Step>{step.do[locale]}</Step>
            </p>
            <p className="sc-see">
              <b>{words.see}</b>
              <span>{step.see[locale]}</span>
            </p>
          </li>
        ))}
      </ol>
      <p className="sc-aside">
        <b>{words.cleanUp}</b>
        <span>
          <Step>{walk.cleanUp[locale]}</Step>
        </span>
      </p>
      <CopyButton className="map-copy" label={words.copy} text={walkPrompt(title, walk, locale)} />
    </div>
  );
}

export function Scenarios({
  chosen,
  onChoose,
}: {
  chosen: string | null;
  onChoose(name: string): void;
}) {
  const { locale } = useSiteLocale();
  const open = (scenarios.find(({ id }) => id === `scenarios/${chosen}`) ?? scenarios[0])?.id;
  const [shown, setShown] = useState<{
    scenario: Scenario;
    measured: readonly Measure[];
    metric: Metric;
  } | null>(null);
  return (
    <div className="sc">
      {scenarios.map((scenario) => {
        const { id, title, line, walk } = scenario;
        const unfolded = open === id;
        return (
          <article key={id} className="map-card sc-one" data-scenario={id}>
            <header>
              <button
                type="button"
                className="sc-title"
                aria-expanded={unfolded}
                onClick={() => onChoose(id.split("/").pop()!)}
              >
                <MapIcon name="chevronRight" />
                <span>
                  <strong>{title[locale]}</strong>
                  <span>{line[locale]}</span>
                </span>
              </button>
              <div className="sc-metrics">
                {METRICS.map((metric) => (
                  <MetricCell
                    key={metric}
                    metric={metric}
                    measured={walk.measured}
                    onOpen={() => setShown({ scenario, measured: walk.measured!, metric })}
                  />
                ))}
              </div>
            </header>
            {unfolded && <Steps {...scenario} />}
          </article>
        );
      })}
      {shown && (
        <Suspense>
          <History
            scenario={shown.scenario}
            measured={shown.measured}
            first={shown.metric}
            onClose={() => setShown(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
