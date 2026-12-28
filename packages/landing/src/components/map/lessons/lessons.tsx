/**
 * What was learned, in the words an Agent decides by: the principles, what good means here and how
 * it is reached, and how an idea is tried. Each column is one of the repository's Skills
 * (`.agents/skills`); the principles and the practices are places and open their details.
 */
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { sourceUrl } from "../source-link";
import { useMapState } from "../state";
import "../figure.css";
import "./lessons.css";

const DESIGNS = "engine/designs";
const PRINCIPLES = "rules/principles";
const GOALS = [
  { name: "quality", practices: ["evolve", "tools-for-any-model", "two-gates"] },
  { name: "cost", practices: ["stable-start", "skills-on-demand", "output-to-disk"] },
  { name: "speed", practices: ["subagents", "trace", "hot-update"] },
] as const;

function Column({ title, skill, children }: { title: string; skill: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`gl-${skill}`}>
      <h3 id={`gl-${skill}`}>{title}</h3>
      {children}
      <a
        className="gl-skill"
        href={sourceUrl(`.agents/skills/${skill}/SKILL.md`)}
        target="_blank"
        rel="noreferrer"
      >
        /{skill}
        <MapIcon name="arrowUpRight" />
      </a>
    </section>
  );
}

function Places({ ids }: { ids: readonly string[] }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  return (
    <ul>
      {ids.map((id) => (
        <li key={id}>
          <button type="button" aria-pressed={selected === id} onClick={() => toggle(id)}>
            {nodes.get(id)?.title[locale]}
            <MapIcon name="chevronRight" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Lessons() {
  const { nodes } = useMapState();
  const words = S.map.lessons;
  const principles = [...nodes.values()].filter(({ parent }) => parent === PRINCIPLES);
  return (
    <div className="gl map-card">
      <Column title={words.principles} skill="design-principles">
        <Places ids={principles.map(({ id }) => id)} />
      </Column>
      <Column title={words.goals} skill="project-goals">
        {GOALS.map(({ name, practices }) => {
          const { title, aim, measured } = words.of[name];
          return (
            <div key={name} className="gl-goal">
              <h4>
                {title}
                <span>{aim}</span>
              </h4>
              {measured && (
                <p>
                  <strong>{measured.value}</strong>
                  <span>{measured.of}</span>
                </p>
              )}
              <Places ids={practices.map((practice) => `${DESIGNS}/${practice}`)} />
            </div>
          );
        })}
      </Column>
      <Column title={words.research} skill="empirical-research">
        <ol>
          {words.steps.map(({ title, note }) => (
            <li key={title}>
              <b>{title}</b>
              <span>{note}</span>
            </li>
          ))}
        </ol>
        <div className="gl-goal gl-tried">
          <h4>{words.tried.title}</h4>
          <p>
            <strong>{words.tried.value}</strong>
            <span>{words.tried.of}</span>
          </p>
        </div>
      </Column>
    </div>
  );
}
