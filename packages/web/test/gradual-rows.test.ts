/**
 * @vitest-environment jsdom
 *
 * A folder of 235 conversations opens in one click. Drawing every row in that click held a frame
 * for as long as they took, so the list gives each row its place at once and draws them a few per
 * frame.
 */
import { act, createElement, type ReactElement, type Ref } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GradualRows,
  WaitingRow,
  useDrawn,
} from "../../../library/session/src/web/session-list/gradual-rows";
import { mount, settle, unmountAll } from "./helpers/dom";

let frames: FrameRequestCallback[] = [];
/** One frame of the browser. */
async function frame(): Promise<void> {
  const due = frames;
  frames = [];
  await act(async () => {
    for (const run of due) run(0);
  });
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  // jsdom has no `matchMedia`; the list asks it whether the reader wants less motion.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(async () => {
  await unmountAll();
  // What still waits goes with its list, and the frame it asked for finds nothing.
  await frame();
  vi.unstubAllGlobals();
});

const renders = new Map<number, number>();
function Row({ n, ref }: { n: number; ref?: Ref<HTMLLIElement> }): ReactElement {
  renders.set(n, (renders.get(n) ?? 0) + 1);
  const { drawn, waited } = useDrawn();
  return drawn
    ? createElement(
        "li",
        // jsdom lays nothing out: the size motion measures is the one written here.
        { ref, "data-row": n, "data-waited": waited, style: { width: 200, height: 26 } },
        `Conversation ${n}`,
      )
    : createElement(WaitingRow, { ref });
}
const list = (count: number): ReactElement => {
  const keys = Array.from({ length: count }, (_, n) => String(n));
  return createElement(
    GradualRows,
    // `children` belongs to the props' type.
    { order: keys, instant: false, children: keys.map((key, n) => createElement(Row, { key, n })) },
  );
};
const drawn = () =>
  [...document.querySelectorAll("[data-row]")].map((row) => Number(row.getAttribute("data-row")));
const places = () => document.querySelectorAll("li").length;

describe("a list drawn a few rows per frame", () => {
  it("draws a short list whole, at once", async () => {
    await mount(list(5));
    expect(drawn()).toEqual([0, 1, 2, 3, 4]);
    expect(frames).toHaveLength(0);
  });

  it("gives every row of a long list its place at once and draws the rest from the top", async () => {
    const view = await mount(list(5));
    await view.rerender(list(235));
    // The list has its whole height from the first frame: nothing below it moves again.
    expect(places()).toBe(235);
    const first = drawn().length;
    expect(first).toBeLessThan(30);
    expect(drawn()).toEqual(Array.from({ length: first }, (_, n) => n));

    let most = 0;
    for (let i = 0; i < 235 && drawn().length < 235; i++) {
      const before = drawn().length;
      await frame();
      expect(places()).toBe(235);
      most = Math.max(most, drawn().length - before);
    }
    expect(drawn()).toEqual(Array.from({ length: 235 }, (_, n) => n));
    expect(most).toBeLessThanOrEqual(6);
    expect(frames).toHaveLength(0);
  });

  it("renders a row again only when its own turn comes", async () => {
    renders.clear();
    await mount(list(100));
    while (frames.length > 0) await frame();
    expect(Math.max(...renders.values())).toBe(2);
  });

  it("tells a row that waited apart: its place was on screen, so it does not fade in", async () => {
    await mount(list(40));
    while (frames.length > 0) await frame();
    const waited = (n: number) =>
      document.querySelector(`[data-row="${n}"]`)?.getAttribute("data-waited");
    expect(waited(0)).toBe("false");
    expect(waited(39)).toBe("true");
  });

  it("drops the rows still waiting when the list goes", async () => {
    const view = await mount(list(235));
    await view.unmount();
    await frame();
    expect(frames).toHaveLength(0);
  });

  // motion gives a row it lifts out of the flow, to fade over its neighbours, a style sheet.
  const lifted = async (from: number, to: number, skipped?: boolean): Promise<number> => {
    const view = await mount(list(from));
    while (frames.length > 0) await frame();
    if (skipped !== undefined) {
      const seen = new Event("contentvisibilityautostatechange");
      Object.assign(seen, { skipped });
      document.querySelector("[data-session-rows]")!.dispatchEvent(seen);
    }
    const added = vi.spyOn(document.head, "appendChild");
    await view.rerender(list(to));
    await settle();
    expect(places()).toBe(to);
    const sheets = added.mock.calls.filter(([node]) => node.nodeName === "STYLE").length;
    added.mockRestore();
    await view.unmount();
    return sheets;
  };

  it("folds a long list back without restyling the page for each row that leaves", async () => {
    expect(await lifted(8, 5)).toBe(3);
    expect(await lifted(235, 8)).toBe(0);
  });

  it("changes without motion while the browser skips it, being out of view", async () => {
    expect(await lifted(8, 5, true)).toBe(0);
    expect(await lifted(8, 5, false)).toBe(3);
  });

  it("reserves the rows' own height for when the browser skips them", async () => {
    await mount(list(3));
    const rows = document.querySelector<HTMLElement>("[data-session-rows]")!;
    // Three rows at the kit's height (a finger gets a taller one), two gaps of half a unit.
    expect(rows.style.getPropertyValue("min-block-size")).toBe(
      "calc(var(--sidebar-row) * 3 + var(--spacing) * 1)",
    );
  });

  it("keeps a waiting row out of what a screen reader reads", async () => {
    await mount(list(40));
    const waiting = [...document.querySelectorAll("[data-row-waiting]")];
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every((row) => row.getAttribute("aria-hidden") === "true")).toBe(true);
  });
});
