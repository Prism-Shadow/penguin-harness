// @vitest-environment jsdom
/**
 * useRowArrivals (chat/body/row-arrivals.ts): how a work group's rows arrive.
 *
 * - Given a group that mounts, reopens, or gained rows while folded, no row animates.
 * - Given a row appended to an open group, that row alone fades in.
 * - Given the run is live, or the transcript is at its bottom, the list takes its new height at
 *   once: no height animation, no clip. A glide already under way ends with its clip.
 * - Given a settled group read further up, the list glides from its old height to its new one.
 */
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRowArrivals } from "../chat/body/row-arrivals";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROW = 40;
let host: HTMLDivElement;
let root: Root;
let resized: (() => void)[];
/** The rows that faded in, and the heights the list glided between. */
let fades: string[];
let glides: string[][];

class FakeAnimation extends EventTarget {
  cancel() {
    this.dispatchEvent(new Event("cancel"));
  }
}

interface GroupProps {
  rows: string[];
  open?: boolean;
  live?: boolean;
}
function Group({ rows, open = true, live = true }: GroupProps) {
  const ref = useRef<HTMLDivElement>(null);
  useRowArrivals(ref, rows, open, live);
  return h(
    "div",
    { "data-slot": "message-scroller-viewport" },
    h(
      "div",
      { ref, "data-slot": "rows" },
      rows.map((key) => h("div", { key, "data-row-key": key })),
    ),
  );
}
const list = () => host.querySelector<HTMLElement>("[data-slot=rows]")!;
function show(props: GroupProps) {
  act(() => root.render(h(Group, props)));
  act(() => resized.forEach((notify) => notify()));
}
/** Puts the transcript's end `below` px under the view, the list's own height included. */
function transcript(below: number) {
  const view = host.querySelector<HTMLElement>("[data-slot=message-scroller-viewport]")!;
  Object.defineProperties(view, {
    clientHeight: { configurable: true, value: 500 },
    scrollTop: { configurable: true, value: 0 },
    scrollHeight: { configurable: true, get: () => 500 + below + list().children.length * ROW },
  });
}

beforeEach(() => {
  document.documentElement.style.cssText =
    "--duration-spring-effects-default: 230ms; --duration-spring-spatial-default: 315ms";
  fades = [];
  glides = [];
  resized = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(notify: (entries: unknown[]) => void) {
        resized.push(() => notify([]));
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return new DOMRect(0, 0, 100, this.children.length * ROW);
  });
  (HTMLElement.prototype as { animate: unknown }).animate = function (
    this: HTMLElement,
    keyframes: { height?: string[] },
  ) {
    if (keyframes.height) glides.push(keyframes.height);
    else fades.push(this.dataset.rowKey!);
    return new FakeAnimation();
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  document.documentElement.style.cssText = "";
});

describe("useRowArrivals", () => {
  it("shows the rows of a group that mounts settled", () => {
    show({ rows: ["a", "b"] });
    expect(fades).toEqual([]);
    expect(glides).toEqual([]);
  });

  it("shows rows gained while folded settled, on reopening too", () => {
    show({ rows: ["a"] });
    show({ rows: ["a"], open: false });
    show({ rows: ["a", "b"], open: false });
    show({ rows: ["a", "b", "c"], open: true });
    expect(fades).toEqual([]);
    expect(glides).toEqual([]);
    // From then on it is an open group like any other.
    show({ rows: ["a", "b", "c", "d"] });
    expect(fades).toEqual(["d"]);
  });

  it("fades in only the row appended during a run, with no glide and no clip", () => {
    show({ rows: ["a"] });
    transcript(1000);
    show({ rows: ["a", "b"] });
    show({ rows: ["a", "b"] });
    show({ rows: ["a", "b", "c"] });
    expect(fades).toEqual(["b", "c"]);
    expect(glides).toEqual([]);
    expect(list().style.overflow).toBe("");
  });

  it("does not glide a settled group in a transcript at its bottom", () => {
    show({ rows: ["a"], live: false });
    transcript(0);
    show({ rows: ["a", "b"], live: false });
    expect(fades).toEqual(["b"]);
    expect(glides).toEqual([]);
    expect(list().style.overflow).toBe("");
  });

  it("glides a settled group read further up, until a run comes back", () => {
    show({ rows: ["a"], live: false });
    transcript(1000);
    show({ rows: ["a", "b"], live: false });
    expect(glides).toEqual([["40px", "80px"]]);
    expect(list().style.overflow).toBe("clip");
    show({ rows: ["a", "b", "c"], live: true });
    expect(glides).toHaveLength(1);
    expect(list().style.overflow).toBe("");
  });
});
