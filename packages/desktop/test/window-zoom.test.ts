/**
 * The page's zoom and the traffic lights (src/window-zoom.ts): the page measures its top row in its
 * own pixels, macOS places the lights in the window's.
 *
 * - Given a page that has placed the lights, at every step of the View menu's zoom the shell gets
 *   the row's centre in the window's points.
 * - Given a zoom change, the lights are placed anew although the page reports nothing, since the
 *   row's height in its own pixels is the same; listeners hear the new zoom once.
 * - Given the window's size changing without the zoom, nothing is sent.
 * - Given a page that has placed nothing (the sign-in page), a zoom moves no lights.
 * - Given a zoom that is only applied after the preload has run (a page that loads zoomed), the
 *   page's first report already counts it.
 */
import { describe, expect, it } from "vitest";
import { WINDOW_MATERIAL_CHANNEL, rowCenterValue } from "../src/window-material.js";
import { windowZoom } from "../src/window-zoom.js";

/** Chromium's zoom steps as Electron's menu roles walk them: half a level each, 1.2 to its power. */
const STEPS = Array.from({ length: 33 }, (_, i) =>
  Math.max(0.25, Math.min(5, 1.2 ** (i / 2 - 7.5))),
);

function setup(zoom = 1) {
  let factor = zoom;
  const sent: unknown[][] = [];
  const resized: Array<() => void> = [];
  const bridge = windowZoom(
    { getZoomFactor: () => factor },
    { addEventListener: (_type, listener) => resized.push(listener) },
    { send: (...args) => sent.push(args) },
  );
  return {
    bridge,
    placed: () =>
      sent
        .splice(0)
        .map(([channel, y]) => (expect(channel).toBe(WINDOW_MATERIAL_CHANNEL.placeButtons), y)),
    apply: (next: number) => {
      factor = next;
    },
    resize: () => resized.forEach((listener) => listener()),
  };
}

describe("the page's zoom", () => {
  it("puts the lights on the row at every step", () => {
    const { bridge, placed, apply, resize } = setup();
    bridge.placeWindowButtons(36);
    expect(placed()).toEqual([36]);
    for (const step of STEPS) {
      apply(step);
      resize();
      const [y, ...more] = placed();
      expect(more).toEqual([]);
      expect(y).toBeCloseTo(36 * step, 6);
      // The shell takes it: a page at five times its size is not a page's mistake.
      expect(rowCenterValue(y)).toBe(y);
    }
  });

  it("tells its listeners once, and nothing when only the window's size changes", () => {
    const { bridge, placed, apply, resize } = setup();
    const heard: number[] = [];
    const off = bridge.onZoomChange((zoom) => heard.push(zoom));
    bridge.placeWindowButtons(36);
    placed();
    resize();
    expect(placed()).toEqual([]);
    apply(1.5);
    resize();
    resize();
    expect(heard).toEqual([1.5]);
    expect(bridge.zoomFactor()).toBe(1.5);
    expect(placed()).toEqual([54]);
    off();
    apply(1);
    resize();
    expect(heard).toEqual([1.5]);
  });

  it("moves no lights for a page that has placed none", () => {
    const { bridge, placed, apply, resize } = setup();
    apply(1.2);
    resize();
    expect(placed()).toEqual([]);
    expect(bridge.zoomFactor()).toBe(1.2);
  });

  it("counts a zoom that came after the preload ran", () => {
    const { bridge, placed, apply } = setup();
    apply(2);
    bridge.placeWindowButtons(36);
    expect(placed()).toEqual([72]);
    expect(bridge.zoomFactor()).toBe(2);
  });

  it("sends nothing for what is no number", () => {
    const { bridge, placed } = setup();
    bridge.placeWindowButtons("36" as unknown as number);
    expect(placed()).toEqual([]);
  });
});
