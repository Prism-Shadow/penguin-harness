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

interface Lanes {
  /** Beside the layers, at both sides. */
  left: number;
  right: number;
  /** The height at which the line runs above the trees. */
  along: number;
}

/** From the module's card to the line above the trees. */
function wayDown(module: string, sheet: HTMLElement, { left, right, along }: Lanes): Point[] {
  const box = (selector: string): Box => boxOf(sheet.querySelector<HTMLElement>(selector)!, sheet);
  const layer = layerOf(module);
  const core = box(".bd-core");
  /** Below a layer; where the line above the trees is as near, it is that one, not a second. */
  const below = ({ bottom }: Box) => (along - bottom < 2 * BESIDE ? along : bottom + BESIDE);
  if (module === ENGINE) {
    const start = core.left + 40;
    const under = below(core);
    return [
      [start, core.bottom],
      [start, under],
      [left, under],
      [left, along],
    ];
  }
  const card = box(`[data-card="${CSS.escape(module)}"]`);
  const onRight = card.x > core.x - 1;
  const out = onRight ? right : left;
  if (layer === "builtin") {
    // Below the cards, and out of the engine beside the group that stands there.
    const lane = (card.bottom + core.bottom) / 2;
    const beside = onRight ? core.right + BESIDE : core.left - BESIDE;
    const under = below(core);
    return [
      [card.x, card.bottom],
      [card.x, lane],
      [beside, lane],
      [beside, under],
      [out, under],
      [out, along],
    ];
  }
  if (layer === "talk" || layer === "tools") {
    const side = layer === "talk" ? left : right;
    return [
      [layer === "talk" ? card.left : card.right, card.y],
      [side, card.y],
      [side, along],
    ];
  }
  // Beside a line to the engine, which starts in the middle and has a word on it.
  const start = card.x + ((onRight ? 1 : -1) * (card.right - card.left)) / 4;
  const under = below(box(`[data-layer="${layer}"]`));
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
  const layers = sheet.querySelectorAll<HTMLElement>(":scope > :is(.cv-group, .bd-core)");
  const above = Math.max(...[...layers].map((layer) => boxOf(layer, sheet).bottom));
  const along = Math.round((above + boxes[0]!.top) / 2) + 0.5;
  const [left, right] = [boxes[0]!.left - BESIDE, boxes.at(-1)!.right + BESIDE];
  const down = wayDown(module, sheet, { left, right, along });
  const way = down.slice(0, down.findIndex(([, y]) => y === along) + 1);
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

/** They are drawn anew when other entries are lit, or others are open. */
export function TreeLines({
  module,
  lit,
  open,
}: {
  module: string | null;
  lit: ReadonlySet<string> | undefined;
  open: ReadonlySet<string>;
}) {
  const [svg, path] = useDrawn(
    useCallback(
      (sheet: HTMLElement) => (module && lit?.size ? draw(sheet, module) : ""),
      // `open` moves the entries the lines are drawn to.
      [module, lit, open],
    ),
    "",
  );
  return (
    <svg ref={svg} className="cv-lines bd-tree-lines" aria-hidden="true">
      {path && <path d={path} />}
    </svg>
  );
}
