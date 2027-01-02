/**
 * Where the ring stands and how it is seen, as numbers alone: what places the shader's points.
 *
 * On the ring angles run clockwise as seen on the screen: 0 right, a quarter turn down.
 */
interface Place {
  /** Its middle and its radius, in CSS px of the screen. */
  x: number;
  y: number;
  radius: number;
  /** How far its points lie to both sides of the circle, as a part of the radius. */
  spread: number;
  /** Where on the circle the crescents lie, away from the logo's place, in radians. */
  turn: number;
}

export interface Pose extends Place {
  /** Its turn in space, column by column: roll on the screen after leaning back. */
  tilt: number[];
}

export interface Stance extends Place {
  /** How far it leans back, in radians: 0 faces the screen, a quarter turn is edge on. */
  lean: number;
  /** Its turn on the screen, in radians; the logo's orbit climbs to the right. */
  roll: number;
}

export function poseOf({ lean, roll, ...rest }: Stance): Pose {
  const [cl, sl, cr, sr] = [Math.cos(lean), Math.sin(lean), Math.cos(roll), Math.sin(roll)];
  return {
    ...rest,
    // The lower half of the ring comes towards the viewer: z is away from him.
    tilt: [cr, sr, 0, -sr * cl, cr * cl, -sl, -sr * sl, cr * sl, cl],
  };
}
