// @vitest-environment jsdom
/**
 * LiveNumber (chat/live-number.tsx): a conversation's statistic counts on the kit's AnimatedNumber
 * only for a change the reader watches.
 *
 * - Given the figure is loaded and counting, a new value keeps the same AnimatedNumber, which
 *   passes through the values between, frame by frame, and settles on the new one.
 * - Given the history is still loading, the loaded value mounts a fresh AnimatedNumber (it shows
 *   at once), including on the render that turns counting on.
 * - Given another conversation (`scope`), the new value shows at once.
 *
 * CountRoom keeps room for the longest figure while it may count: none at rest, and after a run
 * only until the last count has settled. The room is a contained box of a fixed size, so a count
 * lays out nothing outside it, and it is as wide as the value being counted to.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountRoom, LiveNumber } from "../chat/live-number";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const format = (n: number) => String(Math.round(n));
function show(value: number, counting: boolean, scope = "s1") {
  act(() => root.render(h(LiveNumber, { value, format, counting, scope })));
  return host.querySelector("[data-slot=animated-number]");
}

describe("LiveNumber", () => {
  it("keeps one counting number across a watched change", () => {
    const first = show(10, true);
    const next = show(20, true);
    expect(next).toBe(first);
  });

  it("counts through the values between on a watched change", () => {
    let frame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      frame = run;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frame = null;
    });
    try {
      const shown = () => Number(show(1000, true)!.querySelector("[aria-hidden]")!.textContent);
      show(0, true);
      const seen = [shown()];
      let now = performance.now();
      for (let i = 0; i < 120 && frame; i++) {
        const run = frame as FrameRequestCallback;
        frame = null;
        now += 16;
        act(() => run(now));
        seen.push(shown());
      }
      expect(seen[0]).toBe(0);
      expect(seen.at(-1)).toBe(1000);
      const between = seen.filter((n) => n > 0 && n < 1000);
      expect(between.length).toBeGreaterThan(3);
      expect(between).toEqual([...between].sort((x, y) => x - y));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows the loaded value at once: a fresh number when a load finishes", () => {
    const placeholder = show(0, false);
    const loaded = show(8200, true);
    expect(loaded).not.toBe(placeholder);
    expect(loaded?.querySelector(".sr-only")?.textContent).toBe("8200");
    expect(loaded?.querySelector("[aria-hidden]")?.textContent).toBe("8200");
  });

  it("shows another conversation's value at once", () => {
    const one = show(10, true, "s1");
    const other = show(500, true, "s2");
    expect(other).not.toBe(one);
    expect(other?.querySelector("[aria-hidden]")?.textContent).toBe("500");
  });
});

describe("CountRoom", () => {
  it("keeps its room through a run and a moment after, and none at rest", () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty("--duration-spring-effects-default", "230ms");
    try {
      const box = (counting: boolean, figure = "0") => {
        act(() => root.render(h(CountRoom, { counting, figure, children: figure })));
        return host.querySelector("span")!;
      };
      const reserved = (counting: boolean) => box(counting).style.width !== "";
      expect(reserved(false)).toBe(false);
      expect(reserved(true)).toBe(true);
      expect(box(true).className).toContain("[contain:size_layout]");
      expect(box(true, "<$0.001").style.width).toBe("7.2ch");
      expect(reserved(false)).toBe(true);
      act(() => vi.advanceTimersByTime(1000));
      expect(reserved(false)).toBe(false);
      expect(box(false).className).not.toContain("contain");
    } finally {
      vi.useRealTimers();
      document.documentElement.style.cssText = "";
    }
  });
});
