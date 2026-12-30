/** What stands below the canvas, a chunk of its own: nothing of it is on the first screen. */
import { S } from "../../lib/strings";
import { Checklist } from "./checklist/checklist";
import { Scenarios } from "./scenarios/scenarios";

export default function Parts({
  scenario,
  onScenario,
}: {
  scenario: string | null;
  onScenario(name: string): void;
}) {
  return (
    <>
      <section id="checklist" className="map-part" aria-labelledby="map-checklist">
        <h2 id="map-checklist">{S.map.checklist.title}</h2>
        <Checklist />
      </section>
      <section id="scenarios" className="map-part" aria-labelledby="map-scenarios">
        <h2 id="map-scenarios">{S.map.scenarios.title}</h2>
        <p>{S.map.scenarios.goal}</p>
        <Scenarios chosen={scenario} onChoose={onScenario} />
      </section>
    </>
  );
}
