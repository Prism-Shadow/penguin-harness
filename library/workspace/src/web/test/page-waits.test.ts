/**
 * - The quiet time of a page that is laid out unseen starts when the page is seen.
 * - Nothing is called once it has been ended, before or after that moment.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { afterSeenFor, setWaiting } from "../page-waits";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  setWaiting(false);
  vi.useRealTimers();
});

it("counts from the moment the page is seen", () => {
  const run = vi.fn();
  setWaiting(true);
  afterSeenFor(150, run);
  vi.advanceTimersByTime(1000);
  setWaiting(false);
  vi.advanceTimersByTime(149);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
});

it("counts at once when no page waits, and only once", () => {
  const run = vi.fn();
  afterSeenFor(150, run);
  vi.advanceTimersByTime(100);
  setWaiting(true);
  setWaiting(false);
  vi.advanceTimersByTime(50);
  expect(run).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(run).toHaveBeenCalledTimes(1);
});

it("calls nothing after its end", () => {
  const run = vi.fn();
  setWaiting(true);
  const unseen = afterSeenFor(150, run);
  unseen();
  setWaiting(false);
  const seen = afterSeenFor(150, run);
  vi.advanceTimersByTime(100);
  seen();
  vi.advanceTimersByTime(1000);
  expect(run).not.toHaveBeenCalled();
});
