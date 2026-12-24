/**
 * The preload of the app's own windows, the main one and those New Window opens: the
 * window-controls bridge, the downloads bridge, the application menu's (`window.penguinMenu`,
 * menu-bridge.ts) and the notifications' (`window.penguinNotices`, notice-bridge.ts), and nothing
 * else. It runs sandboxed with context isolation, and the page sees
 * only what `contextBridge` hands it. As `window.penguinWindow`:
 *
 * - `minimize()`, `toggleMaximize()` and `close()`;
 * - `isMaximized()` and `onMaximizedChange(listener)`, which returns its own unsubscribe;
 * - `platform` and `bandHeight`, the fallback band's height in CSS pixels;
 * - `placeWindowButtons(centerY)`: where the page's top row is centred, for the traffic lights;
 * - `zoomFactor()` and `onZoomChange(listener)`: the page's zoom, which those lights do not take
 *   (window-zoom.ts);
 * - `setVibrancy(on)`, `isVibrant()` and `onVibrancyChange(listener)`: the macOS material behind
 *   the page's clear parts, which its theme asks for and the shell grants (window-material.ts);
 * - `setAppearance(mode)`: the page's light/dark choice ("light", "dark" or "system"), which the
 *   window's appearance, and the material with it, follows (window-material.ts);
 * - `hasAssistiveTechnology()` and `onAssistiveTechnologyChange(listener)`: whether a screen reader
 *   or the like is reading the app (assistive-technology.ts);
 * - `downloads`: hand the shell a URL on the page's own origin to download, hear each download's
 *   state as it changes, list them, and cancel, retry, open, show in the file manager or forget
 *   one by the id it was reported under (shell-downloads.ts). The main window's alone: a second
 *   window's page downloads as a browser's does.
 *
 * No Node, no file, no network and no server capability crosses: every other thing the page does
 * still goes through the server's HTTP API, and a download is named by its id, never by a path.
 * The main process accepts these messages only from the app windows' own pages, each for its own
 * window, and the downloads' only from the main window's (window-controls.ts, shell-downloads.ts).
 *
 * The preload also adds the fallback band to every page the window loads (title-bar.ts): an
 * element of its own on the root, shown by the stylesheet only while the page has not said it lays
 * the band out itself. Its buttons send the same messages the bridge does.
 *
 * Bundled to CommonJS on its own (tsup.config.ts): a sandboxed preload cannot load ES modules,
 * and it may require nothing but Electron's renderer modules.
 */
import { contextBridge, ipcRenderer, webFrame } from "electron";
import {
  FALLBACK_BAND_ATTRIBUTE,
  SECOND_WINDOW_ARGUMENT,
  TITLE_BAR_HEIGHT,
  fallbackBand,
} from "./title-bar.js";
import type { WindowControlAction } from "./title-bar.js";
import { WINDOW_CONTROL_CHANNEL } from "./window-controls.js";
import { ASSISTIVE_CHANNEL } from "./assistive-technology.js";
import { WINDOW_MATERIAL_CHANNEL } from "./window-material.js";
import { DOWNLOAD_CHANNEL } from "./download-channel.js";
import type { ShellDownload, ShellDownloadAction } from "./download-channel.js";
import { menuBridge } from "./menu-bridge.js";
import { noticeBridge } from "./notice-bridge.js";
import { windowZoom } from "./window-zoom.js";
import type { ZoomedPage } from "./window-zoom.js";

let maximized = false;
const listeners = new Set<(maximized: boolean) => void>();

function adoptMaximized(next: boolean): void {
  if (next === maximized) return;
  maximized = next;
  for (const listener of listeners) listener(next);
}

ipcRenderer.on(WINDOW_CONTROL_CHANNEL.maximizedChanged, (_event, value: unknown) =>
  adoptMaximized(value === true),
);
// A reload of a maximized window starts here, so the state is asked for once on every load.
ipcRenderer.invoke(WINDOW_CONTROL_CHANNEL.isMaximized).then(
  (value: unknown) => adoptMaximized(value === true),
  () => undefined,
);

let vibrant = false;
const vibrancyListeners = new Set<(vibrant: boolean) => void>();

function adoptVibrant(next: boolean): void {
  if (next === vibrant) return;
  vibrant = next;
  for (const listener of vibrancyListeners) listener(next);
}

ipcRenderer.on(WINDOW_MATERIAL_CHANNEL.vibrancyChanged, (_event, value: unknown) =>
  adoptVibrant(value === true),
);
ipcRenderer.invoke(WINDOW_MATERIAL_CHANNEL.isVibrant).then(
  (value: unknown) => adoptVibrant(value === true),
  () => undefined,
);

let assistive = false;
const assistiveListeners = new Set<(inUse: boolean) => void>();

