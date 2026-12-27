/**
 * What it does, as a block diagram: a block to a group, the side panel standing beside the others
 * as it does in the app, a group of one feature as that feature's parts, and beneath them what all
 * features share. A box opens its details. Under the diagram, how big it all is; each number leads
 * to the view that breaks it down.
 */
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { branches, features, groups } from "../../../lib/map/drawn";
import { grouped } from "../../../lib/map/wiring";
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

function Tile({ node }: { node: NodeSummary }) {
  const { locale } = useSiteLocale();
  const { selected, toggle } = useMapState();
  // A part of the feature may be what is chosen in its details.
  const chosen = selected === node.id || selected?.startsWith(`${node.id}/`) === true;
  return (
    <button
      type="button"
      className="ft-tile"
      data-feature={node.id}
      aria-labelledby={`ft-${node.id}`}
      aria-describedby={`ft-${node.id}-line`}
      aria-pressed={chosen}
      onClick={() => toggle(node.id)}
    >
      <span className="ft-name">
        <FeatureIcon node={node} />
        <strong id={`ft-${node.id}`}>{node.title[locale]}</strong>
      </span>
      <span id={`ft-${node.id}-line`} className="ft-line">
        {node.line[locale]}
      </span>
    </button>
  );
}

/** The name of a block and its boxes. The one feature of a block is its name, its parts the boxes. */
function Group({ id, features: own }: { id: string; features: readonly string[] }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const single = own.length === 1 ? nodes.get(own[0]!) : undefined;
  const boxes = single
    ? [...nodes.values()].filter(({ parent, weight }) => parent === single.id && weight === 1)
    : own.map((feature) => nodes.get(feature)!);
  return (
    <>
      <h3 id={`ft-${id}`}>
        {single ? (
          <button
            type="button"
            aria-pressed={selected === single.id}
            onClick={() => toggle(single.id)}
          >
            {single.title[locale]}
            <MapIcon name="chevronRight" />
          </button>
        ) : (
          nodes.get(id)!.title[locale]
        )}
      </h3>
      <ul>
        {boxes.map((node) => (
          <li key={node.id}>
            <Tile node={node} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** What every feature stands on. */
function Base() {
  const { nodes, selected, toggle } = useMapState();
  const { title, parts } = S.map.features.base;
  return (
    <section className="ft-base" aria-labelledby="ft-base">
      <h3 id="ft-base">{title}</h3>
      <ul>
        {parts.map(({ id, name }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={selected === id}
              disabled={!nodes.has(id)}
              onClick={() => toggle(id)}
            >
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const countOf = (tree: "cli" | "repo" | "skills") =>
  branches.find(({ id }) => id === tree)?.count ?? 0;
const NUMBERS = [
  { name: "features", tree: "features", value: features.length },
  { name: "lines", tree: "code", value: world.lines.all },
  { name: "packages", tree: "code", value: countOf("repo") },
  { name: "commands", tree: "cli", value: countOf("cli") },
  { name: "skills", tree: "skills", value: countOf("skills") },
] as const;

function Numbers() {
  return (
    <ul className="ft-numbers">
      {NUMBERS.map(({ name, tree, value }) => (
        <li key={name}>
          <Link to={writeAddress({ tree })}>
            <strong>{grouped(value)}</strong>
            <span>{S.map.features.numbers[name]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Features() {
  return (
    <>
      <div className="ft">
        {groups.map((group, index) => (
          <section
            key={group.id}
            className="ft-group"
            data-parts={group.features.length === 1 ? "" : undefined}
            aria-labelledby={`ft-${group.id}`}
            style={{ "--g": `var(--wt-g${index})` } as CSSProperties}
          >
            <Group id={group.id} features={group.features.map(({ id }) => id)} />
          </section>
        ))}
        <Base />
      </div>
      <Numbers />
    </>
  );
}
