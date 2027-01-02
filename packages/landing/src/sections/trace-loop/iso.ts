/**
 * The one view the whole figure is seen from: along two axes of the floor at the same angle, with
 * no vanishing point, so that every part lines up with every other. x runs down to the right, y
 * down to the left, z up.
 */
export interface View {
  /** One unit of the floor, px. */
  u: number;
  /** Where the floor's origin stands in the box, px. */
  ox: number;
  oy: number;
}
export type Spot = readonly [x: number, y: number];

/** How much of a height is seen, for a viewer 30 degrees above the floor. */
export const RISE = 1.2247;

export const see = ({ u, ox, oy }: View, x: number, y: number, z = 0): [number, number] => [
  ox + (x - y) * u,
  oy + ((x + y) / 2 - z * RISE) * u,
];

/** What `draw` paints in units of the floor lies flat on it, at the height `z`. */
export function flat(ctx: CanvasRenderingContext2D, view: View, z: number, draw: () => void) {
  const { u } = view;
  const [x, y] = see(view, 0, 0, z);
  ctx.save();
  ctx.transform(u, u / 2, -u, u / 2, x, y);
  draw();
  ctx.restore();
}

/** The outline of a plate with round corners, clockwise, each point with its outward normal. */
export function plate(x: number, y: number, w: number, d: number, r: number) {
  const points: { x: number; y: number; nx: number; ny: number }[] = [];
  const corners = [
    [x + w - r, y + d - r, 0],
    [x + r, y + d - r, 1],
    [x + r, y + r, 2],
    [x + w - r, y + r, 3],
  ] as const;
  for (const [cx, cy, quarter] of corners)
    for (let i = 0; i <= 8; i++) {
      const angle = (quarter + i / 8) * (Math.PI / 2);
      const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
      points.push({ x: cx + nx * r, y: cy + ny * r, nx, ny });
    }
  return points;
}
export type Outline = ReturnType<typeof plate>;

export function trace(ctx: CanvasRenderingContext2D, view: View, outline: Outline, z: number) {
  ctx.beginPath();
  outline.forEach((p, i) => {
    const [x, y] = see(view, p.x, p.y, z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

export interface Solid {
  top: string;
  /** The side that looks down to the left, and the one that looks down to the right. */
  left: string;
  right: string;
  rim: string;
}

/** A plate with a thickness: its two seen sides, its top and the light on its edge. */
export function slab(
  ctx: CanvasRenderingContext2D,
  view: View,
  outline: Outline,
  z: number,
  height: number,
  { top, left, right, rim }: Solid,
) {
  const n = outline.length;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < n; i++) {
    const [a, b] = [outline[i]!, outline[(i + 1) % n]!];
    const [nx, ny] = [a.nx + b.nx, a.ny + b.ny];
    if (nx + ny <= 0.001) continue;
    const [ax, ay] = see(view, a.x, a.y, z);
    const [bx, by] = see(view, b.x, b.y, z);
    const up = height * RISE * view.u;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx, by - up);
    ctx.lineTo(ax, ay - up);
    ctx.closePath();
    // Round corners turn from the one side to the other.
    ctx.fillStyle = ny >= nx ? left : right;
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.stroke();
  }
  trace(ctx, view, outline, z + height);
  ctx.fillStyle = top;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** A box that stands on the floor, such as a post of the gate. */
export const box = (x: number, y: number, w: number, d: number) => plate(x, y, w, d, 0.001);
