/**
 * The page's zoom (the View menu's), as the preload follows it for the window's own controls.
 *
 * The traffic lights are the system's: they keep their size and their place whatever the page's
 * zoom, while everything the page draws, its top row included, grows from the window's corner. So
 * the page's measure of its row (`placeWindowButtons`, in its own pixels) reaches the shell times
 * the zoom, in the window's points, and it is sent again when the zoom changes: the row's height in
 * the page's pixels is the same then, and the page itself has nothing to report. The page gets the
 * zoom (`zoomFactor`, `onZoomChange`) for the room it leaves the lights beside its first button.
 *
 * The preload is the one place that hears of every change. The zoom is kept per host, so a step in
 * one window changes all of them, and Electron tells the main process of none that its menu makes.
 * A zoom changes the size of the page's viewport, so each comes with a `resize`, which runs before
 * the frame that shows the new zoom. That frame may also bring another row: a page that gets
 * narrower than a phone's drops the gap above it, and reports so once it is laid out. So the lights
 * are placed once per zoom, when the frame has been, with whatever row the page has by then.
 *
 * Pure: the frame, the page and the IPC are handed in (window-zoom.test.ts).
 */
import { WINDOW_MATERIAL_CHANNEL } from "./window-material.js";

/** The page's `window`, as far as this needs it. */
export interface ZoomedPage {
  addEventListener(type: "resize", listener: () => void): void;
  requestAnimationFrame(callback: () => void): unknown;
  setTimeout(callback: () => void, ms: number): unknown;
}

/** How long a zoom waits for its frame: a hidden window may not draw one. */
export const ZOOM_FRAME_WAIT_MS = 100;

/** Electron's `webFrame`, as far as this reads it. */
export interface ZoomedFrame {
  getZoomFactor(): number;
}

export interface WindowZoom {
  /** Centres the traffic lights on a row centred `centerY` of the page's pixels from its top. */
  placeWindowButtons(centerY: number): void;
  /** How many of the window's points one of the page's pixels takes. */
  zoomFactor(): number;
  /** Calls `listener` with each new zoom; returns its own unsubscribe. */
  onZoomChange(listener: (zoom: number) => void): () => void;
}

export function windowZoom(
  frame: ZoomedFrame,
  page: ZoomedPage,
  ipc: { send(channel: string, ...args: unknown[]): void },
): WindowZoom {
  const listeners = new Set<(zoom: number) => void>();
  let zoom = frame.getZoomFactor();
  let row: number | null = null;
  /** The zoom whose frame has yet to be drawn, as a count: a later one takes the turn over. */
  let turn = 0;
  let waits = false;
  const place = (factor: number) => {
    waits = false;
    if (row !== null) ipc.send(WINDOW_MATERIAL_CHANNEL.placeButtons, row * factor);
  };
  page.addEventListener("resize", () => {
    const next = frame.getZoomFactor();
    if (next === zoom) return;
    zoom = next;
    waits = true;
    const mine = ++turn;
    // On this step's zoom, not the one in force by then: with steps that come quickly that can be
    // the next one's, whose row the page has yet to lay out.
    const drawn = () => {
      if (waits && mine === turn) place(next);
    };
    // A task after the frame's callbacks runs once the frame is laid out and handed on.
    page.requestAnimationFrame(() => page.setTimeout(drawn, 0));
    page.setTimeout(drawn, ZOOM_FRAME_WAIT_MS);
    for (const listener of listeners) listener(next);
  });
  return {
    placeWindowButtons: (centerY) => {
      if (typeof centerY !== "number") return;
      row = centerY;
      if (!waits) place(frame.getZoomFactor());
    },
    zoomFactor: () => frame.getZoomFactor(),
    onZoomChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
