/** The lines of the Harness Map's canvas. */
import { describe, expect, it } from "vitest";
import { roundedPath } from "../src/lib/map/route";

describe("a line", () => {
  it("runs straight between two points", () => {
    expect(
      roundedPath([
        [0, 0],
        [40, 0],
      ]),
    ).toBe("M0 0L40 0");
  });

  it("turns a corner in a curve, a smaller one where a side is short", () => {
    const corner = (side: number) =>
      roundedPath([
        [0, 0],
        [40, 0],
        [40, side],
      ]);
    expect(corner(40)).toBe("M0 0L30 0Q40 0 40 10L40 40");
    expect(corner(10)).toBe("M0 0L35 0Q40 0 40 5L40 10");
  });

  it("goes on where a point is given twice", () => {
    expect(
      roundedPath([
        [0, 0],
        [0, 0],
        [40, 0],
      ]),
    ).toBe("M0 0L40 0");
  });
});
