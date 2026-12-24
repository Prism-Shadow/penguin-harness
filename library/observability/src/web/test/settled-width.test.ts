// @vitest-environment jsdom
/**
 * A chart's redraw for a new width (usage/chart-parts.tsx, SettledWidth). A redraw is the dearest
 * thing on the page, so a page's charts share no frame with one another, nor with the sidebar's
 * slide.
 *
 * - Given two charts whose cards have changed, one takes its new width, and the other only once the
 *   first has been drawn.
 * - Given a card that changes while the sidebar slides, its chart keeps its width until the slide
 *   is over.
 * - Given a chart drawn anew, the old drawing goes as the new one comes, their opacities adding up
 *   to one: two translucent areas over each other would darken on the way.
 * - Given a chart that leaves the page in the middle of its redraw, the next one draws all the same.
 */
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SettledWidth } from "@prismshadow/penguin-library-observability/web/usage/chart-parts";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

let resize: ((width: number) => void)[] = [];
let frames: FrameRequestCallback[] = [];
/** Every fade begun: what fades, from and to which opacity, and its timing. */
let fades: { el: Element; opacity: unknown; timing: object }[] = [];

/** Runs one frame's callbacks. */
const frame = () =>
  run(() => {
    const due = frames;
    frames = [];
    for (const callback of due) callback(0);
  });

beforeEach(() => {
  resize = [];
  frames = [];
  fades = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(done: (entries: unknown[]) => void) {
        resize.push((width) => done([{ contentRect: { width } }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
  // The wait for a width that stands still. jsdom animates nothing, so the cross-fade stands still.
  document.documentElement.style.setProperty("--duration-spring-effects-fast", "1ms");
  Element.prototype.animate = function (this: Element, frames: unknown, timing: unknown) {
    const { duration, easing } = timing as KeyframeEffectOptions;
    fades.push({
      el: this,
      opacity: (frames as { opacity: unknown }).opacity,
      timing: { duration, easing },
    });
    return {
      cancel() {},
      finish() {},
      finished: new Promise(() => {}),
    } as unknown as Animation;
  };
});

afterEach(async () => {
  await unmountAll();
  await frame();
  document.body.removeAttribute("data-page-folding");
  document.documentElement.removeAttribute("style");
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const chart = () => mount(createElement(SettledWidth, null, createElement("i")));
/** The width a chart is drawn at: its own box, not the picture of the old one laid over it. */
const width = (root: Element) =>
  root.querySelector<HTMLElement>("[data-settled-width] > div")!.style.width;
const narrow = async () => {
  await run(() => resize.forEach((to) => to(300)));
  await run(() => new Promise((done) => setTimeout(done, 20)));
};

it("draws one chart after the other", async () => {
  const [a, b] = [(await chart()).container, (await chart()).container];
  await narrow();
  expect([width(a), width(b)]).toEqual(["400px", "400px"]);
  await frame();
  expect([width(a), width(b)]).toEqual(["300px", "400px"]);
  for (let i = 0; i < 5; i++) await frame();
  expect([width(a), width(b)]).toEqual(["300px", "300px"]);
});

it("draws nothing anew while the sidebar slides", async () => {
  const { container } = await chart();
  document.body.setAttribute("data-page-folding", "");
  await narrow();
  for (let i = 0; i < 5; i++) await frame();
  expect(width(container)).toBe("400px");
  document.body.removeAttribute("data-page-folding");
  await frame();
  expect(width(container)).toBe("300px");
});

it("goes on when the chart being drawn leaves the page", async () => {
  const a = await chart();
  const b = await chart();
  await narrow();
  await frame();
  expect(width(b.container)).toBe("400px");
  await a.unmount();
  await frame();
  expect(width(b.container)).toBe("300px");
});

it("fades the old drawing into the new one so that what is in both stays as it is", async () => {
  const { container } = await chart();
  await narrow();
  for (let i = 0; i < 5; i++) await frame();
  const room = container.querySelector<HTMLElement>("[data-settled-width]")!;
  const old = room.querySelector<HTMLElement>(":scope > [aria-hidden]")!;
  const timing = { duration: 1, easing: "ease-out" };
  expect(fades).toEqual([
    { el: old, opacity: [1, 0], timing },
    { el: room.firstElementChild, opacity: [0, 1], timing },
  ]);
  expect(old.style.mixBlendMode).toBe("plus-lighter");
  expect(room.style.isolation).toBe("isolate");
});
