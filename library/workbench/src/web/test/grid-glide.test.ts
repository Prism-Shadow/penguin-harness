// @vitest-environment jsdom
/**
 * useGridGlide (app-center/grid-glide.ts): the App Center's tiles glide to their new cells.
 *
 * - Given the order changes, each tile that changed cells runs its transform from its old cell,
 *   the one travelling furthest drawn over the others; a tile that kept its cell does not move.
 * - Given a commit that keeps the order, nothing is measured and nothing moves.
 * - Given the first tiles (the grid loading) or a new one, it takes its cell with no glide.
 * - Given reduced motion, the tiles take their new cells at once.
 */
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGridGlide } from "@prismshadow/penguin-library-workbench/web/app-center/grid-glide";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("@prismshadow/penguin-kit", () => ({
  prefersReducedMotion: () => motion.reduced,
  timingOf: () => ({ duration: 315, easing: "linear" }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CELL = 100;
let host: HTMLDivElement;
let root: Root;
let measured: number;
let glides: { tile: string; from: string }[];

function Grid({ tiles, mark }: { tiles: string[]; mark?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useGridGlide(ref, tiles.join());
  return h(
    "div",
    { ref, "data-mark": mark },
    h(
      "ul",
      { "data-slot": "destination-grid" },
      tiles.map((id) => h("li", { key: id, id })),
    ),
  );
}
const show = (tiles: string[], mark?: string) =>
  act(() => root.render(h(Grid, { tiles, ...(mark ? { mark } : {}) })));

beforeEach(() => {
  motion.reduced = false;
  measured = 0;
  glides = [];
  // Each tile's cell is its place in the list.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    measured++;
    const index = this.tagName === "LI" ? [...this.parentElement!.children].indexOf(this) : 0;
    return new DOMRect(index * CELL, 0, CELL, CELL);
  });
  (HTMLElement.prototype as { animate: unknown }).animate = function (
    this: HTMLElement,
    keyframes: { transform: string[] },
  ) {
    glides.push({ tile: this.id, from: keyframes.transform[0]! });
    return { cancel: vi.fn(), addEventListener: vi.fn() };
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

describe("useGridGlide", () => {
  it("glides the tiles that changed cells, the furthest over the others", () => {
    show(["a", "b", "c", "d"]);
    show(["c", "a", "b", "d"]);
    expect(glides).toEqual([
      { tile: "c", from: "translate(200px, 0px)" },
      { tile: "a", from: "translate(-100px, 0px)" },
      { tile: "b", from: "translate(-100px, 0px)" },
    ]);
    expect(document.getElementById("c")!.style.zIndex).toBe("1");
    expect(document.getElementById("a")!.style.zIndex).toBe("");
  });

  it("measures nothing while the order stays", () => {
    show(["a", "b"]);
    show(["a", "b"], "drop-before-a");
    show(["a", "b"], "drop-before-b");
    expect(measured).toBe(0);
    expect(glides).toEqual([]);
  });

  it("shows the first tiles, and a new one, in place", () => {
    show([]);
    show(["a", "b"]);
    expect(glides).toEqual([]);
    show(["a", "b", "new"]);
    expect(glides).toEqual([]);
  });

  it("takes the new cells at once under reduced motion", () => {
    motion.reduced = true;
    show(["a", "b"]);
    show(["b", "a"]);
    expect(glides).toEqual([]);
  });
});