function adoptAssistive(next: boolean): void {
  if (next === assistive) return;
  assistive = next;
  for (const listener of assistiveListeners) listener(next);
}

ipcRenderer.on(ASSISTIVE_CHANNEL.changed, (_event, value: unknown) =>
  adoptAssistive(value === true),
);
ipcRenderer.invoke(ASSISTIVE_CHANNEL.inUse).then(
  (value: unknown) => adoptAssistive(value === true),
  () => undefined,
);

const send = (action: WindowControlAction) => (): void =>
  ipcRenderer.send(WINDOW_CONTROL_CHANNEL[action]);

const downloadListeners = new Set<(download: ShellDownload) => void>();
ipcRenderer.on(DOWNLOAD_CHANNEL.update, (_event, download: ShellDownload) => {
  for (const listener of downloadListeners) listener(download);
});

const downloads = {
  list: (): Promise<ShellDownload[]> => ipcRenderer.invoke(DOWNLOAD_CHANNEL.list),
  onUpdate: (listener: (download: ShellDownload) => void): (() => void) => {
    downloadListeners.add(listener);
    return () => {
      downloadListeners.delete(listener);
    };
  },
  start: (id: string, url: string): void => ipcRenderer.send(DOWNLOAD_CHANNEL.start, id, url),
  act: (id: string, action: ShellDownloadAction): void =>
    ipcRenderer.send(DOWNLOAD_CHANNEL.act, id, action),
};

contextBridge.exposeInMainWorld("penguinMenu", menuBridge(ipcRenderer));
contextBridge.exposeInMainWorld("penguinNotices", noticeBridge(ipcRenderer));
contextBridge.exposeInMainWorld("penguinWindow", {
  platform: process.platform,
  bandHeight: TITLE_BAR_HEIGHT,
  isMaximized: (): boolean => maximized,
  onMaximizedChange: (listener: (maximized: boolean) => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  minimize: send("minimize"),
  toggleMaximize: send("toggleMaximize"),
  close: send("close"),
  ...windowZoom(webFrame, window, ipcRenderer),
  setVibrancy: (on: boolean): void =>
    ipcRenderer.send(WINDOW_MATERIAL_CHANNEL.setVibrancy, on === true),
  isVibrant: (): boolean => vibrant,
  setAppearance: (mode: string): void => {
    if (mode === "light" || mode === "dark" || mode === "system")
      ipcRenderer.send(WINDOW_MATERIAL_CHANNEL.setAppearance, mode);
  },
  onVibrancyChange: (listener: (vibrant: boolean) => void): (() => void) => {
    vibrancyListeners.add(listener);
    return () => {
      vibrancyListeners.delete(listener);
    };
  },
  hasAssistiveTechnology: (): boolean => assistive,
  onAssistiveTechnologyChange: (listener: (inUse: boolean) => void): (() => void) => {
    assistiveListeners.add(listener);
    return () => {
      assistiveListeners.delete(listener);
    };
  },
  ...(process.argv.includes(SECOND_WINDOW_ARGUMENT) ? {} : { downloads }),
});

/**
 * The few DOM members the fallback band touches. The package compiles against Node's types alone,
 * which the main process needs, so these are spelled out here rather than pulling in the DOM's.
 */
interface PageNode {
  setAttribute(name: string, value: string): void;
  append(...nodes: PageNode[]): void;
  addEventListener(type: "click", listener: () => void): void;
}
declare const window: ZoomedPage & {
  addEventListener(type: "DOMContentLoaded", listener: () => void): void;
};
declare const document: {
  createElement(tag: "div" | "button"): PageNode;
  createElementNS(namespace: string, tag: "svg" | "path"): PageNode;
  readonly documentElement: PageNode;
};

const SVG_NS = "http://www.w3.org/2000/svg";

window.addEventListener("DOMContentLoaded", () => {
  const band = fallbackBand(process.platform);
  // Inserted by the frame rather than as a <style> element, so a page's content security policy
  // cannot refuse it.
  webFrame.insertCSS(band.css);
  const element = document.createElement("div");
  element.setAttribute(FALLBACK_BAND_ATTRIBUTE, "");
  for (const { action, label, path } of band.buttons) {
    const button = document.createElement("button");
    button.setAttribute("type", "button");
    button.setAttribute("data-action", action);
    button.setAttribute("aria-label", label);
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 10 10");
    svg.setAttribute("aria-hidden", "true");
    const glyph = document.createElementNS(SVG_NS, "path");
    glyph.setAttribute("d", path);
    svg.append(glyph);
    button.append(svg);
    button.addEventListener("click", send(action));
    element.append(button);
  }
  document.documentElement.append(element);
});
