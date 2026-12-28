/**
 * The classic scenarios as the product's long-term goals: what each is like when it fully works,
 * and the way a user takes through the components, step by step, with what is still missing. The
 * texts are the places' own (packages/docs/map/content/scenarios.ts).
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { world } from "../../../lib/map/data";
import { S } from "../../../lib/strings";
import { artOf } from "../map-art";
import { iconOf, MapIcon } from "../map-icon";
import { sourceUrl } from "../source-link";
import { useMapState } from "../state";
import "../figure.css";
import "./scenarios.css";

type Walk = NonNullable<NodeSummary["walk"]>;
const scenarios = world.nodes.filter(({ kind, walk }) => kind === "scenario" && walk);

function Step({ step }: { step: Walk["steps"][number] }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const node = nodes.get(step.node);
  const icon = node && iconOf(node);
  return (
    <li data-missing={step.missing ? "" : undefined}>
      <button type="button" aria-pressed={selected === step.node} onClick={() => toggle(step.node)}>
        {icon && <MapIcon name={icon} path={artOf(step.node)?.glyph} />}
        <b>{node?.title[locale]}</b>
        <span>{step.do[locale]}</span>
        {step.missing && (
          <small>
            <em>{S.map.scenarios.missing}</em>
            {step.missing[locale]}
          </small>
        )}
      </button>
    </li>
  );
}

export function Scenarios() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.scenarios;
  return (
    <ul className="sc">
      {scenarios.map(({ id }) => {
        const { title, walk } = nodes.get(id) as NodeSummary & { walk: Walk };
        const done = walk.steps.filter(({ missing }) => missing === undefined).length;
        return (
          <li key={id} className="map-card" data-scenario={id}>
            <header>
              <h3>{title[locale]}</h3>
              <p>{walk.goal[locale]}</p>
              <p className="sc-state">
                <span className="sc-bar" aria-hidden="true">
                  {walk.steps.map(({ missing }, index) => (
                    <i key={index} data-missing={missing ? "" : undefined} />
                  ))}
                </span>
                {words.done(done, walk.steps.length)}
                {walk.test ? (
                  <a href={sourceUrl(walk.test)} target="_blank" rel="noreferrer">
                    {words.tested(walk.steps.filter(({ tested }) => tested).length)}
                  </a>
                ) : (
                  <span>{words.untested}</span>
                )}
              </p>
            </header>
            <ol>
              {walk.steps.map((step, index) => (
                <Step key={index} step={step} />
              ))}
            </ol>
          </li>
        );
      })}
    </ul>
  );
}
