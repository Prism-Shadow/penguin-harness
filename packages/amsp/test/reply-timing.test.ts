/**
 * How much of a Request's span its reply was being generated.
 *
 * - Given a reply that produced nothing while its call waited, then it was held back, and the
 *   wait comes off its time.
 * - Given a reply that produced something meanwhile — a record, or one that had started — then
 *   it was not held back by any of its waits, and the whole span counts.
 * - Given clocks that make the wait longer than the span, then the time is 0, not negative.
 */
import { describe, expect, it } from "vitest";
import { generationMs, heldBackMs, openReplyTiming } from "../src/records/index.js";

describe("a Request with a call that waited for its approval", () => {
  it("loses the wait when nothing of the reply came meanwhile", () => {
    const held = openReplyTiming(0);
    held.waits.push([1_000, 31_000]);
    held.produced.push(500, 1_000, 31_000);
    expect(generationMs(held, 32_000)).toBe(2_000);
  });

  it("keeps its whole span when the reply went on during one of its waits", () => {
    const wentOn = openReplyTiming(0);
    wentOn.waits.push([1_000, 6_000], [8_000, 9_000]);
    wentOn.produced.push(1_000, 1_200, 8_000);
    expect(heldBackMs(wentOn)).toBe(0);
    expect(generationMs(wentOn, 10_000)).toBe(10_000);
  });

  it("is never timed below zero", () => {
    const skewed = openReplyTiming(1_000);
    skewed.waits.push([1_000, 9_000]);
    expect(generationMs(skewed, 2_000)).toBe(0);
  });
});
