/** The shapes: cars lofted from cross sections, and boxes and strips for everything else. */

/** What a surface is made of; the car's shader paints by these. */
export const SKIN = {
  paint: 0,
  glass: 1,
  trim: 2,
  lamp: 3,
  tyre: 4,
  rim: 5,
  shade: 6,
  stripe: 7,
} as const;

type Point = readonly [number, number, number];

export interface CarMesh {
  /** Position, normal, skin: seven numbers a corner. */
  data: Float32Array<ArrayBuffer>;
  /** Corners of the ground shade, then of the car, then of the racing parts at its end. */
  shade: number;
  body: number;
  all: number;
}

/** A body's half sections, tail to nose: z, then x and y from the sill round to the middle. */
const BODY: readonly (readonly [number, ...number[]])[] = [
  [-2.26, 0.7, 0.36, 0.88, 0.46, 0.93, 0.62, 0.92, 0.78, 0.82, 0.88, 0, 0.9],
  [-1.95, 0.8, 0.2, 0.97, 0.3, 1.0, 0.56, 0.98, 0.8, 0.82, 0.91, 0, 0.92],
  [-1.35, 0.84, 0.15, 0.99, 0.26, 1.03, 0.55, 1.0, 0.82, 0.8, 0.91, 0, 0.88],
  [-0.6, 0.86, 0.13, 0.95, 0.22, 0.96, 0.48, 0.92, 0.74, 0.76, 0.84, 0, 0.84],
  [0.5, 0.86, 0.13, 0.94, 0.22, 0.95, 0.46, 0.91, 0.7, 0.74, 0.79, 0, 0.8],
  [1.35, 0.84, 0.14, 0.97, 0.24, 1.0, 0.5, 0.96, 0.72, 0.76, 0.76, 0, 0.7],
  [1.95, 0.8, 0.15, 0.93, 0.24, 0.94, 0.42, 0.86, 0.58, 0.66, 0.63, 0, 0.61],
  [2.32, 0.6, 0.18, 0.72, 0.24, 0.74, 0.33, 0.68, 0.42, 0.5, 0.46, 0, 0.47],
];
const CABIN: readonly (readonly [number, ...number[]])[] = [
  [-1.85, 0.66, 0.89, 0.6, 0.905, 0.4, 0.915, 0, 0.92],
  [-1.1, 0.72, 0.84, 0.64, 1.02, 0.5, 1.1, 0, 1.13],
  [-0.4, 0.75, 0.82, 0.67, 1.06, 0.52, 1.17, 0, 1.2],
  [0.25, 0.75, 0.78, 0.66, 1.03, 0.5, 1.15, 0, 1.18],
  [0.7, 0.72, 0.76, 0.62, 0.92, 0.5, 1.0, 0, 1.03],
  [1.2, 0.66, 0.74, 0.58, 0.75, 0.4, 0.755, 0, 0.76],
];

/** The tail is round from above: how far its corners lie forward of its middle. */
const tuck = (x: number) => 0.2 * Math.min(1, Math.abs(x) / 0.93) ** 3;

/** Corners closer to one direction than this share their light; sharper ones are an edge. */
const CREASE = Math.cos(0.72);

class Shape {
  private faces: { at: [Point, Point, Point]; normal: Point; skin: number }[] = [];
  readonly out: number[] = [];

  triangle(a: Point, b: Point, c: Point, skin: number) {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Point = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (Math.hypot(...n) > 1e-7) this.faces.push({ at: [a, b, c], normal: n, skin });
  }

  quad(a: Point, b: Point, c: Point, d: Point, skin: number) {
    this.triangle(a, b, c, skin);
    this.triangle(a, c, d, skin);
  }

  /** Skins a row of half sections, on both sides. */
  loft(rows: typeof BODY, skin: (band: number, row: number) => number) {
    const point = (row: number, i: number, side: number): Point => {
      const [z, ...xy] = rows[row]!;
      const x = xy[i * 2]!;
      return [x * side, xy[i * 2 + 1]!, z + (rows === BODY && row === 0 ? tuck(x) : 0)];
    };
    const count = (rows[0]!.length - 1) / 2;
    for (let row = 0; row + 1 < rows.length; row += 1) {
      for (let i = 0; i + 1 < count; i += 1) {
        for (const side of [1, -1]) {
          const corners = [
            point(row, i, side),
            point(row, i + 1, side),
            point(row + 1, i + 1, side),
            point(row + 1, i, side),
          ] as const;
          if (side > 0) this.quad(corners[0], corners[1], corners[2], corners[3], skin(i, row));
          else this.quad(corners[3], corners[2], corners[1], corners[0], skin(i, row));
        }
      }
    }
  }

