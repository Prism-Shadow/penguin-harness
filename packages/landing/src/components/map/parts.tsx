/** What stands below the architecture, a chunk of its own: nothing of it is on the first screen. */
import { S } from "../../lib/strings";
import { Checklist } from "./checklist/checklist";
import { Repositories } from "./repositories/repositories";
import { Scenarios } from "./scenarios/scenarios";

export default function Parts() {
  return (
    <>
      <section id="repositories" className="map-part" aria-labelledby="map-repositories">
        <h2 id="map-repositories">{S.map.repositories.title}</h2>
        <p>{S.map.repositories.how}</p>
        <Repositories />
      </section>
      <section id="checklist" className="map-part" aria-labelledby="map-checklist">
        <h2 id="map-checklist">{S.map.checklist.title}</h2>
        <Checklist />
      </section>
      <section id="scenarios" className="map-part" aria-labelledby="map-scenarios">
        <h2 id="map-scenarios">{S.map.scenarios.title}</h2>
        <p>{S.map.scenarios.goal}</p>
        <Scenarios />
      </section>
    </>
  );
}
