// @vitest-environment jsdom
/**
 * A size measured on every frame of a drag or a fold, held outside React (LiveSize).
 *
 * - A component that asks for a value made from the size renders when that value changes, not when
 *   the size does.
 * - The outline rail asks for its tick count and pitch: a composer folding under it, frame by
 *   frame, renders the rail only when another tick fits.
 * - Where the free margin gets too narrow for the rail, or wide enough again, the rail and the
 *   toolbar's button change places in the frame that measures it, and the page renders nothing.
 */
import { act, createElement as h, useRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  ConversationOutline,
  OutlineMenuButton,
  useOutlineRailFit,
} from "@prismshadow/penguin-library-session/web/chat/conversation-outline";
import { LiveSize, useLiveSize } from "@prismshadow/penguin-web/internal";
import { railWindowHalf } from "@prismshadow/penguin-library-session/web/chat/outline-model";

it("renders for a changed answer, not for a changed size", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const size = new LiveSize();
  const seen: number[] = [];
  function Rail() {
    seen.push(useLiveSize(size, (height) => railWindowHalf(height ?? 0)));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(h(Rail)));
  act(() => size.set(200));
  const settled = seen.length;
  expect(seen.at(-1)).toBe(railWindowHalf(200));
  // 195 to 202 px: one window of ticks, whatever the height in between.
  expect(railWindowHalf(195)).toBe(railWindowHalf(202));
  for (const height of [201.5, 202, 198.25, 195]) act(() => size.set(height));
  expect(seen).toHaveLength(settled);
  act(() => size.set(120));
  expect(seen.at(-1)).toBe(railWindowHalf(120));
  expect(seen).toHaveLength(settled + 1);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("the outline's two shapes change places without the page", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  let measured: (width: number) => void = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: (entries: unknown[]) => void) {
        measured = (width) => callback([{ contentRect: { width, height: 600 } }]);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const entries = [1, 3, 5, 7, 9, 11].map((anchorId) => ({ anchorId, question: "q", answer: "a" }));
  let pages = 0;
  function Page() {
    pages++;
    const scrollRef = useRef<HTMLDivElement>(null);
    const fit = useOutlineRailFit(scrollRef, 1, false);
    const own = { entries, scrollRef, running: false, fit };
    return h(
      "div",
      { ref: scrollRef },
      h(ConversationOutline, { ...own, version: 1 }),
      h("div", { "data-toolbar": "" }, h(OutlineMenuButton, own)),
    );
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  const shapes = () => [
    host.querySelector("[data-outline-rail]") !== null,
    host.querySelector("[data-toolbar] button") !== null,
  ];
  act(() => root.render(h(Page)));
  // From here on without `act`: what has not rendered when the observer is done comes a frame late.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  const before = pages;
  for (const [width, rail] of [
    [1200, true],
    [800, false],
    [790, false],
    [1200, true],
  ] as const) {
    measured(width);
    expect(shapes()).toEqual([rail, !rail]);
  }
  expect(pages).toBe(before);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
