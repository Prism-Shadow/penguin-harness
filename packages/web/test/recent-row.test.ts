/** @vitest-environment jsdom */
/**
 * The App Center's recent row against its width (recent-row.tsx).
 *
 * Given more cards than the row has columns,
 * When the browser first reports the row's width,
 * Then the surplus is gone before that frame is painted.
 *
 * Given cards that all fit,
 * When the browser first reports the row's width,
 * Then the row is not drawn a second time in that frame.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RecentRow } from "@prismshadow/penguin-library-workbench/web/app-center/recent-row";
import { setNativeBrowserForTest } from "../src/lib/defer-after-paint";
import { mount, run, unmountAll } from "./helpers/dom";

/** The browser's report of the row's width, which comes after layout and before the paint. */
let report: () => void = () => {};

beforeEach(() => {
  setNativeBrowserForTest(true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(heard: ResizeObserverCallback) {
        report = () =>
          heard([{ contentRect: { width: 800 } } as ResizeObserverEntry], this as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const styled = getComputedStyle;
  vi.stubGlobal("getComputedStyle", (element: Element) =>
    element.tagName === "UL" ? { gridTemplateColumns: "160px 160px 160px 160px" } : styled(element),
  );
});
afterEach(async () => {
  await unmountAll();
  setNativeBrowserForTest(null);
  vi.unstubAllGlobals();
});

/** The row with `count` cards, and how often a card was drawn up to the end of the report. */
async function reported(count: number) {
  const tile = vi.fn((id: number) => h("li", { key: id }, `App ${id}`));
  await mount(h(RecentRow<number>, { items: Array.from({ length: count }, (_, i) => i), tile }));
  let drawn = 0;
  let cards = 0;
  await run(() => {
    tile.mockClear();
    report();
    drawn = tile.mock.calls.length;
    cards = document.querySelectorAll("li").length;
  });
  return { drawn, cards };
}

it("drops the cards that don't fit before the row is painted", async () => {
  expect((await reported(6)).cards).toBe(4);
});

it("isn't drawn a second time when every card fits", async () => {
  expect(await reported(3)).toEqual({ drawn: 0, cards: 3 });
});
