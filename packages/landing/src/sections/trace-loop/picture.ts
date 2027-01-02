/** Everything that is drawn once for a size and a theme, and the drawing of one moment with it. */
import { paintGround } from "./ground";
import { helperImages, paintLife, paintLit } from "./life";
import { see } from "./iso";
import type { Spot } from "./iso";
import { NIGHT, PAPER } from "./palette";
import { NAMES, tallPlan, widePlan } from "./plan";
import type { Name, Plan } from "./plan";
import { momentAt, scoresHigher } from "./time";
import type { Clock } from "./time";

/** Below this the loop stands upright. */
const WIDE = 720;

export interface Picture {
  plan: Plan;
  /** Draws the loop at a time, and says where the version is to be written. */
  draw: (clock: Clock) => Spot;
}

function sheet(canvas: HTMLCanvasElement, width: number, height: number, dpr: number) {
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** `ground` holds what never changes and `life` what does; null where nothing can be drawn. */
export function preparePicture(
  ground: HTMLCanvasElement,
  life: HTMLCanvasElement,
  dark: boolean,
): Picture | null {
  const [w, h] = [ground.clientWidth, ground.clientHeight];
  if (w === 0 || h === 0) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const colours = dark ? NIGHT : PAPER;
  const plan = w < WIDE ? tallPlan(w, h) : widePlan(w, h);
  const below = sheet(ground, w, h, dpr);
  const ctx = sheet(life, w, h, dpr);
  if (!below || !ctx) return null;
  paintGround(below, plan, colours);

  const { u } = plan.view;
  const [width, height] = [12.2 * u, 6.8 * u];
  const stations = Object.fromEntries(
    NAMES.map((name) => {
      const image = document.createElement("canvas");
      const on = sheet(image, width, height, dpr)!;
      const [cx, cy] = see(plan.view, ...plan.stops[name]);
      const [x, y] = [cx - width / 2, cy - 3.2 * u];
      on.translate(-x, -y);
      paintLit(on, plan, colours, name);
      return [name, { image, x, y }];
    }),
  ) as Record<Name, { image: HTMLCanvasElement; x: number; y: number }>;

  const helper = helperImages(plan, colours, dpr);
  const lit = (name: Name, strength: number) => {
    const { image, x, y } = stations[name];
    ctx.globalAlpha = strength;
    ctx.drawImage(image, x, y, width, height);
    ctx.globalAlpha = 1;
  };
  return {
    plan,
    draw: ({ t, round, version, time }) => {
      ctx.clearRect(0, 0, w, h);
      const moment = momentAt(t, scoresHigher(round));
      return paintLife(ctx, plan, colours, { moment, time, version, helper, lit });
    },
  };
}

/** The platform under a point of the picture, if there is one. */
export function stationAt({ view, stops, half }: Plan, x: number, y: number): Name | null {
  // Taken on the floor at the height of the platforms.
  const [a, b] = [(x - view.ox) / view.u, ((y - view.oy) / view.u + 0.5) * 2];
  const [fx, fy] = [(a + b) / 2, (b - a) / 2];
  const reach = half + 0.3;
  return (
    NAMES.find(
      (name) => Math.abs(fx - stops[name][0]) < reach && Math.abs(fy - stops[name][1]) < reach,
    ) ?? null
  );
}
