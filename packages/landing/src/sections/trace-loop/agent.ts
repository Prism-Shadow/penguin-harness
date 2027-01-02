/**
 * The Agent: the penguin of the logo as a body with a thickness, inside a shell of points that
 * breathes and turns. Every version it comes to adds an orbit and makes the shell denser.
 */
import { BIRD, COAT, MARK_BOX, ORBIT, TIPS } from "./mark";
import type { Palette } from "./palette";

const TAU = Math.PI * 2;
const MIDDLE = MARK_BOX.x + MARK_BOX.size / 2;
const CENTRE = MARK_BOX.y + MARK_BOX.size / 2;
/** Its thickness, as a part of its size, and in how many sheets it is drawn. */
const DEPTH = 0.075;

let parts: Record<"bird" | "coat" | "tips" | "orbit", Path2D> | undefined;
const mark = () =>
  (parts ??= {
    bird: new Path2D(BIRD),
    coat: new Path2D(COAT),
    tips: new Path2D(TIPS),
    orbit: new Path2D(ORBIT),
  });

/** The penguin, `size` px wide as the logo's tile is, turned by `yaw` about its upright axis. */
function penguin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  yaw: number,
  { coat, belly, edge, orbit }: Palette,
  sheets: number,
) {
  const shape = mark();
  const k = size / MARK_BOX.size;
  const depth = size * DEPTH;
  const shade = (from: string, to: string, x0: number, y0: number, x1: number, y1: number) => {
    const fade = ctx.createLinearGradient(x0, y0, x1, y1);
    fade.addColorStop(0, from);
    fade.addColorStop(1, to);
    return fade;
  };
  for (let i = 0; i <= sheets; i++) {
    const near = i / sheets - 0.5;
    ctx.save();
    ctx.translate(x - Math.sin(yaw) * depth * near, y + Math.cos(yaw) * depth * near * 0.62);
    ctx.scale(k * Math.cos(yaw), k);
    ctx.translate(-MIDDLE, -CENTRE);
    if (i < sheets) {
      ctx.fillStyle = i < sheets - 2 ? edge[0] : edge[1];
      ctx.fill(shape.orbit);
      ctx.fill(shape.bird);
    } else {
      ctx.fillStyle = orbit;
      ctx.fill(shape.orbit);
      ctx.fillStyle = shade(belly[0], belly[1], 840, 400, 620, 860);
      ctx.fill(shape.bird);
      ctx.fillStyle = shade(coat[0], coat[1], 430, 300, 700, 860);
      ctx.fill(shape.coat);
      ctx.fillStyle = orbit;
      ctx.fill(shape.tips);
    }
    ctx.restore();
  }
}

/** An orbit about the Agent: how it leans, how large it is, where its satellite starts. */
const ORBITS = [
  { lean: 1.2, roll: 0.42, radius: 0.62, start: 0.4 },
  { lean: 1.28, roll: -0.38, radius: 0.68, start: 2.6 },
  { lean: 1.36, roll: 0.04, radius: 0.74, start: 4.4 },
] as const;

/** Points spread evenly over a ball. */
const SHELL = Array.from({ length: 340 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 340;
  const ring = Math.sqrt(1 - y * y);
  const angle = i * 2.39996;
  return { x: Math.cos(angle) * ring, y, z: Math.sin(angle) * ring, order: (i * 0.7548777) % 1 };
});

export interface Look {
  /** 1, 2, 3 and between them while it grows. */
  level: number;
  yaw: number;
  time: number;
  /** Something it carries: what the sources gave, and the cause. */
  known: number;
  cause: number;
  /** The flash when a change goes in. */
  flash: number;
}

