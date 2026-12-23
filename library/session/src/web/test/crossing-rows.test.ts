/**
 * Which rows are drawn over the others on their way to a new order (session-list/list-motion.tsx).
 */
import { describe, expect, it } from "vitest";

import { crossingRows, passesOver } from "../session-list/list-motion";

/** Rows by letter, 28 px each in the order given; all of them are 26 px tall. */
const placed = (rows: string) => new Map([...rows].map((id, i) => [id, i * 28]));
const crossing = (before: string, after: string) =>
  [...crossingRows(placed(before), [...after], 20)].sort().join("");

describe("crossingRows", () => {
  it("is the one that rises, not those that make room", () => {
    expect(crossing("abcde", "dabce")).toBe("d");
  });

  it("is the one that sinks, not those that close up", () => {
    expect(crossing("abcde", "bcdea")).toBe("a");
  });

  it("is each of several that rise at once", () => {
    expect(crossing("abcdefg", "gdabcef")).toBe("dg");
  });

  it("leaves out rows that came or went", () => {
    expect(crossing("abcd", "xdab")).toBe("d");
    expect(crossing("abc", "xabc")).toBe("");
    expect(crossing("", "abc")).toBe("");
  });

  it("is one of two that lie over each other as the order changes in mid-glide", () => {
    const tops = new Map([...placed("abc"), ["new", 31]]);
    expect([...crossingRows(tops, ["a", "b", "new", "c"], 20)]).toEqual(["new"]);
    expect([...crossingRows(tops, ["a", "b", "new", "c"])]).toEqual([]);
  });

  it("leaves no two rows that cross each other uncovered", () => {
    const after = "hbfacged";
    const covered = crossingRows(placed("abcdefgh"), [...after]);
    const open = [...after].filter((id) => !covered.has(id));
    expect(open).toEqual([...open].sort());
    expect(open).toHaveLength(3);
  });
});

describe("passesOver", () => {
  it("is a row that rises over the place another has come in at", () => {
    expect(passesOver(84, 0, 28)).toBe(true);
    expect(passesOver(0, 84, 28)).toBe(true);
  });

  it("is not the row that makes room, nor one that stays on its side", () => {
    expect(passesOver(28, 56, 28)).toBe(false);
    expect(passesOver(28.4, 56, 28)).toBe(false);
    expect(passesOver(56, 84, 28)).toBe(false);
  });
});
