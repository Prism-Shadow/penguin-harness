// @vitest-environment jsdom
/**
 * Work left for after a frame (lib/palette/frames.ts): what waits for a frame to be drawn waits for
 * it however long a busy machine takes, so an early Enter never opens a row that was not on the
 * screen. A page that is not drawn at all has no frames, and its work goes on without them.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { afterPaint } from "../src/lib/palette/frames";

let frames: FrameRequestCallback[] = [];
const draw = () => {
  const due = frames;
  frames = [];
  for (const fn of due) fn(0);
};
const shown = (state: DocumentVisibilityState) =>
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("waits for a late frame of a page on screen", () => {
  shown("visible");
  const work = vi.fn();
  afterPaint(work);
  vi.advanceTimersByTime(400);
  expect(work).not.toHaveBeenCalled();
  draw();
  vi.advanceTimersByTime(1);
  expect(work).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5000);
  expect(work).toHaveBeenCalledTimes(1);
});

it("goes on without frames where none are drawn", () => {
  shown("hidden");
  const work = vi.fn();
  afterPaint(work);
  vi.advanceTimersByTime(150);
  expect(work).toHaveBeenCalledTimes(1);
});

it("is called off for good", () => {
  shown("visible");
  const work = vi.fn();
  const stop = afterPaint(work);
  draw();
  stop();
  vi.advanceTimersByTime(5000);
  expect(work).not.toHaveBeenCalled();
});