export function paintAgent(
  ctx: CanvasRenderingContext2D,
  colours: Palette,
  x: number,
  y: number,
  size: number,
  { level, yaw, time, known, cause, flash }: Look,
) {
  const { glow, alarm } = colours;
  const breath = Math.sin((time * TAU) / 4);
  const cy = y + breath * size * 0.012;
  const shell = size * (0.54 + 0.012 * breath);

  // The light it stands in.
  const halo = ctx.createRadialGradient(x, cy, 0, x, cy, size * 0.78);
  halo.addColorStop(0, `rgb(${glow} / ${0.3 + 0.35 * flash})`);
  halo.addColorStop(0.55, `rgb(${glow} / ${0.1 + 0.15 * flash})`);
  halo.addColorStop(1, `rgb(${glow} / 0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(x - size, cy - size, size * 2, size * 2);

  const turn = time * 0.35;
  const [ct, st] = [Math.cos(turn), Math.sin(turn)];
  const share = 0.34 + 0.28 * (level - 1) + 0.1 * known;
  const points = (front: boolean) => {
    for (const point of SHELL) {
      if (point.order > share) continue;
      const px = point.x * ct + point.z * st;
      const pz = point.z * ct - point.x * st;
      if (pz > 0 !== front) continue;
      // Seen from a little above.
      const py = point.y * 0.94 + pz * 0.34;
      // None of them lies on its face.
      if (front && Math.hypot(px, py) < 0.78) continue;
      const near = (pz + 1) / 2;
      ctx.fillStyle = `rgb(${glow} / ${(0.16 + 0.74 * near * near).toFixed(3)})`;
      const r = size * (0.0045 + 0.0075 * near);
      ctx.beginPath();
      ctx.arc(x + px * shell, cy + py * shell, r, 0, TAU);
      ctx.fill();
    }
  };
  const orbits = (front: boolean) => {
    ORBITS.forEach(({ lean, roll, radius, start }, i) => {
      const there = Math.min(1, Math.max(0, level - 1 - i));
      if (there === 0) return;
      const [a, b] = [radius * size, radius * size * Math.cos(lean)];
      const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
      const at = (angle: number) => {
        const [ex, ey] = [Math.cos(angle) * a, Math.sin(angle) * b];
        return [x + ex * cr - ey * sr, cy + ex * sr + ey * cr] as const;
      };
      ctx.beginPath();
      // The lower half passes in front of the body.
      ctx.ellipse(x, cy, a, b, roll, front ? 0 : Math.PI, (front ? Math.PI : TAU) * there);
      ctx.strokeStyle = `rgb(${glow} / ${front ? 0.95 : 0.35})`;
      ctx.lineWidth = Math.max(1, size * (front ? 0.014 : 0.008));
      ctx.stroke();
      const angle = (start + time * (0.9 - i * 0.18)) % TAU;
      if (angle < Math.PI === front) {
        const [sx, sy] = at(angle);
        ctx.fillStyle = `rgb(${glow} / ${there})`;
        ctx.beginPath();
        ctx.arc(sx, sy, size * 0.032, 0, TAU);
        ctx.fill();
      }
    });
  };

  // The ball its points lie on, as thin as breath on a window.
  const ball = ctx.createRadialGradient(
    x - shell * 0.3,
    cy - shell * 0.4,
    shell * 0.2,
    x,
    cy,
    shell,
  );
  ball.addColorStop(0, `rgb(${glow} / 0)`);
  ball.addColorStop(0.8, `rgb(${glow} / 0.05)`);
  ball.addColorStop(1, `rgb(${glow} / 0.22)`);
  ctx.fillStyle = ball;
  ctx.beginPath();
  ctx.arc(x, cy, shell, 0, TAU);
  ctx.fill();

  points(false);
  orbits(false);
  penguin(ctx, x, cy, size, yaw, colours, 10);
  orbits(true);
  points(true);

  if (cause > 0) {
    const angle = 0.9 + time * 0.8;
    const [bx, by] = [x + Math.cos(angle) * size * 0.46, cy + size * 0.2 + Math.sin(angle) * 8];
    const light = ctx.createRadialGradient(bx, by, 0, bx, by, size * 0.13);
    light.addColorStop(0, `rgb(${alarm} / ${0.55 * cause})`);
    light.addColorStop(1, `rgb(${alarm} / 0)`);
    ctx.fillStyle = light;
    ctx.fillRect(bx - size, by - size, size * 2, size * 2);
    ctx.fillStyle = `rgb(${alarm} / ${cause})`;
    ctx.beginPath();
    ctx.arc(bx, by, size * 0.036, 0, TAU);
    ctx.fill();
  }
}

/** One of the Agents it sends out: the same body, smaller, with a shell of its own light. */
export function paintHelper(
  ctx: CanvasRenderingContext2D,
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
  penguin(ctx, x, y, size, yaw, colours, 5);
}
