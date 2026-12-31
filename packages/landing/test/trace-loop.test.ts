/**
 * The RSI Loop's figure (src/sections/trace-loop/).
 *
 * - Given a visitor who scrolls through it, its beats come in their order, each stands still for a
 *   while to be read, the review of the Traces the longest, and scrolling back goes the same way.
 * - Given the evaluation it shows, v2 answers differently where v1 lost points and nowhere else,
 *   in either language: the picture would otherwise tell of an upgrade that was not earned.
 */
import { describe, expect, it } from "vitest";
import { casesFor } from "../src/sections/trace-loop/records";
import { BEATS, placeAt, STEP_OF, STEPS } from "../src/sections/trace-loop/scene";

const SCROLL = Array.from({ length: 401 }, (_, i) => placeAt(i / 400));
const stillAt = (beat: number) =>
  SCROLL.filter((place) => place.way === beat).length / SCROLL.length;

describe("the way through the steps", () => {
  it("begins with the first, ends with the last and never turns round", () => {
    expect(SCROLL[0]).toEqual({ beat: 0, way: 0 });
    expect(SCROLL.at(-1)).toEqual({ beat: BEATS.length - 1, way: BEATS.length - 1 });
    for (let i = 1; i < SCROLL.length; i++)
      expect(SCROLL[i]!.way).toBeGreaterThanOrEqual(SCROLL[i - 1]!.way);
  });

  it("stands still at every beat for a tenth of the way, and longest at the review", () => {
    const rest = STEPS.map(() => 0);
    BEATS.forEach((_, beat) => {
      expect(stillAt(beat)).toBeGreaterThan(0.1);
      rest[STEP_OF[beat]!]! += stillAt(beat);
    });
    expect(Math.max(...rest)).toBe(rest[STEPS.indexOf("review")]);
  });
});

describe.each(["zh", "en"] as const)("the evaluation (%s)", (locale) => {
  it("has v2 answer differently in the cases v1 lost points in, and in no other", () => {
    const cases = casesFor(locale);
    const changed = cases.map(({ runs }) => runs[1].at(-1)!.text !== runs[2].at(-1)!.text);
    expect(changed).toEqual(cases.map(({ lost }) => lost));
    expect(changed).toContain(true);
    expect(changed).toContain(false);
  });
});
