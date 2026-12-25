/**
 * How it runs: a switch with five routes, one of them always chosen, its drawing, and its steps
 * in plain words under the same numbers. A step or a box opens the page's details.
 */
import { useEffect, useMemo, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { RUN_ROUTES, routeOf, runKey } from "../../../lib/map/runs";
import { S } from "../../../lib/strings";
import { Switch } from "../switch";
import { Drawing } from "./drawing";
import { WIDE, narrowPlan } from "./plan";
import "./runs.css";

export interface RunsProps {
  /** The map's places by id: a box whose place is missing is not a button. */
  nodes: ReadonlyMap<string, NodeSummary>;
  /** A place's id, or `runs:<route>/<step>` for a step. */
  selected: string | null;
  onSelect(id: string | null): void;
}

export function Runs({ nodes, selected, onSelect }: RunsProps) {
  const { locale } = useSiteLocale();
  const words = S.map.runs;
  const [picked, setPicked] = useState(RUN_ROUTES[0]!);
  const [pointed, setPointed] = useState<string | null>(null);
  // An address can name a step: its route is shown, and stays when the step is let go of.
  const named = routeOf(selected);
  useEffect(() => {
    if (named) setPicked(named);
  }, [named]);
  const route = named ?? picked;
  const narrow = useMemo(() => narrowPlan(route), [route]);

  const choose = (id: string) => onSelect(id === selected ? null : id);
  const drawing = {
    route,
    pointed,
    onPoint: setPointed,
    onStep: (step: string) => choose(runKey(route.id, step)),
    onPlace: (place: string) => (nodes.has(place) ? () => choose(place) : undefined),
  };

  return (
    <div className="runs">
      <Switch
        label={words.routes}
        options={RUN_ROUTES.map(({ id, title }) => ({ id, title: title[locale] }))}
        value={route.id}
        onChange={(id) => {
          setPicked(RUN_ROUTES.find((one) => one.id === id)!);
          setPointed(null);
          if (named) onSelect(null);
        }}
        className="runs-body"
      >
        <Drawing {...drawing} plan={WIDE} className="runs-wide" />
        <Drawing {...drawing} plan={narrow} className="runs-narrow" />
        <div className="runs-told">
          <ol className="runs-steps">
            {route.steps.map(({ id, title, line, where }, index) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected === runKey(route.id, id)}
                  data-pointed={pointed === id ? "" : undefined}
                  onClick={() => choose(runKey(route.id, id))}
                  onPointerEnter={() => setPointed(id)}
                  onPointerLeave={() => setPointed(null)}
                >
                  <span className="runs-number">{index + 1}</span>
                  <span className="runs-title">
                    <b>{title[locale]}</b>
                    <small>{words.where[where]}</small>
                  </span>
                  <span className="runs-line">{line[locale]}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="runs-gist">
            <b>{route.gist.main[locale]}</b> {route.gist.rest[locale]}
          </p>
        </div>
      </Switch>
    </div>
  );
}
