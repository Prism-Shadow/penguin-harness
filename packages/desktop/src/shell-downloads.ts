/**
 * The main process's downloads: every download Chromium starts in the app's own session, saved to
 * the system's Downloads folder and reported to the main window's page, whose download panel
 * lists it (packages/web/src/lib/downloads/). Two kinds arrive here the same way:
 *
 * - the app's own: the page hands over a URL (`start`) and `webContents.downloadURL` fetches it,
 *   so the bytes stream to disk under Chromium, a cancel deletes the unfinished file, and the
 *   panel can open the landed file or show it in the file manager — what a page alone cannot do;
 * - the ones the app did not start: a plain download link in a workbench or a preview window.
 *   Without this they would be saved with nothing in the app knowing.
 *
 * A `blob:` or `data:` download is the page saving bytes it already holds (the browser fallback
 * of the page's own downloader); it is left to Electron's default handling.
 *
 * Where a file lands: the Downloads folder, under Chromium's name for it (the server's
 * `Content-Disposition`), with ` (1)`, ` (2)` … before the extension when the name is taken.
 *
 * The page talks to this over four channels (preload.ts): `start`, `act` (cancel, retry, open,
 * show, forget), `list`, and `update`, which carries one download's state each time it changes —
 * at most four times a second while it moves. Only the main window's own page is heard, `start`
 * only for a URL on that page's own origin, and `act` only for a download this process holds: no
 * path ever comes from the page.
 *
 * Pure: Electron's objects are handed in (`installShellDownloads` takes them from the electron
 * module in main.ts), so the rules run under plain vitest with fakes.
 */
import path from "node:path";

import { DOWNLOAD_CHANNEL } from "./download-channel.js";
import type { ShellDownload, ShellDownloadAction } from "./download-channel.js";

export { DOWNLOAD_CHANNEL };
export type { ShellDownload, ShellDownloadAction };

/** The part of Electron's DownloadItem used here. */
export interface ElectronDownloadItem {
  getURL(): string;
  getURLChain(): string[];
  getFilename(): string;
  setSavePath(path: string): void;
  getReceivedBytes(): number;
  getTotalBytes(): number;
  canResume(): boolean;
  resume(): void;
  cancel(): void;
  on(
    event: "updated",
    listener: (event: unknown, state: "progressing" | "interrupted") => void,
  ): unknown;
  once(
    event: "done",
    listener: (event: unknown, state: "completed" | "cancelled" | "interrupted") => void,
  ): unknown;
}

export interface DownloadSession {
  on(
    event: "will-download",
    listener: (event: unknown, item: ElectronDownloadItem, webContents: unknown) => void,
  ): unknown;
}

export interface DownloadIpcEvent {
  sender: unknown;
}

export interface DownloadIpc {
  on(channel: string, listener: (event: DownloadIpcEvent, ...args: unknown[]) => void): unknown;
  handle(
    channel: string,
    listener: (event: DownloadIpcEvent, ...args: unknown[]) => unknown,
  ): unknown;
}

/** The part of the main window used here. */
export interface DownloadWindow {
  readonly webContents: {
    send(channel: string, ...args: unknown[]): void;
    downloadURL(url: string): void;
    getURL(): string;
  };
  isDestroyed(): boolean;
}

export interface ShellDownloadsDeps {
  session: DownloadSession;
  ipc: DownloadIpc;
  currentWindow: () => DownloadWindow | null;
  downloadsDir: () => string;
  exists: (file: string) => boolean;
  openPath: (file: string) => Promise<string>;
  showItemInFolder: (file: string) => void;
  log: (line: string) => void;
  now?: () => number;
}

/** The fastest a moving download is reported to the page. */
const UPDATE_EVERY_MS = 250;

interface Entry {
  download: ShellDownload;
  item: ElectronDownloadItem | null;
  savePath: string | null;
  lastSent: number;
}

/** `name` in `dir`, or the first of `name (1)`, `name (2)` … that is free. */
export function freePath(dir: string, name: string, exists: (file: string) => boolean): string {
  const safe = path.basename(name) || "download";
  const first = path.join(dir, safe);
  if (!exists(first)) return first;
  const ext = path.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  for (let n = 1; ; n++) {
    const next = path.join(dir, `${stem} (${n})${ext}`);
    if (!exists(next)) return next;
  }
}

