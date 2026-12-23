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

  it("pauses between two frames that draw", () => {
    const queue = drawQueue(4, 100);
    queue.rest(300);
    wait(queue, 12);
    vi.advanceTimersByTime(330);
    expect(drawn).toHaveLength(4);
    vi.advanceTimersByTime(60);
    expect(drawn).toHaveLength(4);
    vi.advanceTimersByTime(60);
    expect(drawn).toHaveLength(8);
  });

  describe("as something scrolls", () => {
    /** A scroller of 28px rows, `count` of them waiting. */
    function rows(queue: ReturnType<typeof drawQueue>, count: number) {
      const scroller = document.body.appendChild(document.createElement("div"));
      const places = Array.from({ length: count }, (_, n) => {
        const place = scroller.appendChild(document.createElement("div"));
        place.getBoundingClientRect = () => {
          const top = n * 28 - scroller.scrollTop;
          return { top, bottom: top + 20 } as DOMRect;
        };
        queue.later(
          () => drawn.push(n),
          () => place,
        );
        return place;
      });
      const scrollTo = (top: number) => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event("scroll"));
      };
      return { places, scrollTo };
    }
    const missing = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, n) => from + n).filter((n) => !drawn.includes(n));

    it("draws every row near the window in that frame, also while it rests, and no other", () => {
      const queue = drawQueue(2);
      queue.rest(10_000);
      const { scrollTo } = rows(queue, 400);
      scrollTo(28);
      frames(1);
      const seen = Math.ceil(innerHeight / 28);
      expect(missing(1, seen + 1)).toEqual([]);
      expect(drawn.length).toBeLessThan(seen * 2);
    });

    it("draws what the view stands at first, however far down that is, and nothing before it", () => {
      const queue = drawQueue(2);
      queue.rest(10_000);
      const { scrollTo } = rows(queue, 4000);
      scrollTo(3000 * 28);
      frames(1);
      const seen = Math.ceil(innerHeight / 28);
      expect(missing(3000, 3000 + seen)).toEqual([]);
      expect(drawn.length).toBeLessThanOrEqual(seen * 2 + 1);
    });

    it("keeps ahead of a view that gets faster", () => {
      const queue = drawQueue(2);
      queue.rest(10_000);
      const { scrollTo } = rows(queue, 4000);
      let top = 0;
      scrollTo(top);
      frames(1);
      for (const step of [60, 200, 500, 900, 1000, 900, 400]) {
        // The picture of a frame shows where the view has got to since its rows were drawn.
        top += step;
        expect(missing(Math.ceil(top / 28), Math.floor((top + innerHeight) / 28))).toEqual([]);
        scrollTo(top);
        frames(1);
      }
    });
  });

  it("leaves out a row that was taken off", () => {
    const queue = drawQueue(4);
    const [first] = wait(queue, 2);
    first!();
    frames(1);
    expect(drawn).toEqual([1]);
  });
});
