import { describe, expect, it } from "vitest";
import { run, type Edge } from "../src/web-app/fold-edge";

/** The keyframes a part gets for a fold, with its edge at `from` on the way to `to`. */
function framesOf(path: Parameters<typeof run>[1], from: number, to: number): Keyframe[] {
  let frames: Keyframe[] = [];
  const el = {
    animate(given: Keyframe[]) {
      frames = given;
      return {};
    },
  } as unknown as Element;
  const animation = {
    startTime: 0,
    effect: { getTiming: () => ({ duration: 300, easing: "linear" }) },
  } as unknown as Edge["animation"];
  run(el, path, { animation, from, to, now: from });
  return frames;
}

describe("a part that goes with the sidebar's edge", () => {
  const at = (fold: number) => ({ clipPath: fold > 0.4 ? "one line less" : "whole" });

  it("jumps with no moment in between, folding and unfolding", () => {
    for (const [from, to, first, last] of [
      [1, 0, "one line less", "whole"],
      [0, 1, "whole", "one line less"],
    ] as const) {
      const frames = framesOf({ at, jumps: [0.4] }, from, to);
      expect(frames.map(({ clipPath }) => clipPath)).toEqual([first, first, last, last]);
      const [, before, after] = frames.map(({ offset }) => offset);
      expect(after).toBe(before);
      expect(after).toBeCloseTo((0.4 - from) / (to - from), 9);
    }
  });

  it("leaves out the jumps and bends it has passed", () => {
    expect(framesOf({ at, jumps: [0.4], bends: [0.9] }, 0.3, 0)).toHaveLength(2);
  });
});
