/**
 * Lines between boxes: straight, or with one rounded corner. Pure geometry; the drawing measures
 * its boxes and gives them here.
 */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Point {
  x: number;
  y: number;
}
export type Side = "top" | "right" | "bottom" | "left";
/** A point on a box's edge: how far along that side, 0 to 1. */
export interface End {
  side: Side;
  at?: number;
}

const isAcross = (side: Side) => side === "left" || side === "right";
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };
/** The way out of a box on each side. */
const OUT: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

const pointOn = (rect: Rect, { side, at = 0.5 }: End): Point =>
  isAcross(side)
    ? { x: rect[side as "left" | "right"], y: rect.top + (rect.bottom - rect.top) * at }
    : { x: rect.left + (rect.right - rect.left) * at, y: rect[side as "top" | "bottom"] };

/**
 * The points of a line from one box to another. Between facing sides it runs straight, at the
 * height (or the distance) of the end `level` names; otherwise it turns once.
 */
export function lineBetween(
  from: Rect,
  leave: End,
  to: Rect,
  arrive: End,
  level: "from" | "to" = "from",
): Point[] {
  const start = pointOn(from, leave);
  const end = pointOn(to, arrive);
  if (arrive.side === OPPOSITE[leave.side]) {
    const along = isAcross(leave.side) ? "y" : "x";
    if (level === "from") end[along] = start[along];
    else start[along] = end[along];
    return [start, end];
  }
  const corner = isAcross(leave.side) ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
  return [start, corner, end];
}

const HEAD = 6;

/** Where the line ends whose head touches `side` of a box at `tip`. */
export const behindHead = (tip: Point, side: Side): Point => ({
  x: tip.x + OUT[side].x * HEAD,
  y: tip.y + OUT[side].y * HEAD,
});

/** The head of an arrow whose tip touches `side` of a box. */
export function headAt(tip: Point, side: Side): string {
  const out = OUT[side];
  const base = behindHead(tip, side);
  const half = HEAD / 2;
  return `M${tip.x} ${tip.y}L${base.x + out.y * half} ${base.y + out.x * half}L${base.x - out.y * half} ${base.y - out.x * half}Z`;
}

/** The line as an SVG path, its corner rounded. */
export function pathThrough(points: readonly Point[], radius = 7): string {
  const [start, ...rest] = points;
  const end = rest.pop()!;
  let path = `M${start!.x} ${start!.y}`;
  const corner = rest[0];
  if (corner) {
    const towards = (to: Point) => {
      const far = Math.hypot(to.x - corner.x, to.y - corner.y) || 1;
      const by = Math.min(radius, far) / far;
      return `${corner.x + (to.x - corner.x) * by} ${corner.y + (to.y - corner.y) * by}`;
    };
    path += `L${towards(start!)}Q${corner.x} ${corner.y} ${towards(end)}`;
  }
  return `${path}L${end.x} ${end.y}`;
}

/** Where the line's number stands: the middle of its longest stretch. */
export function middleOf(points: readonly Point[]): Point {
  let best = { far: -1, x: 0, y: 0 };
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    if (far > best.far) best = { far, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return { x: best.x, y: best.y };
}
