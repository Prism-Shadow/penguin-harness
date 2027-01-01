/**
 * The figures of the first screen count up.
 *
 * - Given the start of the count, every figure reads 1, whatever it ends at.
 * - Given its end, each reads its real value.
 * - Given any moment between, it has not gone back, and it has passed through small numbers on the
 *   way to a large one, so that the eye sees it count.
 */
import { describe, expect, it } from "vitest";
import { readingAt } from "../src/sections/numbers/count";

const value = (reading: string) => Number(reading.replace(/[,+]/g, ""));

describe("a figure that counts up", () => {
  it.each([
    [{ to: 28_463 }, "1", "28,463"],
    [{ to: 109 }, "1", "109"],
    [{ to: 1000, atLeast: true }, "1+", "1000+"],
  ])("%o goes from %s to %s", (figure, first, last) => {
    expect(readingAt(figure, 0)).toBe(first);
    expect(readingAt(figure, 1)).toBe(last);
  });

  it("never goes back, and shows numbers of every length", () => {
    const readings = Array.from({ length: 91 }, (_, i) => value(readingAt({ to: 28_463 }, i / 90)));
    expect(readings).toEqual([...readings].sort((a, b) => a - b));
    for (const length of [1, 2, 3, 4, 5])
      expect(readings.filter((n) => String(n).length === length).length).toBeGreaterThan(3);
  });
});
