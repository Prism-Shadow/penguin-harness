// @vitest-environment jsdom
/**
 * The far blocks of a text while the width of its scroll box changes (leaveFarTextOut). jsdom lays
 * nothing out, so the test says how tall a block is at each width; the open file's own rules around
 * it are in reading-place.test.ts.
 *
 * Given forty blocks in a box that shows four, and a width that goes on changing,
 * - When an edge that was dragged is let go, then they are back at once, not after a rest: the hand
 *   may go on to scroll.
 * - When they come back above the text in view, then that text moves by whole pixels of the screen
 *   at every step, as the browser scrolls after it by whole ones.
 * - When a row with blocks in it has gone meanwhile, then the ones behind it still come back.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { leaveFarTextOut, type FarText } from "../src/index";

const VIEW = 400;
let far: FarText;
let width: number;
let blocks: HTMLElement[];
let box: HTMLElement;

const heightOf = (block: HTMLElement) =>
  (block.style.contentVisibility === "hidden"
    ? parseFloat(block.style.containIntrinsicBlockSize)
    : 40_000 / width) + (parseFloat(block.style.paddingBlockEnd) || 0);
/** Where a block begins in the content. */
const startOf = (block: HTMLElement) =>
  blocks
    .slice(0, blocks.indexOf(block))
    .filter((b) => b.isConnected)
    .reduce((px, b) => px + heightOf(b), 0);
const out = () => blocks.filter((b) => b.isConnected && b.style.contentVisibility === "hidden");
const to = (px: number) => {
  width = px;
  far.sized();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("devicePixelRatio", 2);
  box = document.createElement("div");
  box.innerHTML = "<p></p>".repeat(40);
  document.body.append(box);
  blocks = [...box.querySelectorAll("p")];
  width = 400;
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;
  Object.defineProperty(box, "clientHeight", { get: () => VIEW });
  box.scrollTop = 2000;
  box.getBoundingClientRect = () => rect(0, VIEW);
  for (const block of blocks)
    block.getBoundingClientRect = () =>
      block.isConnected ? rect(startOf(block) - box.scrollTop, heightOf(block)) : rect(0, 0);
  far = leaveFarTextOut(box, () => box.children);
  to(400);
  to(401);
});

afterEach(() => {
  far.release();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const press = (type: string, on: Element) => on.dispatchEvent(new Event(type, { bubbles: true }));

it("has all of the text back soon after an edge is let go, and later where none was held", () => {
  const edge = document.createElement("div");
  edge.setAttribute("role", "separator");
  document.body.append(edge);
  expect(out().length).toBeGreaterThan(25);
  vi.advanceTimersByTime(250);
  expect(out().length).toBeGreaterThan(25);

  to(403);
  press("pointerdown", edge);
  to(405);
  expect(out().length).toBeGreaterThan(25);
  press("pointerup", edge);
  // The width the drag ends with.
  to(406);
  vi.advanceTimersByTime(250);
  expect(out()).toEqual([]);
});

it("moves the text in view by whole pixels as what is above it comes back", () => {
  const inView = blocks[22]!;
  for (const px of [407, 433, 389, 611]) {
    to(px);
    to(px + 2);
    expect(out().length).toBeGreaterThan(10);
    let at = startOf(inView);
    for (let ms = 0; ms < 1000; ms += 8) {
      vi.advanceTimersByTime(8);
      const now = startOf(inView);
      const pixels = (now - at) * 2;
      expect(Math.abs(pixels - Math.round(pixels)), `${px} px`).toBeLessThan(0.03);
      at = now;
    }
    expect(out()).toEqual([]);
    // One block is a part of a pixel taller, and no longer once the next width comes.
    expect(blocks.filter((b) => b.style.paddingBlockEnd !== "").length).toBeLessThan(2);
  }
  to(500);
  expect(blocks.filter((b) => b.style.paddingBlockEnd !== "")).toEqual([]);
});

it("brings back what stands behind blocks that are gone from the page", () => {
  const above = out().filter((b) => blocks.indexOf(b) < 20);
  expect(above.length).toBeGreaterThan(12);
  for (const block of above.slice(-3)) block.remove();
  box.scrollTop = 0;
  far.scrolled();
  expect(blocks[0]!.style.contentVisibility).toBe("");
  vi.advanceTimersByTime(1000);
  expect(out()).toEqual([]);
});
