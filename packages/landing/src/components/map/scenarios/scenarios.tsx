/**
 * The scenarios: a list, and the chosen one beside it with its three numbers over its steps. On a
 * phone it opens in its place in the list. The address says which it is.
 */
import { Fragment, lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CheckIcon, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { walkPrompt } from "../../../../../docs/map/src/walk-prompt";
import { parts } from "../../../lib/map/parts-data";
import { METRICS, numbersOf } from "../../../lib/map/metrics";
import type { Metric, Numbers } from "../../../lib/map/metrics";
import type { Scenario } from "../../../lib/map/source";
import { codeParts, stepParts } from "../../../lib/map/step-text";
import type { StepPart } from "../../../lib/map/step-text";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MetricTile } from "./metric";
import "./scenarios.css";

const History = lazy(() => import("./history"));

const { scenarios } = parts;
/** The last part of its id, which is its name in the address. */
const nameOf = ({ id }: Scenario) => id.slice(id.lastIndexOf("/") + 1);

/** The parts of a sentence: a command as code, the words on a button as one. */
const drawn = (parts: readonly StepPart[]) =>
  parts.map(({ text, is }, at) => {
    const Tag = is === "code" ? "code" : is === "button" ? "kbd" : "span";
    return <Tag key={at}>{text}</Tag>;
  });

/** What is done in a step. */
const Sentence = ({ children }: { children: string }) => drawn(stepParts(children));

/** A stop before or after the steps. */
function Stop({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="sc-stop">
      <h4>{title}</h4>
      <p>{children}</p>
    </li>
  );
}

function Detail({ scenario }: { scenario: Scenario }) {
  const { locale } = useSiteLocale();
  const words = S.map.scenarios;
  const { title, line, walk } = scenario;
  const [shown, setShown] = useState<Metric | null>(null);
  const numbers = Object.fromEntries(
    METRICS.map((metric) => [metric, numbersOf(metric, walk, words, locale)]),
  ) as Record<Metric, Numbers>;
  return (
    <article id="sc-detail" className="sc-detail" aria-label={title[locale]}>
      <header>
        <div>
          <h3>{title[locale]}</h3>
          <p>{line[locale]}</p>
        </div>
        <CopyButton
          className="map-copy"
          label={words.copy}
          text={walkPrompt(title, walk, locale)}
        />
      </header>
      {walk.measured?.length || "metrics" in walk ? (
        <div className="sc-metrics">
          {METRICS.map((metric) => (
            <MetricTile
              key={metric}
              metric={metric}
              numbers={numbers[metric]}
              onOpen={() => setShown(metric)}
            />
          ))}
        </div>
      ) : (
        <p className="sc-unmeasured">
          {METRICS.map((metric) => words.metrics[metric].title).join(words.and)}
          <span>{words.unmeasured}</span>
        </p>
      )}
      <ol className="sc-steps">
        {walk.needs && (
          <Stop title={words.needs}>
            <Sentence>{walk.needs[locale]}</Sentence>
          </Stop>
        )}
        {walk.steps.map((step, at) => (
          <li key={at} data-step={at + 1}>
            <p>
              <Sentence>{step.do[locale]}</Sentence>
            </p>
            <p className="sc-see">
              <CheckIcon />
              <span className="sr-only">{words.see}</span>
              <span>{drawn(codeParts(step.see[locale]))}</span>
            </p>
          </li>
        ))}
        {walk.cleanUp && (
          <Stop title={words.cleanUp}>
            <Sentence>{walk.cleanUp[locale]}</Sentence>
          </Stop>
        )}
      </ol>
      {shown && (
        <Suspense>
          <History
            scenario={scenario}
            numbers={numbers}
            first={shown}
            onClose={() => setShown(null)}
          />
        </Suspense>
      )}
    </article>
  );
}

export function Scenarios({
  chosen,
  onChoose,
}: {
  /** Its name; null or one that has gone: the first. */
  chosen: string | null;
  onChoose(name: string): void;
}) {
  const { locale } = useSiteLocale();
  const list = useRef<HTMLDivElement>(null);
  const open = scenarios.find((scenario) => nameOf(scenario) === chosen) ?? scenarios[0];

  // On a phone the one that closes above takes its height away.
  useLayoutEffect(() => {
    const row = list.current!.querySelector("[aria-expanded=true]");
    if (row && row.getBoundingClientRect().bottom < 0) row.scrollIntoView();
  }, [open]);

  return (
    <div ref={list} className="sc">
      {scenarios.map((scenario, at) => (
        <Fragment key={scenario.id}>
          <button
            type="button"
            className="sc-row"
            data-scenario={nameOf(scenario)}
            aria-expanded={scenario === open}
            aria-controls="sc-detail"
            onClick={() => onChoose(nameOf(scenario))}
          >
            <span>{at + 1}</span>
            <strong>{scenario.title[locale]}</strong>
            <span>{scenario.line[locale]}</span>
          </button>
          {scenario === open && <Detail scenario={scenario} />}
        </Fragment>
      ))}
    </div>
  );
}
