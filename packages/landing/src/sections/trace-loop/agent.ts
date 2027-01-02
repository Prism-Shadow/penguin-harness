/**
 * The Agent: the penguin of the logo as a body with a thickness, inside a shell of points that
 * breathes and turns. Every version changes the body itself: the first is plain and grey, the
 * second has colour, light on its edges, a second wing and an orbit, the third shines, with three
 * wings, two orbits and a shell whose points are joined.
 */
import { mix } from "../../lib/easing";
import { BIRD, COAT, MARK_BOX, ORBIT, SHOULDER, TIPS, WING } from "./mark";
import type { Form, Palette } from "./palette";
import { TAU } from "./stage";
import type { Ctx } from "./stage";

const MIDDLE = MARK_BOX.x + MARK_BOX.size / 2;
const CENTRE = MARK_BOX.y + MARK_BOX.size / 2;
/** Its thickness, as a part of its size. */
const DEPTH = 0.075;

let parts: Record<"bird" | "coat" | "tips" | "orbit" | "wing", Path2D> | undefined;
const mark = () =>
  (parts ??= {
    bird: new Path2D(BIRD),
    coat: new Path2D(COAT),
    tips: new Path2D(TIPS),
    orbit: new Path2D(ORBIT),
    wing: new Path2D(WING),
  });

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const blend = (from: string, to: string, t: number) => {
  const [a, b] = [channels(from), channels(to)];
  return `rgb(${a.map((value, i) => Math.round(mix(value, b[i]!, t))).join(" ")})`;
};

/** How it looks at `level`: 1, 2, 3, and between them while it changes. */
function formAt(forms: Palette["forms"], level: number): Form {
  const at = Math.min(2, Math.max(0, level - 1));
  const from = Math.floor(at);
  if (at === from) return forms[from]!;
  const [a, b] = [forms[from]!, forms[from + 1]!];
  const pair = (key: "coat" | "belly" | "edge") =>
    [blend(a[key][0], b[key][0], at - from), blend(a[key][1], b[key][1], at - from)] as const;
  return {
    coat: pair("coat"),
    belly: pair("belly"),
    edge: pair("edge"),
    orbit: blend(a.orbit, b.orbit, at - from),
  };
}

/** How much of what comes with version `n` is there. */
const has = (level: number, n: number) => Math.min(1, Math.max(0, level - n + 1));

/** The penguin, `size` px wide as the logo's tile is, turned by `yaw` about its upright axis. */
function penguin(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  yaw: number,
  level: number,
  { forms, glow }: Palette,
  { sheets, beat = 0 }: { sheets: number; beat?: number },
) {
  const shape = mark();
  const { coat, belly, edge, orbit } = formAt(forms, level);
  const k = size / MARK_BOX.size;
  const depth = size * DEPTH;
  const shade = (
    [from, to]: readonly [string, string],
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    const fade = ctx.createLinearGradient(x0, y0, x1, y1);
    fade.addColorStop(0, from);
    fade.addColorStop(1, to);
    return fade;
  };
  const sheet = (near: number, draw: () => void) => {
    ctx.save();
    ctx.translate(x - Math.sin(yaw) * depth * near, y + Math.cos(yaw) * depth * near * 0.62);
    ctx.scale(k * Math.cos(yaw), k);
    ctx.translate(-MIDDLE, -CENTRE);
    draw();
    ctx.restore();
  };
  // The further wings of a later version, spread behind the first, and the light on its outline.
  sheet(-0.5, () => {
    for (const [n, turn, reach] of [
      [3, -1, 1.12],
      [2, -0.5, 1.08],
    ] as const) {
      const there = has(level, n);
      if (there === 0) continue;
      ctx.save();
      ctx.translate(SHOULDER.x, SHOULDER.y);
      ctx.rotate(turn * there + beat * 0.05 * n);
      ctx.scale(reach, reach);
      ctx.translate(-SHOULDER.x, -SHOULDER.y);
      const fade = ctx.createLinearGradient(440, 310, 640, 480);
      fade.addColorStop(0, `rgb(${glow} / ${0.95 * there})`);
      fade.addColorStop(1, `rgb(${glow} / ${0.35 * there})`);
      ctx.fillStyle = fade;
      ctx.fill(shape.wing);
      ctx.strokeStyle = edge[1];
      ctx.globalAlpha *= there;
      ctx.lineWidth = 7;
      ctx.stroke(shape.wing);
      ctx.restore();
    }
  });
  const shine = has(level, 2) * 0.16 + has(level, 3) * 0.3;
  if (shine > 0)
    sheet(0, () => {
      ctx.lineJoin = "round";
      ctx.strokeStyle = `rgb(${glow} / ${shine})`;
      ctx.lineWidth = 54;
      ctx.stroke(shape.bird);
    });
  for (let i = 0; i < sheets; i++)
    sheet(i / sheets - 0.5, () => {
      ctx.fillStyle = i < sheets - 2 ? edge[0] : edge[1];
      ctx.fill(shape.orbit);
      ctx.fill(shape.bird);
    });
  sheet(0.5, () => {
    ctx.fillStyle = orbit;
    ctx.fill(shape.orbit);
    ctx.fillStyle = shade(belly, 840, 400, 620, 860);
    ctx.fill(shape.bird);
    ctx.fillStyle = shade(coat, 430, 300, 700, 860);
    ctx.fill(shape.coat);
    ctx.fillStyle = orbit;
    ctx.fill(shape.tips);
  });
}

