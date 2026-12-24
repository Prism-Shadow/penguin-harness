/**
 * The App Center's tiles glide to their new cells when the grid's order changes (a drop, a move
 * from the tile's menu, an app going into or out of a folder): the to-do reorder of DESIGN.md
 * §Motion, a FLIP on spatial.default, as the session list's rows glide. Each tile that changed cells is laid out at its new
 * cell from the first frame and only its transform runs, from where it was drawn. Under reduced
 * motion the tiles take their new cells at once. Tiles that made room for a dragged one stand where
 * the drop puts them, so only what the drop changed further glides.
 *
 * React keeps a keyed tile's element across a reorder, so a tile is followed by its element. The
 * tiles are measured only for a change of order: where they are drawn in the render that brings
 * the new order (the document still shows the old one, mid-glide included), and their new cells
 * once it is committed. Any other commit, a drag's drop mark among them, measures nothing.
 * Places are relative to the grid's own box, so a scroll in between moves nothing.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

import { closeRooms } from "./tile-drag";

const TILES = '[data-slot="destination-grid"] > li';

type Place = { x: number; y: number };

function placesOf(root: HTMLElement): Map<HTMLElement, Place> {
  const origin = root.getBoundingClientRect();
  const places = new Map<HTMLElement, Place>();
  for (const tile of root.querySelectorAll<HTMLElement>(TILES)) {
    const box = tile.getBoundingClientRect();
    places.set(tile, { x: box.left - origin.left, y: box.top - origin.top });
  }
  return places;
}

export function useGridGlide(ref: RefObject<HTMLElement | null>, order: string): void {
  const lastOrder = useRef(order);
  const drawn = useRef<Map<HTMLElement, Place> | null>(null);
  const gliding = useRef<Animation[]>([]);
  if (lastOrder.current !== order && ref.current !== null) drawn.current = placesOf(ref.current);
  useLayoutEffect(() => {
    if (lastOrder.current === order) return;
    lastOrder.current = order;
    const root = ref.current;
    const from = drawn.current;
    drawn.current = null;
    // The room a drag made was the new order already: the grid stands in it by itself now.
    if (root !== null) closeRooms(root);
    if (root === null || from === null || from.size === 0 || prefersReducedMotion(root)) return;
    const timing = timingOf(root, "spatial-default");
    if (!timing.duration) return;
    // A tile still on its way starts again from where it is drawn: its cell is read without the
    // running transform.
    for (const glide of gliding.current) glide.cancel();
    gliding.current = [];
    const moves: [HTMLElement, number, number][] = [];
    for (const [tile, now] of placesOf(root)) {
      tile.style.zIndex = "";
      const was = from.get(tile);
      if (!was || typeof tile.animate !== "function") continue;
      const dx = was.x - now.x;
      const dy = was.y - now.y;
      if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moves.push([tile, dx, dy]);
    }
    // The tile that travels furthest (the one dropped, or one wrapping to the next row) crosses
    // its neighbours: it is drawn over them while it glides.
    const furthest = Math.max(0, ...moves.map(([, dx, dy]) => Math.hypot(dx, dy)));
    for (const [tile, dx, dy] of moves) {
      const glide = tile.animate({ transform: [`translate(${dx}px, ${dy}px)`, "none"] }, timing);
      gliding.current.push(glide);
      if (Math.hypot(dx, dy) < furthest) continue;
      /* ui-allow raw-z-index: over its neighbours in the grid only, and only while it glides */
      tile.style.zIndex = "1";
      glide.addEventListener("finish", () => {
        tile.style.zIndex = "";
      });
    }
  }, [ref, order]);
}
