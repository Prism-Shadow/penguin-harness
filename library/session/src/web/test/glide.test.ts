// @vitest-environment jsdom
/**
 * What glides as a list's rows change (session-list/glide.tsx): the rows by their old and new
 * places, what stands below them, near the view only, and which row is drawn over which.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

import { GlidingRows } from "../session-list/glide";
import { wayMade } from "../session-list/make-way";

const ROW = 30;
let glided: string[] = [];
let reduce = false;
/** How far under the list the parts stand, by id; the rows stand under each other from 0. */
const parts: Record<string, number> = {};

const page = (order: string[], still = false) =>
  h(
    "div",
    { "data-slot": "sidebar-content" },
    h(GlidingRows, {
      order,
      still,
      push: true,
      children: order.map((id) => h("li", { key: id, id })),
    }),
    ...Object.keys(parts).map((id) => h("div", { key: id, id, "data-session-group-head": "" })),
  );

beforeEach(() => {
  glided = [];
  reduce = false;
  for (const id of Object.keys(parts)) delete parts[id];
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduce"),
    addEventListener() {},
    removeEventListener() {},
  }));
  const root = document.documentElement.style;
  for (const spring of ["spatial-default", "effects-fast"])
    root.setProperty(`--duration-spring-${spring}`, "300ms");
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top =
      this.id in parts
        ? parts[this.id]! + document.querySelectorAll("li").length * ROW
        : this.tagName === "LI"
          ? [...this.parentElement!.children].indexOf(this) * ROW
          : 0;
    const height = this.getAttribute("data-slot") === "sidebar-content" ? 600 : ROW;
    return { top, height, bottom: top + height } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
  vi.stubGlobal("KeyframeEffect", class {});
  vi.stubGlobal(
    "Animation",
    class {
      effect = { getComputedTiming: () => ({ progress: 0.5 }) };
    },
  );
  Element.prototype.animate = function (this: Element, frames: PropertyIndexedKeyframes) {
    if (frames.transform || reduce)
      glided.push(`${this.id} ${reduce ? "fades" : (frames.transform as string[])[0]}`);
    return { cancel() {}, finished: new Promise(() => {}) } as unknown as Animation;
  } as typeof Element.prototype.animate;
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

const raised = () => [...document.querySelectorAll("li")].filter((li) => li.style.zIndex !== "");

it("a row that rises glides over the ones it passes", async () => {
  const view = await mount(page(["a", "b", "c"]));
  await view.rerender(page(["c", "a", "b"]));
  expect(glided.sort()).toEqual([
    "a translateY(-30px)",
    "b translateY(-30px)",
    "c translateY(60px)",
  ]);
  expect(raised().map((li) => li.id)).toEqual(["c"]);
});

it("of two that change places the one that rises is on top", async () => {
  const view = await mount(page(["a", "b"]));
  await view.rerender(page(["b", "a"]));
  expect(raised().map((li) => li.id)).toEqual(["b"]);
});

it("what stands below glides with a row that comes, near the view only", async () => {
  parts.below = 0;
  parts.far = 2000;
  const view = await mount(page(["a", "b"]));
  await view.rerender(page(["new", "a", "b"]));
  expect(glided.sort()).toEqual([
    "a translateY(-30px)",
    "b translateY(-30px)",
    "below translateY(-30px)",
  ]);
  expect(raised()).toEqual([]);
});

it("nothing glides out of view, nor as a list fills", async () => {
  const view = await mount(page([]));
  await view.rerender(page(["a", "b"]));
  await view.rerender(page(["b", "a"], true));
  expect(glided).toEqual([]);
});

it("under reduced motion a row in a new place fades in, and nothing travels", async () => {
  reduce = true;
  const view = await mount(page(["a", "b"]));
  await view.rerender(page(["b", "a"]));
  expect(glided.sort()).toEqual(["a fades", "b fades"]);
  glided = [];
  await view.rerender(page(["new", "b", "a"]));
  expect(glided).toEqual([]);
});

it("a row shows no word while another lies on it", () => {
  const steps = Array.from({ length: 41 }, (_, i) => i / 40);
  const shown = wayMade(steps, [{ from: -84, to: 56 }], 26);
  steps.forEach((at, i) => {
    if (Math.abs(-84 + 140 * at) <= 14) expect(shown[i]).toBeLessThan(0.05);
  });
  expect([shown[0], shown.at(-1)]).toEqual([1, 1]);
  // One that is past within a step is not missed.
  expect(Math.min(...wayMade([0, 0.2, 0.8, 1], [{ from: -140, to: 140 }], 26))).toBe(0);
});