  box(from: Point, to: Point, skin: number) {
    const at = (i: number): Point => [
      i & 1 ? to[0] : from[0],
      i & 2 ? to[1] : from[1],
      i & 4 ? to[2] : from[2],
    ];
    for (const [a, b, c, d] of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
      [2, 6, 7, 3],
      [0, 1, 5, 4],
    ] as const) {
      this.quad(at(a), at(b), at(c), at(d), skin);
    }
  }

  wheel(x: number, z: number, radius: number, width: number) {
    const side = Math.sign(x);
    const steps = 20;
    const on = (i: number, r: number, across: number): Point => {
      const angle = (i / steps) * Math.PI * 2;
      return [x + across * side, radius + Math.sin(angle) * r, z + Math.cos(angle) * r];
    };
    for (let i = 0; i < steps; i += 1) {
      const j = i + 1;
      this.quad(
        on(i, radius, 0),
        on(j, radius, 0),
        on(j, radius, -width),
        on(i, radius, -width),
        4,
      );
      this.triangle(on(i, radius, 0), on(j, radius, 0), [x, radius, z], SKIN.tyre);
      this.triangle(on(i, radius, -width), on(j, radius, -width), [x - width * side, radius, z], 4);
      // Five spokes, on the face that shows.
      if (i % 4 < 2) {
        this.triangle(on(i, radius * 0.72, 0.012), on(j, radius * 0.72, 0.012), on(i, 0, 0.012), 5);
      }
    }
  }

  /** Writes the faces collected so far, with a shared normal where the surface runs on. */
  flush() {
    const around = new Map<string, Point[]>();
    const key = (p: Point) => p.map((n) => Math.round(n * 1000)).join();
    for (const { at, normal } of this.faces) {
      for (const p of at) around.set(key(p), [...(around.get(key(p)) ?? []), normal]);
    }
    for (const { at, normal, skin } of this.faces) {
      const size = Math.hypot(...normal);
      for (const p of at) {
        const sum = [0, 0, 0];
        for (const other of around.get(key(p))!) {
          const dot = normal[0] * other[0] + normal[1] * other[1] + normal[2] * other[2];
          if (dot < CREASE * size * Math.hypot(...other)) continue;
          for (let i = 0; i < 3; i += 1) sum[i]! += other[i]!;
        }
        const long = Math.hypot(sum[0]!, sum[1]!, sum[2]!) || 1;
        this.out.push(...p, sum[0]! / long, sum[1]! / long, sum[2]! / long, skin);
      }
    }
    this.faces = [];
    return this.out.length / 7;
  }
}

