/**
 * Which repository a thing goes to: a card to each, with what belongs in it, around the one the
 * others work with. The lines say how.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary, RepositoryRelation, Text } from "../../../../../docs/map/src/types";
import { world } from "../../../lib/map/data";
import { roundedPath } from "../../../lib/map/route";
import type { Point } from "../../../lib/map/route";
import { S } from "../../../lib/strings";
import { boxOf, CLEAR } from "../canvas/box";
import { ArrowHead, CardHead } from "../canvas/card";
import { MapIcon, iconOf } from "../map-icon";
import "../canvas/canvas.css";
import "./repositories.css";

const HUB = "repositories/penguin-harness";
const byId = new Map(world.nodes.map((node) => [node.id, node]));

interface Link extends RepositoryRelation {
  node: NodeSummary;
  /** The one it is drawn beside, which is nearer to the hub. */
  next: NodeSummary;
}

/** Everything that is linked with `to`, by the relations still unused. */
function linkedWith(to: NodeSummary, unused: Set<RepositoryRelation>): Link[] {
  return [...unused].flatMap((relation) => {
    const other = relation.to === to.id ? relation.from : relation.to;
    const node = byId.get(other);
    if ((relation.from !== to.id && relation.to !== to.id) || !node) return [];
    unused.delete(relation);
    return [{ ...relation, node, next: to }];
  });
}

/**
 * The two columns beside the hub. A repository that works with another one stands above it, and the
 * pair stays together.
 */
function columns(hub: NodeSummary): [Link[], Link[]] {
  const unused = new Set(world.repositories?.relations);
  const groups = linkedWith(hub, unused).map((link) => [...linkedWith(link.node, unused), link]);
  const sides: [Link[], Link[]] = [[], []];
  for (const group of groups.sort((a, b) => b.length - a.length))
    sides[sides[1].length < sides[0].length ? 1 : 0].push(...group);
  return sides;
}

const hub = byId.get(HUB);
const sides = hub ? columns(hub) : [];

/** The space between two lines' ends at the hub. */
const PORT = 32;

interface Line {
  id: string;
  path: string;
  label: Text;
  /** Where its word stands. */
  at: Point;
}

/** From card to card: level into the hub, or straight down into the one below. */
function draw(sheet: HTMLElement): Line[] {
  const boxes = new Map(
    [...sheet.querySelectorAll<HTMLElement>("[data-repository]")].map((card) => [
      card.dataset.repository!,
      boxOf(card, sheet),
    ]),
  );
  const middle = boxes.get(HUB);
  if (!middle) return [];
  return sides.flatMap((links, side) => {
    const direct = links.filter(({ next }) => next.id === HUB);
    return links.map(({ node, next, from, label }): Line => {
      const card = boxes.get(node.id)!;
      const outward = from !== node.id;
      const id = `${node.id}>${next.id}`;
      if (next.id !== HUB) {
        const below = boxes.get(next.id)!;
        const [top, bottom] = [card.bottom, below.top];
        const way: Point[] = outward
          ? [
              [card.x, bottom],
              [card.x, top + CLEAR],
            ]
          : [
              [card.x, top],
              [card.x, bottom - CLEAR],
            ];
        return { id, label, path: roundedPath(way), at: [card.x, (top + bottom) / 2] };
      }
      const left = side === 0;
      const port =
        middle.y +
        (direct.findIndex((link) => link.node === node) - (direct.length - 1) / 2) * PORT;
      const [out, into] = left ? [card.right, middle.left] : [card.left, middle.right];
      const turn = into + (left ? -28 : 28);
      const clear = left ? CLEAR : -CLEAR;
      const way: Point[] = [
        [outward ? out + clear : out, card.y],
        [turn, card.y],
        [turn, port],
        [outward ? into : into - clear, port],
      ];
      return {
        id,
        label,
        path: roundedPath(outward ? way.reverse() : way),
        at: [(out + turn) / 2, card.y],
      };
    });
  });
}

function Repository({ node, relation }: { node: NodeSummary; relation?: string }) {
  const { locale } = useSiteLocale();
  const icon = iconOf(node);
  return (
    <a
      className="cv-card rp-card"
      data-repository={node.id}
      href={`https://github.com/Prism-Shadow/${node.title.en}`}
      target="_blank"
      rel="noreferrer"
    >
      <CardHead icon={icon && <MapIcon name={icon} />} title={node.title[locale]} />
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

export function Repositories() {
  const { locale } = useSiteLocale();
  const sheet = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  useLayoutEffect(() => {
    const at = sheet.current;
    if (!at) return;
    const show = () => setLines(draw(at));
    show();
    const observer = new ResizeObserver(show);
    observer.observe(at);
    return () => observer.disconnect();
  }, [locale]);
  const words = S.map.repositories;
  if (!hub) return null;
  return (
    <div className="cv">
      <div className="cv-stage rp-stage">
        <div ref={sheet} className="rp" style={{ "--g": "var(--map-engine)" } as CSSProperties}>
          <div className="rp-hub">
            <Repository node={hub} />
          </div>
          {sides.map((links, side) => (
            <div key={side} className="rp-side">
              {links.map(({ node, next, from, label }) => (
                <Repository
                  key={node.id}
                  node={node}
                  relation={(from === node.id ? words.to : words.from)(
                    label[locale],
                    next.title[locale],
                  )}
                />
              ))}
            </div>
          ))}
          <svg className="cv-lines" aria-hidden="true">
            <defs>
              <ArrowHead id="rp-head" />
            </defs>
            {lines.map(({ id, path }) => (
              <path key={id} d={path} markerEnd="url(#rp-head)" />
            ))}
          </svg>
          {lines.map(({ id, label, at: [left, top] }) => (
            <span key={id} className="cv-word" aria-hidden="true" style={{ left, top }}>
              {label[locale]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
