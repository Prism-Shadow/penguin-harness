// @vitest-environment jsdom
/**
 * A line that ends in an ellipsis (components/ui/truncated.tsx) says itself whole in a hint, and only
 * while it is cut: the room or the words can change under a pointer that rests on it. A sidebar title
 * scrolls its tail into view instead.
 */
import { act, createElement as h, useState } from "react";
import { TooltipProvider } from "@prismshadow/penguin-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Truncated } from "../src/components/ui/truncated";
import { mount, unmountAll } from "./helpers/dom";

const LONG = "Refactor the nightly export";
/** The room the line has, and one unit of width for each letter. */
let room = 0;
type Told = (entries: unknown[]) => void;
let resized: Told[] = [];
let setText: (text: string) => void;

function Line() {
  const [text, set] = useState(LONG);
  setText = set;
  return h(TooltipProvider, { delay: 0, closeDelay: 0 } as never, h(Truncated, { text }));
}

const line = () =>
  [...document.querySelectorAll<HTMLElement>("span")].find((el) =>
    el.className.includes("truncate"),
  )!;
const hint = () => document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? null;
// The pointer moves onto it, from elsewhere each time: over what is under one at rest no hint opens.
let place = 0;
const hover = () =>
  act(async () => {
    const at = { bubbles: true, pointerType: "mouse", clientX: ++place };
    for (const type of ["pointerover", "pointermove"])
      line().dispatchEvent(new PointerEvent(type, at));
  });
/** The browser's word that sizes have changed. */
const resize = (width: number) =>
  act(async () => {
    room = width;
    for (const told of resized) told([]);
  });

beforeEach(() => {
  resized = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly told: Told) {}
      observe() {
        resized.push(this.told);
        queueMicrotask(() => this.told([]));
      }
      unobserve() {}
      disconnect() {
        resized = resized.filter((told) => told !== this.told);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: room }) as DOMRect,
  );
  // jsdom measures no words.
  Range.prototype.getBoundingClientRect = function () {
    return { width: this.toString().length } as DOMRect;
  };
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  vi.unstubAllGlobals();
});

/** The line under the pointer, which came to it in one move and rests there. */
async function rest() {
  await mount(h(Line));
  await hover();
}

it("has no hint while the line is whole", async () => {
  room = 100;
  await rest();
  expect(hint()).toBeNull();
});

it("has the hint while the line is cut, and loses it when the room grows", async () => {
  room = 10;
  await rest();
  expect(hint()).toContain(LONG);
  await resize(100);
  expect(hint()).toBeNull();
});

it("is the same element before and after, so nothing new comes under the resting pointer", async () => {
  room = 10;
  await mount(h(Line));
  const before = line();
  await hover();
  expect(hint()).toContain(LONG);
  expect(line()).toBe(before);
});

it("loses the hint when the words get shorter", async () => {
  room = 10;
  await rest();
  await act(async () => setText("Export"));
  expect(hint()).toBeNull();
});

it("keeps penguin-ui's app-wide hint for cut lines off itself, only while it is pointed at", async () => {
  room = 10;
  await rest();
  expect(line().hasAttribute("data-tooltip-owned")).toBe(true);
  await act(async () => {
    line().dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }));
  });
  expect(line().hasAttribute("data-tooltip-owned")).toBe(false);
});

it("scrolls a cut title by what is hidden, and has no hint over it", async () => {
  room = 10;
  await mount(h(TooltipProvider, null, h(Truncated, { text: LONG, scrollReveal: true })));
  expect(line().className).toContain("title-scroll");
  expect(line().style.getPropertyValue("--title-scroll-shift")).toBe(`-${LONG.length - room}px`);
  await hover();
  expect(hint()).toBeNull();
  await resize(100);
  expect(line().className).not.toContain("title-scroll");
});