/** An orbit about the Agent: how it leans, how large it is, where its satellite starts. */
const ORBITS = [
  { lean: 1.2, roll: 0.42, radius: 0.62, start: 0.4 },
  { lean: 1.28, roll: -0.38, radius: 0.68, start: 2.6 },
] as const;

/** Points spread evenly over a ball; every version has more of them. */
const SHELL = Array.from({ length: 300 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 300;
  const ring = Math.sqrt(1 - y * y);
  const angle = i * 2.39996;
  return { x: Math.cos(angle) * ring, y, z: Math.sin(angle) * ring, order: (i * 0.7548777) % 1 };
});
/** The lines that join them in the third version. */
const LINKS = SHELL.flatMap((a, i) =>
  a.order > 0.5
    ? []
    : SHELL.flatMap((b, j) =>
        j > i && b.order <= 0.5 && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3
          ? [[i, j] as const]
          : [],
      ),
);
/** In front of its body there are none. */
const CLEAR = 0.8;

export interface Look {
  level: number;
  yaw: number;
  time: number;
  /** The light when a change goes in, and when the new form comes out. */
  flash: number;
}

export function paintAgent(
  ctx: Ctx,
  colours: Palette,
  x: number,
  y: number,
  size: number,
  { level, yaw, time, flash }: Look,
) {
  const { glow } = colours;
  const breath = Math.sin((time * TAU) / 4);
  const shell = size * (0.54 + 0.012 * breath);
  const [second, third] = [has(level, 2), has(level, 3)];

  // The light it stands in.
  const reach = size * 0.82;
  const strength = 0.12 + 0.16 * second + 0.14 * third;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, reach);
  halo.addColorStop(0, `rgb(${glow} / ${strength + 0.35 * flash})`);
  halo.addColorStop(0.6, `rgb(${glow} / ${strength * 0.4 + 0.18 * flash})`);
  halo.addColorStop(1, `rgb(${glow} / 0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);

  const turn = time * 0.35;
  const [ct, st] = [Math.cos(turn), Math.sin(turn)];
  // Seen from a little above.
  const seen = SHELL.map((point) => {
    const px = point.x * ct + point.z * st;
    const pz = point.z * ct - point.x * st;
    return { px, py: point.y * 0.94 + pz * 0.34, pz, order: point.order };
  });
  const share = 0.14 + 0.36 * second + 0.5 * third;
  const points = (front: boolean) => {
    if (third > 0) {
      ctx.beginPath();
      for (const [i, j] of LINKS) {
        const [a, b] = [seen[i]!, seen[j]!];
        if (a.pz > 0 !== front) continue;
        if (front && Math.hypot(a.px + b.px, a.py + b.py) < CLEAR * 2) continue;
        ctx.moveTo(x + a.px * shell, y + a.py * shell);
        ctx.lineTo(x + b.px * shell, y + b.py * shell);
      }
      ctx.strokeStyle = `rgb(${glow} / ${(front ? 0.5 : 0.2) * third})`;
      ctx.lineWidth = Math.max(0.6, size * 0.004);
      ctx.stroke();
    }
    // In four depths, so that each is one fill.
    for (let depth = front ? 2 : 0; depth < (front ? 4 : 2); depth++) {
      const near = (depth + 0.5) / 4;
      const r = size * (0.0045 + 0.0085 * near);
      ctx.beginPath();
      for (const { px, py, pz, order } of seen) {
        if (order > share || Math.min(3, Math.floor((pz + 1) * 2)) !== depth) continue;
        if (front && Math.hypot(px, py) < CLEAR) continue;
        const [sx, sy] = [x + px * shell, y + py * shell];
        ctx.moveTo(sx + r, sy);
        ctx.arc(sx, sy, r, 0, TAU);
      }
      ctx.fillStyle = `rgb(${glow} / ${0.2 + 0.75 * near * near})`;
      ctx.fill();
    }
  };
  const orbits = (front: boolean) => {
    ORBITS.forEach(({ lean, roll, radius, start }, i) => {
      const there = has(level, i + 2);
      if (there === 0) return;
      const [a, b] = [radius * size, radius * size * Math.cos(lean)];
      ctx.beginPath();
      // The lower half passes in front of the body.
      const from = front ? 0 : Math.PI;
      ctx.ellipse(x, y, a, b, roll, from, from + Math.PI * there);
      ctx.strokeStyle = `rgb(${glow} / ${front ? 0.95 : 0.35})`;
      ctx.lineWidth = Math.max(1, size * (front ? 0.013 : 0.008));
      ctx.stroke();
      const angle = (start + time * (0.9 - i * 0.18)) % TAU;
      if (angle < Math.PI !== front) return;
      const [ex, ey] = [Math.cos(angle) * a, Math.sin(angle) * b];
      const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
      ctx.fillStyle = `rgb(${glow} / ${there})`;
      ctx.beginPath();
      ctx.arc(x + ex * cr - ey * sr, y + ex * sr + ey * cr, size * 0.032, 0, TAU);
      ctx.fill();
    });
  };

  // The ball its points lie on, as thin as breath on a window.
  const ball = ctx.createRadialGradient(x - shell * 0.3, y - shell * 0.4, shell * 0.2, x, y, shell);
  ball.addColorStop(0, `rgb(${glow} / 0)`);
  ball.addColorStop(0.8, `rgb(${glow} / 0.05)`);
  ball.addColorStop(1, `rgb(${glow} / ${0.12 + 0.1 * second + 0.1 * third})`);
  ctx.fillStyle = ball;
  ctx.beginPath();
  ctx.arc(x, y, shell, 0, TAU);
  ctx.fill();

  points(false);
  orbits(false);
  penguin(ctx, x, y, size, yaw, level, colours, { sheets: 8, beat: Math.sin(time * 1.6) });
  orbits(true);
  points(true);
}

/** One of the Agents it sends out: the same body in its second form, smaller. */
export function paintHelper(
  ctx: Ctx,
  colours: Palette,
  x: number,
  y: number,
  size: number,
  yaw: number,
) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, size * 0.7);
  halo.addColorStop(0, `rgb(${colours.glow} / 0.34)`);
  halo.addColorStop(1, `rgb(${colours.glow} / 0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(x - size, y - size, size * 2, size * 2);
  penguin(ctx, x, y, size, yaw, 1.999, colours, { sheets: 5 });
}
