/** Lines of a drawing: straight, or with rounded corners, with a head where they arrive. */
export interface Point {
  x: number;
  y: number;
}

const HEAD = 8;
const HALF = 4.5;
const towards = (from: Point, to: Point, by: number): Point => {
  const far = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const part = Math.min(by, far) / far;
  return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
};

/** The head of an arrow that comes from `before` and touches `tip`. */
export function headAt(tip: Point, before: Point): string {
  const base = towards(tip, before, HEAD);
  const [x, y] = [((tip.y - base.y) / HEAD) * HALF, ((tip.x - base.x) / HEAD) * HALF];
  return `M${tip.x} ${tip.y}L${base.x + x} ${base.y - y}L${base.x - x} ${base.y + y}Z`;
}

/** The line through the points; it ends behind the heads it is given. */
export function pathThrough(
  points: readonly Point[],
  heads: { start?: boolean; end?: boolean } = {},
  radius = 12,
): string {
  const way = [...points];
  const last = way.length - 1;
  if (heads.start) way[0] = towards(way[0]!, way[1]!, HEAD - 1);
  if (heads.end) way[last] = towards(way[last]!, way[last - 1]!, HEAD - 1);
  return way
    .map((point, index) => {
      if (index === 0) return `M${point.x} ${point.y}`;
      if (index === last) return `L${point.x} ${point.y}`;
      const from = towards(point, way[index - 1]!, radius);
      const to = towards(point, way[index + 1]!, radius);
      return `L${from.x} ${from.y}Q${point.x} ${point.y} ${to.x} ${to.y}`;
    })
    .join("");
}
