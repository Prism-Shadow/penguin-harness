// @vitest-environment jsdom
/**
 * The place a reader is at, kept while records join above (reading-place.ts):
 *   - the text went down the screen, and the distance is what the scroll position has to make up;
 *   - the element being read was drawn anew, so the next best one tells the distance;
 *   - an element pinned to the top of the screen is never the mark;
 *   - nothing of the text is left, so nothing moves.
 * jsdom lays nothing out: every element gets its place from a table here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { movedSince, readingPlace } from "../chat/reading-place.js";

const at = new Map<Element, { top: number; height: number }>();
let scroller: HTMLElement;
let column: HTMLElement;

function add(parent: Element, name: string, top: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.dataset.name = name;
  at.set(el, { top, height });
  return parent.appendChild(el);
}
const names = () => readingPlace(scroller).map(({ el }) => el.dataset.name);

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const { top, height } = at.get(this) ?? { top: 0, height: 0 };
    return new DOMRect(0, top, 100, height);
  });
  // The conversation starts 50 px below the top of the window.
  scroller = add(document.body, "scroller", 50, 600);
  column = add(scroller, "column", -900, 3000);
});
afterEach(() => {
  vi.restoreAllMocks();
  at.clear();
  document.body.replaceChildren();
});

describe("the reader's place", () => {
  it("is the innermost element at the top of the screen, then what it is in, then the rows below and above", () => {
    add(column, "read", -900, 900);
    const reading = add(column, "reading", 0, 400);
    add(reading, "above the fold", 0, 40);
    add(reading, "line", 40, 60);
    add(column, "next", 400, 500);
    expect(names()).toEqual(["line", "reading", "next", "read"]);
  });

  it("tells how far the text went when records joined above it", () => {
    const reading = add(column, "reading", 80, 400);
    const place = readingPlace(scroller);
    expect(movedSince(scroller, place)).toBe(0);
    at.set(reading, { top: 1280.36, height: 400 });
    expect(movedSince(scroller, place)).toBeCloseTo(1200.36);
  });

  it("goes by the next best element where the one being read was drawn anew", () => {
    const reading = add(column, "reading", 0, 400);
    const line = add(reading, "line", 40, 60);
    const place = readingPlace(scroller);
    line.remove();
    at.set(reading, { top: 700, height: 400 });
    expect(movedSince(scroller, place)).toBe(700);
  });

  it("never goes by an element pinned to the top of the screen", () => {
    const reading = add(column, "reading", -300, 900);
    add(reading, "head", 50, 30).style.position = "sticky";
    add(reading, "text", 30, 500);
    expect(names()[0]).toBe("text");
  });

  it("moves nothing when nothing of the text is left", () => {
    const reading = add(column, "reading", 80, 400);
    const place = readingPlace(scroller);
    reading.remove();
    expect(movedSince(scroller, place)).toBe(0);
  });
});
