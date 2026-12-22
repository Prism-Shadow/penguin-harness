/**
 * The main window comes back where it was.
 *
 * Reading and writing the record:
 * - Given nothing recorded, or a record that makes no sense, there is no place.
 * - Given a written place, it reads back, and no staging file is left beside it.
 *
 * Opening:
 * - Given no place, the window opens at its default size, placed by the system, and no larger than
 *   a small display.
 * - Given the display it was on, with the same room, it opens exactly as it was left: on a second
 *   display, partly past an edge, maximized or in full screen.
 * - Given that display somewhere else in the arrangement, or under another id, the window goes with it.
 * - Given that display with less room, the window is pulled whole into it.
 * - Given that display gone, the window is centered on the primary one, unless another display
 *   covers its place.
 * - Given a place whose top row no pointer could reach, it opens where one can.
 *
 * Following the window:
 * - Given a window in front, a new one opens a step beside it on the same display, in its size,
 *   and never exactly over it.
 * - Given windows opened one after the other, from the same window or not, each opens a step on from
 *   the last one, starts over at the top at the display's edge, and passes over a place that a
 *   window of the app has already.
 * - Given a drag of many events, the place is written once, after it has come to rest.
 * - Given a window that closes, its place is written at once, and not a second time after the rest.
 * - Given a maximized window, the record holds the size it goes back to.
 * - Given a minimized window, the record stands.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PLACE_REST_MS,
  WINDOW_PLACE_FILE,
  besideWindow,
  followWindowPlace,
  readWindowPlace,
  windowOpening,
  writeWindowPlace,
} from "../src/window-place.js";
import type { PlaceDisplay, PlacedWindow, Rect, WindowPlace } from "../src/window-place.js";
import { APP_MIN_SIZE } from "../src/util.js";

/** A laptop with its menu bar, and a monitor to its right. */
const LAPTOP: PlaceDisplay = {
  id: 1,
  label: "Built-in Display",
  workArea: { x: 0, y: 38, width: 1512, height: 870 },
};
const MONITOR: PlaceDisplay = {
  id: 7,
  label: "Monitor",
  workArea: { x: 1512, y: 25, width: 1920, height: 1055 },
};

const placeOn = (
  display: PlaceDisplay,
  bounds: Rect,
  state: Partial<WindowPlace> = {},
): WindowPlace => ({ bounds, maximized: false, fullScreen: false, display, ...state });

const ON_MONITOR = placeOn(MONITOR, { x: 1712, y: 125, width: 1000, height: 700 });

describe("the record", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-place-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("is no place while there is none, or none that makes sense", () => {
    expect(readWindowPlace(root)).toBeNull();
    for (const text of [
      "",
      "null",
      "[]",
      JSON.stringify({ ...ON_MONITOR, bounds: { x: 0, y: 0, width: 0, height: 700 } }),
      JSON.stringify({ ...ON_MONITOR, bounds: { x: "0", y: 0, width: 9, height: 700 } }),
      JSON.stringify({ ...ON_MONITOR, display: undefined }),
      JSON.stringify({ ...ON_MONITOR, display: { id: 7, label: "Monitor" } }),
    ]) {
      fs.writeFileSync(path.join(root, WINDOW_PLACE_FILE), text);
      expect(readWindowPlace(root), text).toBeNull();
    }
  });

  it("reads back what was written, and leaves nothing else in the data root", () => {
    writeWindowPlace(root, ON_MONITOR);
    const next = placeOn(LAPTOP, { x: 9, y: 40, width: 800, height: 600 }, { maximized: true });
    writeWindowPlace(root, next);
    expect(readWindowPlace(root)).toEqual(next);
    expect(fs.readdirSync(root)).toEqual([WINDOW_PLACE_FILE]);
  });
});

