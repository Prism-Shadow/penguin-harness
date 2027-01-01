/**
 * The RSI Loop's figure (src/sections/trace-loop/).
 *
 * - Given a visitor who scrolls through it, its beats come in their order, each stands still for a
 *   while to be read, the review of the Traces the longest, and scrolling back goes the same way.
 * - Given a stage of any size it is shown on, the ring, the Agent and the line under it lie on it.
 * - Given the evaluation it shows, v2 answers differently where v1 lost points and nowhere else,
 *   in either language: the picture would otherwise tell of an upgrade that was not earned.
 */
import { describe, expect, it } from "vitest";
import { casesFor } from "../src/sections/trace-loop/records";
import {
  AGENT,
  BEATS,
  cameraOn,
  onStage,
  placeAt,
  ringAngle,
  ringOn,
} from "../src/sections/trace-loop/scene";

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

  it("stands still at every beat to be read, and longest where the Traces are", () => {
    BEATS.forEach((_, beat) => expect(stillAt(beat)).toBeGreaterThan(0.05));
    const longest = BEATS.indexOf("read");
    BEATS.forEach((_, beat) => {
      if (beat !== longest) expect(stillAt(beat)).toBeLessThan(stillAt(longest));
    });
  });
});

describe.each([
  [1440, 760],
  [1180, 430],
  [1920, 820],
])("the ring on a stage of %i by %i", (width, height) => {
  it("lies on it with the Agent at its front, and room for the words above and below", () => {
    const ring = onStage(ringOn(width, height));
    const { fit } = cameraOn(width, height);
    for (let round = 0; round < 1; round += 0.01) {
      const { x } = ring(ringAngle(round));
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(width - 20);
    }
    expect(ring(ringAngle(0.5)).y).toBeGreaterThan(40);
    expect(ring(ringAngle(0)).y + (AGENT.height / 2) * fit).toBeLessThan(height - 45);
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
