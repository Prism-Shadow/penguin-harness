/**
 * Quality, cost and speed: what the harness aims at in each, the practices that serve it, and one
 * number that was measured and published. The practices are places of the map
 * (packages/docs/map/content/designs.ts) and open like any other.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";
import "../figure.css";
import "./goals.css";

const DESIGNS = "engine/designs";
const GOALS = [
  { name: "quality", practices: ["evolve", "tools-for-any-model", "two-gates"] },
  { name: "cost", practices: ["stable-start", "skills-on-demand", "output-to-disk"] },
  { name: "speed", practices: ["subagents", "trace", "hot-update"] },
] as const;

export function Goals() {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  return (
    <div className="gl map-card">
      {GOALS.map(({ name, practices }) => {
        const { title, aim, measured } = S.map.goals.of[name];
        return (
          <section key={name} aria-labelledby={`gl-${name}`}>
            <h3 id={`gl-${name}`}>{title}</h3>
            <p>{aim}</p>
            {measured && (
              <p className="gl-measured">
                <strong>{measured.value}</strong>
                <span>{measured.of}</span>
              </p>
            )}
            <ul>
              {practices.map((practice) => {
                const id = `${DESIGNS}/${practice}`;
                return (
                  <li key={id}>
                    <button type="button" aria-pressed={selected === id} onClick={() => toggle(id)}>
                      {nodes.get(id)?.title[locale]}
                      <MapIcon name="chevronRight" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
