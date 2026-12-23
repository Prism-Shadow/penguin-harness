// @vitest-environment jsdom
/**
 * What a panel in the page's corner tells the page's content (lib/page-corner.ts), in a page.
 *
 * - Given a panel standing in the messages' column, the column is told, so that its last message
 *   can end above the panel; once the panel is gone, it is not.
 * - Given something of the page's open over it, the panel has no corner until that is closed.
 * - Given a panel beside the column, or one that is hidden, the column is told nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useRef } from "react";
import { MemoryRouter } from "react-router";
import { usePageCorner } from "../src/lib/page-corner";
import { mount, run, unmountAll } from "./helpers/dom";

const at =
  (left: number, top: number, width: number, height: number) => (el: HTMLElement | null) => {
    if (el === null) return;
    const box = { left, top, width, height, right: left + width, bottom: top + height };
    el.getBoundingClientRect = () => box as DOMRect;
    Object.defineProperty(el, "offsetWidth", { value: width });
    Object.defineProperty(el, "offsetHeight", { value: height });
  };

function Panel({ hidden }: { hidden: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const corner = usePageCorner(ref);
  return h("div", {
    id: "panel",
    "data-placed": corner !== null,
    ref: (el: HTMLDivElement | null) => {
      ref.current = el;
      at(0, 0, 80, 36)(el);
      if (el !== null) el.inert = hidden;
    },
  });
}

function page(panel: { hidden: boolean } | null, columnWidth = 390, menu = false) {
  return h(
    MemoryRouter,
    null,
    h(
      "div",
      { "data-page-viewport": "", ref: at(0, 0, 390, 844) },
      h("div", { id: "messages", "data-corner-keep": "content", ref: at(0, 60, columnWidth, 700) }),
      menu ? h("div", { "data-corner-keep": "clear", ref: at(330, 300, 56, 56) }) : null,
    ),
    panel === null ? null : h(Panel, panel),
  );
}
/** The corner is measured again a moment after the page changes. */
const settled = () => run(() => new Promise<void>((done) => setTimeout(done, 250)));
const told = () => document.getElementById("messages")!.hasAttribute("data-corner-over");

beforeEach(() => {
  vi.stubGlobal("innerWidth", 390);
  vi.stubGlobal("innerHeight", 844);
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("the content a corner panel stands over", () => {
  it("is told for as long as the panel is there", async () => {
    const { rerender } = await mount(page({ hidden: false }));
    expect(told()).toBe(true);
    await rerender(page(null));
    expect(told()).toBe(false);
  });

  it("has no panel over it while something of the page's is open", async () => {
    const placed = () => document.getElementById("panel")!.dataset.placed;
    const { rerender } = await mount(page({ hidden: false }));
    expect(placed()).toBe("true");
    await rerender(page({ hidden: false }, 390, true));
    await settled();
    expect(placed()).toBe("false");
    await rerender(page({ hidden: false }));
    await settled();
    expect(placed()).toBe("true");
  });

  it("is told nothing by a panel beside it, or a hidden one", async () => {
    await mount(page({ hidden: false }, 200));
    expect(told()).toBe(false);
    await unmountAll();
    await mount(page({ hidden: true }));
    expect(told()).toBe(false);
  });
});
