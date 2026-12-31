/**
 * Which repository a thing goes to: the one the trees are of as a bar below them, and under it the
 * others in one row, each with what belongs in it. What works with the hub stands under it, and
 * what works with that one beside it, so every line is straight.
 */
import { useCallback } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type {
  LegendId,
  NodeSummary,
  RepositoryRelation,
  Text,
} from "../../../../../docs/map/src/types";
import { nodes, world } from "../../../lib/map/data";
import type { Point } from "../../../lib/map/route";
import { S } from "../../../lib/strings";
import { boxOf, CLEAR } from "../canvas/box";
import type { Box } from "../canvas/box";
import { ArrowHead, CardHead } from "../canvas/card";
import { NodeIcon } from "../map-icon";
import { useDrawn } from "./use-drawn";
import "./repositories.css";

const HUB = "repositories/penguin-harness";
/** What the hub holds. The data files are made where it runs. */
const FROM_HUB: readonly LegendId[] = ["files", "cli", "skills"];

interface Link extends RepositoryRelation {
  node: NodeSummary;
  /** The one above it, which is nearer to the hub. */
  next: NodeSummary;
}

/** Everything that is linked with `to`, by the relations still unused. */
function linkedWith(to: NodeSummary, unused: Set<RepositoryRelation>): Link[] {
  return [...unused].flatMap((relation) => {
    const other = relation.to === to.id ? relation.from : relation.to;
    const node = nodes.get(other);
    if ((relation.from !== to.id && relation.to !== to.id) || !node) return [];
    unused.delete(relation);
    return [{ ...relation, node, next: to }];
  });
}

/** The row: what works with the hub, and at its ends what works with those, away from the middle. */
function rowOf(hub: NodeSummary): Link[] {
  const unused = new Set(world.repositories?.relations);
  const all = linkedWith(hub, unused).map((link) => [link, ...linkedWith(link.node, unused)]);
  const [first = [], last = [], ...middle] = all.sort((a, b) => b.length - a.length);
  return [...first.reverse(), ...middle.flat(), ...last];
}

const hub = nodes.get(HUB);
const row = hub ? rowOf(hub) : [];

interface Line {
  id: string;
  path: string;
  label?: Text;
  /** Where its word stands. */
  at: Point;
  /** It lies, and its word has little room. */
  across?: true;
}

/** A line from the edge of one card to the edge of another, along the way they stand. */
function between(id: string, from: Box, to: Box, label?: Text): Line {
  const across = from.top < to.bottom && to.top < from.bottom;
  if (across) {
    const right = from.x < to.x;
    const [start, end] = right ? [from.right, to.left] : [from.left, to.right];
    const y = to.y;
    return {
      id,
      label,
      path: `M${start} ${y}H${end + (right ? -CLEAR : CLEAR)}`,
      at: [(start + end) / 2, y],
      across,
    };
  }
  // The hub is as wide as the board: the line stands on the other one's middle.
  const x = from.right - from.left < to.right - to.left ? from.x : to.x;
  const up = from.y > to.y;
  const [start, end] = up ? [from.top, to.bottom] : [from.bottom, to.top];
  return {
    id,
    label,
    path: `M${x} ${start}V${end + (up ? CLEAR : -CLEAR)}`,
    at: [x, (start + end) / 2],
  };
}

function draw(sheet: HTMLElement): Line[] {
  const find = (selector: string) => boxOf(sheet.querySelector<HTMLElement>(selector)!, sheet);
  const card = (id: string) => find(`[data-repository="${id}"]`);
  return [
    ...FROM_HUB.map((id) => between(id, card(HUB), find(`[data-tree="${id}"]`))),
    ...row.map(({ node, from, to, label }) => between(node.id, card(from), card(to), label)),
  ];
}

function Repository({
  node,
  relation,
  beside = false,
}: {
  node: NodeSummary;
  relation?: string;
  /** Works with the one next to it, not with the hub. */
  beside?: boolean;
}) {
  const { locale } = useSiteLocale();
  return (
    <a
      className="cv-card rp-card"
      data-repository={node.id}
      data-beside={beside ? "" : undefined}
      href={`https://github.com/Prism-Shadow/${node.title.en}`}
      target="_blank"
      rel="noreferrer"
    >
      <CardHead icon={<NodeIcon node={node} />} title={node.title[locale]} />
      {/* On a phone, where there are no lines. */}
      {relation && <span className="rp-relation">{relation}</span>}
      <span className="rp-holds">
        {world.repositories?.accepts[node.id]?.map((thing) => (
          <span key={thing.en}>{thing[locale]}</span>
        ))}
      </span>
    </a>
  );
}

const NOTHING: Line[] = [];

export function Repositories() {
  const { locale } = useSiteLocale();
  const [svg, lines] = useDrawn(
    useCallback((sheet: HTMLElement) => (hub ? draw(sheet) : NOTHING), []),
    NOTHING,
  );
  const words = S.map.board;
  return (
    <>
      <p className="rp-label">{words.repositories}</p>
      {hub && <Repository node={hub} />}
      <div className="rp-row">
        {row.map(({ node, next, from, label }) => (
          <Repository
            key={node.id}
            node={node}
            relation={(from === node.id ? words.to : words.from)(label[locale], next.title[locale])}
            beside={next !== hub}
          />
        ))}
      </div>
      <svg ref={svg} className="cv-lines rp-lines" aria-hidden="true">
        <defs>
          <ArrowHead id="rp-head" />
        </defs>
        {lines.map(({ id, path }) => (
          <path key={id} d={path} markerEnd="url(#rp-head)" />
        ))}
      </svg>
      {lines.map(
        ({ id, label, across, at: [left, top] }) =>
          label && (
            <span
              key={id}
              className="cv-word rp-word"
              data-across={across ? "" : undefined}
              aria-hidden="true"
              style={{ left, top }}
            >
              {label[locale]}
            </span>
          ),
      )}
    </>
  );
}
