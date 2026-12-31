/**
 * The page's zoom and the traffic lights (src/window-zoom.ts): the page measures its top row in its
 * own pixels, macOS places the lights in the window's.
 *
 * - Given a page that has placed the lights, at every step of the View menu's zoom the shell gets
 *   the row's centre in the window's points.
 * - Given a zoom change, the lights are placed anew although the page reports nothing, since the
 *   row's height in its own pixels is the same; listeners hear the new zoom at once.
 * - Given a zoom that also changes the page's row (it gets narrower than a phone's), the lights are
 *   placed once, on the new row, whichever of the two is heard first, and never on the old one.
 * - Given zooms faster than frames, the last one places the lights, once.
 * - Given a zoom in force before the page has heard of it, the lights are placed for the zoom of the
 *   frame that was drawn, never the row of one zoom at the size of the next.
 * - Given a hidden window, which draws no frame, the lights are placed without one.
 * - Given the window's size changing without the zoom, nothing is sent.
 * - Given a page that has placed nothing (the sign-in page), a zoom moves no lights.
 * - Given a zoom that is only applied after the preload has run (a page that loads zoomed), the
 *   page's first report already counts it.
 */
import { describe, expect, it } from "vitest";
import { WINDOW_MATERIAL_CHANNEL, rowCenterValue } from "../src/window-material.js";
import { ZOOM_FRAME_WAIT_MS, windowZoom } from "../src/window-zoom.js";

/** Chromium's zoom steps as Electron's menu roles walk them: half a level each, 1.2 to its power. */
const STEPS = Array.from({ length: 33 }, (_, i) =>
  Math.max(0.25, Math.min(5, 1.2 ** (i / 2 - 7.5))),
);

function setup(zoom = 1) {
  let factor = zoom;
  const sent: unknown[][] = [];
  const resized: Array<() => void> = [];
  const frames: Array<() => void> = [];
  const timers: Array<{ run: () => void; ms: number }> = [];
  const due = (most: number) => {
    const ready = timers.filter(({ ms }) => ms <= most);
    for (const timer of ready) timers.splice(timers.indexOf(timer), 1);
    for (const { run } of ready) run();
  };
  const bridge = windowZoom(
    { getZoomFactor: () => factor },
    {
      addEventListener: (_type, listener) => resized.push(listener),
      requestAnimationFrame: (callback) => frames.push(callback),
      setTimeout: (run, ms) => timers.push({ run, ms }),
    },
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
    /** The frame that follows: its callbacks, the page's layout, then what waits for its end. */
    draw: (layout: () => void = () => undefined) => {
      for (const callback of frames.splice(0)) callback();
      layout();
      due(0);
    },
    wait: () => due(ZOOM_FRAME_WAIT_MS),
  };
}

describe("the page's zoom", () => {
  it("puts the lights on the row at every step", () => {
    const { bridge, placed, apply, resize, draw, wait } = setup();
    bridge.placeWindowButtons(36);
    expect(placed()).toEqual([36]);
    for (const step of STEPS) {
      apply(step);
      resize();
      draw();
      wait();
      const [y, ...more] = placed();
      expect(more).toEqual([]);
      expect(y).toBeCloseTo(36 * step, 6);
      // The shell takes it: a page at five times its size is not a page's mistake.
      expect(rowCenterValue(y)).toBe(y);
    }
  });

  it("tells its listeners once, and nothing when only the window's size changes", () => {
    const { bridge, placed, apply, resize, draw } = setup();
    const heard: number[] = [];
    const off = bridge.onZoomChange((zoom) => heard.push(zoom));
    bridge.placeWindowButtons(36);
    placed();
    resize();
    expect(placed()).toEqual([]);
    apply(1.5);
    resize();
    expect(heard).toEqual([1.5]);
    resize();
    draw();
    expect(heard).toEqual([1.5]);
    expect(bridge.zoomFactor()).toBe(1.5);
    expect(placed()).toEqual([54]);
    off();
    apply(1);
    resize();
    expect(heard).toEqual([1.5]);
  });

  it("places them once where the zoom also brings another row, never on the old one", () => {
    const { bridge, placed, apply, resize, draw, wait } = setup();
    bridge.placeWindowButtons(36);
    placed();
    // Narrower than a phone's: the page drops the gap over its row, and says so once laid out.
    apply(1.9);
    resize();
    draw(() => bridge.placeWindowButtons(27));
    wait();
    expect(placed()).toEqual([27 * 1.9]);
    // And back, with the page's word before the frame's callbacks.
    apply(1.7);
    resize();
    bridge.placeWindowButtons(36);
    draw();
    wait();
    expect(placed()).toEqual([36 * 1.7]);
    // A row that changes later on its own is taken as it comes.
    bridge.placeWindowButtons(40);
    expect(placed()).toEqual([40 * 1.7]);
  });

  it("places them once for zooms that come faster than frames", () => {
    const { bridge, placed, apply, resize, draw, wait } = setup();
    bridge.placeWindowButtons(36);
    placed();
    for (const step of [1.1, 1.2, 1.3]) {
      apply(step);
      resize();
    }
    draw();
    wait();
    expect(placed()).toEqual([36 * 1.3]);
  });

  it("places them for the zoom the page has drawn, not for one it has yet to hear of", () => {
    const { bridge, placed, apply, resize, draw } = setup();
    bridge.placeWindowButtons(36);
    placed();
    apply(1.7);
    resize();
    // The next step reaches the window between this one's frame and what waits for its end.
    draw(() => apply(1.9));
    expect(placed()).toEqual([36 * 1.7]);
    resize();
    draw(() => bridge.placeWindowButtons(27));
    expect(placed()).toEqual([27 * 1.9]);
  });

  it("does not wait for a frame that a hidden window never draws", () => {
    const { bridge, placed, apply, resize, wait } = setup();
    bridge.placeWindowButtons(36);
    placed();
    apply(1.5);
    resize();
    expect(placed()).toEqual([]);
    wait();
    expect(placed()).toEqual([54]);
  });

  it("moves no lights for a page that has placed none", () => {
    const { bridge, placed, apply, resize, draw } = setup();
    apply(1.2);
    resize();
    draw();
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
