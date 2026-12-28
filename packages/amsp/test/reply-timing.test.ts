/**
 * How much of a Request's span its reply was being generated.
 *
 * - Given a reply that produced nothing while its call waited, then it was held back, and the
 *   wait comes off its time.
 * - Given a reply that was writing something meanwhile, then it was not held back by any of its
 *   waits, and the whole span counts. Text that ends after the decision is such a record: it does
 *   not say since when it was written.
 * - Given clocks that make the wait longer than the span, then the time is 0, not negative.
 */
import { describe, expect, it } from "vitest";
import { generationMs, heldBackMs, noteProduced, openReplyTiming } from "../src/records/index.js";

const iso = (ms: number): string => new Date(ms).toISOString();
/** A tool_call record written from `since` on. */
const call = (since: number) => ({ type: "tool_call", started_at: iso(since) });

describe("a Request with a call that waited for its approval", () => {
  it("loses the wait when nothing of the reply came meanwhile", () => {
    const held = openReplyTiming(0);
    held.waits.push([1_000, 31_000]);
    noteProduced(held, { type: "text" }, 800);
    noteProduced(held, call(800), 1_000);
    noteProduced(held, call(31_000), 31_500); // read only once the first was decided
    expect(generationMs(held, 32_000)).toBe(2_000);
  });

  it("keeps its whole span when the reply went on during one of its waits", () => {
    const wentOn = openReplyTiming(0);
    wentOn.waits.push([1_000, 6_000], [8_000, 9_000]);
    noteProduced(wentOn, call(500), 1_000);
    noteProduced(wentOn, call(1_200), 8_000);
    expect(heldBackMs(wentOn)).toBe(0);
    expect(generationMs(wentOn, 10_000)).toBe(10_000);
  });

  it("keeps its whole span when text follows the call, though it ends after the decision", () => {
    const wentOn = openReplyTiming(0);
    wentOn.waits.push([1_000, 6_000]);
    noteProduced(wentOn, call(500), 1_000);
    noteProduced(wentOn, { type: "text" }, 9_000);
    expect(generationMs(wentOn, 10_000)).toBe(10_000);
  });

  it("is never timed below zero", () => {
    const skewed = openReplyTiming(1_000);
    skewed.waits.push([1_000, 9_000]);
    expect(generationMs(skewed, 2_000)).toBe(0);
  });
});
