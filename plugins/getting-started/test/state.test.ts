/**
 * The guide as it is kept in an account's preferences (src/server/state.ts).
 *
 * - Given a guide written, reading it back says the same, and the account's other preferences
 *   are as they were.
 * - Given nothing stored, or preferences that do not parse, there is no guide yet.
 * - Given a stored guide another version wrote, steps and an outcome this one does not know are
 *   left out, and a view it does not know is put away rather than opened on the user.
 */
import { describe, expect, it } from "vitest";
import { readState, writeState, type GuideState } from "../src/server/state";

function prefsOf(start: string | null) {
  let stored = start;
  return {
    get: () => stored,
    set: (_user: string, json: string) => {
      stored = json;
    },
    all: () => JSON.parse(stored ?? "{}") as Record<string, unknown>,
  };
}

describe("the stored guide", () => {
  it("reads back as written, beside the other preferences", () => {
    const prefs = prefsOf(JSON.stringify({ themeId: "modern" }));
    const guide: GuideState = {
      view: "folded",
      skipped: ["app"],
      done: { evolve: "2026-12-22T00:00:00.000Z" },
      outcome: "kept",
    };
    writeState(prefs, "ada", guide);
    expect(readState(prefs, "ada")).toEqual(guide);
    expect(prefs.all().themeId).toBe("modern");
  });

  it("is absent where there is none to read", () => {
    for (const stored of [null, "{}", "not json", "[]", '{"gettingStarted":"open"}']) {
      expect(readState(prefsOf(stored), "ada")).toBeNull();
    }
  });

  it("drops what this version does not know", () => {
    const stored = {
      view: "floating",
      skipped: ["app", "learn-to-fly"],
      done: { model: "2026-12-22T00:00:00.000Z", "learn-to-fly": "2026-12-22T00:00:00.000Z" },
      outcome: "sideways",
    };
    expect(readState(prefsOf(JSON.stringify({ gettingStarted: stored })), "ada")).toEqual({
      view: "closed",
      skipped: ["app"],
      done: { model: "2026-12-22T00:00:00.000Z" },
    });
  });
});
