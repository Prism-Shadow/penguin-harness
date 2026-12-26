/**
 * The palette's list as data (lib/palette/palette-view.ts): what stands at which height, which
 * rows are drawn for a scroll position, and where each key takes the highlight.
 */
import { describe, expect, it } from "vitest";
import {
  HEADING_REM,
  LIST_PAD_REM,
  ROW_REM,
  layOut,
  moveFrom,
  rowHeight,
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
  it("stacks headings and rows, with a little room at both ends", () => {
    expect(two.tops[0]).toBe(LIST_PAD_REM);
    expect(two.tops[1]).toBe(LIST_PAD_REM + HEADING_REM);
    expect(two.tops[4]).toBe(LIST_PAD_REM + 2 * HEADING_REM + 2 * ROW_REM);
    expect(two.height).toBe(2 * LIST_PAD_REM + 2 * HEADING_REM + 5 * ROW_REM);
    expect(two.rows).toEqual([1, 2, 4, 5, 6]);
  });

  it("gives a finger 44 pixels a row at every text size, and never less than a pointer's row", () => {
    for (const rem of [14, 15, 16, 18]) expect(rowHeight(true, rem) * rem).toBeCloseTo(44);
    expect(rowHeight(true, 20)).toBe(ROW_REM);
    for (const rem of [14, 16, 20]) expect(rowHeight(false, rem)).toBe(ROW_REM);
  });

  it("stands everything by the row's own height", () => {
    const tall = layOut("k", "", two.entries, undefined, 2.75);
    expect(tall.tops[4]).toBe(LIST_PAD_REM + 2 * HEADING_REM + 2 * 2.75);
    expect(tall.height).toBe(2 * LIST_PAD_REM + 2 * HEADING_REM + 5 * 2.75);
    expect(windowOf(tall, 0, 7).to).toBeLessThan(windowOf(two, 0, 7).to + 1);
    // Its foot decides whether a row is in view: 13.25 rem, and the list's margin.
    expect(scrollFor(tall, 5, 0, 10)).toBeCloseTo(tall.tops[5]! + 2.75 + LIST_PAD_REM - 10);
  });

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

  it("goes to the true ends of the list, and a page at a time without looping", () => {
    expect(moveFrom(fifty, 0, "last", 10)).toBe(49);
    expect(moveFrom(fifty, 49, "first", 10)).toBe(0);
    expect(moveFrom(fifty, 0, "pageDown", 10)).toBe(10);
    expect(moveFrom(fifty, 45, "pageDown", 10)).toBe(49);
    expect(moveFrom(fifty, 49, "pageDown", 10)).toBe(49);
    expect(moveFrom(fifty, 4, "pageUp", 10)).toBe(0);
  });

  it("jumps between the sections", () => {
    expect(moveFrom(two, 1, "nextSection", 5)).toBe(4);
    expect(moveFrom(two, 5, "nextSection", 5)).toBe(6);
    expect(moveFrom(two, 5, "previousSection", 5)).toBe(1);
    expect(moveFrom(two, 2, "previousSection", 5)).toBe(1);
  });

  it("starts from the first row when nothing is lit, and stays nowhere in an empty list", () => {
    expect(moveFrom(two, -1, "next", 5)).toBe(1);
    expect(moveFrom(layOut("k", "", []), -1, "next", 5)).toBe(-1);
  });
});

describe("the scroll that brings a row on screen", () => {
  it("leaves a row in view where it is", () => {
    expect(scrollFor(fifty, 3, 0, 26)).toBe(0);
  });
  it("brings the next one in at the edge it came from", () => {
    const down = scrollFor(fifty, 20, 0, 26);
    expect(down + 26).toBeCloseTo(fifty.tops[20]! + ROW_REM + LIST_PAD_REM);
    const up = scrollFor(fifty, 5, 30, 26);
    expect(up).toBeCloseTo(fifty.tops[5]! - LIST_PAD_REM);
  });
  it("shows a section's heading with its first row, and the whole top for the first", () => {
    const list = layOut("k", "", [heading("a"), row("a1"), heading("b"), row("b1")]);
    expect(scrollFor(list, 3, 20, 4)).toBeCloseTo(list.tops[2]! - LIST_PAD_REM);
    expect(scrollFor(list, 1, 20, 4)).toBe(0);
  });
});
