/**
 * The winners' film, shot by shot: snow in front of the office, the party, a gift that opens, the
 * grand prize on stage, and fireworks from the roof. Painted live, with whoever has won.
 */
import {
  actor,
  aim,
  ARMS,
  between,
  chance,
  cord,
  corners,
  ease,
  Falling,
  glow,
  grain,
  HIGH,
  layer,
  person,
  TAU,
} from "./studio";
import type { Actor, Camera, Hair, Layer, Pen, Person } from "./studio";

export interface Credit {
  prize: string;
  gift: string;
  names: string[];
}
export interface Script {
  title: string;
  subtitle: string;
  credits: Credit[];
  end: string;
  farewell: string;
}

interface Shot {
  long: number;
  /** What has to be painted before it can run. */
  make: () => Layer[];
  paint: (pen: Pen, t: number, layers: Layer[]) => void;
  /** The words over it. */
  words: (pen: Pen, t: number) => void;
  /** The light or the dark it ends in, and the next one begins in. */
  into: string;
}

const SKINS = ["#f0c6a4", "#c98d62", "#8a5635", "#e4b189", "#5f3a25", "#d7a076"];
const LOCKS = ["#2a1a12", "#17120f", "#6b4022", "#b98548", "#3a2117", "#0f0d0d"];
const TOPS = [
  "#9a2230",
  "#1f5b46",
  "#24385f",
  "#c9a14a",
  "#6d2b52",
  "#3a3f4b",
  "#a8481f",
  "#2d6470",
];
const HAIRS: Hair[] = ["short", "long", "bun", "curls", "bob", "short", "scarf", "tail"];

/** Somebody at the party; the same number is always the same person. */
function guest(n: number, more: Partial<Person> = {}): Person {
  const hair = HAIRS[n % HAIRS.length]!;
  const gown = ["long", "bun", "bob"].includes(hair) && n % 3 !== 0;
  return {
    x: 0,
    y: 0,
    tall: 300,
    hair,
    skin: SKINS[(n * 5 + 1) % SKINS.length]!,
    locks: hair === "scarf" ? "#7c3b55" : LOCKS[(n * 3) % LOCKS.length]!,
    top: TOPS[(n * 5) % TOPS.length]!,
    dress: gown,
    ...(hair === "short" && n % 2 === 0 ? { jacket: "#232a3a", top: "#e9e4da" } : {}),
    ...more,
  };
}

const fill = (pen: Pen, w: number, stops: [number, string][], from = -HIGH, to = HIGH) => {
  const paint = pen.createLinearGradient(0, from, 0, to);
  for (const [at, colour] of stops) paint.addColorStop(at, colour);
  pen.fillStyle = paint;
  pen.fillRect(-w / 2, from, w, to - from);
};

/** Houses against the sky, with some of their windows lit. */
function skyline(pen: Pen, seed: number, base: number, low: number, high: number, colour: string) {
  const r = chance(seed);
  for (let x = -1000; x < 1000;) {
    const w = 44 + r() * 70;
    const h = between(low, high, r() ** 1.4);
    pen.fillStyle = colour;
    pen.fillRect(x, base - h, w, h + 300);
    if (r() > 0.7) pen.fillRect(x + w * 0.45, base - h - 24, 3, 26);
    for (let wy = base - h + 12; wy < base - 8; wy += 15)
      for (let wx = x + 8; wx < x + w - 9; wx += 12)
        if (r() > 0.62) {
          pen.fillStyle = r() > 0.25 ? "#ffcf8acc" : "#bcd6ffaa";
          pen.fillRect(wx, wy, 5, 7);
        }
    x += w + (r() > 0.6 ? r() * 20 : 0);
  }
}

