/**
 * The map's camera. World units are the plan's own (plan.ts); the camera says where they land on
 * screen: `screen = world * z + (x, y)`, in CSS pixels from the canvas's top left corner.
 */
export interface Size {
  w: number;
  h: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

export interface Camera {
  x: number;
  y: number;
  z: number;
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export function toScreen(rect: Rect, camera: Camera): Rect {
  return {
    x: rect.x * camera.z + camera.x,
    y: rect.y * camera.z + camera.y,
    w: rect.w * camera.z,
    h: rect.h * camera.z,
  };
}

export function overlaps(a: Rect, b: Rect, slack = 0): boolean {
  return (
    a.x < b.x + b.w - slack &&
    b.x < a.x + a.w - slack &&
    a.y < b.y + b.h - slack &&
    b.y < a.y + a.h - slack
  );
}

export function contains(outer: Rect, inner: Rect, slack = 0): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.w <= outer.x + outer.w + slack &&
    inner.y + inner.h <= outer.y + outer.h + slack
  );
}

/** The scale at which `rect` just fits in `area`. */
export function fitScale(rect: Size, area: Size): number {
  return Math.min(area.w / rect.w, area.h / rect.h);
}

/**
 * The camera that shows `rect` in the middle of `area` (a part of the canvas). At a scale too
 * large to fit, its start (top left, where its name is) stays in view instead.
 */
export function frame(rect: Rect, area: Rect, z: number): Camera {
  const along = (start: number, length: number, from: number, room: number) =>
    length * z <= room + 1 ? from + (room - length * z) / 2 - start * z : from - start * z;
  return {
    x: along(rect.x, rect.w, area.x, area.w),
    y: along(rect.y, rect.h, area.y, area.h),
    z,
  };
}

/** The same view with the scale changed to `z` around a fixed point of the screen. */
export function zoomAt(camera: Camera, point: { x: number; y: number }, z: number): Camera {
  const k = z / camera.z;
  return { x: point.x - (point.x - camera.x) * k, y: point.y - (point.y - camera.y) * k, z };
}

/** The nearest view that shows no more emptiness beyond the world's edge than it must. */
export function cover(camera: Camera, world: Size, area: Rect): Camera {
  const along = (at: number, length: number, from: number, room: number) =>
    length <= room ? from + (room - length) / 2 : clamp(at, from + room - length, from);
  return {
    x: along(camera.x, world.w * camera.z, area.x, area.w),
    y: along(camera.y, world.h * camera.z, area.y, area.h),
    z: camera.z,
  };
}

/** Keeps the world within reach: centred in `area` when it fits, else covering most of it. */
export function hold(camera: Camera, world: Size, area: Rect): Camera {
  const along = (at: number, length: number, from: number, room: number) => {
    if (length <= room) return from + (room - length) / 2;
    // Past the edge by a third of the room at most: an edge place can still reach the middle.
    const spare = room / 3;
    return clamp(at, from + room - length - spare, from + spare);
  };
  return {
    x: along(camera.x, world.w * camera.z, area.x, area.w),
    y: along(camera.y, world.h * camera.z, area.y, area.h),
    z: camera.z,
  };
}

/**
 * A flight between two cameras over `area`, after van Wijk and Nuij, "Smooth and efficient zooming
 * and panning" (2003): it rises to pass a distance and comes down, so the reader sees where the
 * two places lie. `at(0)` is the start and `at(1)` the end; `length` grows with how far apart they
 * look, and sets the duration.
 */
export function flight(
  from: Camera,
  to: Camera,
  area: Rect,
): { length: number; at: (t: number) => Camera } {
  const rho = 1.2;
  const mid = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  const view = (camera: Camera) => ({
    x: (mid.x - camera.x) / camera.z,
    y: (mid.y - camera.y) / camera.z,
    w: area.w / camera.z,
  });
  const a = view(from);
  const b = view(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const camera = (x: number, y: number, w: number): Camera => {
    const z = area.w / w;
    return { x: mid.x - x * z, y: mid.y - y * z, z };
  };
  if (distance * from.z < 1) {
    const turn = Math.log(b.w / a.w);
    return {
      length: Math.abs(turn) / rho,
      at: (t) => (t >= 1 ? to : camera(a.x + dx * t, a.y + dy * t, a.w * Math.exp(turn * t))),
    };
  }
  const rho2 = rho * rho;
  const angle = (w: number, sign: 1 | -1) => {
    const n =
      (b.w * b.w - a.w * a.w + sign * rho2 * rho2 * distance * distance) /
      (2 * w * rho2 * distance);
    return Math.log(Math.sqrt(n * n + 1) - n);
  };
  const r0 = angle(a.w, 1);
  const r1 = angle(b.w, -1);
  const length = Math.abs(r1 - r0) / rho;
  return {
    length,
    at: (t) => {
      if (t >= 1) return to;
      const s = t * (r1 - r0);
      const cosh0 = Math.cosh(r0);
      const along = (a.w / (rho2 * distance)) * (cosh0 * Math.tanh(s + r0) - Math.sinh(r0));
      return camera(a.x + along * dx, a.y + along * dy, (a.w * cosh0) / Math.cosh(s + r0));
    },
  };
}
