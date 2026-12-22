/** Directions: a worked example as a list of steps beside the map, which moves along. */
import { useEffect, useRef } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Journey } from "../../../../docs/map/src/types";
import type { NodeIndex } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import { MapIcon } from "./map-icon";
import { PlaceLink } from "./place-link";

export function ExamplePanel({
  journey,
  step,
  nodes,
  locale,
  onStep,
  onClose,
}: {
  journey: Journey;
  /** From 1. */
  step: number;
  nodes: NodeIndex;
  locale: SiteLocale;
  onStep: (step: number) => void;
  onClose: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current?.children[step - 1]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [step]);
  const last = journey.steps.length;
  return (
    <div className="map-detail map-example">
      <header>
        <div className="map-detail-top">
          <p>{S.map.example.kind}</p>
          <button
            type="button"
            aria-label={S.map.example.close}
            title={S.map.example.close}
            onClick={onClose}
          >
            <MapIcon name="cross" />
          </button>
        </div>
        <h2>
          <span>{journey.title[locale]}</span>
        </h2>
        <p className="map-detail-line">{journey.line[locale]}</p>
      </header>
      <ol ref={list} className="map-steps">
        {journey.steps.map((one, index) => {
          const place = nodes.get(one.node);
          const current = index + 1 === step;
          return (
            <li
              key={index}
              data-current={current ? "" : undefined}
              data-done={index + 1 < step ? "" : undefined}
            >
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                onClick={() => onStep(index + 1)}
              >
                <span className="map-step-number">{index + 1}</span>
                <span>{one.do[locale]}</span>
              </button>
              {current && (
                <div className="map-step-more">
                  <p>
                    <span>{S.map.example.see}</span> {one.see[locale]}
                  </p>
                  {place && (
                    <p>
                      <span>{S.map.example.where}</span>{" "}
                      <PlaceLink id={place.id}>{place.title[locale]}</PlaceLink>
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <footer className="map-step-buttons">
        <button type="button" disabled={step <= 1} onClick={() => onStep(step - 1)}>
          {S.map.example.back}
        </button>
        <span>{S.map.example.count(step, last)}</span>
        <button
          type="button"
          data-primary=""
          disabled={step >= last}
          onClick={() => onStep(step + 1)}
        >
          {S.map.example.next}
        </button>
      </footer>
    </div>
  );
}