/** A fir with its lamps; they come out of focus with it. */
function fir(pen: Pen, x: number, y: number, tall: number, seed: number, lamps = 46) {
  const r = chance(seed);
  pen.fillStyle = "#2a1a10";
  pen.fillRect(x - tall * 0.03, y - tall * 0.1, tall * 0.06, tall * 0.1);
  for (let n = 0; n < 6; n++) {
    const top = y - tall * (1 - n * 0.14);
    const low = y - tall * (0.72 - n * 0.128);
    const half = tall * (0.1 + n * 0.055);
    pen.fillStyle = n % 2 ? "#123c2c" : "#0e3225";
    pen.beginPath();
    pen.moveTo(x, top);
    pen.quadraticCurveTo(x + half * 0.5, between(top, low, 0.75), x + half, low);
    pen.quadraticCurveTo(x, low + tall * 0.035, x - half, low);
    pen.quadraticCurveTo(x - half * 0.5, between(top, low, 0.75), x, top);
    pen.fill();
  }
  for (let n = 0; n < lamps; n++) {
    const down = r();
    const side = (r() * 2 - 1) * tall * (0.03 + 0.32 * down);
    const tint = ["#ffd27a", "#ffd27a", "#ff6a55", "#8fd6ff"][(r() * 4) | 0]!;
    glow(pen, x + side, y - tall * (0.95 - 0.83 * down), tall * (0.02 + 0.014 * r()), tint);
  }
  glow(pen, x, y - tall, tall * 0.13, "#ffe9a8");
  star(pen, x, y - tall, tall * 0.045, "#fff1bd");
}
function star(pen: Pen, x: number, y: number, r: number, colour: string) {
  pen.fillStyle = colour;
  pen.beginPath();
  for (let n = 0; n < 10; n++) {
    const a = (n / 10) * TAU - Math.PI / 2;
    const d = n % 2 ? r * 0.45 : r;
    pen.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  pen.fill();
}

/** The red curtain at the back of the stage, and the edge of the stage with its lamps. */
const scenery = (scale: number): Layer =>
  layer(scale, { w: 1500, h: 760, depth: 0.55 }, (pen) => {
    // A curtain: light and dark folds.
    for (let x = -750; x < 750; x += 46) {
      const fold = pen.createLinearGradient(x, 0, x + 46, 0);
      fold.addColorStop(0, "#3d060b");
      fold.addColorStop(0.35, "#a51c22");
      fold.addColorStop(0.55, "#8a141b");
      fold.addColorStop(1, "#33040a");
      pen.fillStyle = fold;
      pen.fillRect(x, -380, 47, 560);
    }
    const dim = pen.createRadialGradient(0, -30, 120, 0, -30, 640);
    dim.addColorStop(0, "#0000");
    dim.addColorStop(1, "#0a0103f2");
    pen.fillStyle = dim;
    pen.fillRect(-750, -380, 1500, 760);
    // The stage, with its edge lit.
    const floor = pen.createLinearGradient(0, 120, 0, 190);
    floor.addColorStop(0, "#b56a3a");
    floor.addColorStop(1, "#4a200f");
    pen.fillStyle = floor;
    pen.fillRect(-750, 122, 1500, 60);
    pen.fillStyle = "#1a0705";
    pen.fillRect(-750, 176, 1500, 220);
    for (let x = -720; x < 750; x += 48) glow(pen, x, 178, 16, "#ffcf7d");
  });

export class Movie {
  readonly long: number;
  /** The best moment for a still picture: the grand prize on stage. */
  readonly best: number;
  private readonly shots: Shot[] = [];
  private readonly layers: Layer[][] = [];
  private readonly noise = grain();
  private readonly lens: HTMLCanvasElement;
  /** Points of the screen for one of the picture. */
  private readonly scale: number;
  private readonly wide: number;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly script: Script,
    private readonly font: string,
  ) {
    this.scale = canvas.height / HIGH;
    this.wide = canvas.width / this.scale;
    this.lens = corners(this.wide);
    const last = script.credits.length - 1;
    this.shots = [
      this.arrival(),
      ...script.credits.map((credit, n) =>
        n === last ? this.stage(credit) : n % 2 ? this.gift(credit) : this.party(credit),
      ),
      this.roof(),
    ];
    this.long = this.shots.reduce((sum, { long }) => sum + long, 0);
    const before = this.shots.slice(0, last + 1).reduce((sum, { long }) => sum + long, 0);
    this.best = before + this.shots[last + 1]!.long * 0.72;
  }

  /** Paints the layers of one more shot; false once all are there. */
  prepare(): boolean {
    const next = this.shots[this.layers.length];
    if (next) this.layers.push(next.make());
    return this.layers.length < this.shots.length;
  }
  /** Only what the best moment needs. */
  prepareBest() {
    const n = this.script.credits.length;
    this.layers[n] = this.shots[n]!.make();
  }

  /** Before anybody has won: the curtain is closed, and a light waits on it. */
  paintClosed() {
    const pen = this.canvas.getContext("2d")!;
    const camera = { x: 0, y: -6, zoom: 1 };
    this.lay(pen, camera, scenery(this.scale * 0.8));
    pen.globalCompositeOperation = "lighter";
    pen.globalAlpha = 0.6;
    glow(pen, 0, -20, 300, "#ff9c4a");
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = "source-over";
    // Where its two halves meet.
    const seam = pen.createLinearGradient(-15, 0, 15, 0);
    seam.addColorStop(0, "#1a020500");
    seam.addColorStop(0.46, "#1a0205e0");
    seam.addColorStop(0.5, "#0a0102");
    seam.addColorStop(0.54, "#1a0205e0");
    seam.addColorStop(1, "#1a020500");
    pen.fillStyle = seam;
    pen.fillRect(-15, -380, 30, 502);
    this.flat(pen);
    pen.drawImage(this.lens, 0, 0, this.wide, HIGH);
  }

  paint(time: number) {
    const pen = this.canvas.getContext("2d")!;
    let t = Math.max(0, Math.min(this.long - 0.001, time));
    let n = 0;
    while (t >= this.shots[n]!.long) t -= this.shots[n++]!.long;
    const shot = this.shots[n]!;
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = "source-over";
    pen.setTransform(1, 0, 0, 1, 0, 0);
    shot.paint(pen, t, this.layers[n]!);
    this.flat(pen);
    pen.globalAlpha = 1;
    pen.drawImage(this.lens, 0, 0, this.wide, HIGH);
    shot.words(pen, t);
    this.flat(pen);
    // Out of one picture and into the next through light or dark.
    const before = this.shots[n - 1]?.into ?? "#000000";
    const veil = (colour: string, share: number) => {
      if (share <= 0) return;
      pen.globalAlpha = share;
      pen.fillStyle = colour;
      pen.fillRect(0, 0, this.wide, HIGH);
    };
    veil(before, 1 - ease(0, 0.55, t));
    if (n < this.shots.length - 1) veil(shot.into, ease(shot.long - 0.45, shot.long, t));
    // Grain: another bit of it every 1/24 s.
    pen.globalAlpha = 0.5;
    const step = Math.floor(time * 24);
    const size = 256 * 1.5;
    const ox = -((step * 97) % 256);
    const oy = -((step * 61) % 256);
    for (let y = oy; y < HIGH; y += size)
      for (let x = ox; x < this.wide; x += size) pen.drawImage(this.noise, x, y, size, size);
    pen.globalAlpha = 1;
  }

  private flat(pen: Pen) {
    pen.setTransform(this.scale, 0, 0, this.scale, 0, 0);
  }
  private aim(pen: Pen, camera: Camera, depth: number) {
    aim(pen, this.scale, this.wide, camera, depth);
  }
  private lay(pen: Pen, camera: Camera, ...layers: Layer[]) {
    for (const { image, x, y, w, h, depth } of layers) {
      this.aim(pen, camera, depth);
      pen.drawImage(image, x - w / 2, y - h / 2, w, h);
    }
  }
  /** People, each moving a little to the music. */
  private play(pen: Pen, camera: Camera, t: number, actors: readonly Actor[]) {
    for (const { layer, foot, lively, beat } of actors) {
      this.aim(pen, camera, layer.depth);
      pen.translate(layer.x, foot);
      pen.rotate(Math.sin(t * 1.7 + beat) * 0.008 * lively);
      pen.translate(-layer.x, -foot - Math.abs(Math.sin(t * 2.6 + beat)) * 3 * lively);
      pen.drawImage(layer.image, layer.x - layer.w / 2, layer.y - layer.h / 2, layer.w, layer.h);
    }
  }
  /** Room beside what the picture shows; else the words stand below it. */
  private get roomy() {
    return this.wide > 800;
  }

  /** Words in the picture, one line under the other; y is where the first one stands. */
  private say(
    pen: Pen,
    lines: [text: string, size: number, colour: string, weight?: number][],
    at: { x: number; y: number; align: "left" | "center"; most: number },
    share: number,
  ) {
    if (share <= 0) return;
    pen.setTransform(
      this.scale,
      0,
      0,
      this.scale,
      (this.wide / 2) * this.scale,
      (HIGH / 2) * this.scale,
    );
    pen.globalAlpha = share;
    pen.textAlign = at.align;
    pen.textBaseline = "alphabetic";
    pen.shadowColor = "rgb(0 0 0 / 0.65)";
    pen.shadowBlur = 16 * this.scale;
    let y = at.y;
    for (const [n, [text, size, colour, weight = 600]] of lines.entries()) {
      if (n) y += size * (lines[n - 1]![1] > size ? 1.45 : 1.18);
      pen.font = `${weight} ${size}px ${this.font}`;
      const wide = pen.measureText(text).width;
      const fits = Math.min(1, at.most / wide);
      if (fits < 1) pen.font = `${weight} ${size * fits}px ${this.font}`;
      pen.fillStyle = colour;
      pen.fillText(text, at.x, y);
    }
    pen.shadowBlur = 0;
    pen.shadowColor = "#0000";
    pen.globalAlpha = 1;
  }

  /** The office from the street, in the snow; the camera goes up to the lit top floor. */
  private arrival(): Shot {
    const { scale: k, roomy, script } = this;
    const snow = new Falling(roomy ? 240 : 130, 11, "snow", ["#eaf2ff"]);
    const at = roomy ? 225 : 0;
    const long = 5.2;
    return {
      long,
      into: "#ffdf9f",
      make: () => [
        layer(k * 0.6, { w: 1700, h: 900, depth: 0.1 }, (pen) => {
          fill(pen, 1700, [
            [0.15, "#050b1c"],
            [0.5, "#15294a"],
            [0.68, "#3c4a6d"],
            [0.78, "#7b6573"],
          ]);
          const r = chance(3);
          for (let n = 0; n < 120; n++)
            glow(pen, r() * 1700 - 850, -430 + r() * 360, 1 + r() * 2.4, "#dfe9ff");
        }),
        layer(k, { w: 2000, h: 640, y: 30, depth: 0.3, soft: 1 }, (pen) =>
          skyline(pen, 8, 170, 70, 270, "#1a2b49"),
        ),
        layer(k * 1.5, { x: at, y: -20, w: 860, h: 680, depth: 0.85 }, (pen) => office(pen, at)),
        layer(k, { w: 1900, h: 330, y: 250, depth: 1 }, (pen) => {
          // The street under snow, warm where light falls on it.
          const ground = pen.createLinearGradient(0, 180, 0, 330);
          ground.addColorStop(0, "#8c95b5");
          ground.addColorStop(0.35, "#4f608a");
          ground.addColorStop(1, "#1b2747");
          pen.fillStyle = ground;
          pen.beginPath();
          pen.moveTo(-950, 420);
          pen.lineTo(-950, 200);
          pen.quadraticCurveTo(-500, 172, at - 200, 190);
          pen.quadraticCurveTo(at, 180, at + 260, 192);
          pen.quadraticCurveTo(700, 176, 950, 200);
          pen.lineTo(950, 420);
          pen.fill();
          pen.globalCompositeOperation = "lighter";
          pen.globalAlpha = 0.5;
          pen.save();
          pen.scale(1, 0.22);
          for (const x of [at, at - 330, at + 330]) glow(pen, x, 205 / 0.22, 210, "#ffb35c");
          pen.restore();
          pen.globalAlpha = 1;
          pen.globalCompositeOperation = "source-over";
          fir(pen, at - 265, 208, 150, 4);
          fir(pen, at + 285, 212, 170, 5);
          for (const x of [at - 360, at + 400, at - 620]) {
            pen.fillStyle = "#0b1020";
            pen.fillRect(x - 2.5, 70, 5, 145);
            pen.beginPath();
            pen.roundRect(x - 9, 48, 18, 25, 4);
            pen.fill();
            pen.fillStyle = "#ffe2a4";
            pen.fillRect(x - 6, 52, 12, 17);
            glow(pen, x, 60, 84, "#ffb85e");
          }
          for (const [n, x] of [at - 92, at - 62, at + 96].entries())
            person(
              pen,
              guest(n + 3, {
                x,
                y: 216,
                tall: 62,
                back: true,
                left: ARMS.down,
                dress: false,
                top: "#1c2233",
              }),
              { from: 0, colour: "#ffc987", shade: 0.5, dark: "#0a1022", rim: 0.7 },
            );
        }),
        // A branch right in front of the lens.
        layer(
          k * 0.6,
          { x: -this.wide / 2 + 40, y: -215, w: 620, h: 330, depth: 1.9, soft: 3 },
          (pen) => {
            pen.strokeStyle = "#071a17";
            pen.lineCap = "round";
            const from = -this.wide / 2 - 120;
            for (let n = 0; n < 46; n++) {
              const x = from + n * 9;
              const y = -262 + n * 1.9;
              pen.lineWidth = 5;
              pen.beginPath();
              pen.moveTo(x, y);
              pen.lineTo(x + 34, y + 46 - n * 0.5);
              pen.moveTo(x, y);
              pen.lineTo(x + 42, y - 24 + n * 0.3);
              pen.stroke();
            }
            for (let n = 0; n < 7; n++)
              glow(
                pen,
                from + 60 + n * 52,
                -236 + (n % 3) * 20,
                17,
                n % 2 ? "#ff8a5c" : "#ffd27a",
                1,
              );
          },
        ),
      ],
      paint: (pen, t, [sky, far, house, street, branch]) => {
        const go = ease(0, long + 1.2, t);
        const camera = {
          x: at * go * 0.95,
          y: between(roomy ? 16 : -48, -118, go),
          zoom: between(roomy ? 1 : 0.72, roomy ? 1.75 : 1.4, go * go),
        };
        this.lay(pen, camera, sky!, far!, house!, street!);
        this.flat(pen);
        snow.paint(pen, k, this.wide, t + 30, -camera.x);
        this.lay(pen, camera, branch!);
      },
      words: (pen, t) =>
        this.say(
          pen,
          [
            [script.title, 60, "#fff6e2", 700],
            [script.subtitle, 27, "#ffe0a6", 500],
          ],
          roomy
            ? { x: -this.wide / 2 + 64, y: 20, align: "left", most: 520 }
            : { x: 0, y: -196, align: "center", most: this.wide - 72 },
          ease(0.7, 1.5, t) * (1 - ease(3.1, 3.8, t)),
        ),
    };
  }

  /** In the middle of the party; the winners' names over the room. */
  private party(credit: Credit): Shot {
    const { scale: k, roomy } = this;
    let cast: Actor[] = [];
    const long = 5.6;
    const cords = [
      cord([-900, -235], [-180, -250], 70, 17),
      cord([-180, -250], [420, -240], 86, 15),
      cord([420, -240], [1000, -256], 64, 14),
    ];
    const far = chance(21);
    const dots = Array.from({ length: 34 }, () => ({
      x: far() * 1700 - 850,
      y: far() * 250 - 190,
      r: 8 + far() * 22,
      tint: ["#ffb54f", "#ffd48a", "#ff7a45", "#ffe2b0"][(far() * 4) | 0]!,
      beat: far() * TAU,
    }));
    return {
      long,
      into: "#000000",
      make: () => [
        layer(k * 0.6, { w: 1900, h: 760, depth: 0.3, soft: 2 }, (pen) => {
          fill(pen, 1900, [
            [0.2, "#2b140b"],
            [0.52, "#8a4a1e"],
            [0.7, "#4a2310"],
            [1, "#170a06"],
          ]);
          // Tall windows with the night behind them.
          for (let x = -860; x < 900; x += 215) {
            const pane = pen.createLinearGradient(0, -200, 0, 110);
            pane.addColorStop(0, "#0d1a36");
            pane.addColorStop(1, "#2f4a78");
            pen.fillStyle = pane;
            pen.fillRect(x, -205, 128, 300);
            pen.fillStyle = "#3a1d0e";
            pen.fillRect(x + 61, -205, 6, 300);
            pen.fillRect(x, -70, 128, 6);
            glow(pen, x + 171, -60, 110, "#ff9a3c");
          }
          fir(pen, roomy ? 330 : 90, 200, 400, 9, 90);
        }),
        ...(() => {
          const lit = { from: 0, colour: "#ffbf6b", shade: 0.34, dark: "#2a1009", rim: 1.6 };
          const row: [number, number, Partial<Person>][] = [
            [-760, 1, { right: ARMS.drink, holds: "glass" }],
            [-680, 4, { left: ARMS.drink, back: true }],
            [-520, 6, { right: ARMS.drink, holds: "glass" }],
            [-440, 0, { left: ARMS.hip }],
            [-365, 3, { right: ARMS.up, holds: "glass", hat: true }],
            [-205, 2, { right: ARMS.drink, holds: "glass" }],
            [-130, 8, { left: ARMS.drink, right: ARMS.hip }],
            [35, 5, { right: ARMS.up, holds: "glass" }],
            [112, 9, { left: ARMS.drink }],
            [185, 7, { back: true, locks: "#3a2117" }],
            [470, 10, { right: ARMS.drink, holds: "glass" }],
            [545, 12, { left: ARMS.hip, hat: true }],
            [690, 13, { right: ARMS.clap, left: ARMS.clap }],
            [770, 15, { right: ARMS.drink, holds: "glass" }],
          ];
          cast = row.map(([x, n, more]) =>
            actor(
              k,
              guest(n, { x, y: 272 + (n % 4) * 5, tall: 318 + ((n * 7) % 5) * 9, ...more }),
              lit,
              { depth: 0.75, lively: 1 },
            ),
          );
          return [];
        })(),
        // Two who stand right in front of us.
        layer(k * 0.6, { w: 1900, h: 760, y: 120, depth: 1.7, soft: 3 }, (pen) => {
          const lit = { from: 0, colour: "#ffb257", shade: 0.72, dark: "#120705", rim: 4 };
          const side = Math.min(this.wide * 0.43, 470);
          person(pen, guest(4, { x: -side - 60, y: 900, tall: 900, back: true }), lit);
          person(pen, guest(0, { x: side + 90, y: 960, tall: 950, back: true }), lit);
        }),
      ],
      paint: (pen, t, [room, front]) => {
        const go = t / long;
        const camera = {
          x: between(-70, 80, go) + Math.sin(t * 0.9) * 2,
          y: Math.sin(t * 1.3) * 1.6,
          zoom: between(1.02, 1.12, go),
        };
        this.lay(pen, camera, room!);
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 0.45);
        for (const dot of dots) {
          pen.globalAlpha = 0.34 + 0.16 * Math.sin(t * 1.7 + dot.beat);
          glow(pen, dot.x, dot.y, dot.r, dot.tint, 1);
        }
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.aim(pen, camera, 0.6);
        pen.strokeStyle = "#1a0c06";
        pen.lineWidth = 2;
        for (const { curve } of cords) curve(pen);
        pen.globalCompositeOperation = "lighter";
        cords.forEach(({ lamps }, c) =>
          lamps.forEach(([x, y], n) => {
            pen.globalAlpha = 0.86 + 0.14 * Math.sin(t * 2.3 + n * 1.9 + c);
            glow(pen, x, y + 6, 30, "#ffad4a");
            glow(pen, x, y + 6, 8, "#fff0cc");
          }),
        );
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.play(pen, camera, t, cast);
        this.lay(pen, camera, front!);
      },
      words: (pen, t) => this.credits(pen, credit, t, long),
    };
  }

  /** The lower third: prize, winners, gift, over a darker foot of the picture. */
  private credits(pen: Pen, { prize, gift, names }: Credit, t: number, long: number) {
    const share = ease(0.5, 1.2, t) * (1 - ease(long - 0.7, long - 0.2, t));
    this.flat(pen);
    const foot = pen.createLinearGradient(0, HIGH * 0.42, 0, HIGH);
    foot.addColorStop(0, "#0000");
    foot.addColorStop(1, "rgb(8 2 0 / 0.94)");
    pen.globalAlpha = 1;
    pen.fillStyle = foot;
    pen.fillRect(0, HIGH * 0.42, this.wide, HIGH * 0.58);
    // As many names on a line as there is room for.
    const size = this.roomy ? 44 : 36;
    pen.font = `700 ${size}px ${this.font}`;
    const most = this.wide - (this.roomy ? 128 : 48);
    const lines: string[] = [];
    for (const name of names) {
      const longer = lines.length ? `${lines.at(-1)!},  ${name}` : name;
      if (lines.length && pen.measureText(longer).width <= most) lines[lines.length - 1] = longer;
      else lines.push(name);
    }
    this.say(
      pen,
      [
        [`${prize}: ${gift}`, this.roomy ? 25 : 22, "#ffd58a", 600],
        ...lines.map((line): [string, number, string, number] => [line, size, "#fffaf0", 700]),
      ],
      {
        x: this.roomy ? -this.wide / 2 + 64 : 0,
        y: HIGH / 2 - 34 - lines.length * size * 1.18,
        align: this.roomy ? "left" : "center",
        most,
      },
      share,
    );
  }

  /** A gift on the table opens, and light comes out of it. */
  private gift(credit: Credit): Shot {
    const { scale: k, roomy } = this;
    const long = 5.4;
    const at = roomy ? 250 : 0;
    const dust = new Falling(90, 31, "dust", ["#ffe2a0", "#fff3d2"]);
    const r = chance(40);
    const dots = Array.from({ length: 44 }, () => ({
      x: r() * 1700 - 850,
      y: r() * 330 - 250,
      r: 16 + r() * 40,
      tint: ["#ffb54f", "#ff7048", "#ffd48a", "#5fc39a", "#ffe2b0"][(r() * 5) | 0]!,
      beat: r() * TAU,
    }));
    return {
      long,
      into: "#fff0c8",
      make: () => [
        layer(k * 0.5, { w: 1700, h: 700, depth: 0.2, soft: 2 }, (pen) => {
          fill(pen, 1700, [
            [0.2, "#140a0c"],
            [0.5, "#4b2016"],
            [0.68, "#25100c"],
          ]);
          fir(pen, at + (roomy ? 290 : 130), 190, 470, 12, 110);
        }),
        layer(k, { w: 1800, h: 260, y: 220, depth: 0.8, soft: 1 }, (pen) => {
          const wood = pen.createLinearGradient(0, 92, 0, 330);
          wood.addColorStop(0, "#7a4322");
          wood.addColorStop(0.25, "#4b2612");
          wood.addColorStop(1, "#170a05");
          pen.fillStyle = wood;
          pen.fillRect(-900, 96, 1800, 300);
          pen.globalCompositeOperation = "lighter";
          for (let n = 0; n < 26; n++) {
            pen.globalAlpha = 0.1;
            pen.fillStyle = n % 2 ? "#ffae5a" : "#ff7d4a";
            pen.fillRect(-880 + n * 69, 100 + (n % 5) * 9, 60 + (n % 4) * 30, 2);
          }
        }),
        layer(k * 1.25, { x: at, y: 70, w: 420, h: 330, depth: 1 }, (pen) => box(pen, at)),
        layer(k * 1.25, { x: at, y: 0, w: 420, h: 300, depth: 1 }, (pen) => lid(pen, at)),
        // Small gifts and a fir twig near the lens.
        layer(k * 0.6, { w: 1500, h: 420, y: 210, depth: 1.6, soft: 3 }, (pen) => {
          const side = this.wide / 2;
          pen.fillStyle = "#0f3a2b";
          pen.fillRect(-side - 40, 120, 190, 200);
          pen.fillStyle = "#e0b04e";
          pen.fillRect(-side + 40, 120, 26, 200);
          pen.fillStyle = "#7c1a22";
          pen.fillRect(side - 70, 165, 210, 160);
          pen.fillStyle = "#f3dca0";
          pen.fillRect(side + 10, 165, 24, 160);
        }),
      ],
      paint: (pen, t, [room, table, under, cover, front]) => {
        const go = t / long;
        const camera = {
          x: between(-34, 26, go) + at * 0.1,
          y: between(10, -6, go),
          zoom: between(1.04, 1.2, go),
        };
        this.lay(pen, camera, room!);
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 0.35);
        for (const dot of dots) {
          pen.globalAlpha = 0.3 + 0.12 * Math.sin(t * 1.4 + dot.beat);
          glow(pen, dot.x, dot.y, dot.r, dot.tint, 1);
        }
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.lay(pen, camera, table!);
        const open = ease(0.9, 2.3, t);
        // Light from the open box: behind it first, then up between box and lid.
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 1);
        pen.globalAlpha = open * 0.8;
        glow(pen, at, 20, 330, "#ffae48");
        const beam = pen.createLinearGradient(0, 40, 0, -260);
        beam.addColorStop(0, "#fff0c4");
        beam.addColorStop(0.35, "#ffc46988");
        beam.addColorStop(1, "#ffb04a00");
        pen.fillStyle = beam;
        pen.globalAlpha = open * (0.7 + 0.06 * Math.sin(t * 5));
        pen.beginPath();
        pen.moveTo(at - 104, 30);
        pen.lineTo(at + 104, 30);
        pen.lineTo(at + 250, -270);
        pen.lineTo(at - 250, -270);
        pen.fill();
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.lay(pen, camera, under!);
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 1);
        pen.globalAlpha = open;
        pen.save();
        pen.scale(1, 0.2);
        glow(pen, at, 26 / 0.2, 150, "#fff1c9");
        pen.restore();
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.aim(pen, camera, 1);
        pen.translate(at + 120 * open, 20 - 118 * open);
        pen.rotate(0.36 * open);
        pen.translate(-at, -20);
        pen.drawImage(
          cover!.image,
          cover!.x - cover!.w / 2,
          cover!.y - cover!.h / 2,
          cover!.w,
          cover!.h,
        );
        pen.globalCompositeOperation = "lighter";
        this.flat(pen);
        if (open > 0) dust.paint(pen, k, this.wide, t + 9);
        pen.globalCompositeOperation = "source-over";
        this.lay(pen, camera, front!);
      },
      words: (pen, t) => this.credits(pen, credit, t, long),
    };
  }

  /** The grand prize: on stage, in the light, before the whole room. */
  private stage({ prize, gift, names }: Credit): Shot {
    const { scale: k, roomy } = this;
    const long = 6.6;
    const paper = new Falling(roomy ? 150 : 80, 51, "paper", [
      "#ffd98a",
      "#fff4d6",
      "#e0453a",
      "#39a574",
      "#ffb257",
    ]);
    const some = names.slice(0, 3);
    // Everybody is named: one or two in a line, more of them in several.
    const each = roomy ? 3 : 2;
    const rows =
      names.length < 3
        ? [names.join(" and ")]
        : Array.from({ length: Math.ceil(names.length / each) }, (_, n) =>
            names.slice(n * each, (n + 1) * each).join(",  "),
          );
    const size =
      names.length < 3
        ? names.length > 1
          ? 58
          : 74
        : Math.min(roomy ? 44 : 32, 110 / rows.length);
    const phones = [-3, 1, 4];
    let heroes: Actor[] = [];
    let crowd: Actor[] = [];
    return {
      long,
      into: "#000000",
      make: () => [
        scenery(k * 0.8),
        ...(() => {
          const spots = some.length === 1 ? [0] : some.length === 2 ? [-62, 62] : [-110, 0, 110];
          heroes = spots.map((x, i) =>
            actor(
              k * 1.3,
              guest([1, 2, 9][i]!, {
                x,
                y: 155,
                tall: 186,
                left: ARMS.up,
                right: ARMS.wave,
                holds: "envelope",
                ...(i === 0
                  ? {
                      top: "#1d7a5b",
                      hair: "curls",
                      skin: "#b97a50",
                      locks: "#1b120e",
                      dress: false,
                    }
                  : {}),
              }),
              { from: 0, colour: "#ffe3ad", shade: 0.05, dark: "#3a120a", rim: 1.6 },
              { depth: 0.7, lively: 2.6 },
            ),
          );
          const places = Array.from({ length: 19 }, (_, i) => i - 9).filter((n) => n !== 0);
          crowd = places.map((n) =>
            actor(
              k * 0.8,
              guest(n + 20, {
                x: n * 78 + (n % 2) * 12,
                y: 570 + (Math.abs(n) < 2 ? 34 : 0) + ((n * n) % 5) * 9,
                tall: 430,
                back: true,
                dress: false,
                left: n % 4 === 0 ? ARMS.up : ARMS.down,
                right: phones.includes(n) || n % 3 === 0 ? ARMS.up : ARMS.down,
                ...(phones.includes(n) ? { holds: "phone" as const } : {}),
                ...(n === -5 || n === 7 ? { hat: true } : {}),
              }),
              { from: 0, colour: "#ffb76a", shade: 0.74, dark: "#14060a", rim: 2 },
              { depth: 1.25, lively: 2.4 },
            ),
          );
          return [];
        })(),
        layer(k * 0.6, { w: 1900, h: 520, y: 260, depth: 1.8, soft: 3 }, (pen) => {
          const lit = { from: 0, colour: "#ff9a4a", shade: 0.9, dark: "#0a0305", rim: 4 };
          const side = Math.min(this.wide * 0.4, 420);
          for (const [n, x] of [-side - 120, -side + 90, side - 60, side + 130].entries())
            person(
              pen,
              guest(n * 3 + 1, {
                x,
                y: 960 + (n % 2) * 30,
                tall: 820,
                back: true,
              }),
              lit,
            );
        }),
      ],
      paint: (pen, t, [curtain, near]) => {
        const go = ease(0, long, t);
        const camera = {
          x: Math.sin(t * 0.5) * 9,
          y: between(20, -6, go),
          zoom: between(1.34, 1, go),
        };
        this.lay(pen, camera, curtain!);
        // Two beams from above find the middle.
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 0.6);
        const meet = ease(0, 1.6, t);
        for (const s of [-1, 1]) {
          const foot = between(s * -260, 0, meet) + Math.sin(t * 0.8 + s) * 6;
          const beam = pen.createLinearGradient(s * 330, -330, foot, 150);
          beam.addColorStop(0, "#fff3d02e");
          beam.addColorStop(1, "#ffd58a0c");
          pen.fillStyle = beam;
          // Laid over each other, the beam gets a soft edge.
          for (const wide of [0.72, 0.86, 1, 1.12]) {
            pen.beginPath();
            pen.moveTo(s * 330 - 9 * wide, -345);
            pen.lineTo(s * 330 + 9 * wide, -345);
            pen.lineTo(foot + 104 * wide, 148);
            pen.lineTo(foot - 104 * wide, 148);
            pen.fill();
          }
        }
        pen.save();
        pen.scale(1, 0.16);
        pen.globalAlpha = 0.85;
        glow(pen, 0, 149 / 0.16, 240, "#ffe0a0");
        pen.restore();
        pen.globalAlpha = 0.5;
        glow(pen, 0, 10, 250, "#ff9c4a");
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.play(pen, camera, t, heroes);
        this.play(pen, camera, t, crowd);
        this.flat(pen);
        if (t > 1) {
          pen.globalAlpha = 1;
          paper.paint(pen, k, this.wide, t + 6);
        }
        this.lay(pen, camera, near!);
      },
      words: (pen, t) =>
        this.say(
          pen,
          [
            [prize, roomy ? 27 : 24, "#ffdf9f", 600],
            ...rows.map((row): [string, number, string, number] => [row, size, "#fff8e6", 800]),
            [gift, roomy ? 29 : 25, "#ffe9bf", 500],
          ],
          { x: 0, y: -237, align: "center", most: this.wide - (roomy ? 200 : 40) },
          ease(1.5, 2.3, t),
        ),
    };
  }

  /** From the roof: the town, fireworks, and a word of thanks. */
  private roof(): Shot {
    const { scale: k, roomy, script } = this;
    const long = 7;
    const snow = new Falling(90, 61, "snow", ["#eaf2ff"]);
    const half = Math.min(this.wide / 2, 560);
    let cast: Actor[] = [];
    const bursts = [
      { at: 0.3, x: -half * 0.72, y: -130, r: 120, tint: "#ffd27a" },
      { at: 1.1, x: half * 0.7, y: -165, r: 135, tint: "#ff7a5c" },
      { at: 2.1, x: -half * 0.42, y: -60, r: 95, tint: "#7fe0b0" },
      { at: 2.9, x: half * 0.45, y: -75, r: 105, tint: "#ffe6ae" },
      { at: 3.8, x: -half * 0.75, y: -150, r: 130, tint: "#ff8f6b" },
      { at: 4.6, x: half * 0.74, y: -120, r: 125, tint: "#ffd27a" },
      { at: 5.5, x: -half * 0.5, y: -80, r: 105, tint: "#ffe6ae" },
      { at: 6.1, x: half * 0.78, y: -150, r: 140, tint: "#ff7a5c" },
      { at: 6.3, x: -half * 0.78, y: -165, r: 130, tint: "#ffd27a" },
    ];
    const rope = cord([-this.wide / 2 - 60, -40], [this.wide / 2 + 60, -52], 64, roomy ? 24 : 11);
    return {
      long,
      into: "#000000",
      make: () => [
        layer(k * 0.6, { w: 1600, h: 800, depth: 0.1 }, (pen) =>
          fill(pen, 1600, [
            [0.2, "#040817"],
            [0.52, "#132449"],
            [0.68, "#4a4a72"],
            [0.76, "#a06f68"],
          ]),
        ),
        layer(k, { w: 2000, h: 560, y: 90, depth: 0.3, soft: 1 }, (pen) =>
          skyline(pen, 77, 190, 60, 220, "#121f3c"),
        ),
        layer(k, { w: 2000, h: 420, y: 190, depth: 0.5 }, (pen) =>
          skyline(pen, 78, 235, 40, 150, "#0c1630"),
        ),
        ...(() => {
          const lit = { from: 0, colour: "#ffc98a", shade: 0.58, dark: "#070b1a", rim: 1.5 };
          const row = roomy
            ? [-430, -352, -214, -140, -58, 70, 146, 262, 340, 452]
            : [-150, -84, 4, 74, 150];
          cast = row.map((x, n) =>
            actor(
              k,
              guest(n + 9, {
                x,
                y: 300 + (n % 3) * 4,
                tall: 226 + ((n * 5) % 4) * 9,
                back: true,
                ...(n % 4 === 1 ? { right: ARMS.up, holds: "glass" as const } : {}),
                ...(n % 5 === 3 ? { left: ARMS.wave } : {}),
                ...(n === 2 || n === 7 ? { hat: true } : {}),
              }),
              lit,
              { depth: 1 },
            ),
          );
          return [];
        })(),
        layer(k, { w: 1700, h: 480, y: 170, depth: 1 }, (pen) => {
          // The rail of the roof, with snow on it.
          pen.fillStyle = "#060a17";
          pen.fillRect(-850, 190, 1700, 7);
          for (let x = -840; x < 850; x += 26) pen.fillRect(x, 194, 3, 130);
          pen.fillStyle = "#c9d6f2";
          pen.fillRect(-850, 186, 1700, 5);
        }),
      ],
      paint: (pen, t, [sky, far, town, rail]) => {
        const go = ease(0, long, t);
        const camera = {
          x: between(-26, 18, go),
          y: between(34, -10, go),
          zoom: between(1.16, 1, go),
        };
        this.lay(pen, camera, sky!);
        pen.globalCompositeOperation = "lighter";
        this.aim(pen, camera, 0.2);
        for (const burst of bursts) firework(pen, burst, t);
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        this.lay(pen, camera, far!, town!);
        this.play(pen, camera, t, cast);
        this.lay(pen, camera, rail!);
        this.aim(pen, camera, 1.1);
        pen.strokeStyle = "#050812";
        pen.lineWidth = 2;
        rope.curve(pen);
        pen.globalCompositeOperation = "lighter";
        rope.lamps.forEach(([x, y], n) => {
          pen.globalAlpha = 0.85 + 0.15 * Math.sin(t * 2 + n);
          glow(pen, x, y + 6, 24, "#ffad4a");
          glow(pen, x, y + 6, 7, "#fff0cc");
        });
        pen.globalCompositeOperation = "source-over";
        pen.globalAlpha = 1;
        snow.paint(pen, k, this.wide, t + 20);
      },
      words: (pen, t) =>
        this.say(
          pen,
          [
            [script.end, roomy ? 62 : 46, "#fff6e2", 700],
            [script.farewell, roomy ? 27 : 23, "#ffe0a6", 500],
          ],
          { x: 0, y: -140, align: "center", most: this.wide - 40 },
          ease(1, 1.9, t),
        ),
    };
  }
}

