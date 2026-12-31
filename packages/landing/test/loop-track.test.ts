/**
 * The way round the RSI Loop picture (src/lib/loop-track.ts).
 *
 * - Given either lane, wide or narrow, the mark passes the four steps, the gate and the outcome in
 *   that order and ends where it began.
 * - Given a version that did better and one that did not, both take the same way up to the gate
 *   and part only behind it.
 * - Given any width the page can give it, every step, gate and label stands inside the picture.
 */
import { describe, expect, it } from "vitest";
import { narrowTrack, wideTrack } from "../src/lib/loop-track";

const TRACKS = [
  ["wide", wideTrack, [600, 712, 850]],
  ["narrow", narrowTrack, [288, 358, 512]],
] as const;

describe.each(TRACKS)("the %s track", (_, trackAt, widths) => {
  it.each(widths)("passes every stop in order and comes home at %d px", (width) => {
    const { lanes } = trackAt(width);
    for (const { stops } of [lanes.better, lanes.same]) {
      expect(stops).toHaveLength(7);
      expect(stops[0]).toBe(0);
      expect(stops.at(-1)).toBe(100);
      expect([...stops].sort((a, b) => a - b)).toEqual(stops);
      expect(new Set(stops).size).toBe(stops.length);
    }
  });

  it.each(widths)("parts the two outcomes only behind the gate at %d px", (width) => {
    const { lanes, better, same } = trackAt(width);
    // The share of the way to the gate differs with the length of the lane; the way itself is one.
    const [toGate, sameToGate] = [lanes.better.stops, lanes.same.stops].map((stops) =>
      stops.slice(1, 5).map((stop) => stop / stops[4]!),
    );
    toGate!.forEach((stop, index) => expect(stop).toBeCloseTo(sameToGate![index]!, 6));
    expect(better).not.toEqual(same);
  });

  it.each(widths)("keeps everything inside the picture at %d px", (width) => {
    const { height, steps, gate, better, same } = trackAt(width);
    for (const { x, y } of [...steps, gate, better, same]) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(height);
    }
  });
});
