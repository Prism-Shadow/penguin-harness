/**
 * The lines of the diagram: four that say how the layers work together, and from each lit module
 * its own way to the engine. They run between the cards, never over them.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { colourOf, ENGINE, layerOf } from "../../../lib/map/layers";
import type { LayerId } from "../../../lib/map/layers";
import { roundedPath } from "../../../lib/map/route";
import type { Point } from "../../../lib/map/route";
import { S } from "../../../lib/strings";
import { boxOf, CLEAR } from "../canvas/box";
import type { Box } from "../canvas/box";
import { ArrowHead } from "../canvas/card";

/** From the group of a layer to the engine; reversed where the engine is what acts. */
function between(layer: LayerId, group: Box, engine: Box): Point[] {
  if (layer === "extensions")
    return [
      [engine.x, group.bottom],
      [engine.x, engine.top - CLEAR],
    ];
  if (layer === "manage")
    return [
      [engine.x, engine.bottom],
      [engine.x, group.top - CLEAR],
    ];
  if (layer === "talk")
    return [
      [group.right, engine.y],
      [engine.left - CLEAR, engine.y],
    ];
  return [
    [engine.right, engine.y],
    [group.left - CLEAR, engine.y],
  ];
}

/** From a card to the engine, or the other way round, by the space between the cards. */
function wayOf(layer: LayerId, card: Box, group: Box, engine: Box, gap: number): Point[] {
  if (layer === "talk")
    return [
      [card.right, card.y],
      [(card.right + group.right) / 2, card.y],
      [(card.right + group.right) / 2, engine.y],
      [engine.left - CLEAR, engine.y],
    ];
  if (layer === "tools")
    return [
      [engine.right, engine.y],
      [(card.left + group.left) / 2, engine.y],
      [(card.left + group.left) / 2, card.y],
      [card.left - 1, card.y],
    ];
  if (layer === "manage")
    return [
      [engine.x, engine.bottom],
      [engine.x, card.top - gap / 2],
      [card.x, card.top - gap / 2],
      [card.x, card.top - 1],
    ];
  const below = card.bottom + gap / 2;
  // Another row stands between this card and the engine: down beside it, on the engine's side.
  const last = below > group.bottom - gap * 1.5;
  const beside = card.x > engine.x + 1 ? card.left - gap / 2 : card.right + gap / 2;
  const out = group.bottom - gap / 2;
  return last
    ? [
        [card.x, card.bottom],
        [card.x, out],
        [engine.x, out],
        [engine.x, engine.top - CLEAR],
      ]
    : [
        [card.x, card.bottom],
        [card.x, below],
        [beside, below],
        [beside, out],
        [engine.x, out],
        [engine.x, engine.top - CLEAR],
      ];
}

interface Drawn {
  layers: { id: LayerId; path: string; at: Point }[];
  ways: { id: string; path: string }[];
}
const NOTHING: Drawn = { layers: [], ways: [] };

function draw(sheet: HTMLElement, lit: ReadonlySet<string>): Drawn {
  const find = (attribute: string, id: string) =>
    sheet.querySelector<HTMLElement>(`[data-${attribute}="${CSS.escape(id)}"]`);
  const engine = boxOf(find("card", ENGINE)!, sheet);
  const groups = [...sheet.querySelectorAll<HTMLElement>("[data-layer]")].map((element) => ({
    id: element.dataset.layer as LayerId,
    box: boxOf(element, sheet),
    gap: parseFloat(getComputedStyle(element.querySelector(".ar-cards")!).rowGap),
  }));
  // On a phone the groups stand below each other, and there is nothing between them.
  if (groups[0]!.box.right > engine.left) return NOTHING;
  return {
    layers: groups.map(({ id, box }) => {
      const [from, to] = between(id, box, engine) as [Point, Point];
      return {
        id,
        path: roundedPath([from, to]),
        at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
      };
    }),
    ways: [...lit].flatMap((module) => {
      const group = groups.find(({ id }) => id === layerOf(module));
      const card = find("card", module);
      if (!group || !card || module === ENGINE) return [];
      const way = wayOf(group.id, boxOf(card, sheet), group.box, engine, group.gap);
      return [{ id: module, path: roundedPath(way) }];
    }),
  };
}

const inLayer = (id: LayerId) => ({ "--g": `var(--map-${id})` }) as CSSProperties;

export function Links({ lit }: { lit: ReadonlySet<string> | undefined }) {
  const svg = useRef<SVGSVGElement>(null);
  const [{ layers, ways }, setDrawn] = useState(NOTHING);
  useLayoutEffect(() => {
    const sheet = svg.current!.parentElement!;
    const show = () => setDrawn(draw(sheet, lit ?? new Set()));
    show();
    const observer = new ResizeObserver(show);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [lit]);
  const words = S.map.architecture.links;
  return (
    <>
      <svg ref={svg} className="cv-lines" aria-hidden="true">
        <defs>
          <ArrowHead id="ar-head" />
        </defs>
        {layers.map(({ id, path }) => (
          <path
            key={id}
            d={path}
            markerEnd="url(#ar-head)"
            data-lit={lit?.has(ENGINE) ? "" : undefined}
            style={inLayer(id)}
          />
        ))}
        {ways.map(({ id, path }) => (
          <path
            key={id}
            d={path}
            markerEnd="url(#ar-head)"
            data-lit=""
            style={{ "--g": colourOf(id) } as CSSProperties}
          />
        ))}
      </svg>
      {layers.map(({ id, at: [left, top] }) => (
        <span
          key={id}
          className="cv-word"
          data-lit={
            [...(lit ?? [])].some((at) => at === ENGINE || layerOf(at) === id) ? "" : undefined
          }
          style={{ left, top, ...inLayer(id) }}
        >
          {words[id]}
        </span>
      ))}
    </>
  );
}
