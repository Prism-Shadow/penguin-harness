/**
 * Merging what several machines answered (lib/session-merge.ts): counts are summed across the
 * sources that answered, never zeroed by one that did not; the merged rows are in activity
 * order, total, so equal timestamps do not reshuffle between refreshes.
 */
import { describe, expect, it } from "vitest";
import { mergeCounts, mostRecentFirst } from "../src/lib/session-merge";

describe("mergeCounts", () => {
  it("sums each category across the sources that reported", () => {
    expect(
      mergeCounts([
        { active: 2, background: 4, archived: 1 },
        { active: 3, background: 1, archived: 0 },
      ]),
    ).toEqual({ active: 5, background: 5, archived: 1 });
  });

  it("a source that could not answer contributes nothing — and nobody counting is not zero", () => {
    expect(mergeCounts([{ active: 2 }, undefined])).toEqual({ active: 2 });
    expect(mergeCounts([undefined, undefined])).toBeUndefined();
  });
});

describe("mostRecentFirst", () => {
  it("orders by last activity, not creation, then by id, so the order is total", () => {
    const rows = [
      {
        sessionId: "b",
        createdAt: "2026-01-03T00:00:00.000Z",
        lastActiveAt: "2026-01-04T00:00:00.000Z",
      },
      {
        sessionId: "a",
        createdAt: "2026-01-02T00:00:00.000Z",
        lastActiveAt: "2026-01-04T00:00:00.000Z",
      },
      // Created first, used last: it leads.
      {
        sessionId: "c",
        createdAt: "2026-01-01T00:00:00.000Z",
        lastActiveAt: "2026-01-05T00:00:00.000Z",
      },
    ];
    expect([...rows].sort(mostRecentFirst).map((r) => r.sessionId)).toEqual(["c", "b", "a"]);
    // The same input in another order lands the same way: equal stamps are not "stable
    // by source", they are decided.
    expect(
      [...rows]
        .reverse()
        .sort(mostRecentFirst)
        .map((r) => r.sessionId),
    ).toEqual(["c", "b", "a"]);
  });
});
