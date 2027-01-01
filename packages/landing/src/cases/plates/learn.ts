/**
 * How the three networks learn: from a picture whose plate is known, what was wrong is carried back
 * through them, and their weights take a small step the other way.
 */
import { LETTERS } from "./glyphs";
import type { Net } from "./net";
import { HEIGHT, shoot, WIDTH } from "./picture";
import type { Scene } from "./picture";
import { beside, cells, closeUp, greyOf, shrink, softmax } from "./read";
import type { Reader } from "./read";

/** One picture: adds to the networks' gradients, and says how wrong each was. */
export function lesson(reader: Reader, scene: Scene, random: () => number): number[] {
  const shot = shoot(scene);
  shot.draw(HEIGHT);
  const grey = greyOf(shot.rgb);

  // The corners: pulled to the right place, and sharpened to one spot.
  const { finder, closer, namer } = reader;
  const maps = finder.forward(shrink(grey));
  const [, h, w] = finder.stages.at(-1)!.to;
  const error = new Float32Array(maps.length);
  let off = 0;
  for (let c = 0; c < 4; c++) {
    const share = softmax(maps.subarray(c * h * w, (c + 1) * h * w));
    const tx = shot.corners[c * 2]! * w - 0.5;
    const ty = shot.corners[c * 2 + 1]! * h - 0.5;
    let x = 0;
    let y = 0;
    share.forEach((s, i) => {
      x += s * (i % w);
      y += s * ((i / w) | 0);
    });
    const ex = Math.max(-1, Math.min(1, x - tx));
    const ey = Math.max(-1, Math.min(1, y - ty));
    off += Math.hypot(x - tx, y - ty) / 4;
    share.forEach((s, i) => {
      const gx = i % w;
      const gy = (i / w) | 0;
      const goal = Math.max(0, 1 - Math.abs(gx - tx)) * Math.max(0, 1 - Math.abs(gy - ty));
      error[c * h * w + i] = s * (ex * (gx - x) + ey * (gy - y)) + 0.15 * (s - goal);
    });
  }
  finder.backward(error);

  // The closer look starts from corners that are wrong, as the first network leaves them.
  const wide = shot.corners[2]! - shot.corners[0]!;
  const shaken = (by: number) => shot.corners.map((v) => v + (random() + random() - 1) * wide * by);
  const guess = shaken(random() < 0.5 ? 0.09 : 0.03);
  const goal = beside(guess, shot.corners);
  let near = 0;
  for (let c = 0; c < 4; c++) {
    const said = closer.forward(closeUp(grey, guess, c));
    const pull = said.map((v, i) => v - goal[c * 2 + i]!);
    for (const e of pull) near += Math.abs(e) / 8;
    closer.backward(pull.map((e) => Math.max(-1, Math.min(1, e))));
  }

  // The letters, cut out a little beside their place, as the closer look will leave them.
  let wrong = 0;
  cells(grey, shaken(0.016)).forEach((cell, n) => {
    const share = softmax(namer.forward(cell));
    const truth = LETTERS.indexOf(scene.text[n]!);
    wrong -= Math.log(share[truth]! + 1e-9) / scene.text.length;
    share[truth]! -= 1;
    namer.backward(share);
  });
  return [off * (WIDTH / w), near, wrong];
}

/** Takes the steps, each weight at a pace of its own (Adam). */
export class Steps {
  private readonly mean: Float32Array;
  private readonly square: Float32Array;
  private n = 0;
  private readonly params: Float32Array;

  constructor(net: Pick<Net, "params">) {
    this.params = net.params;
    this.mean = new Float32Array(net.params.length);
    this.square = new Float32Array(net.params.length);
  }

  take(grads: Float32Array, count: number, pace: number) {
    this.n++;
    const a = 1 - 0.9 ** this.n;
    const b = 1 - 0.999 ** this.n;
    for (let i = 0; i < grads.length; i++) {
      const g = grads[i]! / count;
      this.mean[i] = 0.9 * this.mean[i]! + 0.1 * g;
      this.square[i] = 0.999 * this.square[i]! + 0.001 * g * g;
      this.params[i]! -= (pace * (this.mean[i]! / a)) / (Math.sqrt(this.square[i]! / b) + 1e-8);
    }
  }
}
