/**
 * Verified fill: what a field holds after typing is exactly the text, something the page made of
 * it, or what it held before — the one outcome that means the typing did not land.
 */
import { describe, expect, it } from "vitest";
import { checkFill, reportedValue } from "../../src/server/fill-check.js";

describe("reading a field back after typing", () => {
  it("is exact when the field holds the text, give or take spacing", () => {
    expect(
      checkFill({ text: "headphones", before: "old", after: "headphones", replaced: true }),
    ).toBe("exact");
    expect(checkFill({ text: "a  b", before: "", after: "a b\n", replaced: true })).toBe("exact");
    // Typed where the caret was: the field ends with it.
    expect(
      checkFill({ text: " world", before: "hello", after: "hello world", replaced: false }),
    ).toBe("exact");
  });

  it("is changed when the page reformatted or cut it", () => {
    expect(
      checkFill({ text: "5550102030", before: "", after: "(555) 010-2030", replaced: true }),
    ).toBe("changed");
    expect(checkFill({ text: "abcdef", before: "", after: "abc", replaced: true })).toBe("changed");
  });

  it("is unchanged when the field holds what it held before", () => {
    expect(checkFill({ text: "other", before: "fixed", after: "fixed", replaced: true })).toBe(
      "unchanged",
    );
    expect(checkFill({ text: "x", before: undefined, after: "", replaced: true })).toBe("changed");
  });

  it("reports at most 200 characters of a value", () => {
    expect(reportedValue("short")).toBe("short");
    expect(reportedValue("x".repeat(500))).toBe(`${"x".repeat(200)}…`);
  });
});
