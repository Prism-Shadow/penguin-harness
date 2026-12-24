/** Where the panel of the Harness Map finds room beside what is marked. */
import { describe, expect, it } from "vitest";
import { roomFor } from "../src/lib/map/room";

const view = { left: 0, right: 1000, top: 100, bottom: 900 };
const WIDTH = 300;
const at = (left: number, top: number, bottom = top + 20) => ({
  left,
  right: left + 100,
  top,
  bottom,
});

describe("the panel", () => {
  it("has a whole side when nothing is marked there", () => {
    expect(roomFor([], view, WIDTH)).toEqual({ side: "right", top: 100, height: 800 });
    expect(roomFor([at(850, 400)], view, WIDTH)).toMatchObject({ side: "left", height: 800 });
  });

  it("takes the highest stretch that hides nothing when both sides have marks", () => {
    const marked = [at(850, 480), at(20, 250)];
    const { side, top, height } = roomFor(marked, view, WIDTH);
    expect(side).toBe("left");
    for (const { top: from, bottom } of [marked[1]!])
      expect(top >= bottom || top + height <= from).toBe(true);
    expect(top + height).toBeLessThanOrEqual(view.bottom);
  });

  it("does not mind marks that are out of sight or in the middle", () => {
    expect(roomFor([at(850, 1200), at(450, 300)], view, WIDTH).height).toBe(800);
  });

  it("covers something rather than shrink to a slit", () => {
    const rows = [200, 350, 500, 650, 800].flatMap((y) => [at(20, y), at(850, y)]);
    expect(roomFor(rows, view, WIDTH).height).toBe(800);
  });
});
