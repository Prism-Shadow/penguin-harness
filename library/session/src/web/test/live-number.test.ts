// @vitest-environment jsdom
/**
 * LiveNumber (chat/live-number.tsx): a conversation's statistic counts on the kit's AnimatedNumber
 * only for a change the reader watches.
 *
 * - Given the figure is loaded and counting, a new value keeps the same AnimatedNumber (it counts).
 * - Given the history is still loading, the loaded value mounts a fresh AnimatedNumber (it shows
 *   at once), including on the render that turns counting on.
 * - Given another conversation (`scope`), the new value shows at once.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LiveNumber } from "../chat/live-number";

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
