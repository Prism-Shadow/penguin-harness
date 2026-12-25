// @vitest-environment jsdom
/**
 * The place in an open file, kept as what is being read (readReadingPlace, restoreReadingPlace,
 * keepReadingPlace). jsdom lays nothing out, so the test says how tall each block is at each width.
 *
 * - Given rendered text scrolled into the middle of a list row, the place put back at another width
 *   brings the same share of that row to the top edge, and the way back ends where it began.
 * - Given a scroll box whose width changes, it stays at what the person last scrolled to; a scroll
 *   of the browser's own that ends at the same text is not taken for another place, and neither is
 *   the end of the text, where a wider box shows all that is left of it.
 * - Given a place saved from another box, a new box starts there.
 * - Given a long text whose width goes on changing, the blocks far from the view are left out of
 *   layout, one that comes near is back in the same step, and all of them are soon after it rests.
 *   A scroll that has just begun then is not taken back. The block with the focus always stays,
 *   and so does what is selected; a key, a press and a print have all of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepReadingPlace,
  readReadingPlace,
  restoreReadingPlace,
  type KeptPlace,
} from "../src/lib/reading/reading-place";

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
      scrollTop = Math.max(0, Math.min(value, box.scrollHeight - 300));
    },
  });
  const leaves = [...box.querySelectorAll<HTMLElement>("[data-rows]")];
  const heightOf = (el: HTMLElement) => Math.ceil((Number(el.dataset["rows"]) * 400) / width) * 20;
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, height, left: 0, right: width, width }) as DOMRect;
  box.getBoundingClientRect = () => rect(TOP, 300);
  Object.defineProperty(box, "clientHeight", { configurable: true, get: () => 300 });
  Object.defineProperty(box, "scrollHeight", {
    configurable: true,
    get: () => leaves.reduce((px, leaf) => px + heightOf(leaf), 0),
  });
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
  // What the browser does by itself where it can is the browser test's (files-panel-layout.spec).
  vi.stubGlobal("CSS", { supports: () => false });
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

  it("keeps the place when the next width comes before the browser's own scroll has rested", () => {
    const { box, widen } = build();
    kept.push(keepReadingPlace(box));
    widen(401);
    scrollTo(box, 160);
    vi.advanceTimersByTime(200);
    widen(200);
    // A row more above the text in view, at the same width: the browser moves along with it.
    scrollTo(box, 324);
    widen(100);
    expect(box.scrollTop).toBe(640);
    widen(401);
    expect(box.scrollTop).toBe(160);
  });

  it("holds the end of the text through a rest at a width that shows more of it", () => {
    const { box, widen } = build();
    kept.push(keepReadingPlace(box));
    widen(401);
    scrollTo(box, 360);
    vi.advanceTimersByTime(200);
    // All that is left of the text fits in before the place gets to the edge.
    widen(800);
    expect(box.scrollTop).toBe(40);
    // The text above gets a row shorter there, and the browser goes along with the end.
    const row = box.querySelector<HTMLElement>("li")!;
    row.dataset["rows"] = "2";
    scrollTo(box, 20);
    vi.advanceTimersByTime(1000);
    row.dataset["rows"] = "4";
    widen(300);
    widen(401);
    expect(box.scrollTop).toBe(360);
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

  it("leaves the blocks far from the view out while the width goes on changing", () => {
    const box = document.createElement("div");
    box.innerHTML = `<div data-slot="document-reader-content"><div>${"<p><a href='#'></a></p>".repeat(40)}</div></div>`;
    document.body.append(box);
    let width = 400;
    let scrollTop = 0;
    Object.defineProperty(box, "clientWidth", { get: () => width });
    Object.defineProperty(box, "clientHeight", { get: () => 400 });
    Object.defineProperty(box, "scrollHeight", { get: () => sum(blocks) });
    Object.defineProperty(box, "scrollTop", {
      get: () => scrollTop,
      set: (value: number) => (scrollTop = value),
    });
    const rect = (top: number, height: number) =>
      ({ top, bottom: top + height, height }) as DOMRect;
    box.getBoundingClientRect = () => rect(0, 400);
    const blocks = [...box.querySelectorAll("p")];
    // 100 px at 400 px wide, or what it was left out with.
    const heightOf = (block: HTMLElement) =>
      block.style.contentVisibility === "hidden"
        ? parseFloat(block.style.containIntrinsicBlockSize)
        : 40_000 / width;
    const sum = (list: HTMLElement[]) => list.reduce((px, b) => px + heightOf(b), 0);
    for (const root of box.querySelectorAll("div"))
      root.getBoundingClientRect = () => rect(-scrollTop, sum(blocks));
    for (const [i, block] of blocks.entries())
      block.getBoundingClientRect = () =>
        rect(sum(blocks.slice(0, i)) - scrollTop, heightOf(block));
    const out = () => blocks.flatMap((b, i) => (b.style.contentVisibility === "hidden" ? [i] : []));
    const to = (px: number) => {
      width = px;
      for (const run of resize) run();
    };
    kept.push(keepReadingPlace(box));
    to(401);
    vi.advanceTimersByTime(200);
    scrollTo(box, 2000);
    vi.advanceTimersByTime(200);
    blocks[2]!.querySelector("a")!.focus();

    to(400);
    expect(out()).toEqual([]);
    to(402);
    // In view: 20 to 24; half the view on both sides: 18 to 26.
    const first = out();
    expect(first).toContain(0);
    expect(first).toContain(39);
    expect(first).not.toContain(2);
    expect(first.filter((i) => i >= 18 && i <= 25)).toEqual([]);
    expect(first.length).toBeGreaterThan(25);
    // Four times as wide, four times as many come into view: none of them may be left out.
    to(1600);
    const inView = blocks.flatMap((b, i) => {
      const { top, bottom } = b.getBoundingClientRect();
      return bottom > 0 && top < 400 ? [i] : [];
    });
    expect(inView.length).toBeGreaterThan(14);
    expect(out().filter((i) => inView.includes(i))).toEqual([]);
    expect(out().length).toBeGreaterThan(0);
    // They come back a few at a time; a width that changes on the way leaves none behind.
    vi.advanceTimersByTime(300);
    expect(out().length).toBeGreaterThan(0);
    to(1610);
    to(500);
    expect(out().length).toBeGreaterThan(5);
    blocks[4]!.querySelector("a")!.focus();
    to(400);
    vi.advanceTimersByTime(1000);
    expect(out()).toEqual([]);
    // The same twentieth of block 20 is above the edge.
    expect(blocks[20]!.getBoundingClientRect().top).toBeCloseTo(-5, 1);

    // A scroll by a px or two that has just begun is kept as they come back.
    to(410);
    to(400);
    scrollTo(box, box.scrollTop + 3);
    vi.advanceTimersByTime(1000);
    expect(out()).toEqual([]);
    expect(blocks[20]!.getBoundingClientRect().top).toBeCloseTo(-8, 1);
    scrollTo(box, box.scrollTop - 3);
    vi.advanceTimersByTime(200);

    // Everything selected while the width is changing is back before its text can be read.
    const range = (from: number, to: number) => {
      const all = document.createRange();
      all.setStartBefore(blocks[from]!);
      all.setEndAfter(blocks[to]!);
      return all;
    };
    const selection = document.getSelection()!;
    to(410);
    to(400);
    expect(out()).toContain(0);
    selection.removeAllRanges();
    selection.addRange(range(0, 39));
    document.dispatchEvent(new Event("copy"));
    expect(out()).toEqual([]);
    expect(blocks[20]!.getBoundingClientRect().top).toBeCloseTo(-5, 1);
    // What was selected before is never left out, the rest is.
    vi.advanceTimersByTime(1000);
    selection.removeAllRanges();
    selection.addRange(range(5, 12));
    to(410);
    to(400);
    expect(out().filter((i) => i >= 5 && i <= 12)).toEqual([]);
    expect(out()).toContain(0);
    window.dispatchEvent(new Event("beforeprint"));
    expect(out()).toEqual([]);

    // A key may jump anywhere: all of it is back before the key is answered, until the next drag.
    vi.advanceTimersByTime(1000);
    selection.removeAllRanges();
    to(410);
    to(400);
    expect(out()).toContain(0);
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
    expect(out()).toEqual([]);
    to(410);
    expect(out()).toEqual([]);
    vi.advanceTimersByTime(1000);
    to(420);
    to(410);
    expect(out()).toContain(0);

    // So may a press, unless it is the edge that is caught again to drag on.
    const edge = document.createElement("div");
    edge.setAttribute("role", "separator");
    document.body.append(edge);
    edge.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(out()).toContain(0);
    to(420);
    expect(out()).toContain(0);
    box.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(out()).toEqual([]);
  });
});
