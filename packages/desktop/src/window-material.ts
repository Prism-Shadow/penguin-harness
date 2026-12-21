/**
 * The main window's traffic lights, placed by its page. Pure — the IPC object and the window are
 * handed in — so it unit-tests under plain vitest.
 *
 * The page's top row is as tall as its theme pack and text size make it, so the page says where
 * the row's centre is (`placeButtons`) and the lights are moved there.
 *
 * Only the main window's own page may drive it, as with the window controls (window-controls.ts).
 */
import { trafficLightPosition } from "./title-bar.js";

export const WINDOW_MATERIAL_CHANNEL = {
  placeButtons: "penguin-window:place-buttons",
} as const;

/** The part of a BrowserWindow this drives. */
export interface MaterialWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  setWindowButtonPosition(position: { x: number; y: number } | null): void;
}

export interface MaterialEvent {
  sender: unknown;
}

export interface MaterialIpc {
  on(channel: string, listener: (event: MaterialEvent, ...args: unknown[]) => void): unknown;
  handle(channel: string, listener: (event: MaterialEvent) => unknown): unknown;
}

/** The tallest top row the lights follow; a centre past it is a page's mistake, not a row. */
const MAX_ROW_CENTER = 200;

/**
 * Registers the page's handlers, once for the app's life. `currentWindow` names the main window at
 * the moment a message arrives.
 */
export function installWindowMaterial(
  ipc: MaterialIpc,
  currentWindow: () => MaterialWindow | null,
  platform: NodeJS.Platform,
  log: (line: string) => void,
): void {
  const ownWindow = (event: MaterialEvent): MaterialWindow | null => {
    const target = currentWindow();
    if (target === null || target.isDestroyed()) return null;
    if (event.sender !== target.webContents) {
      log("[shell] refused a window material message from a page other than the main window's");
      return null;
    }
    return target;
  };
  ipc.on(WINDOW_MATERIAL_CHANNEL.placeButtons, (event, centerY) => {
    if (platform !== "darwin") return;
    const target = ownWindow(event);
    if (target === null) return;
    if (typeof centerY !== "number" || !Number.isFinite(centerY)) return;
    if (centerY <= 0 || centerY > MAX_ROW_CENTER) return;
    target.setWindowButtonPosition(trafficLightPosition(centerY));
  });
}
