/**
 * The lines around the engine: four that say how the layers work together, and from each lit
 * module its own way to the engine. They run between the cards, never over them.
 */
import { useCallback } from "react";
import type { CSSProperties } from "react";
import { colourOf, ENGINE, layerOf } from "../../../lib/map/layers";
import type { OuterId } from "../../../lib/map/layers";
import { roundedPath } from "../../../lib/map/route";
import type { Point } from "../../../lib/map/route";
import { S } from "../../../lib/strings";
import { boxOf, CLEAR } from "../canvas/box";
import type { Box } from "../canvas/box";
import { ArrowHead } from "../canvas/card";
import { useDrawn } from "./use-drawn";

/** From the group of a layer to the engine; reversed where the engine is what acts. */
function between(layer: OuterId, group: Box, engine: Box): Point[] {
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

/** How far a line keeps from the cards of the group it runs in. */
const OFF = 4;

/** From a card to the engine, or the other way round, by the space beside the cards. */
function wayOf(layer: OuterId, card: Box, group: Box, engine: Box): Point[] {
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
      [engine.x, card.top - OFF],
      [card.x, card.top - OFF],
      [card.x, card.top - 1],
    ];
  return [
    [card.x, card.bottom],
    [card.x, card.bottom + OFF],
    [engine.x, card.bottom + OFF],
    [engine.x, engine.top - CLEAR],
  ];
}

interface Drawn {
  layers: { id: OuterId; path: string; at: Point }[];
  ways: { id: string; path: string }[];
}
const NOTHING: Drawn = { layers: [], ways: [] };

function draw(sheet: HTMLElement, lit: ReadonlySet<string>): Drawn {
  const find = (attribute: string, id: string) =>
    sheet.querySelector<HTMLElement>(`[data-${attribute}="${CSS.escape(id)}"]`);
  const engine = boxOf(sheet.querySelector<HTMLElement>(".bd-core")!, sheet);
  const groups = [...sheet.querySelectorAll<HTMLElement>(":scope > [data-layer]")].map(
    (element) => ({ id: element.dataset.layer as OuterId, box: boxOf(element, sheet) }),
  );
  // On a phone the groups stand below each other, and there is nothing between them.
  if (groups.some(({ box }) => box.left === engine.left)) return NOTHING;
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
      // The engine itself, and what stands in it, have none.
      const group = groups.find(({ id }) => id === layerOf(module));
      const card = find("card", module);
      if (!group || !card) return [];
      const way = wayOf(group.id, boxOf(card, sheet), group.box, engine);
      return [{ id: module, path: roundedPath(way) }];
    }),
  };
}

const inLayer = (id: OuterId) => ({ "--g": `var(--map-${id})` }) as CSSProperties;

const NONE: ReadonlySet<string> = new Set();

export function EngineLines({ lit = NONE }: { lit: ReadonlySet<string> | undefined }) {
  const [svg, { layers, ways }] = useDrawn(
    useCallback((sheet: HTMLElement) => draw(sheet, lit), [lit]),
    NOTHING,
  );
  const words = S.map.board.links;
  return (
    <>
      <svg ref={svg} className="cv-lines" aria-hidden="true">
        <defs>
          <ArrowHead id="bd-head" />
        </defs>
        {layers.map(({ id, path }) => (
          <path
            key={id}
            d={path}
            markerEnd="url(#bd-head)"
            data-lit={lit.has(ENGINE) ? "" : undefined}
            style={inLayer(id)}
          />
        ))}
        {ways.map(({ id, path }) => (
          <path
            key={id}
            d={path}
            markerEnd="url(#bd-head)"
            data-lit=""
            style={{ "--g": colourOf(id) } as CSSProperties}
          />
        ))}
      </svg>
      {layers.map(({ id, at: [left, top] }) => (
        <span
          key={id}
          className="cv-word"
          data-lit={[...lit].some((at) => at === ENGINE || layerOf(at) === id) ? "" : undefined}
          style={{ left, top, ...inLayer(id) }}
        >
          {words[id]}
        </span>
      ))}
    </>
  );
}
