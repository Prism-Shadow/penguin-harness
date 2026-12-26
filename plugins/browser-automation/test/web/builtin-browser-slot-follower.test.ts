/** @vitest-environment jsdom */
/**
 * Following the slot a built-in page lies over (plugins/browser-automation/src/web/slot-follower.ts):
 *
 * - A slot at rest costs no frames: `REST_MS` after the last sign of a move, none is asked for.
 * - It is placed in every frame again once its size changes, it or a box around it scrolls, a
 *   transition starts around it, a cover goes on or comes off, or it is seen elsewhere.
 * - A change of size and a cover are answered at once, not in the next frame.
 * - A long motion around it, or of a surface that may lie over it, is followed to its end, even
 *   while the slot does not move yet.
 * - What happens elsewhere in the page wakes nothing.
 * - Its place is watched at two corners, each by how much of the slot is around it: a slot that a
 *   box around it cuts at one end is still seen to move along.
 * - Once it is no longer followed, nothing is asked for or called any more.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followSlot, REST_MS } from "../../src/web/slot-follower";

const FRAME = 16;

/** The observers the follower made, by what they were made with. */
class FakeObserver {
  static made: FakeObserver[] = [];
  connected = true;
  constructor(
    readonly report: (entries: unknown[]) => void,
    readonly options?: IntersectionObserverInit,
  ) {
    FakeObserver.made.push(this);
  }
  observe() {}
  disconnect() {
    this.connected = false;
  }
}
class FakeResizeObserver extends FakeObserver {}
class FakeIntersectionObserver extends FakeObserver {}
const watching = (kind: typeof FakeObserver) =>
  FakeObserver.made.filter((one) => one instanceof kind && one.connected);

let dock: HTMLElement;
let slot: HTMLElement;
let cover: HTMLElement;
let running: Set<Element>;
let box: { left: number; top: number };
let moves: number;
let place: ReturnType<typeof vi.fn<() => boolean>>;
let stop: () => void;

/** Runs this many ms of frames, and says how often the page was placed in them. */
function frames(ms: number): number {
  const before = place.mock.calls.length;
  vi.advanceTimersByTime(ms);
  return place.mock.calls.length - before;
}
const rest = () => frames(REST_MS + 4 * FRAME);
const seenAt = (at: { left: number; top: number }, intersectionRatio: number, corner = 0) =>
  watching(FakeIntersectionObserver)[corner]!.report([
    { boundingClientRect: at, intersectionRatio },
  ]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  FakeObserver.made = [];
  running = new Set();
  Element.prototype.getAnimations = function (this: Element) {
    return running.has(this) ? [{ playState: "running" } as Animation] : [];
  };
  document.body.innerHTML =
    '<div id="dock"><div id="slot"></div></div><div id="cover"></div><div id="other"></div>';
  dock = document.getElementById("dock")!;
  slot = document.getElementById("slot")!;
  cover = document.getElementById("cover")!;
  box = { left: 100, top: 50 };
  slot.getBoundingClientRect = () => new DOMRect(box.left, box.top, 400, 300);
  moves = 0;
  place = vi.fn(() => moves-- > 0);
  stop = followSlot({ element: slot, clips: [dock], covers: () => [cover] }, place);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

describe("a slot a built-in page lies over", () => {
  it("costs no frames once it rests", () => {
    expect(rest()).toBeGreaterThan(10);
    expect(frames(5_000)).toBe(0);
  });

  it("is followed for as long as each frame finds it elsewhere", () => {
    rest();
    moves = 100;
    slot.dispatchEvent(new Event("scroll"));
    expect(frames(100 * FRAME)).toBeGreaterThan(95);
    rest();
    expect(frames(5_000)).toBe(0);
  });

  it.each([
    ["it scrolls", () => dock.dispatchEvent(new Event("scroll"))],
    ["the page scrolls", () => document.dispatchEvent(new Event("scroll"))],
    ["the window is resized", () => window.dispatchEvent(new Event("resize"))],
    [
      "a box around it starts to move",
      () => dock.dispatchEvent(new Event("transitionrun", { bubbles: true })),
    ],
    [
      "it is seen elsewhere",
      // How much of it is around the corner is asked first; watched from then on is a new observer.
      () => {
        seenAt(box, 0.08);
        seenAt(box, 0.08, 1);
        seenAt(box, 0.079, 1);
      },
    ],
  ])("is followed again when %s", (_, happen) => {
    rest();
    expect(frames(1_000)).toBe(0);
    happen();
    expect(frames(4 * FRAME)).toBeGreaterThan(2);
  });

  it("is placed at once when its size changes, and when a cover goes on", async () => {
    rest();
    place.mockClear();
    watching(FakeResizeObserver)[0]!.report([]);
    expect(place).toHaveBeenCalledTimes(1);
    rest();
    place.mockClear();
    dock.setAttribute("inert", "");
    await Promise.resolve();
    expect(place).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a box around it", () => dock],
    ["a surface that may lie over it", () => cover],
  ])("is followed to the end of a motion of %s", (_, moving) => {
    running.add(moving());
    expect(frames(20 * REST_MS)).toBeGreaterThan((20 * REST_MS) / FRAME - 5);
    running.clear();
    rest();
    expect(frames(5_000)).toBe(0);
  });

  it("leaves what happens elsewhere in the page alone", () => {
    rest();
    const other = document.getElementById("other")!;
    other.dispatchEvent(new Event("scroll"));
    other.dispatchEvent(new Event("transitionrun", { bubbles: true }));
    expect(frames(1_000)).toBe(0);
  });

  it("is followed again when it moved before its place was first watched", () => {
    rest();
    seenAt({ left: 90, top: 50 }, 0.98);
    expect(frames(4 * FRAME)).toBeGreaterThan(2);
  });

  it("is watched around two corners, by how much of it is there", () => {
    rest();
    // 100 px each way around its corners (100, 50) and (500, 350), in a window without a size.
    expect(watching(FakeIntersectionObserver).map((one) => one.options!.rootMargin)).toEqual([
      "50px 200px 150px 0px",
      "-250px 600px 450px -400px",
    ]);
    seenAt(box, 0.08);
    expect(watching(FakeIntersectionObserver)).toHaveLength(2);
    const [less, more] = watching(FakeIntersectionObserver).at(-1)!.options!.threshold as number[];
    expect(less).toBeLessThan(0.08);
    expect(more).toBeGreaterThan(0.08);
    expect(more! - less!).toBeLessThan(0.0002);
    // Seen the same as before: at rest. The other corner is asked the same.
    seenAt(box, 0.08, 1);
    seenAt(box, 0, 0);
    expect(frames(1_000)).toBe(0);
  });

  it("asks for nothing once it is no longer followed", () => {
    rest();
    stop();
    dock.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    dock.dispatchEvent(new Event("transitionrun", { bubbles: true }));
    expect(frames(1_000)).toBe(0);
    expect(FakeObserver.made.filter((one) => one.connected)).toEqual([]);
  });
});
