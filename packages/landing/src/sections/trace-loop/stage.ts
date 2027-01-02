/** The pieces both drawings of the loop are put together from: platforms, tiles, lamps, marks. */
import { box, plate, slab, trace } from "./iso";
import type { Outline, Solid, Spot, View } from "./iso";
import type { Name, Plan, Strip, Tile } from "./plan";

export type Ctx = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;

/** Heights, units of the floor. */
export const ROAD = { height: 0.1, width: 0.84 };
const PLATE = { z: 0.14, height: 0.3, foot: 0.12 };
export const TOP = PLATE.z + PLATE.height;
export const TILE = { z: 0.2, height: 0.2 };
export const TILE_TOP = TILE.z + TILE.height;

export const big = ({ stops, half }: Plan, name: Name, grow = 0): Outline => {
  const [x, y] = stops[name];
  const side = (half + grow) * 2;
  return plate(x - half - grow, y - half - grow, side, side, 0.42 + grow);
};
export const small = ({ x, y, w, d }: Tile) => plate(x, y, w, d, 0.16);
export const middle = ({ x, y, w, d }: Tile): Spot => [x + w / 2, y + d / 2];

/** A big platform on its foot. */
export function platform(ctx: Ctx, plan: Plan, name: Name, colours: Solid) {
  slab(ctx, plan.view, big(plan, name, 0.14), 0, PLATE.foot, colours);
  slab(ctx, plan.view, big(plan, name), PLATE.z, PLATE.height, colours);
  trace(ctx, plan.view, big(plan, name, -0.16), TOP);
  ctx.save();
  ctx.strokeStyle = colours.rim;
  ctx.globalAlpha *= 0.55;
  ctx.stroke();
  ctx.restore();
}

export function lamp(ctx: Ctx, view: View, tile: Tile, colours: Solid) {
  const [x, y] = middle(tile);
  const r = tile.w * 0.27;
  slab(ctx, view, plate(x - r, y - r, r * 2, r * 2, r), TILE_TOP, 0.13, colours);
}

/** What a Trace holds, as marks: their place along the strip, how far across, and which kind. */
export const MARKS = 11;
export const marksOf = (strip: number) =>
  Array.from({ length: MARKS }, (_, i) => {
    const dice = Math.abs(Math.sin((strip * 31 + i * 17 + 3) * 12.9898) * 43758.5453) % 1;
    return { at: (i + 0.5) / MARKS, across: 0.34 + 0.5 * dice, kind: Math.floor(dice * 97) % 3 };
  });

const PAD = 0.14;

/** A mark of a Trace; the end that is read first lies at the big platform. */
export function markBox(strip: Strip, { at, across }: { at: number; across: number }, grow = 0) {
  const long = strip.along === "x" ? strip.w : strip.d;
  const wide = strip.along === "x" ? strip.d : strip.w;
  const thick = ((long - PAD * 2) / MARKS) * 0.56 + grow;
  const from = long - PAD - at * (long - PAD * 2) - thick / 2;
  const reach = (wide - PAD * 2) * across + grow;
  return strip.along === "x"
    ? box(strip.x + from, strip.y + PAD - grow / 2, thick, reach)
    : box(strip.x + PAD - grow / 2, strip.y + from, reach, thick);
}

/** The middle of a strip at `at` of its length, counted from the big platform. */
export const markAt = ({ along: axis, x, y, w, d }: Strip, at: number): Spot =>
  axis === "x"
    ? [x + w - PAD - at * (w - PAD * 2), y + d / 2]
    : [x + w / 2, y + d - PAD - at * (d - PAD * 2)];
