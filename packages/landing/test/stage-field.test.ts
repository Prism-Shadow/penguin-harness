/** The field of the home page's stage: what a slow device may leave out. */
import { describe, expect, it } from "vitest";
import { points } from "../src/sections/stage/field";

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