describe("opening the main window", () => {
  const both = [LAPTOP, MONITOR];

  it("takes its default size with no place, and lets the system put it", () => {
    expect(windowOpening(null, both, MONITOR)).toEqual({
      bounds: { width: 1280, height: 860 },
      maximized: false,
      fullScreen: false,
    });
    const small = { ...LAPTOP, workArea: { x: 0, y: 25, width: 1024, height: 700 } };
    expect(windowOpening(null, [small], small).bounds).toEqual({ width: 1024, height: 700 });
  });

  it("is where it was left while its display is as it was", () => {
    expect(windowOpening(ON_MONITOR, both, LAPTOP).bounds).toEqual(ON_MONITOR.bounds);
    // Pushed past the right edge on purpose, its top row still at hand.
    const past = { x: 3100, y: 500, width: 1000, height: 700 };
    expect(windowOpening(placeOn(MONITOR, past), both, LAPTOP).bounds).toEqual(past);
  });

  it("is maximized or in full screen again, over the size it goes back to", () => {
    const maximized = { ...ON_MONITOR, maximized: true };
    expect(windowOpening(maximized, both, LAPTOP)).toEqual({
      bounds: ON_MONITOR.bounds,
      maximized: true,
      fullScreen: false,
    });
    const fullScreen = { ...ON_MONITOR, fullScreen: true };
    expect(windowOpening(fullScreen, both, LAPTOP).fullScreen).toBe(true);
  });

  it("follows its display through the arrangement, by name when it was numbered anew", () => {
    const left = { ...MONITOR, workArea: { ...MONITOR.workArea, x: -1920 } };
    const moved = { ...ON_MONITOR.bounds, x: -1720 };
    expect(windowOpening(ON_MONITOR, [LAPTOP, left], LAPTOP).bounds).toEqual(moved);
    expect(windowOpening(ON_MONITOR, [LAPTOP, { ...left, id: 12 }], LAPTOP).bounds).toEqual(moved);
  });

  it("tells two monitors of one name apart by their ids", () => {
    const twin = { ...MONITOR, id: 8, workArea: { ...MONITOR.workArea, x: 3432 } };
    expect(windowOpening(ON_MONITOR, [LAPTOP, twin, MONITOR], LAPTOP).bounds.x).toBe(1712);
  });

  it("is pulled whole into a display that has less room now", () => {
    const smaller = { ...MONITOR, workArea: { x: 1512, y: 25, width: 1280, height: 640 } };
    expect(windowOpening(ON_MONITOR, [LAPTOP, smaller], LAPTOP).bounds).toEqual({
      x: 1712,
      y: 25,
      width: 1000,
      height: 640,
    });
  });

  it("is centered on the primary display when its own is gone", () => {
    expect(windowOpening(ON_MONITOR, [LAPTOP], LAPTOP).bounds).toEqual({
      x: 256,
      y: 123,
      width: 1000,
      height: 700,
    });
    // Too large for it: as large as fits.
    const large = placeOn(MONITOR, { x: 1512, y: 25, width: 1920, height: 1055 });
    expect(windowOpening(large, [LAPTOP], LAPTOP).bounds).toEqual(LAPTOP.workArea);
  });

  it("stays where it was when another display took the place of its own", () => {
    const other = { ...MONITOR, id: 9, label: "Desk monitor" };
    expect(windowOpening(ON_MONITOR, [LAPTOP, other], LAPTOP).bounds).toEqual(ON_MONITOR.bounds);
  });

  it("never opens where its top row is out of reach", () => {
    for (const bounds of [
      { x: 1512, y: 1070, width: 1000, height: 700 },
      { x: 3420, y: 200, width: 1000, height: 700 },
      { x: 1712, y: -600, width: 1000, height: 700 },
      { x: 90000, y: 90000, width: 1000, height: 700 },
    ]) {
      const { x, y } = windowOpening(placeOn(MONITOR, bounds), both, LAPTOP).bounds;
      expect(x).toBeGreaterThanOrEqual(1512);
      expect(x).toBeLessThanOrEqual(1512 + 1920 - 1000);
      expect(y).toBeGreaterThanOrEqual(25);
      expect(y).toBeLessThanOrEqual(25 + 1055 - 700);
    }
  });

  it("is never too small to use", () => {
    const sliver = placeOn(LAPTOP, { x: 100, y: 100, width: 3, height: 3 });
    expect(windowOpening(sliver, both, LAPTOP).bounds).toEqual({
      x: 100,
      y: 100,
      ...APP_MIN_SIZE,
    });
  });
});

