/**
 * The App Center's tiles glide to their new cells when the grid's order changes (a drop, a move
 * from the tile's menu, an app going into or out of a folder): the to-do reorder of DESIGN.md
 * §Motion, a FLIP on spatial.default, as the session list's rows glide. While the pointer travels
 * nothing moves (tile-drag.ts); after the drop each tile that changed cells is laid out at its new
 * cell from the first frame and only its transform runs, from where it was drawn. Under reduced
 * motion the tiles take their new cells at once.
 *
 * React keeps a keyed tile's element across a reorder, so a tile is followed by its element. The
 * cells are read after every commit (a couple of dozen boxes, relative to the grid's own box, so a
 * scroll between two commits moves nothing) and again when the grid resizes.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

const TILES = '[data-slot="destination-grid"] > li';

export function useGridGlide(ref: RefObject<HTMLElement | null>, order: string): void {
  const cells = useRef(new WeakMap<Element, { x: number; y: number }>());
  const lastOrder = useRef(order);
  const measure = (root: HTMLElement) => {
    const origin = root.getBoundingClientRect();
    for (const tile of root.querySelectorAll(TILES)) {
      const box = tile.getBoundingClientRect();
      cells.current.set(tile, { x: box.left - origin.left, y: box.top - origin.top });
    }
  };
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure(root));
    ro.observe(root);
    return () => ro.disconnect();
  }, [ref]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const moved = lastOrder.current !== order;
    lastOrder.current = order;
    if (!moved || prefersReducedMotion(root)) {
      measure(root);
      return;
    }
    const timing = timingOf(root, "spatial-default");
    const origin = root.getBoundingClientRect();
    const moves: [HTMLElement, number, number][] = [];
    for (const tile of root.querySelectorAll<HTMLElement>(TILES)) {
      const was = cells.current.get(tile);
      const box = tile.getBoundingClientRect();
      const now = { x: box.left - origin.left, y: box.top - origin.top };
      cells.current.set(tile, now);
      if (!was || !timing.duration || typeof tile.animate !== "function") continue;
      const dx = was.x - now.x;
      const dy = was.y - now.y;
      if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moves.push([tile, dx, dy]);
    }
    // The tile that travels furthest (the one dropped, or one wrapping to the next row) crosses
    // its neighbours: it is drawn over them while it glides.
    const furthest = Math.max(0, ...moves.map(([, dx, dy]) => Math.hypot(dx, dy)));
    for (const [tile, dx, dy] of moves) {
      const glide = tile.animate({ transform: [`translate(${dx}px, ${dy}px)`, "none"] }, timing);
      if (Math.hypot(dx, dy) < furthest) continue;
      tile.style.zIndex = "1";
      const settle = () => {
        tile.style.zIndex = "";
      };
      glide.addEventListener("finish", settle);
      glide.addEventListener("cancel", settle);
    }
  });
}
