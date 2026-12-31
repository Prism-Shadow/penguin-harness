/**
 * The film behind the racing game: one more version of the game with every sentence, there before
 * the film stands still again, on both layouts; and the next sentence only ever adds.
 */
import { describe, expect, it } from "vitest";
import { endOf, featuresOf, PARTS, versionAt } from "../src/sections/harness-os/story";

describe.each(["desktop", "phone"] as const)("the film on a %s", (layout) => {
  it("shows version n + 1 when part n has ended", () => {
    for (let part = 0; part < PARTS; part += 1) {
      expect(versionAt(endOf(part, layout), layout)).toBe(part + 1);
    }
  });
  it("never goes back a version", () => {
    let last = 0;
    for (let at = 0; at <= endOf(PARTS - 1, layout); at += 0.05) {
      expect(versionAt(at, layout)).toBeGreaterThanOrEqual(last);
      last = versionAt(at, layout);
    }
  });
});

it("begins without a game on a large screen, and with one on a phone", () => {
  expect(versionAt(0, "desktop")).toBe(0);
  expect(versionAt(0, "phone")).toBe(1);
});

it("keeps what earlier sentences added", () => {
  const count = (version: number) => Object.values(featuresOf(version)).filter(Boolean).length;
  expect([1, 2, 3, 4].map(count)).toEqual([0, 1, 2, 3]);
});
