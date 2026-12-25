/**
 * What it does: the sixteen features, four to a group, each with its sentence and the words of its
 * parts. A tile opens the feature's details. Below them, the worked examples.
 */
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Journey, NodeSummary } from "../../../../../docs/map/src/types";
import { groups } from "../../../lib/map/drawn";
import { S } from "../../../lib/strings";
import { artOf } from "../map-art";
import { MapIcon, iconOf } from "../map-icon";
import { useMapState } from "../state";
import "./features.css";

/** The feature's own line glyph: the one the app shows in its sidebar and its tabs. */
function FeatureIcon({ node }: { node: NodeSummary }) {
  const icon = iconOf(node);
  return icon && <MapIcon name={icon} path={artOf(node.id)?.glyph} />;
}

function Tile({ node, words }: { node: NodeSummary; words: readonly string[] }) {
  const { locale } = useSiteLocale();
  const { selected, toggle, marks } = useMapState();
  // A part of the feature is chosen in its details, and an example passes through parts.
  const holds = (id: string) => id === node.id || id.startsWith(`${node.id}/`);
  const steps = [...(marks ?? [])].flatMap(([id, mark]) => (holds(id) ? [mark] : [])).join(", ");
  return (
    <button
      type="button"
      className="ft-tile"
      data-feature={node.id}
      aria-labelledby={`ft-${node.id}`}
      aria-describedby={`ft-${node.id}-line`}
      aria-pressed={selected !== null && holds(selected)}
      onClick={() => toggle(node.id)}
    >
      <span className="ft-name">
        <FeatureIcon node={node} />
        <strong id={`ft-${node.id}`}>{node.title[locale]}</strong>
        {node.short?.[locale] && <small>{node.short[locale]}</small>}
        {steps && <span className="map-mark">{steps}</span>}
      </span>
      <span id={`ft-${node.id}-line`} className="ft-line">
        {node.line[locale]}
      </span>
      {words.length > 0 && (
        <span className="ft-parts">
          {words.map((word) => (
            <span key={word}>{word}</span>
          ))}
        </span>
      )}
    </button>
  );
}

export function Features({
  journeys,
  onExample,
}: {
  /** Empty while they load. */
  journeys: readonly Journey[];
  onExample: (id: string) => void;
}) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const parts = new Map<string, string[]>();
  for (const { kind, parent, short } of nodes.values())
    if (kind === "part" && parent && short)
      parts.set(parent, [...(parts.get(parent) ?? []), short[locale]]);
  return (
    <>
      {groups.map((group, index) => {
        const { title, line } = nodes.get(group.id)!;
        return (
          <section key={group.id} className="ft-group" aria-labelledby={`ft-${group.id}`}>
            <header>
              <h3 id={`ft-${group.id}`} data-group={index}>
                {title[locale]}
              </h3>
              <p>{line[locale]}</p>
            </header>
            <ul>
              {group.features.map(({ id }) => (
                <li key={id}>
                  <Tile node={nodes.get(id)!} words={parts.get(id) ?? []} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <section className="ft-row" aria-labelledby="ft-first">
        <h3 id="ft-first">{S.map.first.title}</h3>
        <ol>
          {S.map.first.steps.map(({ title, line, href }, index) => (
            <li key={title}>
              <strong>
                <span className="map-number" aria-hidden="true">
                  {index + 1}
                </span>
                {href ? <Link to={href}>{title}</Link> : title}
              </strong>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </section>
      <section className="ft-row ft-examples" aria-labelledby="ft-examples">
        <h3 id="ft-examples">{S.map.example.menu}</h3>
        <ul>
          {journeys.map(({ id, title, line }) => (
            <li key={id}>
              <button type="button" onClick={() => onExample(id)}>
                <strong>
                  {title[locale]}
                  <MapIcon name="chevronRight" />
                </strong>
                <span>{line[locale]}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
