/**
 * The RSI Loop's stage as numbers (src/lib/loop-story.ts).
 *
 * - Given a visitor who scrolls down, the job only ever gets further and the penguin only ever
 *   flies on; scrolled back, both go back the same way.
 * - Given the penguin at a stop, what happens at that stop happens there: no mark before the score,
 *   no lesson before the improvement, no upgrade before the question.
 * - Given any scroll and any ring, broken measures included, every position is a number.
 */
import { describe, expect, it } from "vitest";
import {
  ALL_BEATS,
  BEATS,
  beatsAt,
  flightPose,
  onRing,
  openAt,
  ringTransform,
  staged,
  stopAt,
  STOPS,
  turnAt,
} from "../src/lib/loop-story";

const SCROLL = Array.from({ length: 501 }, (_, i) => i / 500);

describe("the way round", () => {
  it("only goes forward, from the top of the ring back to it", () => {
    const turns = SCROLL.map(turnAt);
    expect(turns[0]).toBe(0);
    expect(turns.at(-1)).toBe(1);
    turns.slice(1).forEach((turn, i) => expect(turn).toBeGreaterThanOrEqual(turns[i]!));
  });

  it("never jumps", () => {
    const turns = SCROLL.map(turnAt);
    expect(Math.max(...turns.slice(1).map((turn, i) => turn - turns[i]!))).toBeLessThan(0.02);
  });

  it("rests at every stop it reaches", () => {
    for (let stop = 0; stop < STOPS; stop++) {
      const there = SCROLL.filter((p) => stopAt(p) === stop && turnAt(p) === stop / STOPS);
      expect(there.length / SCROLL.length).toBeGreaterThan(0.04);
    }
  });
});

describe("the job", () => {
  it("happens beat by beat, all of it by the end", () => {
    const beats = SCROLL.map(beatsAt);
    expect(beats[0]).toBe(0);
    expect(beats.at(-1)).toBe(ALL_BEATS);
    beats.slice(1).forEach((beat, i) => {
      expect(beat - beats[i]!).toBeGreaterThanOrEqual(0);
      expect(beat - beats[i]!).toBeLessThanOrEqual(1);
    });
  });

  it.each([
    ["try", 0],
    ["score", 1],
    ["improve", 2],
    ["retest", 3],
    ["better", 4],
  ] as const)("begins its “%s” with the penguin at stop %d", (beat, stop) => {
    const first = SCROLL.find((p) => beatsAt(p) > BEATS.indexOf(beat))!;
    expect(stopAt(first)).toBe(stop);
    expect(turnAt(first)).toBe(stop / STOPS);
  });
});

describe("the stage", () => {
  const track = (top: number) => staged({ top, height: 2250 }, 900, 57);

  it("runs from the bottom of the screen to where it is let go", () => {
    expect(track(900)).toBe(-1);
    expect(track(57)).toBeCloseTo(0);
    expect(track(900 - 2250)).toBe(1);
  });

  it("stands with the ring open before the job begins", () => {
    const begins = SCROLL.find((p) => beatsAt(p) > 0)!;
    expect(openAt(begins)).toBe(1);
    expect(openAt(-1)).toBe(0);
  });
});

describe("broken measures", () => {
  it("holds for a stage without a height", () => {
    for (const box of [
      { top: 0, height: 0 },
      { top: Number.NaN, height: Number.NaN },
    ]) {
      expect(Math.abs(staged(box, 0, 57))).toBeLessThanOrEqual(1);
    }
  });

  it.each([Number.NaN, -Infinity, Infinity, -3, 7])("gives sound numbers for %d", (value) => {
    const { x, y } = onRing(turnAt(value), value);
    const { face, bank } = flightPose(turnAt(value));
    for (const n of [beatsAt(value), stopAt(value), x, y, face, bank]) {
      expect(Number.isFinite(n)).toBe(true);
    }
    expect(ringTransform(value)).not.toMatch(/NaN|Infinity/);
  });
});

describe("the ring", () => {
  it("opens into a circle", () => {
    for (const turn of [0, 0.2, 0.45, 0.7]) {
      const { x, y } = onRing(turn, 1);
      expect(Math.hypot(x, y)).toBeCloseTo(1, 6);
    }
  });
});
