/**
 * The download list's whole-row fit (overlays/download-panel/whole-rows.ts).
 *
 * - Every row takes the tallest row's height, its padding and divider included.
 * - With room to spare the list shows three rows; a smaller cap shows fewer, whole ones; never
 *   fewer than one, never more than there are.
 * - Before anything is laid out there is no fit.
 */
import { describe, expect, it } from "vitest";
import { fitWholeRows } from "../src/components/overlays/download-panel/whole-rows";

describe("the download list's whole rows", () => {
  it("gives every row the tallest one's height and shows three when there is room", () => {
    const fit = fitWholeRows({ bodies: [40, 58.4, 40, 58.4, 40], pad: 17, chrome: 60, cap: 600 });
    expect(fit).toEqual({ row: 76, shown: 3 });
  });

  it("shows only the whole rows that fit under a smaller cap", () => {
    const fit = fitWholeRows({ bodies: [58, 58, 58, 58], pad: 18, chrome: 80, cap: 240 });
    // 160px of list holds two 76px rows, not two and a tenth.
    expect(fit).toEqual({ row: 76, shown: 2 });
  });

  it("keeps one row however tight the cap, and no more rows than the list has", () => {
    expect(fitWholeRows({ bodies: [58, 58], pad: 18, chrome: 80, cap: 50 })?.shown).toBe(1);
    expect(fitWholeRows({ bodies: [58, 58], pad: 18, chrome: 80, cap: 900 })?.shown).toBe(2);
  });

  it("has no fit before the rows are laid out", () => {
    expect(fitWholeRows({ bodies: [0, 0], pad: 17, chrome: 60, cap: 600 })).toBeNull();
    expect(fitWholeRows({ bodies: [], pad: 17, chrome: 60, cap: 600 })).toBeNull();
  });
});
