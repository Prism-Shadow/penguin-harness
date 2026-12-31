/**
 * The way from a lit module to its entries in the trees: out of its layer by the space beside the
 * cards, down the margin of the board, along above the trees, and down the left side of each. Only
 * where the trees stand in one row.
 */
import { useCallback } from "react";
import { ENGINE, layerOf } from "../../../lib/map/layers";
import { roundedPath } from "../../../lib/map/route";
import type { Point } from "../../../lib/map/route";
import { boxOf } from "../canvas/box";
import type { Box } from "../canvas/box";
import { useDrawn } from "./use-drawn";

/** How far a line keeps from the layers it passes. */
const BESIDE = 13;

/** Where it branches off, this much before the branch. */
const TURN = 20;

/** From the module's card to `along`, the height at which the line runs above the trees. */
function wayDown(module: string, sheet: HTMLElement, along: number): Point[] {
  const box = (selector: string): Box => boxOf(sheet.querySelector<HTMLElement>(selector)!, sheet);
  const layer = layerOf(module);
  const area = box('[data-layer="extensions"]');
  const core = box(".bd-core");
  const [left, right] = [area.left - BESIDE, area.right + BESIDE];
  if (module === ENGINE) {
    const start = core.left + 40;
    const under = core.bottom + BESIDE;
    return [
      [start, core.bottom],
      [start, under],
      [left, under],
      [left, along],
    ];
  }
  const card = box(`[data-card="${CSS.escape(module)}"]`);
  if (layer === "manage")
    return [
      [card.x, card.bottom],
      [card.x, along],
    ];
  const onRight = card.x > core.x - 1;
  const out = onRight ? right : left;
  if (layer === "builtin") {
    // Between the cards and the note, and out of the engine beside the group that stands there.
    const lane = (card.bottom + box(".bd-note").top) / 2;
    const beside = onRight ? core.right + BESIDE : core.left - BESIDE;
    const under = core.bottom + BESIDE;
    return [
      [card.x, card.bottom],
      [card.x, lane],
      [beside, lane],
      [beside, under],
      [out, under],
      [out, along],
    ];
  }
  if (layer !== "extensions") {
    const side = layer === "talk" ? left : right;
    return [
      [layer === "talk" ? card.left : card.right, card.y],
      [side, card.y],
      [side, along],
    ];
  }
  // Beside the line to the engine, which starts in the middle and has a word on it.
  const start = card.x + ((onRight ? 1 : -1) * (card.right - card.left)) / 4;
  const under = area.bottom + BESIDE;
  return [
    [start, card.bottom],
    [start, under],
    [out, under],
    [out, along],
  ];
}

function draw(sheet: HTMLElement, module: string): string {
  const trees = [...sheet.querySelectorAll<HTMLElement>(".bd-tree")];
  const boxes = trees.map((tree) => boxOf(tree, sheet));
  if (new Set(boxes.map(({ top }) => Math.round(top))).size !== 1) return "";
  const layers = [...sheet.querySelectorAll<HTMLElement>("[data-layer]")].map((at) =>
    boxOf(at, sheet),
  );
  const above = Math.max(...layers.map(({ bottom }) => bottom));
  const along = Math.round((above + boxes[0]!.top) / 2) + 0.5;
  const way = wayDown(module, sheet, along);
  const [from] = way.at(-1)!;
  /** Where the line turns down to a tree. */
  const sideOf = (at: number) => Math.round(boxes[at]!.left) + 12.5;
  const reached = trees.flatMap((tree, at) => (tree.querySelector("[data-end]") ? [at] : []));
  return trees
    .flatMap((tree, at) => {
      const ends = [...tree.querySelectorAll<HTMLElement>("[data-end]")].map((row) =>
        // The arrow that unfolds it, or the entry itself.
        boxOf(row.firstElementChild as HTMLElement, sheet),
      );
      if (ends.length === 0) return [];
      const side = sideOf(at);
      // The line is drawn once, to the farthest tree on this side; the others branch off it.
      const farther = reached.some((other) =>
        side < from ? sideOf(other) < side : sideOf(other) > side,
      );
      const start = farther ? [[side + (side < from ? TURN : -TURN), along] as const] : way;
      const last = Math.round(Math.max(...ends.map(({ y }) => y))) + 0.5;
      return [
        roundedPath([...start, [side, along], [side, last]]),
        ...ends.map(({ left, y }) => `M${side} ${Math.round(y) + 0.5}H${left}`),
      ];
    })
    .join("");
}

/** `ends` are the entries a line leads to: when they change, the lines do. */
export function TreeLines({
  module,
  ends,
}: {
  module: string | null;
  ends: ReadonlySet<string> | null;
}) {
  const [svg, path] = useDrawn(
    useCallback(
      (sheet: HTMLElement) => (module && ends?.size ? draw(sheet, module) : ""),
      [module, ends],
    ),
    "",
  );
  return (
    <svg ref={svg} className="cv-lines bd-tree-lines" aria-hidden="true">
      {path && <path d={path} />}
    </svg>
  );
}
