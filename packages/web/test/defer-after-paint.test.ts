// @vitest-environment jsdom
/** The change that waits for the paint of what answers the press (lib/defer-after-paint.ts). */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createDeferredAction,
  setNativeBrowserForTest,
  useDeferredAction,
} from "../src/lib/defer-after-paint";
import { mount, unmountAll } from "./helpers/dom";

let frames: Map<number, () => void>;
const paint = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const run of due) run();
};

beforeEach(() => {
  vi.useFakeTimers();
  setNativeBrowserForTest(true);
  frames = new Map();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (frames.set(++id, run), id));
  vi.stubGlobal("cancelAnimationFrame", (which: number) => frames.delete(which));
});
afterEach(async () => {
  await unmountAll();
  setNativeBrowserForTest(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("runs the last action asked for, once, after a paint; without one in a hidden window", () => {
  const { schedule, isScheduled } = createDeferredAction((run) => run());
  const [first, second, hidden] = [vi.fn(), vi.fn(), vi.fn()];
  schedule(first);
  schedule(second);
  paint();
  expect(second).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
  schedule(hidden);
  vi.advanceTimersByTime(99);
  expect(hidden).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(hidden).toHaveBeenCalledTimes(1);
  expect(isScheduled()).toBe(false);
});

it("runs nothing that was cancelled, nor for a component that is gone", async () => {
  const run = vi.fn();
  const { schedule, cancel } = createDeferredAction((go) => go());
  schedule(run);
  cancel();
  function Row() {
    const deferred = useDeferredAction();
    return h("button", { ref: (el) => void (el && deferred.schedule(run)) });
  }
  await mount(h(Row));
  await unmountAll();
  paint();
  vi.runAllTimers();
  expect(run).not.toHaveBeenCalled();
});
