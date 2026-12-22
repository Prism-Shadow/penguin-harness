// @vitest-environment jsdom
/**
 * Shared ResizeObserver & font-cache correctness for `PhraseText` (N3):
 * - Given two `PhraseText` instances sharing the same parent element,
 *   when `ResizeObserver` delivers a resize entry for that parent,
 *   then both instances re-measure and neither clobbers the other.
 * - Given one of the two sibling `PhraseText` instances unmounts,
 *   when `ResizeObserver` fires again for the shared parent,
 *   then the remaining instance is still observed and updates.
 * - Given a name of one phrase,
 *   when it is shown,
 *   then it may break between its words from the start, and nothing is measured.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhraseText } from "../app-center/phrase-text";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

describe("PhraseText shared ResizeObserver", () => {
  it("notifies multiple PhraseText instances sharing one parent element without clobbering", async () => {
    const observed = new Set<Element>();
    let cb: ResizeObserverCallback | null = null;
    class FakeRO implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        cb = callback;
      }
      observe(target: Element) {
        observed.add(target);
      }
      unobserve(target: Element) {
        observed.delete(target);
      }
      disconnect() {
        observed.clear();
      }
    }
    vi.stubGlobal("ResizeObserver", FakeRO);

    let lineWidth = 400;
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return lineWidth;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        // Every Chinese phrase probe reports 120px wide.
        return 120;
      },
    });

    try {
      const mounted = await mount(
        h(
          "div",
          { id: "shared-parent" },
          h(PhraseText, { text: "办公 人工智能助手应用" }),
          h(PhraseText, { text: "研究 深度学习模型工具" }),
        ),
      );
      const parent = document.getElementById("shared-parent")!;
      // Initially wide enough (400px > 120px): neither instance inserts <wbr>.
      expect(parent.querySelectorAll("wbr").length).toBe(0);

      // Shrink parent to 60px and fire shared ResizeObserver entry.
      lineWidth = 60;
      await run(() => {
        cb?.(
          [{ target: parent, contentRect: { width: 60 } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      });

      const spans = parent.children;
      expect(spans.length).toBe(2);
      // BOTH PhraseText siblings must have received the resize callback and inserted <wbr>.
      expect(spans[0]!.querySelectorAll("wbr").length).toBeGreaterThan(0);
      expect(spans[1]!.querySelectorAll("wbr").length).toBeGreaterThan(0);

      // Unmount the second sibling; the parent must stay observed for the first sibling.
      await mounted.rerender(
        h("div", { id: "shared-parent" }, h(PhraseText, { text: "办公 人工智能助手应用" })),
      );
      expect(observed.has(parent)).toBe(true);

      // A name of one phrase is never measured, and has its breaks from the first frame.
      await mounted.rerender(
        h("div", { id: "shared-parent" }, h(PhraseText, { key: "one", text: "深度学习模型工具" })),
      );
      expect(parent.querySelectorAll("wbr").length).toBeGreaterThan(0);
      expect(parent.textContent).toBe("深度学习模型工具");
      expect(observed.has(parent)).toBe(false);
    } finally {
      if (origClientWidth)
        Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientWidth);
      if (origOffsetWidth)
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
    }
  });
});
