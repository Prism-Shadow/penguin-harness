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
      let above = 0;
      for (let n = 0; n < count; n++) {
        const place = scroller.appendChild(document.createElement("div"));
        place.getBoundingClientRect = () => {
          const top = above + n * 28 - scroller.scrollTop;
          return { top, bottom: top + 20 } as DOMRect;
        };
        queue.later(
          () => drawn.push(n),
          () => place,
        );
      }
      const scrollTo = (top: number) => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event("scroll"));
      };
      const shift = (top: number) => {
        above = top;
      };
      return { scroller, scrollTo, shift };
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

    it("draws what comes into view as a view at its end goes along, in the frame that grew", () => {
      const queue = drawQueue(2);
      let end = 0;
      const { scroller } = rows(queue, 400);
      queue.rest(300, () => end - scroller.scrollTop);
      // Nothing has grown yet: the frame that answers the press pays for no more than what it shows.
      frames(1);
      expect(drawn).toHaveLength(Math.ceil(innerHeight / 28));
      for (const grown of [400, 1500, 2000, 900, 50]) {
        end += grown;
        frames(1);
        // The scroller goes to its end after this frame's callbacks, and the frame is painted.
        const last = Math.min(400, Math.floor((end + innerHeight) / 28));
        expect(missing(Math.ceil(end / 28), last)).toEqual([]);
        scroller.scrollTop = end;
      }
      expect(drawn.length).toBeLessThan(400);
    });

    it("hands out the rows evenly to a view that goes to its end, and not one more for its speed", () => {
      const queue = drawQueue(8);
      let end = 0;
      let stands = () => 0;
      queue.rest(600, () => end - stands());
      const { scroller } = rows(queue, 400);
      stands = () => scroller.scrollTop;
      frames(1);
      const perFrame: number[] = [];
      // The spring starts slowly, gets fast and slows down: 28px is a row.
      for (const grown of [20, 60, 120, 200, 280, 280, 200, 120, 60, 20]) {
        const before = drawn.length;
        end += grown;
        frames(1);
        const last = Math.floor((end + innerHeight) / 28);
        expect(missing(Math.ceil(end / 28), last)).toEqual([]);
        // The transcript scrolls to its end, which the queue hears of as it does of any scroll.
        scroller.scrollTop = end;
        scroller.dispatchEvent(new Event("scroll"));
        perFrame.push(drawn.length - before);
      }
      expect(perFrame).toEqual([8, 8, 8, 8, 8, 8, 8, 8, 8, 8]);
    });

    it("reads the speed again once the reader scrolls back from the end", () => {
      const queue = drawQueue(1);
      let end = 0;
      let stands = () => 0;
      queue.rest(10_000, () => Math.max(0, end - stands()));
      const { scroller, scrollTo } = rows(queue, 4000);
      stands = () => scroller.scrollTop;
      frames(1);
      end = 28_000;
      frames(1);
      scrollTo(28_000);
      frames(1);
      end = 0;
      scrollTo(27_000);
      frames(1);
      scrollTo(29_000);
      frames(1);
      // The next picture shows the view another 2000px on.
      expect(missing(Math.ceil(31_000 / 28), Math.floor((31_000 + innerHeight) / 28))).toEqual([]);
    });

    it("draws what comes into view as the rows move without a scroll, as long as they move", () => {
      const queue = drawQueue(1);
      // A conversation shorter than its window: what opens takes the free space above it first.
      const { shift } = rows(queue, 400);
      shift(700);
      queue.rest(100);
      frames(1);
      const first = Math.ceil((innerHeight - 700) / 28);
      expect(drawn).toHaveLength(first);
      // Longer than the rest: on a busy machine what moves ends later than its time.
      for (let top = 660; top >= 0; top -= 40) {
        shift(top);
        frames(1);
        expect(missing(0, Math.floor((innerHeight - top) / 28))).toEqual([]);
      }
      expect(drawn.length).toBeLessThan(80);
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
