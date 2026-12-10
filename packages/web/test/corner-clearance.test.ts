/**
 * Where the bottom-right corner column stands so it never covers the composer
 * (lib/corner-clearance.ts).
 *
 * - Given a composer that reaches under the column's width, the column stands above the
 *   composer's top edge and is capped to the room left above it, under the title band.
 * - Given a composer that ends left of the column (a wide window), or one not laid out (hidden),
 *   the column keeps its ordinary place.
 * - At phone width the column spans the window, so any composer lifts it.
 */
import { describe, expect, it } from "vitest";
import { cornerPlaceClearOf } from "../src/lib/corner-clearance";

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  width: right - left,
  height: bottom - top,
});

// 16px root: the column is 384px wide, 16px in from the right and bottom edges.
const VIEW_1024 = { width: 1024, height: 768, rem: 16, top: 16 };

describe("the corner column's place", () => {
  it("stands above a composer that reaches under it, capped to the room above", () => {
    // The column covers x 624–1008; this composer runs to x 700 and starts at y 470.
    expect(cornerPlaceClearOf([box(330, 470, 700, 750)], VIEW_1024)).toEqual({
      bottom: 768 - 470 + 8,
      maxHeight: 470 - 8 - 16,
    });
    // Under the desktop title band, the cap leaves the band's room too.
    expect(cornerPlaceClearOf([box(330, 470, 700, 750)], { ...VIEW_1024, top: 56 })).toEqual({
      bottom: 306,
      maxHeight: 406,
    });
  });

  it("keeps its ordinary place beside a composer that ends left of it, or one not laid out", () => {
    const wide = { width: 1440, height: 900, rem: 16, top: 16 };
    expect(cornerPlaceClearOf([box(470, 620, 845, 880)], wide)).toBeNull();
    expect(cornerPlaceClearOf([box(0, 0, 0, 0)], VIEW_1024)).toBeNull();
    expect(cornerPlaceClearOf([], VIEW_1024)).toBeNull();
  });

  it("is lifted by any composer at phone width, where it spans the window", () => {
    const phone = { width: 390, height: 844, rem: 16, top: 16 };
    expect(cornerPlaceClearOf([box(8, 700, 120, 836)], phone)?.bottom).toBe(844 - 700 + 8);
  });
});