export function carMesh(): CarMesh {
  const car = new Shape();
  car.quad([-1.5, 0.02, -2.9], [1.5, 0.02, -2.9], [1.5, 0.02, 2.8], [-1.5, 0.02, 2.8], SKIN.shade);
  const shade = car.flush();

  car.loft(BODY, (band, row) => (band === 0 ? SKIN.trim : band === 4 && row > 3 ? 0 : SKIN.paint));
  car.loft(CABIN, () => SKIN.glass);
  // The tail, in bands from the diffuser up: bumper, a dark recess that holds the lamp, the lip.
  const back = -2.26;
  const rim = Array.from({ length: 6 }, (_, i) => [BODY[0]![1 + i * 2]!, BODY[0]![2 + i * 2]!]);
  const wide = (y: number) => {
    const i = Math.max(
      1,
      rim.findIndex((point) => point[1]! >= y),
    );
    const [a, b] = [rim[i - 1]!, rim[i]!];
    return a[0]! + ((b[0]! - a[0]!) * (y - a[1]!)) / (b[1]! - a[1]!);
  };
  const band = (y0: number, y1: number, skin: number, sink0 = 0, sink1 = sink0, reach = 1) => {
    const columns = 14;
    const at = (i: number, y: number, sink: number): Point => {
      const x = (i / columns) * 2 - 1;
      const side = x * wide(y) * reach;
      return [side, y, back + tuck(side) + sink];
    };
    for (let i = 0; i < columns; i += 1) {
      car.quad(
        at(i, y0, sink0),
        at(i + 1, y0, sink0),
        at(i + 1, y1, sink1),
        at(i, y1, sink1),
        skin,
      );
    }
  };
  band(0.36, 0.42, SKIN.trim, 0.04, 0);
  band(0.42, 0.56, SKIN.paint);
  band(0.56, 0.585, SKIN.paint, 0, 0.07);
  band(0.585, 0.8, SKIN.trim, 0.07);
  band(0.8, 0.815, SKIN.paint, 0.07, -0.02);
  band(0.815, 0.88, SKIN.paint, -0.02, 0);
  band(0.7, 0.722, SKIN.lamp, 0.045, 0.045, 0.97);
  for (const side of [1, -1]) {
    // The lamp's hooks at both ends, and the exhausts.
    for (const [x, y0, y1] of [
      [0.84, 0.62, 0.7],
      [0.6, 0.655, 0.675],
    ] as const) {
      const [a, b] = [x * side - 0.012, x * side + 0.012];
      if (y1 === 0.7) car.box([a, y0, back + 0.17], [b, y1, back + 0.24], SKIN.lamp);
      else
        car.box(
          [Math.min(side * 0.4, side * 0.72), y0, back + 0.1],
          [Math.max(side * 0.4, side * 0.72), y1, back + 0.13],
          SKIN.trim,
        );
    }
    car.box([side * 0.33 - 0.075, 0.4, back - 0.05], [side * 0.33 + 0.075, 0.48, back + 0.1], 2);
    car.box(
      [side * 0.33 - 0.055, 0.415, back - 0.052],
      [side * 0.33 + 0.055, 0.465, back],
      SKIN.tyre,
    );
  }
  car.box([-0.02, 0.26, back - 0.03], [0.02, 0.34, back], SKIN.lamp);
  car.box([-0.62, 0.2, back + 0.04], [0.62, 0.36, back + 0.5], SKIN.trim);
  for (let i = -3; i <= 3; i += 1) {
    if (i)
      car.box(
        [i * 0.19 - 0.012, 0.13, back - 0.03],
        [i * 0.19 + 0.012, 0.37, back + 0.4],
        SKIN.trim,
      );
  }
  for (const side of [1, -1]) {
    car.wheel(1.035 * side, -1.35, 0.36, 0.36);
    car.wheel(1.005 * side, 1.38, 0.35, 0.3);
  }
  const body = car.flush();

  // What makes it a racing car: the wing on its two struts, and the stripes over the roof.
  car.box([-0.93, 1.2, -2.42], [0.93, 1.225, -2.06], SKIN.paint);
  car.box([-0.93, 1.225, -2.45], [0.93, 1.25, -2.4], SKIN.trim);
  for (const side of [1, -1]) {
    const x = 0.94 * side;
    car.box(
      [Math.min(x, x + 0.02 * side), 1.08, -2.47],
      [Math.max(x, x + 0.02 * side), 1.29, -2.02],
      7,
    );
    car.box([side * 0.42 - 0.014, 0.88, -2.28], [side * 0.42 + 0.014, 1.2, -2.12], SKIN.trim);
  }
  for (const side of [1, -1]) {
    for (let row = 0; row + 1 < CABIN.length; row += 1) {
      const [near, far] = [CABIN[row]!, CABIN[row + 1]!];
      const lift = 0.006;
      const top = (each: typeof near, x: number): Point => [
        x * side,
        each[8]! + ((each[6]! - each[8]!) * x) / 0.45 + lift,
        each[0],
      ];
      const [a, b] = [0.1, 0.27];
      if (row !== 1 && row !== 2 && row !== 3) continue;
      const corners = [top(near, a), top(near, b), top(far, b), top(far, a)] as const;
      if (side < 0) car.quad(corners[0], corners[1], corners[2], corners[3], SKIN.stripe);
      else car.quad(corners[3], corners[2], corners[1], corners[0], SKIN.stripe);
    }
  }
  const all = car.flush();
  return { data: new Float32Array(car.out), shade, body, all };
}

/** Rows of a strip along the road, close together near the eye: metres ahead, then the profile. */
export function strip(profile: readonly (readonly [number, number])[], rows = 170, reach = 1050) {
  const data: number[] = [];
  const index: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const ahead = 0.4 + reach * (row / rows) ** 2.1;
    for (const [x, h] of profile) data.push(ahead, x, h);
    if (row === rows) break;
    for (let i = 0; i + 1 < profile.length; i += 1) {
      const a = row * profile.length + i;
      const b = a + profile.length;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { data: new Float32Array(data), index: new Uint16Array(index) };
}

/** A unit box without its floor, for the houses: corner, then normal. */
export function house(): Float32Array<ArrayBuffer> {
  const shape = new Shape();
  shape.box([-0.5, 0, -0.5], [0.5, 1, 0.5], 0);
  shape.flush();
  return new Float32Array(shape.out);
}

/** The corners of one line of light: how far along, which side, and which end's cap. */
export function lineMesh(parts: number): Float32Array<ArrayBuffer> {
  const rows: [number, number][] = [[0, -1]];
  for (let i = 0; i <= parts; i += 1) rows.push([i / parts, 0]);
  rows.push([1, 1]);
  return new Float32Array(rows.flatMap(([t, cap]) => [t, -1, cap, t, 1, cap]));
}
