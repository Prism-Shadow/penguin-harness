/**
 * The shape and pace of the agent's pointer, as pure functions of a random source: where in an
 * element the pointer lands, the curved path it takes there, how long that takes, the pauses
 * around a press, and the steps of a wheel scroll. pointer.ts sends what these plan.
 *
 * - The landing point is jittered inside the inner 60 % of the element's box.
 * - The path is a cubic Bezier from the last position to the landing point, both control points
 *   pushed to one side (chosen at random) by 10–30 % of the distance.
 * - It takes clamp(round(distance / 25), 8, 25) steps over a Fitts's-law duration,
 *   clamp(120 + 90 · log2(1 + distance / width), 150, 650) ms, the steps placed by minimum-jerk
 *   easing (10t³ − 15t⁴ + 6t⁵), each gap jittered by ±15 %. The last step is the landing point.
 * - A press follows 30–80 ms after the pointer arrives and is held 50–110 ms.
 * - A wheel scroll goes out in eased steps of at most about 120 px, 16–40 ms apart.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One pointer step: where, and how long after the previous step it is sent. */
export interface PointerStep extends Point {
  delayMs: number;
}

/** A random source in [0, 1), Math.random's contract. */
export type Rng = () => number;

/** A deterministic random source (mulberry32), for tests. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** A uniform value in [min, max). */
const between = (rng: Rng, min: number, max: number): number => min + (max - min) * rng();

/** Minimum-jerk easing: position along the way at time fraction `t`. */
export function minimumJerk(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * u * (10 + u * (-15 + 6 * u));
}

/** The share of the box, on each axis, that a landing point may fall in. */
const INNER_SHARE = 0.6;

/**
 * The fractions (0.2–0.8 on each axis) of a box a landing point falls at: the page script turns
 * them into a point inside the box as it is when measured.
 */
export function landingFractions(rng: Rng): { u: number; v: number } {
  const margin = (1 - INNER_SHARE) / 2;
  return { u: between(rng, margin, 1 - margin), v: between(rng, margin, 1 - margin) };
}

/** A landing point inside the inner 60 % of `box`. */
export function landingPoint(box: Box, rng: Rng): Point {
  const { u, v } = landingFractions(rng);
  return { x: box.x + box.width * u, y: box.y + box.height * v };
}

/** How many steps a motion over `distance` px takes. */
export function stepCount(distance: number): number {
  return clamp(Math.round(distance / 25), 8, 25);
}

/** How long, in ms, a motion over `distance` px to a target `width` px wide takes (Fitts's law). */
export function motionDuration(distance: number, width: number): number {
  const w = Math.max(1, width);
  return clamp(120 + 90 * Math.log2(1 + distance / w), 150, 650);
}

/** Below this distance the pointer is already there: one step, no curve. */
const NEGLIGIBLE_PX = 1;

const cubic = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const m = 1 - t;
  return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3;
};

/**
 * The steps from `from` to `to` for a target `targetWidth` px wide. The first step's delay is the
 * first gap, so the steps' delays add up to the motion's duration (within the jitter).
 */
export function pointerPath(from: Point, to: Point, targetWidth: number, rng: Rng): PointerStep[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < NEGLIGIBLE_PX) return [{ x: to.x, y: to.y, delayMs: 0 }];
  const steps = stepCount(distance);
  const duration = motionDuration(distance, targetWidth);
  // The unit normal of the line, to one side or the other.
  const side = rng() < 0.5 ? -1 : 1;
  const nx = (-dy / distance) * side;
  const ny = (dx / distance) * side;
  const off1 = distance * between(rng, 0.1, 0.3);
  const off2 = distance * between(rng, 0.1, 0.3);
  const c1 = { x: from.x + dx / 3 + nx * off1, y: from.y + dy / 3 + ny * off1 };
  const c2 = { x: from.x + (2 * dx) / 3 + nx * off2, y: from.y + (2 * dy) / 3 + ny * off2 };
  const gap = duration / steps;
  const out: PointerStep[] = [];
  for (let i = 1; i <= steps; i++) {
    const delayMs = gap * between(rng, 0.85, 1.15);
    if (i === steps) {
      out.push({ x: to.x, y: to.y, delayMs });
      break;
    }
    const s = minimumJerk(i / steps);
    out.push({
      x: cubic(from.x, c1.x, c2.x, to.x, s),
      y: cubic(from.y, c1.y, c2.y, to.y, s),
      delayMs,
    });
  }
  return out;
}

/** The pause between arriving and pressing, and how long the button is held. */
export function pressTiming(rng: Rng): { beforePressMs: number; holdMs: number } {
  return { beforePressMs: between(rng, 30, 80), holdMs: between(rng, 50, 110) };
}

/** One wheel event: its deltas and the pause before it. */
export interface WheelStep {
  deltaX: number;
  deltaY: number;
  delayMs: number;
}

/** About one wheel notch: a scroll goes out in steps no larger than this, give or take the easing. */
const WHEEL_NOTCH_PX = 120;
const MAX_WHEEL_STEPS = 12;

/**
 * A scroll by (`deltaX`, `deltaY`) px as wheel events: eased (minimum-jerk) increments that add up
 * exactly to the total, the first sent at once, the rest 16–40 ms apart.
 */
export function wheelSteps(deltaX: number, deltaY: number, rng: Rng): WheelStep[] {
  const distance = Math.hypot(deltaX, deltaY);
  if (distance < NEGLIGIBLE_PX) return [];
  const steps = clamp(Math.ceil(distance / WHEEL_NOTCH_PX), 1, MAX_WHEEL_STEPS);
  const out: WheelStep[] = [];
  let sentX = 0;
  let sentY = 0;
  for (let i = 1; i <= steps; i++) {
    const s = minimumJerk(i / steps);
    const x = i === steps ? deltaX : Math.round(deltaX * s);
    const y = i === steps ? deltaY : Math.round(deltaY * s);
    out.push({ deltaX: x - sentX, deltaY: y - sentY, delayMs: i === 1 ? 0 : between(rng, 16, 40) });
    sentX = x;
    sentY = y;
  }
  return out;
}