function firework(
  pen: Pen,
  { at, x, y, r, tint }: { at: number; x: number; y: number; r: number; tint: string },
  t: number,
) {
  const age = t - at;
  if (age < 0 || age > 2.4) return;
  const out = 1 - (1 - Math.min(1, age / 1.1)) ** 3;
  const fade = 1 - ease(0.9, 2.3, age);
  pen.globalAlpha = Math.max(0, 1 - age * 2.2) * 0.9;
  glow(pen, x, y, r * 1.9, tint);
  for (let ring = 0; ring < 3; ring++) {
    const count = 34 - ring * 9;
    for (let n = 0; n < count; n++) {
      const a = (n / count) * TAU + ring * 0.4;
      const d = r * out * (1 - ring * 0.3);
      const drop = age * age * 13;
      for (let back = 0; back < 5; back++) {
        const along = d * (1 - back * 0.06);
        pen.globalAlpha = fade * (1 - back * 0.19) * (0.75 + 0.25 * Math.sin(age * 30 + n * 2));
        glow(pen, x + Math.cos(a) * along, y + Math.sin(a) * along + drop, 10 - back * 1.3, tint);
      }
    }
  }
}

/** The office: brick, five floors, and the party behind the glass of the top one. */
function office(pen: Pen, at: number) {
  const r = chance(17);
  pen.save();
  pen.translate(at, 0);
  const wall = pen.createLinearGradient(-210, 0, 210, 0);
  wall.addColorStop(0, "#2a1e2b");
  wall.addColorStop(0.5, "#4a2f34");
  wall.addColorStop(1, "#21182a");
  pen.fillStyle = wall;
  pen.fillRect(-210, -92, 420, 300);
  pen.fillStyle = "#171221";
  pen.fillRect(-218, -98, 436, 9);
  for (let floor = 0; floor < 4; floor++)
    for (let n = 0; n < 9; n++) {
      const x = -196 + n * 44.5;
      const y = -74 + floor * 60;
      if (floor === 3 && Math.abs(n - 4) < 2) continue;
      const on = r() > 0.42;
      const pane = pen.createLinearGradient(0, y, 0, y + 40);
      pane.addColorStop(0, on ? "#ffdc98" : "#182443");
      pane.addColorStop(1, on ? "#d98a3c" : "#2c3c62");
      pen.fillStyle = pane;
      pen.fillRect(x, y, 34, 40);
      if (on && r() > 0.5) {
        pen.fillStyle = "#4a2413";
        pen.beginPath();
        pen.arc(x + 12 + r() * 10, y + 24, 4, 0, TAU);
        pen.fill();
        pen.fillRect(x + 9 + r() * 10, y + 28, 11, 12);
      }
      pen.fillStyle = "#1a1322";
      pen.fillRect(x + 16, y, 2, 40);
      pen.fillRect(x, y + 18, 34, 2);
      pen.fillStyle = "#cfdaf2";
      pen.fillRect(x - 2, y + 39, 38, 3);
    }
  // The door, under a wreath.
  pen.fillStyle = "#ffcf85";
  pen.fillRect(-44, 124, 88, 84);
  pen.fillStyle = "#2a1622";
  for (const x of [-44, -2, 40]) pen.fillRect(x, 124, 4, 84);
  pen.fillRect(-54, 114, 108, 11);
  glow(pen, 0, 160, 120, "#ffb257");
  pen.strokeStyle = "#1e6b48";
  pen.lineWidth = 6;
  pen.beginPath();
  pen.arc(0, 100, 11, 0, TAU);
  pen.stroke();
  pen.fillStyle = "#d23a32";
  pen.fillRect(-4, 108, 8, 7);

  // The top floor: glass from wall to wall.
  glow(pen, 0, -140, 330, "#ff9a3c");
  const hall = pen.createLinearGradient(0, -190, 0, -98);
  hall.addColorStop(0, "#ffefc2");
  hall.addColorStop(1, "#e8953f");
  pen.fillStyle = hall;
  pen.fillRect(-186, -188, 372, 90);
  fir(pen, 118, -98, 82, 6, 30);
  const row = [-164, -142, -108, -90, -52, -30, -8, 30, 52, 76, 156];
  row.forEach((x, n) =>
    person(
      pen,
      guest(n, {
        x,
        y: -97,
        tall: 54 + (n % 3) * 2,
        ...(n % 2 ? { right: ARMS.up, holds: "glass" as const } : { left: ARMS.drink }),
      }),
      { from: 0, colour: "#fff0c4", shade: 0.5, dark: "#4a1f0e", rim: 0.4 },
    ),
  );
  for (let x = -186; x <= 186; x += 62) {
    pen.fillStyle = "#2a1a20";
    pen.fillRect(x - 1.5, -188, 3, 90);
  }
  const garland = cord([-186, -186], [186, -186], 16, 26);
  garland.lamps.forEach(([x, y], n) => glow(pen, x, y, 5, n % 3 ? "#fff3cf" : "#ff7a5c"));
  pen.fillStyle = "#171221";
  pen.fillRect(-200, -200, 400, 13);
  pen.fillStyle = "#dbe5f8";
  pen.beginPath();
  pen.roundRect(-206, -209, 412, 11, 5);
  pen.fill();
  pen.fillRect(-216, -102, 30, 5);
  pen.fillRect(186, -102, 30, 5);
  pen.restore();
}

