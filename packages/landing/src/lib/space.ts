/**
 * The space the home page's panels stand in: a camera, and where a point of it lands on the
 * screen. The panels are placed by CSS (`cameraTransform` on their common parent, inside a box
 * with `perspective: LENS`), and the hairlines and the signal between them by `project`, so the
 * two have to agree: this is the same arithmetic the browser does.
 */
export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface Camera {
  /** Where the pivot stands in the box, in px of the box. */
  x: number;
  y: number;
  z: number;
  /** Degrees, as CSS counts them: the pitch (rotateX) and the yaw (rotateY). */
  pitch: number;
  yaw: number;
  scale: number;
  /** The point of the scene the camera turns about. */
  pivot: Point;
}

/** The distance of the eye, px: long, so that lines converge a little and text keeps its shape. */
export const LENS = 2600;

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const px = (value: number) => `${Math.round(value * 100) / 100}px`;

export const cameraTransform = ({ x, y, z, pitch, yaw, scale, pivot }: Camera): string =>
  `translate3d(${px(x)},${px(y)},${px(z)}) rotateX(${pitch.toFixed(3)}deg) rotateY(${yaw.toFixed(3)}deg) scale3d(${scale},${scale},${scale}) translate3d(${px(-pivot.x)},${px(-pivot.y)},${px(-pivot.z)})`;

/** Where a point of the scene is seen, in px of the box whose eye stands over `eye`. */
export function project(
  camera: Camera,
  eye: { x: number; y: number },
  point: Point,
  lens: number = LENS,
) {
  const [sy, cy] = [Math.sin(rad(camera.yaw)), Math.cos(rad(camera.yaw))];
  const [sp, cp] = [Math.sin(rad(camera.pitch)), Math.cos(rad(camera.pitch))];
  const x = (point.x - camera.pivot.x) * camera.scale;
  const y = (point.y - camera.pivot.y) * camera.scale;
  const z = (point.z - camera.pivot.z) * camera.scale;
  const turned = { x: x * cy + z * sy, z: z * cy - x * sy };
  const at = {
    x: turned.x + camera.x,
    y: y * cp - turned.z * sp + camera.y,
    z: y * sp + turned.z * cp + camera.z,
  };
  const near = lens / Math.max(1, lens - at.z);
  return { x: eye.x + (at.x - eye.x) * near, y: eye.y + (at.y - eye.y) * near, near };
}

export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** Sets off at once and comes to rest slowly. */
export const settle = (t: number) => 1 - (1 - clamp(t)) ** 4;
export const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
