/**
 * The agent pointer's plan: it lands inside the inner part of the element, takes a curved path
 * of a bounded number of steps whose progress only ever moves forward, over a time that grows
 * with distance and shrinks with the target's size, and the same seed always gives the same
 * motion. Wheel scrolls add up to exactly what was asked.
 */
import { describe, expect, it } from "vitest";
import {
  landingPoint,
  minimumJerk,
  motionDuration,
  pointerPath,
  pressTiming,
  seededRng,
  stepCount,
  wheelSteps,
} from "../../src/server/pointer-path.js";

const total = (steps: { delayMs: number }[]) => steps.reduce((sum, s) => sum + s.delayMs, 0);

describe("the landing point", () => {
  it("falls inside the inner 60% of the element, wherever the randomness takes it", () => {
    const box = { x: 100, y: 200, width: 50, height: 20 };
    const rng = seededRng(1);
    for (let i = 0; i < 500; i++) {
      const p = landingPoint(box, rng);
      expect(p.x).toBeGreaterThanOrEqual(110);
      expect(p.x).toBeLessThanOrEqual(140);
      expect(p.y).toBeGreaterThanOrEqual(204);
      expect(p.y).toBeLessThanOrEqual(216);
    }
  });
});

describe("the path", () => {
  it("ends exactly on the target and takes 8 to 25 steps, more for longer moves", () => {
    const rng = seededRng(2);
    const from = { x: 0, y: 0 };
    const short = pointerPath(from, { x: 30, y: 0 }, 40, rng);
    const long = pointerPath(from, { x: 2000, y: 900 }, 40, rng);
    const middle = pointerPath(from, { x: 400, y: 0 }, 40, rng);
    expect(short).toHaveLength(8);
    expect(long).toHaveLength(25);
    expect(middle).toHaveLength(16);
    expect(short.at(-1)).toMatchObject({ x: 30, y: 0 });
    expect(long.at(-1)).toMatchObject({ x: 2000, y: 900 });
    expect(middle.at(-1)).toMatchObject({ x: 400, y: 0 });
    expect(stepCount(0)).toBe(8);
    expect(stepCount(10_000)).toBe(25);
  });

  it("curves off the straight line, by no more than 30% of the distance", () => {
    const rng = seededRng(3);
    let curved = 0;
    for (let i = 0; i < 50; i++) {
      const path = pointerPath({ x: 0, y: 0 }, { x: 500, y: 0 }, 50, rng);
      const offsets = path.map((p) => Math.abs(p.y));
      const widest = Math.max(...offsets);
      expect(widest).toBeLessThanOrEqual(0.3 * 500);
      if (widest > 0.05 * 500) curved += 1;
    }
    expect(curved).toBe(50);
  });

  it("only ever moves forward along the way, slow at the ends and fast in the middle", () => {
    const rng = seededRng(4);
    const path = pointerPath({ x: 0, y: 0 }, { x: 1000, y: 0 }, 40, rng);
    const xs = [0, ...path.map((p) => p.x)];
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    const gaps = xs.slice(1).map((x, i) => x - xs[i]!);
    const middle = gaps[Math.floor(gaps.length / 2)]!;
    expect(gaps[0]!).toBeLessThan(middle);
    expect(gaps.at(-1)!).toBeLessThan(middle);
    // The easing itself: 0 at the start, 1 at the end, never going back.
    expect(minimumJerk(0)).toBe(0);
    expect(minimumJerk(1)).toBe(1);
    for (let t = 0; t < 1; t += 0.01) expect(minimumJerk(t + 0.01)).toBeGreaterThan(minimumJerk(t));
  });

  it("takes 150–650 ms by Fitts's law: longer for far or small targets, its gaps jittered", () => {
    expect(motionDuration(10, 200)).toBe(150);
    expect(motionDuration(5000, 2)).toBe(650);
    expect(motionDuration(800, 20)).toBeGreaterThan(motionDuration(800, 200));
    expect(motionDuration(800, 50)).toBeGreaterThan(motionDuration(200, 50));
    const rng = seededRng(5);
    const path = pointerPath({ x: 0, y: 0 }, { x: 600, y: 300 }, 30, rng);
    const planned = motionDuration(Math.hypot(600, 300), 30);
    expect(total(path)).toBeGreaterThan(planned * 0.85);
    expect(total(path)).toBeLessThan(planned * 1.15);
    expect(new Set(path.map((s) => Math.round(s.delayMs))).size).toBeGreaterThan(1);
  });

  it("is one step when the pointer is already there", () => {
    expect(pointerPath({ x: 5, y: 5 }, { x: 5, y: 5 }, 10, seededRng(6))).toEqual([
      { x: 5, y: 5, delayMs: 0 },
    ]);
  });

  it("is the same motion for the same seed, and a different one for another", () => {
    const plan = (seed: number) =>
      pointerPath({ x: 10, y: 10 }, { x: 700, y: 420 }, 60, seededRng(seed));
    expect(plan(42)).toEqual(plan(42));
    expect(plan(42)).not.toEqual(plan(43));
  });
});

describe("the press and the wheel", () => {
  it("presses 30–80 ms after arriving and holds 50–110 ms", () => {
    const rng = seededRng(8);
    for (let i = 0; i < 200; i++) {
      const { beforePressMs, holdMs } = pressTiming(rng);
      expect(beforePressMs).toBeGreaterThanOrEqual(30);
      expect(beforePressMs).toBeLessThan(80);
      expect(holdMs).toBeGreaterThanOrEqual(50);
      expect(holdMs).toBeLessThan(110);
    }
  });

  it("scrolls in eased steps that add up to exactly the distance asked", () => {
    const rng = seededRng(9);
    const steps = wheelSteps(0, 1000, rng);
    expect(steps.length).toBe(9);
    expect(steps.reduce((sum, s) => sum + s.deltaY, 0)).toBe(1000);
    expect(steps.every((s) => s.deltaX === 0 && s.deltaY > 0)).toBe(true);
    expect(steps[0]!.delayMs).toBe(0);
    expect(steps.slice(1).every((s) => s.delayMs >= 16 && s.delayMs < 40)).toBe(true);
    const up = wheelSteps(-50, -5000, rng);
    expect(up.length).toBe(12);
    expect(up.reduce((sum, s) => sum + s.deltaY, 0)).toBe(-5000);
    expect(up.reduce((sum, s) => sum + s.deltaX, 0)).toBe(-50);
    expect(wheelSteps(0, 0, rng)).toEqual([]);
  });
});
