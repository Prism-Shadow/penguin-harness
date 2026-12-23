/**
 * @vitest-environment jsdom
 *
 * How far the sidebar scrolls to show the open conversation: no further than it must. And the
 * scroll is known at once to what holds the list's view in place.
 */
import { describe, expect, it, vi } from "vitest";

import { bringIntoView, leastScroll } from "../session-list/bring-into-view";

const view = { top: 80, bottom: 560, gap: 4 };
const row = (top: number) => ({ top, bottom: top + 26 });

describe("leastScroll", () => {
  it("leaves a row in view alone, at either edge too", () => {
    for (const top of [80, 300, 534]) expect(leastScroll(row(top), view)).toBe(0);
  });

  it("brings a row from below just above the bottom edge", () => {
    expect(leastScroll(row(1800), view)).toBe(1800 + 26 - 560);
  });

  it("brings a row from above just under the pinned heading, clear of the rule under it", () => {
    expect(leastScroll(row(-500), view)).toBe(-500 - 80 - 4);
  });

  it("shows the top of a row that is taller than the list", () => {
    expect(leastScroll({ top: 700, bottom: 1400 }, view)).toBe(700 - 80 - 4);
  });
});

/** A list 600 px high, and a row in it at 900 px. */
function listWithRow() {
  const list = document.createElement("div");
  list.dataset.slot = "sidebar-content";
  const item = list.appendChild(document.createElement("div"));
  list.getBoundingClientRect = () => new DOMRect(0, 0, 240, 600);
  item.getBoundingClientRect = () => new DOMRect(0, 900 - list.scrollTop, 240, 26);
  item.getClientRects = () => [item.getBoundingClientRect()] as unknown as DOMRectList;
  return { list, item };
}

describe("bringIntoView", () => {
  it("says that it scrolled in the same frame, not with the browser's next one", async () => {
    const { list, item } = listWithRow();
    const heard: number[] = [];
    list.addEventListener("scroll", () => heard.push(list.scrollTop));
    bringIntoView(
      () => item,
      () => false,
    );
    expect(list.scrollTop, "not before the rows have measured").toBe(0);
    await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
    expect(heard).toEqual([list.scrollTop]);
  });

  it("shows a list that arrives in its place from the first frame", () => {
    const { list, item } = listWithRow();
    bringIntoView(
      () => item,
      () => false,
      true,
    );
    expect(list.scrollTop).toBeGreaterThan(0);
  });

  it("waits for the first size of the rows' box while the list is folded away", () => {
    const { list, item } = listWithRow();
    const rows = list.appendChild(document.createElement("div"));
    rows.dataset.sessionRows = "";
    rows.append(item);
    let sized = () => {};
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(told: () => void) {
          sized = told;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    item.checkVisibility = () => false;
    bringIntoView(
      () => item,
      () => false,
      true,
    );
    expect(list.scrollTop).toBe(0);
    expect(observe, "not the row, which is skipped a frame longer").toHaveBeenCalledWith(rows);
    sized();
    vi.unstubAllGlobals();
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(disconnect).toHaveBeenCalled();
  });
});
