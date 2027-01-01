/**
 * The plate reader of the use cases, as the page runs it.
 *
 * - Given a picture on the wall, both versions of the model read here what the report says they
 *   read in the test, so what the page shows is what its model does.
 * - Given a plate of the visitor's own by day, the second version reads it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HEIGHT, sceneOf, shoot } from "../src/cases/plates/picture";
import type { Scene } from "../src/cases/plates/picture";
import { greyOf, Reader } from "../src/cases/plates/read";
import { REPORT } from "../src/cases/plates/report";

const readers = ["v1", "v2"].map((name) =>
  Reader.from(
    new Uint8Array(
      readFileSync(new URL(`../src/cases/plates/assets/${name}.bin`, import.meta.url)),
    ),
  ),
);
const readingsOf = (scene: Scene) => {
  const shot = shoot(scene);
  shot.draw(HEIGHT);
  const grey = greyOf(shot.rgb);
  return readers.map((reader) => reader.read(grey).text);
};

describe("the plate reader", () => {
  it("reads the pictures on the wall as its report says", () => {
    for (const { kind, seed, reads } of REPORT.wall)
      expect(readingsOf(sceneOf(kind, seed))).toEqual(reads.map(({ text }) => text));
  });

  it("reads a visitor's own plates", () => {
    for (const [i, text] of ["AB12345", "XYZ7890", "88K66MN"].entries())
      expect(readingsOf({ ...sceneOf("day", 3_100_000_000 + i), text })[1]).toBe(text);
  });
});