export function createShellDownloads(deps: ShellDownloadsDeps): void {
  const now = deps.now ?? Date.now;
  const entries = new Map<string, Entry>();
  /** URLs the page asked for, oldest first, waiting for Chromium's will-download. */
  const asked: Array<{ id: string; url: string }> = [];
  let unasked = 0;

  const ownWindow = (event: DownloadIpcEvent): DownloadWindow | null => {
    const target = deps.currentWindow();
    if (target === null || target.isDestroyed()) return null;
    if (event.sender !== target.webContents) {
      deps.log("[shell] refused a download message from a page other than the main window's");
      return null;
    }
    return target;
  };

  const send = (entry: Entry, force: boolean): void => {
    const at = now();
    if (!force && at - entry.lastSent < UPDATE_EVERY_MS) return;
    entry.lastSent = at;
    const target = deps.currentWindow();
    if (target !== null && !target.isDestroyed()) {
      target.webContents.send(DOWNLOAD_CHANNEL.update, { ...entry.download });
    }
  };

  deps.session.on("will-download", (_event, item) => {
    const url = item.getURL();
    if (url.startsWith("blob:") || url.startsWith("data:")) return;
    const first = item.getURLChain()[0] ?? url;
    const at = asked.findIndex((pending) => pending.url === first || pending.url === url);
    const id = at >= 0 ? asked.splice(at, 1)[0]!.id : `shell-${++unasked}`;
    const savePath = freePath(deps.downloadsDir(), item.getFilename(), deps.exists);
    item.setSavePath(savePath);
    const entry: Entry = {
      download: {
        id,
        url: first,
        name: path.basename(savePath),
        state: "running",
        received: 0,
        total: item.getTotalBytes(),
      },
      item,
      savePath,
      lastSent: 0,
    };
    entries.set(id, entry);
    send(entry, true);
    item.on("updated", (_e, state) => {
      if (entries.get(id) !== entry) return;
      entry.download = {
        ...entry.download,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes(),
        ...(state === "interrupted" ? { reason: "interrupted" } : {}),
      };
      send(entry, false);
    });
    item.once("done", (_e, state) => {
      if (entries.get(id) !== entry) return;
      const { reason: _reason, ...rest } = entry.download;
      entry.download = {
        ...rest,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes(),
        state: state === "completed" ? "done" : state === "cancelled" ? "cancelled" : "failed",
        ...(state === "interrupted" ? { reason: "interrupted" } : {}),
      };
      if (state !== "interrupted") entry.item = null;
      send(entry, true);
    });
  });

  deps.ipc.on(DOWNLOAD_CHANNEL.start, (event, id, url) => {
    const target = ownWindow(event);
    if (target === null || typeof id !== "string" || typeof url !== "string") return;
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      return;
    }
    if (origin !== new URL(target.webContents.getURL()).origin) {
      deps.log("[shell] refused a download of a URL off the page's own origin");
      return;
    }
    asked.push({ id, url });
    target.webContents.downloadURL(url);
  });

  deps.ipc.handle(DOWNLOAD_CHANNEL.list, (event) =>
    ownWindow(event) === null ? [] : [...entries.values()].map((entry) => ({ ...entry.download })),
  );

  deps.ipc.on(DOWNLOAD_CHANNEL.act, (event, id, action) => {
    const target = ownWindow(event);
    const entry = typeof id === "string" ? entries.get(id) : undefined;
    if (target === null || entry === undefined) return;
    const { state } = entry.download;
    switch (action as ShellDownloadAction) {
      case "cancel":
        if (state === "running") entry.item?.cancel();
        return;
      case "retry":
        if (state === "running" || state === "done") return;
        if (entry.item !== null && entry.item.canResume()) {
          entry.download = { ...entry.download, state: "running" };
          send(entry, true);
          entry.item.resume();
          return;
        }
        // Over for Chromium: download it again under the same id.
        entries.delete(entry.download.id);
        asked.push({ id: entry.download.id, url: entry.download.url });
        target.webContents.downloadURL(entry.download.url);
        return;
      case "open":
        if (state === "done" && entry.savePath !== null) {
          void deps.openPath(entry.savePath).then((failure) => {
            if (failure !== "") deps.log(`[shell] could not open a download: ${failure}`);
          });
        }
        return;
      case "show":
        if (state === "done" && entry.savePath !== null) deps.showItemInFolder(entry.savePath);
        return;
      case "forget":
        // A running one is stopped first: the page let go of it (its user signed out).
        if (state === "running") entry.item?.cancel();
        entries.delete(entry.download.id);
        return;
    }
  });
}

/** The electron module's parts this takes, as main.ts hands them over. */
export interface ElectronDownloadParts {
  session: { defaultSession: unknown };
  ipcMain: unknown;
  app: { getPath(name: "downloads"): string };
  shell: { openPath(file: string): Promise<string>; showItemInFolder(file: string): void };
}

/** Registers the downloads on the app's session for the app's life. */
export function installShellDownloads(
  electron: ElectronDownloadParts,
  currentWindow: () => DownloadWindow | null,
  log: (line: string) => void,
  exists: (file: string) => boolean,
): void {
  createShellDownloads({
    session: electron.session.defaultSession as DownloadSession,
    ipc: electron.ipcMain as DownloadIpc,
    currentWindow,
    downloadsDir: () => electron.app.getPath("downloads"),
    exists,
    openPath: (file) => electron.shell.openPath(file),
    showItemInFolder: (file) => electron.shell.showItemInFolder(file),
    log,
  });
}
