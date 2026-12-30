/**
 * Which repository a thing goes to: the one the trees are of below them, and the others below it,
 * each with what belongs in it. The columns are those of the trees, so every line is straight.
 */
import { useCallback } from "react";
import type { CSSProperties } from "react";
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

/** A column to each that works with the hub, and below it what works with that one. */
function columnsOf(hub: NodeSummary): Link[][] {
  const unused = new Set(world.repositories?.relations);
  const columns = linkedWith(hub, unused).map((link) => [link, ...linkedWith(link.node, unused)]);
  // The longest stand at the two sides.
  const [first, last, ...middle] = columns.sort((a, b) => b.length - a.length);
  return [first, ...middle, last].filter((column) => column !== undefined);
}

const hub = nodes.get(HUB);
const columns = hub ? columnsOf(hub) : [];

interface Line {
  id: string;
  path: string;
  label?: Text;
  /** Where its word stands. */
  at: Point;
}

/** A line from card to card, straight up or down; its head at the second. */
function between(id: string, x: number, from: number, to: number, label?: Text): Line {
  const end = to + (to < from ? CLEAR : -CLEAR);
  return { id, label, path: `M${x} ${from}V${end}`, at: [x, (from + to) / 2] };
}

function draw(sheet: HTMLElement): Line[] {
  const card = (id: string) =>
    boxOf(sheet.querySelector<HTMLElement>(`[data-repository="${id}"]`)!, sheet);
  const trees = FROM_HUB.map((id) => ({
    id,
    box: boxOf(sheet.querySelector<HTMLElement>(`[data-tree="${id}"]`)!, sheet),
  }));
  const middle = card(HUB);
  return [
    ...trees.map(({ id, box }) => between(id, box.x, middle.top, box.bottom)),
    ...columns.flat().map(({ node, next, from, label }) => {
      const below = card(node.id);
      const above = card(next.id);
      return from === node.id
        ? between(node.id, below.x, below.top, above.bottom, label)
        : between(node.id, below.x, above.bottom, below.top, label);
    }),
  ];
}

function Repository({
  node,
  relation,
  style,
}: {
  node: NodeSummary;
  relation?: string;
  style?: CSSProperties;
}) {
  const { locale } = useSiteLocale();
  return (
    <a
      className="cv-card rp-card"
      data-repository={node.id}
      href={`https://github.com/Prism-Shadow/${node.title.en}`}
      target="_blank"
      rel="noreferrer"
      style={style}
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
      <p className="bd-says rp-label">{words.repositories}</p>
      {hub && <Repository node={hub} />}
      {columns.map((column, at) =>
        column.map(({ node, next, from, label }, row) => (
          <Repository
            key={node.id}
            node={node}
            relation={(from === node.id ? words.to : words.from)(label[locale], next.title[locale])}
            style={{ "--column": at + 1, "--row": row } as CSSProperties}
          />
        )),
      )}
      <svg ref={svg} className="cv-lines rp-lines" aria-hidden="true">
        <defs>
          <ArrowHead id="rp-head" />
        </defs>
        {lines.map(({ id, path }) => (
          <path key={id} d={path} markerEnd="url(#rp-head)" />
        ))}
      </svg>
      {lines.map(
        ({ id, label, at: [left, top] }) =>
          label && (
            <span key={id} className="cv-word rp-word" aria-hidden="true" style={{ left, top }}>
              {label[locale]}
            </span>
          ),
      )}
    </>
  );
}
