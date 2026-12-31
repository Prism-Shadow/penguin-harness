/**
 * The penguin's way to an anchor, as geometry alone, in px of the viewport. It either comes from
 * the anchor it leaves, or glides in from the screen's left edge, level with a line `rise` above
 * its landing place, and drops onto it. It always arrives flying right, the way the logo faces.
 */
export interface Point {
  x: number;
  y: number;
}

/** A cubic curve. */
export type Route = readonly [Point, Point, Point, Point];

/** In from the left edge along the line `rise` above `to`, dropping only over the last third. */
export function glide(to: Point, rise: number, size: number): Route {
  const from = { x: -size, y: to.y - rise };
  return [
    from,
    { x: from.x + (to.x - from.x) * 0.75, y: from.y },
    { x: to.x - (to.x - from.x) * 0.06, y: to.y - rise * 0.75 },
    to,
  ];
}

/** Straight from one anchor to the next, bent sideways by `bow` px (right is positive). */
export function handOver(from: Point, to: Point, bow: number): Route {
  const drop = to.y - from.y;
  return [
    from,
    { x: from.x + bow, y: from.y + drop * 0.35 },
    { x: to.x + bow, y: from.y + drop * 0.7 },
    to,
  ];
}

export function pointOn([a, b, c, d]: Route, t: number): Point {
  const u = 1 - t;
  const mix = (k: "x" | "y") =>
    u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
  return { x: mix("x"), y: mix("y") };
}

/** How the penguin leans at `t`, in degrees: nose down as it drops, level again as it lands. */
export function leanOn(route: Route, t: number, most = 24): number {
  if (t <= 0 || t >= 1) return 0;
  const a = pointOn(route, Math.max(0, t - 0.02));
  const b = pointOn(route, Math.min(1, t + 0.02));
  const dx = Math.abs(b.x - a.x);
  const angle = (Math.atan2(b.y - a.y, Math.max(dx, 0.01)) * 180) / Math.PI;
  const settle = Math.min(1, t / 0.15, (1 - t) / 0.25);
  return Math.max(-most, Math.min(most, angle)) * settle;
}

/**
 * How much of its flight is done when the landing place stands `y` down the screen: it sets off as
 * the place comes in at the bottom and has landed when the place stands at `land` of the screen's
 * height, or when the page has no further to scroll (`left` px).
 */
export function flown(y: number, screen: number, land: number, left: number): number {
  const way = screen * (1 - land);
  return Math.min(1, Math.max(0, (screen - y) / way, left <= 1 ? 1 : 0));
}
