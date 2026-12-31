/** The home page's scroll kit (src/lib/flight): progress, the penguin's way, words of a heading. */
import { describe, expect, it } from "vitest";
import { wordsOf } from "../src/lib/flight/focus-heading";
import { entering, passing, pinned } from "../src/lib/flight/progress";
import { flown, glide, handOver, leanOn, pointOn } from "../src/lib/flight/route";

const SCREEN = 900;

describe("a section's progress", () => {
  it("passing runs from its first line coming in to its last line going out", () => {
    expect(passing({ top: SCREEN, height: 600 }, SCREEN)).toBe(0);
    expect(passing({ top: 150, height: 600 }, SCREEN)).toBeCloseTo(0.5);
    expect(passing({ top: -600, height: 600 }, SCREEN)).toBe(1);
  });

  it("entering ends where it is told to", () => {
    expect(entering(0.5)({ top: SCREEN, height: 600 }, SCREEN)).toBe(0);
    expect(entering(0.5)({ top: SCREEN / 2, height: 600 }, SCREEN)).toBe(1);
  });

  it("pinned runs while the stage in a tall track holds, and not before or after", () => {
    const height = SCREEN * 3;
    expect(pinned({ top: 200, height }, SCREEN)).toBe(0);
    expect(pinned({ top: -SCREEN, height }, SCREEN)).toBeCloseTo(0.5);
    expect(pinned({ top: -SCREEN * 2.4, height }, SCREEN)).toBe(1);
  });
});

describe("the penguin's way", () => {
  const place = { x: 640, y: 560 };

  it("ends on the landing place, level", () => {
    for (const route of [glide(place, 200, 100), handOver({ x: 900, y: 200 }, place, 120)]) {
      expect(pointOn(route, 1)).toEqual(place);
      expect(leanOn(route, 1)).toBe(0);
    }
  });

  it("glides in from off screen, always to the right, never below where it lands", () => {
    const route = glide(place, 200, 100);
    expect(pointOn(route, 0).x).toBeLessThan(0);
    for (let t = 0; t < 1; t += 0.05) {
      expect(pointOn(route, t + 0.05).x).toBeGreaterThan(pointOn(route, t).x);
      expect(pointOn(route, t).y).toBeLessThanOrEqual(place.y);
    }
  });

  it("has landed when the place stands where asked, or when the page ends before that", () => {
    expect(flown(SCREEN, SCREEN, 0.6, 5000)).toBe(0);
    expect(flown(SCREEN * 0.6, SCREEN, 0.6, 5000)).toBe(1);
    expect(flown(SCREEN * 0.8, SCREEN, 0.6, 0)).toBe(1);
  });
});

describe("a heading that comes into focus", () => {
  it.each(["深度适配各家模型和消息软件，Agent 始终是同一个。", "Say it, and the app is there."])(
    "keeps its text: %s",
    (text) => {
      expect(wordsOf(text).join("")).toBe(text);
      expect(wordsOf(text).length).toBeGreaterThan(3);
    },
  );
});
