// @vitest-environment jsdom
/**
 * The place in an open file, kept as what is being read (readReadingPlace, restoreReadingPlace,
 * keepReadingPlace). jsdom lays nothing out, so the test says how tall each block is at each width.
 *
 * - Given rendered text scrolled into the middle of a list row, the place put back at another width
 *   brings the same share of that row to the top edge, and the way back ends where it began.
 * - Given a scroll box whose width changes, it stays at what the person last scrolled to; a scroll
 *   of the browser's own that ends at the same text is not taken for another place.
 * - Given a place saved from another box, a new box starts there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepReadingPlace,
  readReadingPlace,
  restoreReadingPlace,
  type KeptPlace,
} from "../src/index";

const TOP = 100;
let resize: Array<() => void> = [];
const kept: KeptPlace[] = [];

/** A box over `<h2>`, a list of three rows and a paragraph; a block is `rows` 20 px rows at 400 px. */
function build(): { box: HTMLElement; widen: (px: number) => void } {
  const box = document.createElement("div");
  box.innerHTML =
    '<div class="md-body"><h2 data-rows="1"></h2><ul><li data-rows="4"></li><li data-rows="6"></li><li data-rows="2"></li></ul><p data-rows="20"></p></div>';
  document.body.append(box);
  let width = 400;
  let scrollTop = 0;
  Object.defineProperty(box, "clientWidth", { configurable: true, get: () => width });
  Object.defineProperty(box, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  const leaves = [...box.querySelectorAll<HTMLElement>("[data-rows]")];
  const heightOf = (el: HTMLElement) => Math.ceil((Number(el.dataset["rows"]) * 400) / width) * 20;
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, height, left: 0, right: width, width }) as DOMRect;
  box.getBoundingClientRect = () => rect(TOP, 300);
  for (const el of box.querySelectorAll<HTMLElement>(".md-body, .md-body *")) {
    el.getBoundingClientRect = () => {
      const own = leaves.filter((leaf) => el === leaf || el.contains(leaf));
      const before = leaves.slice(0, leaves.indexOf(own[0]!));
      const sum = (list: HTMLElement[]) => list.reduce((px, leaf) => px + heightOf(leaf), 0);
      return rect(TOP - scrollTop + sum(before), sum(own));
    };
  }
  return {
    box,
    widen: (px) => {
      width = px;
      for (const run of resize) run();
    },
  };
}

const scrollTo = (box: HTMLElement, top: number) => {
  box.scrollTop = top;
  box.dispatchEvent(new Event("scroll"));
};

beforeEach(() => {
  vi.useFakeTimers();
  resize = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: () => void) {
        resize.push(run);
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  for (const place of kept.splice(0)) place.release();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a place in rendered text", () => {
  it("is the smallest block at the edge and the share of it above", () => {
    const { box, widen } = build();
    // Past the heading (20) and the first row (80), half way into the second row (120).
    box.scrollTop = 160;
    const place = readReadingPlace(box);
    expect(place.block).toEqual([1, 1]);
    expect(place.above).toBeCloseTo(0.5);
    // Half as wide, everything is twice as tall.
    widen(200);
    restoreReadingPlace(box, place);
    expect(box.scrollTop).toBe(40 + 160 + 120);
    widen(400);
    restoreReadingPlace(box, place);
    expect(box.scrollTop).toBe(160);
  });

  it("is the very top for a box that was never scrolled", () => {
    const { box, widen } = build();
    const place = readReadingPlace(box);
    widen(200);
    box.scrollTop = 30;
    restoreReadingPlace(box, place);
    expect(box.scrollTop).toBe(0);
  });
});

describe("a kept place", () => {
  it("holds what the person scrolled to through narrower widths and back", () => {
    const { box, widen } = build();
    const rested: number[] = [];
    kept.push(keepReadingPlace(box, { onRest: (place) => rested.push(place.top) }));
    widen(401);
    scrollTo(box, 160);
    vi.advanceTimersByTime(200);
    expect(rested.at(-1)).toBe(160);
    widen(200);
    expect(box.scrollTop).toBe(320);
    // The browser scrolled by a few px of its own, to hold the text it had in view.
    scrollTo(box, 324);
    vi.advanceTimersByTime(200);
    widen(100);
    expect(box.scrollTop).toBe(640);
    widen(401);
    expect(box.scrollTop).toBe(160);
  });

  it("starts at the place another box was left at", () => {
    const left = build();
    left.box.scrollTop = 160;
    const at = readReadingPlace(left.box);
    const { box, widen } = build();
    widen(200);
    kept.push(keepReadingPlace(box, { at }));
    expect(box.scrollTop).toBe(320);
  });
});