/** The gift box without its lid. */
function box(pen: Pen, at: number) {
  pen.save();
  pen.translate(at, 0);
  // Its shadow, and its picture in the polished table.
  const ground = pen.createRadialGradient(0, 0, 10, 0, 0, 170);
  ground.addColorStop(0, "#000c");
  ground.addColorStop(1, "#0000");
  pen.save();
  pen.translate(8, 172);
  pen.scale(1.1, 0.16);
  pen.fillStyle = ground;
  pen.fillRect(-180, -180, 360, 360);
  pen.restore();
  const face = pen.createLinearGradient(-115, 20, 100, 175);
  face.addColorStop(0, "#d23a35");
  face.addColorStop(0.55, "#a81d22");
  face.addColorStop(1, "#6a0d14");
  pen.fillStyle = face;
  pen.beginPath();
  pen.moveTo(-112, 26);
  pen.lineTo(64, 26);
  pen.lineTo(62, 176);
  pen.lineTo(-108, 168);
  pen.fill();
  const side = pen.createLinearGradient(64, 0, 116, 0);
  side.addColorStop(0, "#7c1219");
  side.addColorStop(1, "#47070d");
  pen.fillStyle = side;
  pen.beginPath();
  pen.moveTo(64, 26);
  pen.lineTo(114, 20);
  pen.lineTo(110, 156);
  pen.lineTo(62, 176);
  pen.fill();
  // Small stars on the paper.
  for (let n = 0; n < 15; n++) {
    const x = -94 + (n % 5) * 36;
    if (Math.abs(x + 22) < 18) continue;
    star(pen, x + (n % 2) * 9, 50 + Math.floor(n / 5) * 40, 6, "#ffc36a77");
  }
  const silk = pen.createLinearGradient(-38, 0, -8, 0);
  silk.addColorStop(0, "#c98f2c");
  silk.addColorStop(0.45, "#ffe7a6");
  silk.addColorStop(1, "#b67c22");
  pen.fillStyle = silk;
  pen.beginPath();
  pen.moveTo(-38, 26);
  pen.lineTo(-9, 26);
  pen.lineTo(-9, 172);
  pen.lineTo(-36, 171);
  pen.fill();
  pen.fillStyle = "#a87424";
  pen.beginPath();
  pen.moveTo(82, 24);
  pen.lineTo(95, 22);
  pen.lineTo(92, 163);
  pen.lineTo(80, 168);
  pen.fill();
  pen.restore();
}
function lid(pen: Pen, at: number) {
  pen.save();
  pen.translate(at, 0);
  // Its top, seen from a little above.
  const top = pen.createLinearGradient(-120, -20, 120, 10);
  top.addColorStop(0, "#f0605a");
  top.addColorStop(1, "#9e1c22");
  pen.fillStyle = top;
  pen.beginPath();
  pen.moveTo(-122, 4);
  pen.lineTo(-76, -22);
  pen.lineTo(124, -24);
  pen.lineTo(70, 4);
  pen.fill();
  const rim = pen.createLinearGradient(-122, 0, 70, 0);
  rim.addColorStop(0, "#da423c");
  rim.addColorStop(1, "#8d141b");
  pen.fillStyle = rim;
  pen.fillRect(-122, 4, 192, 32);
  pen.fillStyle = "#570a11";
  pen.beginPath();
  pen.moveTo(70, 4);
  pen.lineTo(124, -24);
  pen.lineTo(124, 6);
  pen.lineTo(70, 36);
  pen.fill();
  const silk = pen.createLinearGradient(-42, 0, -6, 0);
  silk.addColorStop(0, "#cf9631");
  silk.addColorStop(0.45, "#fff0bb");
  silk.addColorStop(1, "#ba8025");
  pen.fillStyle = silk;
  pen.fillRect(-40, 4, 32, 32);
  pen.beginPath();
  pen.moveTo(-40, 4);
  pen.lineTo(4, -23);
  pen.lineTo(36, -23);
  pen.lineTo(-8, 4);
  pen.fill();
  // The bow: two loops, two ends, a knot.
  for (const s of [-1, 1]) {
    const loop = pen.createLinearGradient(0, -80, 0, -10);
    loop.addColorStop(0, "#fff0bb");
    loop.addColorStop(1, "#b57a20");
    pen.fillStyle = loop;
    pen.beginPath();
    pen.moveTo(0, -18);
    pen.bezierCurveTo(s * 20, -76, s * 92, -84, s * 86, -44);
    pen.bezierCurveTo(s * 82, -14, s * 34, -12, 0, -18);
    pen.fill();
    pen.fillStyle = "#7c4f12";
    pen.beginPath();
    pen.moveTo(s * 14, -24);
    pen.bezierCurveTo(s * 32, -56, s * 72, -62, s * 68, -42);
    pen.bezierCurveTo(s * 62, -26, s * 34, -22, s * 14, -24);
    pen.fill();
    pen.fillStyle = "#e2ac48";
    pen.beginPath();
    pen.moveTo(s * 4, -16);
    pen.quadraticCurveTo(s * 36, -8, s * 62, 2);
    pen.lineTo(s * 50, 12);
    pen.quadraticCurveTo(s * 24, 0, 0, -10);
    pen.fill();
  }
  pen.fillStyle = "#ffe9a9";
  pen.beginPath();
  pen.ellipse(0, -19, 13, 11, 0, 0, TAU);
  pen.fill();
  pen.restore();
}
