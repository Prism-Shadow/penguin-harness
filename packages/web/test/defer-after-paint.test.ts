// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createDeferredAction,
  setNativeBrowserForTest,
  useDeferredAction,
} from "@prismshadow/penguin-web/internal";
import { flattenNestedIsAncestors } from "../scripts/optimize-web-css.mjs";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  setNativeBrowserForTest(null);
  vi.useRealTimers();
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("createDeferredAction / useDeferredAction", () => {
  it("still runs the action when no frame is painted (hidden window)", () => {
    vi.useFakeTimers();
    setNativeBrowserForTest(true);
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (() => 1) as typeof requestAnimationFrame;
    try {
      const action = createDeferredAction((fn) => fn());
      const run = vi.fn();
      action.schedule(run);
      vi.advanceTimersByTime(99);
      expect(run).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(action.isScheduled()).toBe(false);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("cancels a pending post-paint action when cancelled or superseded before paint", () => {
    vi.useFakeTimers();
    setNativeBrowserForTest(true);
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const action = createDeferredAction((fn) => fn());
      const first = vi.fn();
      const second = vi.fn();

      action.schedule(first);
      expect(action.isScheduled()).toBe(true);
      action.cancel();
      expect(action.isScheduled()).toBe(false);

      // Even if a stale rAF callback fires, the cancelled action must never run.
      for (const cb of rafQueue.splice(0)) cb(16);
      vi.runAllTimers();
      expect(first).not.toHaveBeenCalled();

      // Superseding with a second schedule runs only the second action.
      action.schedule(first);
      action.schedule(second);
      for (const cb of rafQueue.splice(0)) cb(32);
      vi.runAllTimers();
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });

  it("cancels pending actions automatically on unmount in useDeferredAction", () => {
    vi.useFakeTimers();
    setNativeBrowserForTest(true);
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const ran = vi.fn();
      let scheduleFn: ((fn: () => void) => void) | null = null;
      function Harness() {
        const { schedule } = useDeferredAction();
        scheduleFn = schedule;
        return h("div");
      }
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => root!.render(h(Harness)));
      act(() => {
        scheduleFn?.(ran);
      });
      act(() => root!.unmount());
      root = null;

      for (const cb of rafQueue.splice(0)) cb(16);
      vi.runAllTimers();
      expect(ran).not.toHaveBeenCalled();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});

describe("optimize-web-css flattenNestedIsAncestors", () => {
  it("flattens top-level :is(:is(A, B) *) when branches have equal specificity", () => {
    const out = flattenNestedIsAncestors(
      '.row-child:is(:is(.group[data-open], .group[data-state="open"]) *)',
    );
    expect(out).toEqual([
      ".group[data-open] .row-child",
      '.group[data-state="open"] .row-child',
    ]);
  });

  it("skips :is(:is(...)) inside :not() or other functional pseudo-classes", () => {
    const sel = ".row-child:not(:is(:is(.group[data-open], .group[data-state='open']) *))";
    expect(flattenNestedIsAncestors(sel)).toEqual([sel]);
  });

  it("refuses to flatten when inner branches have unequal specificity", () => {
    const sel = ".row-child:is(:is(.group, #pinned.group) *)";
    expect(flattenNestedIsAncestors(sel)).toEqual([sel]);
  });
});
