/**
 * The main window's preload: the window-controls bridge, the downloads bridge and the restore
 * bridge, and nothing else. It runs sandboxed with
 * context isolation, and the page sees only what `contextBridge` hands it as `window.penguinWindow`:
 *
 * - `minimize()`, `toggleMaximize()` and `close()`;
 * - `isMaximized()` and `onMaximizedChange(listener)`, which returns its own unsubscribe;
 * - `platform` and `bandHeight`, the title band's height in CSS pixels;
 * - `downloads`: hand the shell a URL on the page's own origin to download, hear each download's
 *   state as it changes, list them, and cancel, retry, open, show in the file manager or forget
 *   one by the id it was reported under (shell-downloads.ts);
 * - `restore`: restore the data root from a backup (backup-restore.ts) — whether this launch is a
 *   first run, the system's open dialog with the chosen backup's summary (`chooseBackup`), the
 *   system's folder dialog (`chooseFolder`), `start` the restore of the chosen backup, its
 *   `state` and each change of it (`onUpdate`), and `reset`. It is the shell's because no server
 *   can hold the data root while it is replaced: the shell stops its own server, restores, and
 *   starts it again.
 *
 * No Node, no file, no network and no server capability crosses: every other thing the page does
 * still goes through the server's HTTP API, a download is named by its id, never by a path, and a
 * restore restores only the file the shell's own open dialog returned — the page hands it no path
 * to read (a folder it names is only where a dialog opens, or where a Workspace is to go). The
 * main process accepts these messages only from the main window's own page (window-controls.ts,
 * shell-downloads.ts, backup-restore.ts).
 *
 * The preload also adds the fallback band to every page the window loads (title-bar.ts): an
 * element of its own on the root, shown by the stylesheet only while the page has not said it lays
 * the band out itself. Its buttons send the same messages the bridge does.
 *
 * Bundled to CommonJS on its own (tsup.config.ts): a sandboxed preload cannot load ES modules,
 * and it may require nothing but Electron's renderer modules.
 */
import { contextBridge, ipcRenderer, webFrame } from "electron";
import { FALLBACK_BAND_ATTRIBUTE, TITLE_BAR_HEIGHT, fallbackBand } from "./title-bar.js";
import type { WindowControlAction } from "./title-bar.js";
import { WINDOW_CONTROL_CHANNEL } from "./window-controls.js";
import { DOWNLOAD_CHANNEL } from "./download-channel.js";
import type { ShellDownload, ShellDownloadAction } from "./download-channel.js";
import { RESTORE_CHANNEL } from "./restore-channel.js";
import type {
  RestoreChoice,
  RestoreFolderRequest,
  RestoreRunState,
  RestoreStartRequest,
} from "./restore-channel.js";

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

const send = (action: WindowControlAction) => (): void =>
  ipcRenderer.send(WINDOW_CONTROL_CHANNEL[action]);

const downloadListeners = new Set<(download: ShellDownload) => void>();
ipcRenderer.on(DOWNLOAD_CHANNEL.update, (_event, download: ShellDownload) => {
  for (const listener of downloadListeners) listener(download);
});

const restoreListeners = new Set<(state: RestoreRunState) => void>();
ipcRenderer.on(RESTORE_CHANNEL.update, (_event, state: RestoreRunState) => {
  for (const listener of restoreListeners) listener(state);
});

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
  downloads: {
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
  },
  restore: {
    firstRun: (): Promise<boolean> => ipcRenderer.invoke(RESTORE_CHANNEL.firstRun),
    chooseBackup: (): Promise<RestoreChoice | null> =>
      ipcRenderer.invoke(RESTORE_CHANNEL.chooseBackup),
    chooseFolder: (req: RestoreFolderRequest = {}): Promise<string | null> =>
      ipcRenderer.invoke(RESTORE_CHANNEL.chooseFolder, req),
    start: (req: RestoreStartRequest = {}): void => ipcRenderer.send(RESTORE_CHANNEL.start, req),
    state: (): Promise<RestoreRunState> => ipcRenderer.invoke(RESTORE_CHANNEL.state),
    reset: (): void => ipcRenderer.send(RESTORE_CHANNEL.reset),
    onUpdate: (listener: (state: RestoreRunState) => void): (() => void) => {
      restoreListeners.add(listener);
      return () => {
        restoreListeners.delete(listener);
      };
    },
  },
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
declare const window: { addEventListener(type: "DOMContentLoaded", listener: () => void): void };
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
