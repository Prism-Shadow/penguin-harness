/**
 * @vitest-environment jsdom
 *
 * How far the sidebar scrolls to show the open conversation: no further than it must. And the
 * scroll is known at once to what holds the list's view in place.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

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

  /** A row in a folder that opens, and frames that come when the test says. */
  const inFolder = () => {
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
    const { list, item } = listWithRow();
    const panel = list.appendChild(document.createElement("div"));
    panel.dataset.slot = "collapsible-content";
    panel.append(item);
    // jsdom has no transitions: these are the ones a real browser would name.
    const running: { height: number | null } = { height: null };
    panel.getAnimations = () =>
      (running.height === null
        ? [{ playState: "running" }]
        : [
            {
              playState: "running",
              transitionProperty: "height",
              effect: { getComputedTiming: () => ({ progress: running.height }) },
            },
          ]) as unknown as Animation[];
    return { list, panel, item, running, frame, waiting: () => due.length };
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const never = () => false;

  // The list's end less the 2.5 rem of its fade.
  const PLACE = 900 + 26 - (600 - 40);

  it("goes as far as the folder is open, however long a busy machine's frames take", () => {
    const { list, panel, item, running, frame, waiting } = inFolder();
    panel.setAttribute("data-starting-style", "");
    bringIntoView(() => item, never);
    frame(980);
    expect(list.scrollTop, "still closed").toBe(0);
    panel.removeAttribute("data-starting-style");
    for (const [at, open] of [
      [2600, 0.25],
      [2700, 0.75],
    ] as const) {
      running.height = open;
      frame(at);
      expect(list.scrollTop, `${open} open`).toBeCloseTo(PLACE * open, 5);
    }
    running.height = null;
    frame(4900);
    expect(list.scrollTop).toBe(PLACE);
    expect(waiting()).toBe(0);
  });

  it("keeps its gap under the pinned heading to the end, coming from below", () => {
    const { list, item, running, frame } = inFolder();
    // The row is 3 px over the list's top edge, less than the gap: on the way it is past the edge.
    list.scrollTop = 903;
    bringIntoView(() => item, never);
    for (const [at, open] of [
      [16, 0.5],
      [32, 0.9],
      [48, null],
    ] as const) {
      running.height = open;
      frame(at);
    }
    expect(item.getBoundingClientRect().top).toBe(4);
  });

  it("makes up on the way for what the list was too short for", () => {
    const { list, item, running, frame } = inFolder();
    let top = 0;
    let end = 40;
    Object.defineProperty(list, "scrollTop", {
      get: () => top,
      set: (to: number) => (top = Math.min(to, end)),
    });
    running.height = 0.5;
    bringIntoView(() => item, never);
    frame(16);
    expect(list.scrollTop).toBe(end);
    end = 1000;
    running.height = 0.75;
    frame(32);
    expect(list.scrollTop, "half of what is left").toBeCloseTo(40 + (PLACE - 40) / 2, 5);
    running.height = 1;
    frame(48);
    expect(list.scrollTop).toBe(PLACE);
  });

  it("stays where a hand takes it on the way", () => {
    const { list, item, running, frame, waiting } = inFolder();
    let taken = false;
    running.height = 0.5;
    bringIntoView(
      () => item,
      () => taken,
    );
    frame(16);
    list.scrollTop = 10;
    taken = true;
    frame(32);
    expect(list.scrollTop).toBe(10);
    expect(waiting()).toBe(0);
  });

  it("lets go of a folder that is closed again on the way", () => {
    const { list, panel, item, running, frame, waiting } = inFolder();
    running.height = 0.5;
    bringIntoView(() => item, never);
    frame(16);
    const there = list.scrollTop;
    expect(there).toBeGreaterThan(0);
    // Its way back is an animation of the height as well.
    panel.setAttribute("data-closed", "");
    running.height = 0.9;
    frame(32);
    expect(list.scrollTop).toBe(there);
    expect(waiting()).toBe(0);
  });

  it("has the list's place kept before it measures, each time it scrolls", () => {
    const { list, item, running, frame } = inFolder();
    // What the folder has grown by above the view, made up for.
    const keep = vi.fn(() => (list.scrollTop += 100));
    running.height = 0.5;
    bringIntoView(() => item, never, { keep });
    frame(16);
    expect(list.scrollTop).toBe(100 + (PLACE - 100) / 2);
    running.height = null;
    frame(32);
    expect(keep).toHaveBeenCalledTimes(2);
    expect(list.scrollTop).toBe(PLACE);
  });

  it("is over at once in an open folder, whatever else runs in it", () => {
    const { list, item, frame, waiting } = inFolder();
    bringIntoView(() => item, never);
    frame(16);
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(waiting()).toBe(0);
  });

  it("gives up on a row that does not come", () => {
    const { frame, waiting } = inFolder();
    bringIntoView(() => null, never);
    frame(16);
    expect(waiting()).toBe(1);
    frame(1100);
    expect(waiting()).toBe(0);
  });

  it("shows a list that arrives in its place from the first frame", () => {
    const { list, item } = listWithRow();
    bringIntoView(
      () => item,
      () => false,
      { arriving: true },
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
      { arriving: true },
    );
    expect(list.scrollTop).toBe(0);
    expect(observe, "not the row, which is skipped a frame longer").toHaveBeenCalledWith(rows);
    sized();
    vi.unstubAllGlobals();
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(disconnect).toHaveBeenCalled();
  });
});
