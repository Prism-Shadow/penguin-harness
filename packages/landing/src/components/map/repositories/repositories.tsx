/**
 * Where a thing goes: a box to a repository, with what belongs in it, around the one the others
 * work with. The arrows say how.
 */
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary, Text } from "../../../../../docs/map/src/types";
import { world } from "../../../lib/map/data";
import { S } from "../../../lib/strings";
import { MapIcon, iconOf } from "../map-icon";
import "./repositories.css";

const HUB = "repositories/penguin-harness";
const byId = new Map(world.nodes.map((node) => [node.id, node]));

/** A relation as seen from the outer repository. */
interface Spoke {
  node: NodeSummary;
  label: Text;
  /** Whether the arrow points at the hub. */
  inward: boolean;
}

const spokes = world.relations.flatMap(({ from, to, label }): Spoke[] => {
  const node = byId.get(from === HUB ? to : from);
  return node && (from === HUB || to === HUB) ? [{ node, label, inward: to === HUB }] : [];
});

function Repository({ node, children }: { node: NodeSummary; children?: ReactNode }) {
  const { locale } = useSiteLocale();
  const icon = iconOf(node);
  return (
    <a
      className="rp-box"
      data-repository={node.id}
      href={`https://github.com/Prism-Shadow/${node.title.en}`}
      target="_blank"
      rel="noreferrer"
    >
      <strong>
        {icon && <MapIcon name={icon} />}
        <span>{node.title[locale]}</span>
        <MapIcon name="arrowUpRight" />
      </strong>
      {children}
      <span className="rp-line">{node.line[locale]}</span>
      {node.holds && (
        <span className="rp-holds">
          {node.holds.map((thing) => (
            <span key={thing.en}>{thing[locale]}</span>
          ))}
        </span>
      )}
    </a>
  );
}

export function Repositories() {
  const { locale } = useSiteLocale();
  const hub = byId.get(HUB);
  const words = S.map.repositories;
  if (!hub) return null;
  return (
    <div className="rp">
      <Repository node={hub} />
      {spokes.map(({ node, label, inward }, index) => (
        <div
          key={node.id}
          className="rp-spoke"
          data-side={index % 2 === 0 ? "left" : "right"}
          data-inward={inward ? "" : undefined}
        >
          <Repository node={node}>
            {/* On a phone, where there are no arrows. */}
            <span className="rp-relation">
              {inward ? words.does(label[locale]) : words.isDone(label[locale])}
            </span>
          </Repository>
          <span className="rp-arrow" aria-hidden="true">
            {label[locale]}
          </span>
        </div>
      ))}
    </div>
  );
}
