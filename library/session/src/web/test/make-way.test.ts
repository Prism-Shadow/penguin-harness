/**
 * When the words of a row are gone for one that glides over it (session-list/make-way.ts).
 */
import { describe, expect, it } from "vitest";

import { meets, wayMade } from "../session-list/make-way";

const HEIGHT = 26;
const STEPS = 40;
/** An even glide, which makes the time a row is at a place easy to tell. */
const steps = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
type Pass = { from: number; to: number };

/** How much of the words shows at a part of the way, between the keyframes as a browser draws it. */
const shownAt = (frames: ReturnType<typeof wayMade>, at: number) => {
  const next = Math.max(
    1,
    frames.findIndex(({ offset }) => offset >= at),
  );
  const [a, b] = [frames[next - 1]!, frames[next]!];
  return a.opacity + ((b.opacity - a.opacity) * (at - a.offset)) / (b.offset - a.offset);
};
const apartAt = ({ from, to }: Pass, at: number) => Math.abs(from + (to - from) * at);

describe("wayMade", () => {
  it("shows no word while the letters of two rows lie on each other", () => {
    const passes = [
      { from: -84, to: 28 },
      { from: -28, to: 112 },
    ];
    const frames = wayMade(steps, passes, HEIGHT, 0);
    for (let i = 0; i <= 200; i++)
      if (passes.some((pass) => apartAt(pass, i / 200) <= 14))
        expect(shownAt(frames, i / 200), `${i / 2}% of the way`).toBeLessThan(0.05);
    expect(frames[0]).toEqual({ offset: 0, opacity: 1 });
    expect(frames.at(-1)).toEqual({ offset: 1, opacity: 1 });
  });

  it("has the words back between two rows that pass one after the other", () => {
    const frames = wayMade(
      steps,
      [
        { from: -40, to: 160 },
        { from: -160, to: 40 },
      ],
      HEIGHT,
      0,
    );
    expect(shownAt(frames, 0.2)).toBe(0);
    expect(shownAt(frames, 0.5)).toBe(1);
    expect(shownAt(frames, 0.8)).toBe(0);
  });

  it("misses no row that is past within one step", () => {
    const frames = wayMade([0, 0.2, 0.8, 1], [{ from: -140, to: 140 }], HEIGHT, 1);
    expect(Math.min(...frames.map(({ opacity }) => opacity))).toBe(0);
  });

  it("hides the words earlier and longer where the rows may be a frame ahead or behind", () => {
    const pass = { from: -100, to: 100 };
    const [sharp, early] = [0, 3].map((by) => wayMade(steps, [pass], HEIGHT, by));
    const gone = (frames: ReturnType<typeof wayMade>) =>
      steps.filter((at) => shownAt(frames, at) === 0);
    const [from, to] = [gone(sharp!)[0]!, gone(sharp!).at(-1)!];
    expect(gone(early!)[0]).toBeCloseTo(from - 3 / STEPS, 5);
    expect(gone(early!).at(-1)).toBeCloseTo(to + 3 / STEPS, 5);
    expect([early![0]!.opacity, early!.at(-1)!.opacity]).toEqual([1, 1]);
  });

  it("starts from what two rows that already lie on each other show, and says only what changes", () => {
    const frames = wayMade(steps, [{ from: 8, to: 28 }], HEIGHT, 0);
    expect(frames[0]!.opacity).toBe(0);
    expect(frames.at(-1)!.opacity).toBe(1);
    expect(frames.length).toBeLessThan(STEPS);
  });
});

describe("meets", () => {
  it("is a pass, or a start with the letters on each other already", () => {
    expect(meets({ from: 28, to: -28 }, HEIGHT)).toBe(true);
    expect(meets({ from: 12, to: 28 }, HEIGHT)).toBe(true);
    expect(meets({ from: 28, to: 56 }, HEIGHT)).toBe(false);
  });
});
