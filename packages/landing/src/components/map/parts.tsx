/** What stands below the canvas, a chunk of its own: nothing of it is on the first screen. */
import type { ReactNode } from "react";
import { S } from "../../lib/strings";
import { Checklist, covered } from "./checklist/checklist";
import { parts } from "../../lib/map/parts-data";
import { Scenarios } from "./scenarios/scenarios";

/** A part under a heading of two: what it is, and in the accent what it says about it. */
function Part(props: { id: string; title: string; says: string; children: ReactNode }) {
  const heading = `map-${props.id}`;
  return (
    <section id={props.id} className="map-part" aria-labelledby={heading}>
      <h2 id={heading}>
        <span>{props.title}</span> <span>{props.says}</span>
      </h2>
      {props.children}
    </section>
  );
}

export default function Parts({
  scenario,
  onScenario,
}: {
  scenario: string | null;
  onScenario(name: string): void;
}) {
  const { scenarios, checklist } = S.map;
  return (
    <>
      {parts.scenarios.length > 0 && (
        <Part id="scenarios" title={scenarios.title} says={scenarios.goal}>
          <Scenarios chosen={scenario} onChoose={onScenario} />
        </Part>
      )}
      <Part
        id="checklist"
        title={checklist.title}
        says={checklist.covered(covered.done, covered.of)}
      >
        <Checklist />
      </Part>
    </>
  );
}
