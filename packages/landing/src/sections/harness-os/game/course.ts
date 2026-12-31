/**
 * The road as arithmetic: where its middle line runs, over a lap that closes on itself. The
 * simulation reads it here and the shaders from `COURSE_GLSL`, made of the same numbers.
 *
 * Road space is (s, x, h): metres along the lap, to the right of the middle line, above the road.
 */

/** One lap. Everything that stands beside the road repeats in a whole number of cells per lap. */
export const LAP = 6000;

/** Sums of sines: amplitude in metres, waves per lap, phase. */
const BENDS = [
  [46, 5, 0],
  [17, 11, 1.3],
  [5, 23, 0.4],
] as const;
const HILLS = [
  [7, 7, 0.9],
  [2.4, 19, 2],
] as const;
/** How far the road leans into a bend, per unit of curvature. */
const BANK = -13;

/** The own carriageway: three lanes, and the walls to both sides. */
export const LANES = [-3.7, 0, 3.7] as const;
export const WALL = 6.7;

export const TUNNEL = { from: 2520, to: 3000 };
export const BRIDGE = { from: 4080, to: 5040 };

export interface Spot {
  x: number;
  y: number;
  /** The road's direction: sideways per metre ahead. */
  dx: number;
  /** Curvature: positive bends to the right. */
  bend: number;
}

export function course(s: number): Spot {
  const spot = { x: 0, y: 0, dx: 0, bend: 0 };
  for (const [a, n, p] of BENDS) {
    const k = (2 * Math.PI * n) / LAP;
    spot.x += a * Math.sin(k * s + p);
    spot.dx += a * k * Math.cos(k * s + p);
    spot.bend -= a * k * k * Math.sin(k * s + p);
  }
  for (const [a, n, p] of HILLS) spot.y += a * Math.sin(((2 * Math.PI * n) / LAP) * s + p);
  return spot;
}

/** A point of road space in the world: right, up, ahead. */
export function place(s: number, x: number, h: number): [number, number, number] {
  const at = course(s);
  const norm = Math.hypot(1, at.dx);
  return [at.x + x / norm, at.y + h + at.bend * BANK * x, s - (at.dx * x) / norm];
}

/** Whether a place on the lap lies in a stretch of it. */
export const within = (s: number, { from, to }: { from: number; to: number }, margin = 0) => {
  const at = ((s % LAP) + LAP) % LAP;
  return at > from - margin && at < to + margin;
};

const f = (n: number) => (Number.isInteger(n) ? `${n}.` : n.toPrecision(9));
const wave = (fn: string, waves: readonly (readonly [number, number, number])[], power: number) =>
  waves
    .map(([a, n, p]) => {
      const k = (2 * Math.PI * n) / LAP;
      return `${f(a * k ** power)}*${fn}(${f(k)}*s+${f(p)})`;
    })
    .join("+");

/** `vec3 bend(s, x, h)`: road space to the world, seen from the eye. */
export const COURSE_GLSL = `
uniform vec3 uEye;uniform mat3 uView;uniform vec2 uLens;
vec3 bend(float s,float x,float h){
float cx=${wave("sin", BENDS, 0)};
float cy=${wave("sin", HILLS, 0)};
float dx=${wave("cos", BENDS, 1)};
float k=-(${wave("sin", BENDS, 2)});
vec2 r=vec2(1.,-dx)/sqrt(1.+dx*dx);
return vec3(cx+r.x*x,cy+h+k*${f(BANK)}*x,s+r.y*x)-uEye;}
vec4 lens(vec3 p){vec3 v=uView*p;return vec4(v.xy*uLens,v.z*1.000571-.800229,v.z);}
`;
