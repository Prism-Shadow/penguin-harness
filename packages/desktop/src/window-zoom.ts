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
 * the frame that shows the new zoom.
 *
 * Pure: the frame, the page and the IPC are handed in (window-zoom.test.ts).
 */
import { WINDOW_MATERIAL_CHANNEL } from "./window-material.js";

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
  page: { addEventListener(type: "resize", listener: () => void): void },
  ipc: { send(channel: string, ...args: unknown[]): void },
): WindowZoom {
  const listeners = new Set<(zoom: number) => void>();
  let zoom = frame.getZoomFactor();
  let row: number | null = null;
  const place = () => {
    if (row !== null) ipc.send(WINDOW_MATERIAL_CHANNEL.placeButtons, row * frame.getZoomFactor());
  };
  page.addEventListener("resize", () => {
    const next = frame.getZoomFactor();
    if (next === zoom) return;
    zoom = next;
    place();
    for (const listener of listeners) listener(next);
  });
  return {
    placeWindowButtons: (centerY) => {
      if (typeof centerY !== "number") return;
      row = centerY;
      place();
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
