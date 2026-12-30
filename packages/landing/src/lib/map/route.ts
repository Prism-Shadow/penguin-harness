/** Lines of the map's canvas: along the grid, with round corners. */
export type Point = readonly [x: number, y: number];

/** A path through the points; a corner is as round as the shorter of its two sides allows. */
export function roundedPath(points: readonly Point[], radius = 10): string {
  const way = points.filter(
    ([x, y], at) => at === 0 || x !== points[at - 1]![0] || y !== points[at - 1]![1],
  );
  return way
    .map((point, at) => {
      const [x, y] = point;
      const before = way[at - 1];
      const after = way[at + 1];
      if (!before) return `M${x} ${y}`;
      if (!after) return `L${x} ${y}`;
      const away = ([toX, toY]: Point) => Math.hypot(toX - x, toY - y);
      const round = Math.min(radius, away(before) / 2, away(after) / 2);
      /** As far from the corner as the curve begins, on the way to another point. */
      const towards = (to: Point) => {
        const part = round / away(to);
        return `${x + (to[0] - x) * part} ${y + (to[1] - y) * part}`;
      };
      return `L${towards(before)}Q${x} ${y} ${towards(after)}`;
    })
    .join("");
}
