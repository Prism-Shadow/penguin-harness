/**
 * Where the ring stands and how it is seen, as numbers alone. The same arithmetic places the
 * shader's points and the marks the page itself puts on the ring.
 *
 * On the ring angles run clockwise as seen on the screen: 0 right, a quarter turn down.
 */
export interface Pose {
  /** Its middle and its radius, in CSS px of the screen. */
  x: number;
  y: number;
  radius: number;
  /** How far its points lie to both sides of the circle, as a part of the radius. */
  spread: number;
  /** 0 the logo's two crescents, 1 the whole ring. */
  open: number;
  /** Where on the circle the crescents lie, away from the logo's place, in radians. */
  turn: number;
  /** Its turn in space, column by column: roll on the screen after leaning back. */
  tilt: number[];
}

export interface Stance {
  x: number;
  y: number;
  radius: number;
  spread: number;
  open: number;
  turn: number;
  /** How far it leans back, in radians: 0 faces the screen, a quarter turn is edge on. */
  lean: number;
  /** Its turn on the screen, in radians; the logo's orbit climbs to the right. */
  roll: number;
}

/** How far the viewer stands away, in radii; the shader's `uFocal`. */
export const FOCAL = 2.6;

export function poseOf({ lean, roll, ...rest }: Stance): Pose {
  const [cl, sl, cr, sr] = [Math.cos(lean), Math.sin(lean), Math.cos(roll), Math.sin(roll)];
  return {
    ...rest,
    // The lower half of the ring comes towards the viewer: z is away from him.
    tilt: [cr, sr, 0, -sr * cl, cr * cl, -sl, -sr * sl, cr * sl, cl],
  };
}

export function between(from: Stance, to: Stance, t: number): Stance {
  const mix = (key: keyof Stance) => from[key] + (to[key] - from[key]) * t;
  return {
    x: mix("x"),
    y: mix("y"),
    radius: mix("radius"),
    spread: mix("spread"),
    open: mix("open"),
    turn: mix("turn"),
    lean: mix("lean"),
    roll: mix("roll"),
  };
}

/** Where a point of the ring's middle orbit is on the screen. */
export function onRing({ x, y, radius, tilt }: Pose, angle: number): { x: number; y: number } {
  const [px, py] = [Math.cos(angle), Math.sin(angle)];
  const z = tilt[2]! * px + tilt[5]! * py;
  const near = FOCAL / (FOCAL + z);
  return {
    x: x + (tilt[0]! * px + tilt[3]! * py) * radius * near,
    y: y + (tilt[1]! * px + tilt[4]! * py) * radius * near,
  };
}
