/**
 * What the sidebar's list scrolls by to keep its place (session-list/hold-place.ts). Whether it then
 * looks still is the browser suite's (packages/web/e2e/sidebar-list.spec.mjs, sticky-heads.spec.mjs).
 */
import { describe, expect, it } from "vitest";

import { leastMove } from "../session-list/hold-place";

describe("leastMove", () => {
  it("is the change above when everything on screen went the same way", () => {
    expect(leastMove([31, 31, 31])).toBe(31);
    expect(leastMove([-62, -62])).toBe(-62);
  });

  it("does not count the one that went its own way", () => {
    expect(leastMove([-300, 31, 31])).toBe(31);
  });

  it("is nothing while something stays where it was, or nothing is there", () => {
    // One rose from the middle of the view: those above it went down, those below did not.
    expect(leastMove([31, 31, -93, 0, 0])).toBe(0);
    expect(leastMove([])).toBe(0);
  });
});
