/**
 * The palette's list as data (lib/palette/palette-view.ts): what stands at which height, which
 * rows are drawn for a scroll position, and where each key takes the highlight.
 */
import { describe, expect, it } from "vitest";
import {
  LIST_PAD_REM,
  ROW_REM,
  layOut,
  moveFrom,
  scrollFor,
  windowOf,
  type PaletteEntry,
} from "../src/lib/palette/palette-view";

const row = (id: string): PaletteEntry => ({
  kind: "row",
  item: { id, title: id, run: () => undefined },
  section: "s",
});
const heading = (label: string): PaletteEntry => ({ kind: "heading", id: label, label });

/** Two sections of two and three rows: entries 1, 2, 4, 5 and 6 are the rows. */
const two = layOut("k", "", [
  heading("a"),
  row("a1"),
  row("a2"),
  heading("b"),
  row("b1"),
  row("b2"),
  row("b3"),
]);
const fifty = layOut(
  "k",
  "",
  Array.from({ length: 50 }, (_, i) => row(`r${i}`)),
);

describe("the list's geometry", () => {
  it("draws the rows on screen and a couple either side, whatever the length of the list", () => {
    const top = windowOf(fifty, 0, 26);
    expect(top.from).toBe(0);
    expect(top.to).toBeGreaterThan(26 / ROW_REM);
    expect(top.to).toBeLessThan(17);
    const middle = windowOf(fifty, 20 * ROW_REM, 26);
    expect(middle.from).toBeLessThan(20);
    expect(middle.from).toBeGreaterThan(15);
    expect(middle.to - middle.from).toBeLessThan(19);
    expect(windowOf(fifty, fifty.height - 26, 26).to).toBe(50);
    expect(windowOf(layOut("k", "", []), 0, 26)).toEqual({ from: 0, to: 0 });
  });
});

describe("the highlight's moves", () => {
  it("steps over headings and loops at both ends", () => {
    expect(moveFrom(two, 2, "next", 5)).toBe(4);
    expect(moveFrom(two, 4, "previous", 5)).toBe(2);
    expect(moveFrom(two, 6, "next", 5)).toBe(1);
    expect(moveFrom(two, 1, "previous", 5)).toBe(6);
  });
});

describe("the scroll that brings a row on screen", () => {
  it("brings the next one in at the edge it came from", () => {
    const down = scrollFor(fifty, 20, 0, 26);
    expect(down + 26).toBeCloseTo(fifty.tops[20]! + ROW_REM + LIST_PAD_REM);
    const up = scrollFor(fifty, 5, 30, 26);
    expect(up).toBeCloseTo(fifty.tops[5]! - LIST_PAD_REM);
  });
});
