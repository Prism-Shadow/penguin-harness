// @vitest-environment jsdom
/**
 * What a panel in the page's corner tells the page's content (lib/page-corner.ts), in a page.
 *
 * - Given a panel standing in the messages' column, the column is told, and how tall the panel is,
 *   so that its last message can end above it; once the panel is gone, it is told neither.
 * - Given a hidden panel that is then shown, with nothing on the page changing its size, the column
 *   is told as well.
 * - Given one panel giving way to another over the same column (the pill to the open guide), the
 *   room goes over in one step: taken away in between, it would pull a view at the end off it.
 * - Given something of the page's open over it, the panel has no corner until that is closed.
 * - Given a row marked by its parts, a panel may stand in the row's empty side, not over a part.
 * - Given a panel beside the column, or one that is hidden, the column is told nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useCallback, useRef, useState } from "react";
import { MemoryRouter } from "react-router";
import { usePageCorner, usePageCornerArea } from "../src/lib/page-corner";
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
    inert: hidden,
    "data-bottom": corner?.bottom,
    ref: (el: HTMLDivElement | null) => {
      ref.current = el;
      at(0, 0, 80, 36)(el);
      if (el !== null) el.inert = hidden;
    },
  });
}

function Area() {
  const [area, setArea] = useState<HTMLElement | null>(null);
  usePageCornerArea(area);
  const box = at(0, 0, 390, 844);
  return h("div", {
    ref: useCallback((el: HTMLElement | null) => {
      box(el);
      setArea(el);
    }, []),
  });
}

function page(panel: { hidden: boolean; key?: string } | null, columnWidth = 390, menu = false) {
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
const room = () => document.getElementById("messages")!.style.getPropertyValue("--corner-room");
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
    await settled();
    expect(told()).toBe(true);
    expect(room()).toBe("36px");
    await rerender(page(null));
    await settled();
    expect(told()).toBe(false);
    expect(room()).toBe("");
  });

  it("is told when a hidden panel is shown", async () => {
    const { rerender } = await mount(page({ hidden: true }));
    await settled();
    expect(told()).toBe(false);
    await rerender(page({ hidden: false }));
    await settled();
    expect(told()).toBe(true);
    expect(room()).toBe("36px");
  });

  it("keeps its room while one panel gives way to another", async () => {
    const { rerender } = await mount(page({ hidden: false, key: "pill" }));
    await settled();
    const taken = vi.spyOn(document.getElementById("messages")!.style, "removeProperty");
    await rerender(page({ hidden: false, key: "panel" }));
    await settled();
    expect(taken).not.toHaveBeenCalled();
    expect(room()).toBe("36px");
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

  it("leaves a row's empty side to the panel, and none of its parts", async () => {
    const row = (partWidth: number) =>
      h(
        MemoryRouter,
        null,
        h(
          "div",
          { "data-page-viewport": "", ref: at(0, 0, 390, 844) },
          // What makes this page name its content: a page that names none is content all over.
          h(Area),
          h(
            "div",
            { "data-corner-keep": "parts", ref: at(0, 780, 390, 40) },
            h("button", { ref: at(0, 780, partWidth, 40) }),
          ),
        ),
        h(Panel, { hidden: false }),
      );
    const bottom = () => Number(document.getElementById("panel")!.dataset.bottom);
    await mount(row(200));
    expect(bottom()).toBe(16);
    await unmountAll();
    await mount(row(340));
    expect(bottom()).toBeGreaterThan(844 - 780);
  });

  it("is told nothing by a panel beside it, or a hidden one", async () => {
    await mount(page({ hidden: false }, 200));
    await settled();
    expect(told()).toBe(false);
    await unmountAll();
    await mount(page({ hidden: true }));
    await settled();
    expect(told()).toBe(false);
  });
});
