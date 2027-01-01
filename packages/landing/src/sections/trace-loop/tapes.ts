/**
 * Draws tapes that lie on a floor, seen in perspective, on a canvas. Every line of a tape is set
 * by the map that the projection is at its place, so that nothing depends on a browser's own 3D.
 */
import { clamp, smooth } from "../../lib/space";

export interface TapeLine {
  /** The record's type, in small letters before what it says. */
  kind?: string;
  text: string;
  /** Said by the user: in full light. */
  bright?: boolean;
  /** What was looked for. */
  marked?: boolean;
}

export interface Tape {
  /** Its left edge and its width on the floor. */
  x: number;
  width: number;
  lines: readonly TapeLine[];
  /** How many lines are still to come before its last one lies at the near end. */
  ahead: number;
  alpha: number;
  /** What hides its lines, px of the canvas: a lens has lines of its own. */
  under?: { x: number; y: number; width: number; height: number };
}

export interface TapeSize {
  length: number;
  row: number;
  font: number;
  /** Before the first letter of a line. */
  inset: number;
}

/** Where a point of the floor is on the canvas; z grows towards the reader, the tapes end at 0. */
export type Seen = (x: number, z: number) => { x: number; y: number };

/** How much of the way from the far end it takes a tape to come out of the dark. */
const FAR = 0.62;

function cut(ctx: CanvasRenderingContext2D, text: string, room: number) {
  if (ctx.measureText(text).width <= room) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > room) end--;
  return `${text.slice(0, end)}…`;
}

export function paintTapes(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  seen: Seen,
  tapes: readonly Tape[],
  { length, row, font, inset }: TapeSize,
) {
  const style = getComputedStyle(ctx.canvas);
  const sans = style.fontFamily;
  const mono = style.getPropertyValue("--font-mono") || "monospace";
  const colour = (name: string) => style.getPropertyValue(`--tape-${name}`);
  const [sheet, rim] = [colour("sheet"), colour("rim")];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const { x, width, lines, ahead, alpha, under } of tapes) {
    if (alpha < 0.01) continue;
    const outline = (from: number, to: number) => {
      const corners = [seen(x, from), seen(x + width, from), seen(x + width, to), seen(x, to)];
      ctx.beginPath();
      corners.forEach((corner, i) => ctx[i === 0 ? "moveTo" : "lineTo"](corner.x, corner.y));
      ctx.closePath();
    };
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A quiet tape dims its text, not its sheet: the ring behind must not run through the lines.
    ctx.globalAlpha = Math.min(1, alpha * 2.5);
    const light = ctx.createLinearGradient(0, seen(x, -length).y, 0, seen(x, 0).y);
    const edge = ctx.createLinearGradient(0, seen(x, -length).y, 0, seen(x, 0).y);
    light.addColorStop(0.05, `rgb(${sheet} / 0)`);
    light.addColorStop(FAR, `rgb(${sheet} / 0.96)`);
    edge.addColorStop(0.05, `rgb(${rim} / 0)`);
    edge.addColorStop(1, `rgb(${rim} / 0.32)`);
    outline(-length, 0);
    ctx.fillStyle = light;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.stroke();
    ctx.clip();
    if (under) {
      ctx.beginPath();
      ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.rect(under.x, under.y, under.width, under.height);
      ctx.clip("evenodd");
    }
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      const z = (ahead - (lines.length - 1 - i) - 0.5) * row;
      if (z > row || z < -length) return;
      ctx.globalAlpha = alpha * smooth(clamp((z + length) / (length * FAR)));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (line.marked) {
        outline(z - row / 2, z + row / 2);
        ctx.fillStyle = colour("mark");
        ctx.fill();
      }
      const [here, right] = [seen(x, z), seen(x + width, z)];
      const [behind, before] = [seen(x, z - row / 2), seen(x, z + row / 2)];
      ctx.transform(
        (right.x - here.x) / width,
        (right.y - here.y) / width,
        (before.x - behind.x) / row,
        (before.y - behind.y) / row,
        here.x,
        here.y,
      );
      let left = inset;
      if (line.kind) {
        ctx.font = `${font * 0.82}px ${mono}`;
        ctx.fillStyle = colour("kind");
        ctx.fillText(line.kind, left, 0);
        left += ctx.measureText(line.kind).width + font * 0.6;
      }
      ctx.font = `${font}px ${sans}`;
      ctx.fillStyle = colour(line.bright ? "bright" : "plain");
      const room = width - inset - left;
      if (room > font) ctx.fillText(cut(ctx, line.text, room), left, 0);
    });
    ctx.restore();
  }
}

/** Sizes the canvas to its box; says how many of its pixels one of the page's is. */
export function fitCanvas(canvas: HTMLCanvasElement): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [width, height] = [canvas.clientWidth * dpr, canvas.clientHeight * dpr].map(Math.round);
  if (canvas.width !== width) canvas.width = width!;
  if (canvas.height !== height) canvas.height = height!;
  return dpr;
}

/** How a record runs by: quickly at first, and to rest without a jolt. 1 is at rest. */
export const runAt = (elapsed: number, seconds: number) => {
  const t = clamp(elapsed / (seconds * 1000));
  return 1 - (1 - t) ** 3 * (1 + 3 * t * 0.4);
};
