/**
 * The RSI Loop's figure (src/sections/trace-loop/).
 *
 * - Given a visitor who scrolls through it, the steps come in their order, each stands still for a
 *   while to be read, and scrolling back goes the same way.
 * - Given the evaluation it shows, v2 loses points nowhere v1 did, in either language: the picture
 *   would otherwise tell of an upgrade that was not earned.
 */
import { describe, expect, it } from "vitest";
import { casesFor } from "../src/sections/trace-loop/records";
import { placeAt, STEPS } from "../src/sections/trace-loop/scene";

const SCROLL = Array.from({ length: 401 }, (_, i) => placeAt(i / 400));

describe("the way through the steps", () => {
  it("begins with the first, ends with the last and never turns round", () => {
    expect(SCROLL[0]).toEqual({ step: 0, way: 0 });
    expect(SCROLL.at(-1)).toEqual({ step: STEPS.length - 1, way: STEPS.length - 1 });
    for (let i = 1; i < SCROLL.length; i++)
      expect(SCROLL[i]!.way).toBeGreaterThanOrEqual(SCROLL[i - 1]!.way);
  });

  it("stands still at every step for a tenth of the way", () => {
    STEPS.forEach((_, step) => {
      const still = SCROLL.filter((place) => place.way === step).length;
      expect(still / SCROLL.length).toBeGreaterThan(0.1);
    });
  });
});

describe.each(["zh", "en"] as const)("the evaluation (%s)", (locale) => {
  const lostIn = (version: 1 | 2) =>
    casesFor(locale)
      .filter(({ records }) => records[version].some((record) => record.lost))
      .map(({ name }) => name);

  it("shows where v1 lost points, and v2 with none lost", () => {
    const marked = casesFor(locale).filter(({ lost }) => lost);
    expect(marked.length).toBeGreaterThan(0);
    expect(lostIn(1)).toEqual(marked.map(({ name }) => name));
    expect(lostIn(2)).toEqual([]);
  });
});
