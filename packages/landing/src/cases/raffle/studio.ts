/**
 * What the winners' film is made of: painted layers that lie one behind the other, people, lights
 * and weather. A layer is painted once and then only moved, so that the film runs smoothly.
 *
 * Everything is measured from the middle of the picture, which is always 540 high.
 */
export type Pen = CanvasRenderingContext2D;
export const HIGH = 540;
export const TAU = Math.PI * 2;

/** Numbers from 0 to 1, the same row for the same seed: the film looks alike every time. */
export function chance(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const between = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 before a, 1 after b, gently in between. */
export const ease = (a: number, b: number, t: number) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export interface Layer {
  image: HTMLCanvasElement;
  /** The middle of it, and its size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** How near it is: 0 stays put, 1 is where the camera looks, more is in front of it. */
  depth: number;
}
/** Where the camera looks, and how close it is. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

const sheet = (w: number, h: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
};

/** Out of focus: halved a few times and drawn large again. */
function soften(image: HTMLCanvasElement, times: number): HTMLCanvasElement {
  let now = image;
  for (let n = 0; n < times; n++) {
    const half = sheet(now.width / 2, now.height / 2);
    const pen = half.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(now, 0, 0, half.width, half.height);
    now = half;
  }
  // Up again in steps, or the small picture's points would show.
  for (let n = 0; n < Math.min(times, 2); n++) {
    const twice = sheet(now.width * 2, now.height * 2);
    const pen = twice.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(now, 0, 0, twice.width, twice.height);
    now = twice;
  }
  return now;
}

/** Paints a layer. `soft`: how far out of focus, 0 to 5. */
export function layer(
  scale: number,
  at: { x?: number; y?: number; w: number; h: number; depth: number; soft?: number },
  paint: (pen: Pen) => void,
): Layer {
  const { x = 0, y = 0, w, h, depth, soft = 0 } = at;
  const image = sheet(w * scale, h * scale);
  const pen = image.getContext("2d")!;
  pen.setTransform(scale, 0, 0, scale, (w / 2 - x) * scale, (h / 2 - y) * scale);
  paint(pen);
  return { image: soft ? soften(image, soft) : image, x, y, w, h, depth };
}

/** People as layers of their own, so that each of them can move a little. */
export interface Actor {
  layer: Layer;
  /** Where the feet are, and how lively they are: how far up and how far to the side. */
  foot: number;
  lively: number;
  beat: number;
}
export function actor(
  scale: number,
  who: Person,
  lit: Light,
  more: { depth: number; soft?: number; lively?: number },
): Actor {
  const { x, y, tall } = who;
  const made = layer(
    scale,
    {
      x,
      y: y - tall * 0.62,
      w: tall * 0.86,
      h: tall * 1.34,
      depth: more.depth,
      soft: more.soft ?? 0,
    },
    (pen) => person(pen, who, lit),
  );
  return { layer: made, foot: y, lively: more.lively ?? 1, beat: (x * 0.37 + tall) % TAU };
}

/** Turns the pen to a depth of the scene, as the camera sees it. */
export function aim(pen: Pen, scale: number, wide: number, camera: Camera, depth: number) {
  const size = scale * (1 + (camera.zoom - 1) * depth);
  pen.setTransform(
    size,
    0,
    0,
    size,
    (wide / 2) * scale - camera.x * depth * size,
    (HIGH / 2) * scale - camera.y * depth * size,
  );
}

/** A round light with a soft edge; `rim` above 0 makes it the disc of a light out of focus. */
function light(colour: string, rim: number): HTMLCanvasElement {
  const made = sheet(96, 96);
  const pen = made.getContext("2d")!;
  const fill = pen.createRadialGradient(48, 48, 0, 48, 48, 48);
  const see = (share: number) =>
    `${colour}${Math.round(share * 255)
      .toString(16)
      .padStart(2, "0")}`;
  if (rim) {
    fill.addColorStop(0, see(0.5));
    fill.addColorStop(0.78, see(0.55));
    fill.addColorStop(0.88, see(0.85));
    fill.addColorStop(0.95, see(0.4));
  } else {
    fill.addColorStop(0, see(1));
    fill.addColorStop(0.12, see(0.72));
    fill.addColorStop(0.4, see(0.2));
  }
  fill.addColorStop(1, see(0));
  pen.fillStyle = fill;
  pen.fillRect(0, 0, 96, 96);
  return made;
}
const lights = new Map<string, HTMLCanvasElement>();
export function glow(pen: Pen, x: number, y: number, r: number, colour: string, rim = 0) {
  const key = `${colour}${rim}`;
  let made = lights.get(key);
  if (!made) lights.set(key, (made = light(colour, rim)));
  pen.drawImage(made, x - r, y - r, r * 2, r * 2);
}

/** A row of lamps on a cord between two points. */
export function cord(
  from: [number, number],
  to: [number, number],
  sag: number,
  count: number,
): { curve: (pen: Pen) => void; lamps: [number, number][] } {
  const at = (t: number): [number, number] => [
    between(from[0], to[0], t),
    between(from[1], to[1], t) + sag * 4 * t * (1 - t),
  ];
  return {
    curve: (pen) => {
      pen.beginPath();
      for (let n = 0; n <= 30; n++) pen.lineTo(...at(n / 30));
      pen.stroke();
    },
    lamps: Array.from({ length: count }, (_, n) => at((n + 0.5) / count)),
  };
}

export type Hair = "short" | "bob" | "long" | "bun" | "curls" | "scarf" | "bald" | "tail";
export interface Person {
  x: number;
  /** Where the feet are. */
  y: number;
  /** From head to foot. */
  tall: number;
  hair: Hair;
  skin: string;
  locks: string;
  top: string;
  legs?: string;
  dress?: boolean;
  /** Where each elbow and hand is, in heights from the middle of the feet, mirrored for the left. */
  left?: Arm;
  right?: Arm;
  /** Seen from behind: no face. */
  back?: boolean;
  holds?: "glass" | "phone" | "envelope";
  jacket?: string;
  hat?: boolean;
}
type Arm = [number, number, number, number];
/** Hanging, holding a drink, up in the air, clapping. */
export const ARMS = {
  down: [0.15, -0.63, 0.14, -0.47],
  drink: [0.15, -0.64, 0.07, -0.72],
  up: [0.19, -0.94, 0.14, -1.12],
  clap: [0.15, -0.66, 0.02, -0.74],
  hip: [0.19, -0.66, 0.1, -0.55],
  wave: [0.2, -0.86, 0.24, -1.05],
} satisfies Record<string, Arm>;

const spare = { now: undefined as HTMLCanvasElement | undefined };

export interface Light {
  from: number;
  colour: string;
  shade: number;
  dark: string;
  rim?: number;
}
/**
 * One person, lit from a side: `from` is where the light comes from (-1 left, 1 right, 0 behind),
 * `shade` how dark the rest of them is.
 */
export function person(pen: Pen, who: Person, lit: Light) {
  const size = who.tall * Math.hypot(pen.getTransform().a, pen.getTransform().b);
  const w = Math.ceil(size * 0.9);
  const h = Math.ceil(size * 1.4);
  const canvas = (spare.now ??= sheet(8, 8));
  canvas.width = w;
  canvas.height = h;
  const p = canvas.getContext("2d")!;
  p.setTransform(size, 0, 0, size, w / 2, size * 1.34);
  p.lineCap = "round";
  p.lineJoin = "round";
  body(p, who);
  // The light on them: painted only where they are.
  p.setTransform(1, 0, 0, 1, 0, 0);
  p.globalCompositeOperation = "source-atop";
  p.globalAlpha = lit.shade;
  p.fillStyle = lit.dark;
  p.fillRect(0, 0, w, h);
  p.globalAlpha = 1;
  const side = p.createLinearGradient(w * 0.34, 0, w * 0.66, 0);
  const near = lit.from < 0 ? 0 : 1;
  if (lit.from) {
    side.addColorStop(near, lit.colour);
    side.addColorStop(0.5, `${lit.colour}00`);
    p.globalAlpha = 0.42;
    p.fillStyle = side;
    p.fillRect(0, 0, w, h);
  }
  const foot = p.createLinearGradient(0, h * 0.35, 0, h);
  foot.addColorStop(0, `${lit.dark}00`);
  foot.addColorStop(1, lit.dark);
  p.globalAlpha = 0.65;
  p.fillStyle = foot;
  p.fillRect(0, 0, w, h);
  p.globalAlpha = 1;
  p.globalCompositeOperation = "source-over";

  const high = who.tall * (h / size);
  const wide = who.tall * (w / size);
  const left = who.x - wide / 2;
  const top = who.y - who.tall * 1.34;
  // A thin edge of light round them.
  const rim = lit.rim ?? 1.3;
  if (rim) {
    const edge = sheet(w, h);
    const e = edge.getContext("2d")!;
    e.drawImage(canvas, 0, 0);
    e.globalCompositeOperation = "source-in";
    e.fillStyle = lit.colour;
    e.fillRect(0, 0, w, h);
    const sides = lit.from ? [lit.from] : [-1, 1];
    for (const s of sides) pen.drawImage(edge, left + s * rim, top - rim * 0.8, wide, high);
  }
  pen.drawImage(canvas, left, top, wide, high);
}

function body(p: Pen, who: Person) {
  const { skin, locks, top, dress, hair } = who;
  const legs = who.legs ?? "#1d2230";
  const limb = (colour: string, wide: number, points: number[]) => {
    p.strokeStyle = colour;
    p.lineWidth = wide;
    p.beginPath();
    p.moveTo(points[0]!, points[1]!);
    if (points.length === 6) p.quadraticCurveTo(points[2]!, points[3]!, points[4]!, points[5]!);
    else p.lineTo(points[2]!, points[3]!);
    p.stroke();
  };
  const disc = (colour: string, x: number, y: number, rx: number, ry = rx) => {
    p.fillStyle = colour;
    p.beginPath();
    p.ellipse(x, y, rx, ry, 0, 0, TAU);
    p.fill();
  };
  // Legs and shoes.
  for (const s of [-1, 1]) {
    limb(dress ? skin : legs, dress ? 0.036 : 0.066, [s * 0.046, -0.46, s * 0.05, -0.24]);
    limb(dress ? skin : legs, dress ? 0.03 : 0.052, [s * 0.05, -0.24, s * 0.052, -0.03]);
    disc("#14110f", s * 0.062, -0.012, 0.034, 0.015);
  }
  // Long hair falls behind the shoulders.
  if (hair === "long" && !who.back) {
    p.fillStyle = locks;
    p.beginPath();
    p.roundRect(-0.072, -0.98, 0.144, 0.24, 0.06);
    p.fill();
  }
  limb(skin, 0.042, [0, -0.89, 0, -0.82]);
  // Body: shoulders, waist, hips, or a skirt.
  p.fillStyle = top;
  p.beginPath();
  p.moveTo(-0.03, -0.85);
  p.bezierCurveTo(-0.07, -0.84, -0.118, -0.835, -0.122, -0.78);
  p.bezierCurveTo(-0.112, -0.7, -0.088, -0.64, -0.082, -0.56);
  if (dress) p.bezierCurveTo(-0.1, -0.46, -0.13, -0.38, -0.14, -0.28);
  else p.lineTo(-0.092, -0.43);
  p.quadraticCurveTo(0, dress ? -0.255 : -0.42, dress ? 0.14 : 0.092, dress ? -0.28 : -0.43);
  if (dress) p.bezierCurveTo(0.13, -0.38, 0.1, -0.46, 0.082, -0.56);
  else p.lineTo(0.082, -0.56);
  p.bezierCurveTo(0.088, -0.64, 0.112, -0.7, 0.122, -0.78);
  p.bezierCurveTo(0.118, -0.835, 0.07, -0.84, 0.03, -0.85);
  p.fill();
  if (who.jacket && !who.back) {
    // A jacket open over the shirt, with its lapels.
    p.fillStyle = who.jacket;
    for (const s of [-1, 1]) {
      p.beginPath();
      p.moveTo(s * 0.03, -0.852);
      p.bezierCurveTo(s * 0.07, -0.84, s * 0.12, -0.835, s * 0.124, -0.78);
      p.bezierCurveTo(s * 0.114, -0.7, s * 0.092, -0.64, s * 0.1, -0.42);
      p.lineTo(s * 0.02, -0.42);
      p.lineTo(s * 0.012, -0.66);
      p.fill();
    }
  }
  const sleeve = who.jacket ?? top;
  const arm = (s: number, [ex, ey, hx, hy]: Arm) => {
    limb(sleeve, 0.058, [s * 0.096, -0.785, s * ex, ey]);
    limb(sleeve, 0.046, [s * ex, ey, s * between(ex, hx, 0.85), between(ey, hy, 0.85)]);
    disc(skin, s * hx, hy, 0.027, 0.03);
  };
  arm(-1, who.left ?? ARMS.down);
  arm(1, who.right ?? ARMS.down);
  const [, , hx, hy] = who.right ?? ARMS.down;
  if (who.holds === "glass") {
    p.fillStyle = "#ffe7ae";
    p.beginPath();
    p.moveTo(hx - 0.016, hy - 0.085);
    p.lineTo(hx + 0.016, hy - 0.085);
    p.lineTo(hx + 0.006, hy - 0.02);
    p.lineTo(hx - 0.006, hy - 0.02);
    p.fill();
  } else if (who.holds === "phone") {
    p.fillStyle = "#11161d";
    p.fillRect(hx - 0.026, hy - 0.085, 0.052, 0.088);
    p.fillStyle = "#cfe6ff";
    p.fillRect(hx - 0.022, hy - 0.08, 0.044, 0.076);
  } else if (who.holds === "envelope") {
    p.save();
    p.translate(hx, hy - 0.02);
    p.rotate(0.18);
    p.fillStyle = "#ffe3a1";
    p.fillRect(-0.1, -0.1, 0.17, 0.11);
    p.strokeStyle = "#b98528";
    p.lineWidth = 0.005;
    p.beginPath();
    p.moveTo(-0.1, -0.1);
    p.lineTo(-0.015, -0.035);
    p.lineTo(0.07, -0.1);
    p.stroke();
    p.restore();
  }

  // The head.
  const face = -0.93;
  if (hair === "scarf") {
    disc(locks, 0, face + 0.004, 0.064, 0.076);
    p.fillStyle = locks;
    p.beginPath();
    p.moveTo(-0.06, face + 0.02);
    p.quadraticCurveTo(-0.09, -0.83, -0.07, -0.79);
    p.lineTo(0.07, -0.79);
    p.quadraticCurveTo(0.09, -0.83, 0.06, face + 0.02);
    p.fill();
    if (!who.back) {
      disc(skin, 0, face + 0.006, 0.041, 0.052);
      look(p, face);
    }
    return;
  }
  if (hair === "curls") disc(locks, 0, face - 0.022, 0.086, 0.08);
  if (hair === "bun") disc(locks, 0, face - 0.082, 0.03);
  if (hair === "bob") {
    p.fillStyle = locks;
    p.beginPath();
    p.roundRect(-0.066, face - 0.07, 0.132, 0.14, 0.055);
    p.fill();
  }
  disc(skin, 0, face, 0.047, 0.061);
  if (who.back && hair !== "bald") {
    disc(locks, 0, face - 0.006, 0.053, 0.063);
    if (hair === "long") {
      p.fillStyle = locks;
      p.beginPath();
      p.roundRect(-0.062, face - 0.03, 0.124, 0.2, 0.05);
      p.fill();
    }
    if (hair === "tail")
      limb(locks, 0.032, [0, face - 0.02, 0.02, face + 0.05, 0.004, face + 0.13]);
  } else if (hair !== "bald") {
    // The fringe.
    p.fillStyle = locks;
    p.beginPath();
    p.ellipse(0, face - 0.008, 0.052, 0.064, 0, Math.PI * 0.97, Math.PI * 2.03);
    p.quadraticCurveTo(0.03, face - 0.042, -0.012, face - 0.036);
    p.quadraticCurveTo(-0.04, face - 0.03, -0.052, face - 0.012);
    p.fill();
  }
  if (!who.back) look(p, face);
  if (who.hat) {
    p.fillStyle = "#c22a2a";
    p.beginPath();
    p.moveTo(-0.056, face - 0.03);
    p.quadraticCurveTo(-0.04, face - 0.15, 0.085, face - 0.1);
    p.quadraticCurveTo(0.04, face - 0.1, 0.056, face - 0.03);
    p.fill();
    limb("#fff3e4", 0.026, [-0.052, face - 0.034, 0.052, face - 0.034]);
    disc("#fff3e4", 0.09, face - 0.094, 0.018);
  }
}

/** Eyes and a smile. */
function look(p: Pen, y: number) {
  p.fillStyle = "#24140e";
  for (const s of [-1, 1]) {
    p.beginPath();
    p.ellipse(s * 0.018, y + 0.004, 0.0042, 0.0056, 0, 0, TAU);
    p.fill();
  }
  p.fillStyle = "#fff6ec";
  p.beginPath();
  p.moveTo(-0.017, y + 0.027);
  p.quadraticCurveTo(0, y + 0.047, 0.017, y + 0.027);
  p.quadraticCurveTo(0, y + 0.032, -0.017, y + 0.027);
  p.fill();
}

/** Snow or confetti: each flake has its depth, and comes round again at the top. */
export class Falling {
  private readonly bits: {
    x: number;
    y: number;
    near: number;
    drift: number;
    turn: number;
    tint: string;
  }[];
  constructor(
    count: number,
    seed: number,
    private readonly kind: "snow" | "paper" | "dust",
    tints: string[],
  ) {
    const r = chance(seed);
    this.bits = Array.from({ length: count }, () => {
      const near = r() ** 2.2;
      return {
        x: r(),
        y: r(),
        near,
        drift: r() * TAU,
        turn: r() * TAU,
        tint: tints[(r() * tints.length) | 0]!,
      };
    });
  }
  /** `t`: seconds since it began to fall. */
  paint(pen: Pen, scale: number, wide: number, t: number, shift = 0) {
    const room = wide + 120;
    for (const bit of this.bits) {
      const pace =
        this.kind === "dust"
          ? -14 - 26 * bit.near
          : this.kind === "snow"
            ? 26 + 120 * bit.near
            : 80 + 120 * bit.near;
      const way = bit.y * (HIGH + 80) + pace * t;
      const y = (((way % (HIGH + 80)) + HIGH + 80) % (HIGH + 80)) - 40;
      const sway = Math.sin(t * 0.9 + bit.drift) * (10 + 16 * bit.near);
      const across = bit.x * room + sway - shift * (0.3 + bit.near * 1.6);
      const x = (((across % room) + room) % room) - 60;
      if (this.kind === "paper") {
        const size = 3 + 7 * bit.near;
        const turn = bit.turn + t * (2 + 2 * bit.near);
        pen.setTransform(scale, 0, 0, scale, x * scale, y * scale);
        pen.rotate(turn);
        pen.fillStyle = bit.tint;
        const open = Math.abs(Math.cos(turn * 1.4));
        pen.fillRect(-size / 2, -size * open, size, size * 2 * open);
      } else {
        pen.setTransform(scale, 0, 0, scale, 0, 0);
        const r = this.kind === "dust" ? 2 + 5 * bit.near : 2.2 + 11 * bit.near ** 2;
        pen.globalAlpha =
          this.kind === "dust" ? 0.5 + 0.4 * Math.sin(t * 2 + bit.turn) : 0.95 - 0.4 * bit.near;
        glow(pen, x, y, r * 1.5, bit.tint);
      }
    }
    pen.globalAlpha = 1;
  }
}

/** The grain of film, and the darker corners of a lens. */
export function grain(): HTMLCanvasElement {
  const made = sheet(256, 256);
  const pen = made.getContext("2d")!;
  const data = pen.createImageData(256, 256);
  const r = chance(5);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = r() > 0.5 ? 255 : 0;
    data.data.fill(v, i, i + 3);
    data.data[i + 3] = r() * r() * 46;
  }
  pen.putImageData(data, 0, 0);
  return made;
}
export function corners(wide: number): HTMLCanvasElement {
  const made = sheet(wide / 4, HIGH / 4);
  const pen = made.getContext("2d")!;
  pen.setTransform(made.width / 2, 0, 0, made.height / 2, made.width / 2, made.height / 2);
  const fill = pen.createRadialGradient(0, 0, 0.55, 0, 0, 1.5);
  fill.addColorStop(0, "#0000");
  fill.addColorStop(1, "#000d");
  pen.fillStyle = fill;
  pen.fillRect(-1, -1, 2, 2);
  return made;
}