describe("a new window beside the one in front", () => {
  const area = MONITOR.workArea;
  const front = { x: 1712, y: 125, width: 1000, height: 700 };

  it("opens a step away, on the same display and in the same size", () => {
    expect(besideWindow(front, area)).toEqual({ ...front, x: 1740, y: 153 });
  });

  it("starts over at the near edge where the far one is reached", () => {
    const corner = { ...front, x: area.x + area.width - 1000, y: area.y + area.height - 700 };
    expect(besideWindow(corner, area)).toEqual({ ...front, x: area.x, y: area.y });
  });

  it("steps on from the last one opened, whichever window it was opened from", () => {
    const opened: Rect[] = [];
    for (let n = 0; n < 40; n += 1)
      opened.push(besideWindow(front, area, opened.at(-1) ?? null, [front, ...opened]));
    expect(opened[1]).toEqual({ ...front, x: 1768, y: 181 });
    expect(new Set([front, ...opened].map(({ x, y }) => `${x},${y}`)).size).toBe(41);
    for (const { x, y } of opened) {
      expect(x + front.width).toBeLessThanOrEqual(area.x + area.width);
      expect(y + front.height).toBeLessThanOrEqual(area.y + area.height);
    }
    expect(opened.some(({ y }) => y === area.y)).toBe(true);
  });

  it("passes over the place of a window that is open, when the last one opened is gone", () => {
    const second = besideWindow(front, area);
    const nudged = { ...second, x: second.x + 5 };
    expect(besideWindow(front, area, null, [front, nudged])).toEqual({ ...front, x: 1768, y: 181 });
  });

  it("leaves something to be seen of a window as large as the display, and stays on it", () => {
    const opened = besideWindow(area, area);
    expect(opened.x).toBeGreaterThan(area.x);
    expect(opened.y).toBeGreaterThan(area.y);
    expect(opened.x + opened.width).toBeLessThanOrEqual(area.x + area.width);
    expect(opened.y + opened.height).toBeLessThanOrEqual(area.y + area.height);
  });
});

describe("following the window", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** A window whose state the test sets and whose events it raises. */
  function follow() {
    const listeners = new Map<string, Array<() => void>>();
    const state = { bounds: ON_MONITOR.bounds, maximized: false, minimized: false };
    const target: PlacedWindow = {
      isDestroyed: () => false,
      isMinimized: () => state.minimized,
      isMaximized: () => state.maximized,
      isFullScreen: () => false,
      getNormalBounds: () => state.bounds,
      on: (event, listener) => listeners.set(event, [...(listeners.get(event) ?? []), listener]),
    };
    const written: WindowPlace[] = [];
    followWindowPlace(target, { displayOf: () => MONITOR, write: (place) => written.push(place) });
    const emit = (event: string) => listeners.get(event)?.forEach((listener) => listener());
    return { state, written, emit };
  }

  it("writes a drag once, when the window has come to rest", () => {
    const { state, written, emit } = follow();
    for (let x = 1712; x < 1912; x += 1) {
      state.bounds = { ...ON_MONITOR.bounds, x };
      emit("move");
      vi.advanceTimersByTime(8);
    }
    expect(written).toEqual([]);
    vi.advanceTimersByTime(PLACE_REST_MS);
    expect(written).toEqual([placeOn(MONITOR, { ...ON_MONITOR.bounds, x: 1911 })]);
  });

  it("writes at once when the window closes, and only once", () => {
    const { written, emit } = follow();
    emit("resize");
    emit("close");
    expect(written).toEqual([ON_MONITOR]);
    vi.advanceTimersByTime(PLACE_REST_MS * 2);
    emit("close");
    expect(written).toHaveLength(1);
  });

  it("records a maximized window with the size it goes back to", () => {
    const { state, written, emit } = follow();
    state.maximized = true;
    emit("maximize");
    vi.advanceTimersByTime(PLACE_REST_MS);
    expect(written).toEqual([{ ...ON_MONITOR, maximized: true }]);
  });

  it("leaves the record alone while the window is minimized", () => {
    const { state, written, emit } = follow();
    state.minimized = true;
    emit("resize");
    vi.advanceTimersByTime(PLACE_REST_MS);
    emit("close");
    expect(written).toEqual([]);
  });
});
