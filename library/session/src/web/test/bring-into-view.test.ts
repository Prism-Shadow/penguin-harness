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

describe("bringIntoView", () => {
  it("says that it scrolled in the same frame, not with the browser's next one", async () => {
    const list = document.createElement("div");
    list.dataset.slot = "sidebar-content";
    const item = list.appendChild(document.createElement("div"));
    list.getBoundingClientRect = () => new DOMRect(0, 0, 240, 600);
    item.getBoundingClientRect = () => new DOMRect(0, 900 - list.scrollTop, 240, 26);
    item.getClientRects = () => [item.getBoundingClientRect()] as unknown as DOMRectList;
    const heard: number[] = [];
    list.addEventListener("scroll", () => heard.push(list.scrollTop));
    bringIntoView(
      () => item,
      () => false,
    );
    await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
    expect(heard).toEqual([list.scrollTop]);
  });

  it("follows a folder that opens to its end, however long a frame of a busy machine takes", () => {
    let now = 0;
    let due: FrameRequestCallback[] = [];
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => due.push(run));
    const frame = (at: number) => {
      now = at;
      const runs = due;
      due = [];
      for (const run of runs) run(at);
    };
    const list = document.createElement("div");
    list.dataset.slot = "sidebar-content";
    const group = list.appendChild(document.createElement("div"));
    group.dataset.groupKey = "many";
    const item = group.appendChild(document.createElement("div"));
    list.getBoundingClientRect = () => new DOMRect(0, 0, 240, 600);
    item.getBoundingClientRect = () => new DOMRect(0, 900 - list.scrollTop, 240, 26);
    item.getClientRects = () => [item.getBoundingClientRect()] as unknown as DOMRectList;
    // While the folder is closed the list ends a little below what shows.
    let end = 38;
    let scrolled = 0;
    Object.defineProperty(list, "scrollTop", {
      get: () => scrolled,
      set: (to: number) => (scrolled = Math.min(to, end)),
    });
    let opening = [{ playState: "running" }];
    group.getAnimations = () => opening as unknown as Animation[];
    bringIntoView(
      () => item,
      () => false,
    );
    frame(980);
    expect(scrolled).toBe(38);
    frame(2600);
    end = 400;
    opening = [];
    frame(4200);
    expect(scrolled).toBe(900 + 26 - (600 - 40));
    expect(due).toHaveLength(0);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
