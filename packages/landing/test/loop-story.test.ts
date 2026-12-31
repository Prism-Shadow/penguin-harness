/**
 * The RSI Loop's stage as numbers (src/lib/loop-story.ts).
 *
 * - Given a visitor who scrolls down, the job only ever gets further and the penguin only ever
 *   flies on; scrolled back, both go back the same way.
 * - Given the penguin at a stop, what happens at that stop happens there: no mark before the score,
 *   no lesson before the improvement, no upgrade before the question.
 * - Given any scroll broken measures included, every position is a number.
 */
import { describe, expect, it } from "vitest";
import {
  ALL_BEATS,
  BEATS,
  beatsAt,
  band,
  legsAt,
  openAt,
  poseAt,
  staged,
  stopAt,
  stopOf,
  STOPS,
  turnAt,
} from "../src/lib/loop-story";

const SCROLL = Array.from({ length: 501 }, (_, i) => i / 500);

describe("the way round", () => {
  it("only goes forward, from the start back to it", () => {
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

describe("told by the clock instead of the scroll", () => {
  it("each beat belongs to the stop it happens at", () => {
    SCROLL.forEach((p) => {
      if (beatsAt(p) < ALL_BEATS) expect(stopOf(beatsAt(p))).toBe(stopAt(p));
    });
  });
});

describe("the stage", () => {
  const track = (top: number) => staged({ top, height: 2250 }, 900, 57);

  it("runs from the bottom of the screen to where it is let go", () => {
    expect(track(900)).toBe(-1);
    expect(track(57)).toBeCloseTo(0);
    expect(track(900 - 2250)).toBe(1);
  });

  it("stands with the orbit open before the job begins", () => {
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
    const { x, y, face, bank, scale } = poseAt(turnAt(value));
    const legs = legsAt(turnAt(value));
    for (const n of [beatsAt(value), stopAt(value), openAt(value), x, y, face, bank, scale]) {
      expect(Number.isFinite(n)).toBe(true);
    }
    expect(legs.every((leg) => leg >= 0 && leg <= 1)).toBe(true);
  });
});

describe("the orbit", () => {
  const poses = SCROLL.map((p) => poseAt(turnAt(p)));

  it("ends where it began", () => {
    expect(poses.at(-1)!.x).toBeCloseTo(poses[0]!.x, 6);
    expect(poses.at(-1)!.y).toBeCloseTo(poses[0]!.y, 6);
  });

  it("lets the penguin change sides only at the far left and right, past the cards", () => {
    poses.slice(1).forEach((pose, i) => {
      if (pose.front !== poses[i]!.front) expect(Math.abs(pose.x)).toBeGreaterThan(0.98);
    });
  });

  it("has the penguin look where it flies, once it has turned round", () => {
    const flying = poses.filter((_, i) => {
      const turn = turnAt(SCROLL[i]!) * STOPS;
      return turn > 0.3 && turn < STOPS - 1;
    });
    flying.slice(1).forEach((pose, i) => {
      const moved = pose.x - flying[i]!.x;
      if (Math.abs(moved) > 1e-4 && Math.abs(pose.face) > 0.5) {
        expect(Math.sign(pose.face)).toBe(Math.sign(moved));
      }
    });
  });

  it("is drawn as closed shapes of real numbers", () => {
    expect(band(20, 98)).toMatch(/^M[-\d. L]+Z$/);
  });
});
