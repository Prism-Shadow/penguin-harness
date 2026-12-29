/** @vitest-environment jsdom */
/**
 * Following the slot a built-in page lies over (plugins/browser-automation/src/web/slot-follower.ts):
 * a slot at rest costs no frames, any sign of a move has it placed in every frame again, and once it
 * is no longer followed nothing is asked for.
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
let box: { left: number; top: number };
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
  Element.prototype.getAnimations = () => [];
  document.body.innerHTML = '<div id="dock"><div id="slot"></div></div>';
  dock = document.getElementById("dock")!;
  slot = document.getElementById("slot")!;
  box = { left: 100, top: 50 };
  slot.getBoundingClientRect = () => new DOMRect(box.left, box.top, 400, 300);
  place = vi.fn(() => false);
  stop = followSlot({ element: slot, clips: [dock], covers: () => [] }, place);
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
