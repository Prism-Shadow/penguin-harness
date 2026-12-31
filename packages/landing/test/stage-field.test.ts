/** The field of the home page's stage: what a slow device may leave out, and marks on the ring. */
import { describe, expect, it } from "vitest";
import { points } from "../src/sections/stage/field";
import { between, onRing, poseOf } from "../src/sections/stage/pose";
import type { Stance } from "../src/sections/stage/pose";

const facing: Stance = {
  x: 100,
  y: 50,
  radius: 40,
  spread: 0.4,
  open: 1,
  turn: 0,
  lean: 0,
  roll: 0,
};

describe("the points of the field", () => {
  it("keeps the whole ring, only thinner, when a quarter of them is drawn", () => {
    const orbits = 56;
    const all = points(orbits);
    const drawn = all.length / 4 / 4;
    const perOrbit = new Array<number>(orbits).fill(0);
    const perEighth = new Array<number>(8).fill(0);
    for (let i = 0; i < drawn; i++) {
      const turn = (all[i * 4]! / (Math.PI * 2)) % 1;
      perEighth[Math.floor(turn * 8)]! += 1;
      perOrbit[Math.floor(all[i * 4 + 1]! * orbits)]! += 1;
    }
    for (const count of perOrbit) expect(count).toBeGreaterThan((drawn / orbits) * 0.8);
    for (const count of perEighth) expect(count).toBeGreaterThan((drawn / 8) * 0.8);
  });
});

describe("a mark on the ring", () => {
  it("stands on the circle when the ring faces the reader", () => {
    const at = onRing(poseOf(facing), Math.PI / 2);
    expect(at.x).toBeCloseTo(100);
    expect(at.y).toBeCloseTo(90);
  });
  it("lies nearer to the middle at the far side of a ring that leans back", () => {
    const pose = poseOf({ ...facing, lean: 1 });
    const [far, near] = [onRing(pose, -Math.PI / 2), onRing(pose, Math.PI / 2)];
    expect(50 - far.y).toBeLessThan(near.y - 50);
  });
  it("is at home in both stances at the two ends of the way between them", () => {
    const to = { ...facing, x: 300, lean: 1 };
    expect(between(facing, to, 0)).toEqual(facing);
    expect(between(facing, to, 1)).toEqual(to);
  });
});
