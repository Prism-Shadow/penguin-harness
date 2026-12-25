// @vitest-environment jsdom
/**
 * A toast that comes is measured once, in a frame of its own (`patchBaseUiPerf()` in vite.config.ts).
 *
 * - Given no toast, when one is added, then it waits past the window's edge until it is measured,
 *   once, and starts its way in then.
 * - Given a toast that is changed before that, then it still starts, with the words it has by then.
 * - Given a toast that stands, when its words change, then it is measured again.
 * - Given two that come at once, when they are measured, then the one behind is measured without the
 *   height of the front one.
 * - Given a toast on its way out, when it is added again, then it comes in again.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Toaster, toast } from "@prismshadow/penguin-kit";
import { mount, unmountAll } from "../helpers/dom";

const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
const frames: FrameRequestCallback[] = [];
let measured = 0;
let height = 58;
/** The height each toast had on it as it was measured. */
const given: string[] = [];

/** Draws one frame. */
const frame = () => act(async () => frames.splice(0).forEach((run) => run(performance.now())));
const root = () => document.querySelector<HTMLElement>('[data-slot="toast"]')!;
const starting = () => root().hasAttribute("data-starting-style");

beforeEach(async () => {
  measured = 0;
  height = 58;
  given.length = 0;
  frames.length = 0;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.dataset.slot !== "toast") return 0;
      measured++;
      given.push(`${this.textContent} ${this.style.height}`);
      return height;
    },
  });
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => (frames[id - 1] = () => {}));
  await mount(h(Toaster));
});
afterEach(async () => {
  await act(async () => toast.close());
  await unmountAll();
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", own);
  vi.unstubAllGlobals();
});

it("waits for the frame after its own, and is measured once", async () => {
  await act(async () => void toast.add({ title: "Moved", timeout: 0 }));
  await frame();
  expect(measured).toBe(0);
  expect(starting()).toBe(true);
  await frame();
  expect(measured).toBe(1);
  expect(starting()).toBe(false);
  expect(root().style.getPropertyValue("--toast-height")).toBe("58px");
  await frame();
  expect(measured).toBe(1);
});

it("starts with the words it has by then", async () => {
  await act(async () => void toast.add({ id: "one", title: "Moving", timeout: 0 }));
  await frame();
  await act(async () => toast.update("one", { title: "Moved" }));
  await frame();
  await frame();
  expect(starting()).toBe(false);
  expect(root().textContent).toContain("Moved");
});

it("is measured again when its words change", async () => {
  await act(async () => void toast.add({ id: "one", title: "Moved", timeout: 0 }));
  await frame();
  await frame();
  height = 78;
  await act(async () => toast.update("one", { title: "Moved to the start of the list" }));
  expect(root().style.getPropertyValue("--toast-height")).toBe("78px");
});

it("is measured by itself when two come at once", async () => {
  await act(async () => {
    toast.add({ title: "Behind", timeout: 0 });
    toast.add({ title: "Front", timeout: 0 });
  });
  await frame();
  await frame();
  expect(given).toHaveLength(2);
  expect(given.find((one) => one.startsWith("Front"))).toMatch(/ $/);
  expect(given.find((one) => one.startsWith("Behind"))).toMatch(/ auto$/);
});

it("comes in again when it is added on its way out", async () => {
  await act(async () => void toast.add({ id: "one", title: "Moved", timeout: 0 }));
  await frame();
  await frame();
  await act(async () => toast.close("one"));
  await act(async () => void toast.add({ id: "one", title: "Moved again", timeout: 0 }));
  await frame();
  await frame();
  expect(starting()).toBe(false);
  expect(root().hasAttribute("data-ending-style")).toBe(false);
  expect(root().textContent).toContain("Moved again");
});
