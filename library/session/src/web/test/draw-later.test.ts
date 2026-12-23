// @vitest-environment jsdom
/** The queue of rows that wait to be drawn: so many per frame, none while something moves. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawQueue } from "../draw-later";

let drawn: number[] = [];
const wait = (queue: ReturnType<typeof drawQueue>, count: number) =>
  Array.from({ length: count }, (_, n) => queue.later(() => drawn.push(n)));
const frames = (count: number) => vi.advanceTimersByTime(count * 16);

beforeEach(() => {
  drawn = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("drawQueue", () => {
  it("draws so many per frame, first come first", () => {
    wait(drawQueue(2), 5);
    expect(drawn).toEqual([]);
    frames(1);
    expect(drawn).toEqual([0, 1]);
    frames(2);
    expect(drawn).toEqual([0, 1, 2, 3, 4]);
  });

  it("draws nothing while it rests, and goes on by itself", () => {
    const queue = drawQueue(2);
    queue.rest(300);
    wait(queue, 4);
    vi.advanceTimersByTime(290);
    expect(drawn).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(drawn).toEqual([0, 1, 2, 3]);
  });

  it("ends the rest on a scroll anywhere, with more rows per frame until none waits", () => {
    const queue = drawQueue(2, 8);
    queue.rest(300);
    wait(queue, 12);
    const scroller = document.body.appendChild(document.createElement("div"));
    scroller.dispatchEvent(new Event("scroll"));
    frames(1);
    expect(drawn).toHaveLength(8);
    frames(1);
    expect(drawn).toHaveLength(12);
    drawn = [];
    wait(queue, 5);
    frames(1);
    expect(drawn).toHaveLength(2);
  });

  it("leaves out a row that was taken off", () => {
    const queue = drawQueue(4);
    const [first] = wait(queue, 2);
    first!();
    frames(1);
    expect(drawn).toEqual([1]);
  });
});
