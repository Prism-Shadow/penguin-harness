/**
 * The app's downloads: the one list and the one downloader (download-manager.ts), made once for
 * the page with the browser's own pieces — localStorage, the save dialog where there is one, an
 * anchor for the rest, and the desktop shell's downloads in its window.
 *
 * A surface downloads with `startDownload({ url, name })`, called straight from the click (the
 * save dialog needs the gesture); the panel (components/downloads/) draws the list.
 */
import { useStore } from "zustand/react";
import { randomHex } from "../random-id";
import { createDownloadManager } from "./download-manager";
import type { DownloadRequest } from "./download-manager";
import { MemorySink, savePicker } from "./download-sinks";
import {
  PANEL_KEY,
  STORAGE_KEY,
  createDownloadsStore,
  restoreDownloads,
  restorePanelOpen,
} from "./download-store";
import type { DownloadsState } from "./download-store";
import { downloadView, useDownloadItem } from "./download-view";
import type { DownloadView } from "./download-view";
import { shellDownloads } from "./shell-bridge";

export type { DownloadRequest } from "./download-manager";
export type { DownloadView } from "./download-view";
export type { DownloadItem, DownloadState } from "./download-store";

const storage = typeof localStorage === "undefined" ? null : localStorage;
const shell = shellDownloads();

const panelWasOpen = restorePanelOpen(storage);

export const downloadsStore = createDownloadsStore(
  shell === null ? restoreDownloads(storage) : [],
  panelWasOpen,
);

function buildDownloads() {
  return createDownloadManager({
    store: downloadsStore,
    storage,
    picker: savePicker(),
    memorySink: () => new MemorySink(),
    shell: shellDownloads(),
    openUrl: (url) => window.open(url, "_blank", "noopener"),
    newId: () => randomHex(16),
    now: () => Date.now(),
    every: (ms, tick) => {
      const timer = setInterval(tick, ms);
      return () => clearInterval(timer);
    },
    baseUrl: () => location.href,
    panelWasOpen,
  });
}

export let downloads = buildDownloads();

/** Test seam: rebinds `downloads` to the current `window.penguinWindow.downloads` under `isolate: false`. */
export function rebindDownloadsForTest(): void {
  downloads = buildDownloads();
}

const FILE_HOOKS_KEY = Symbol.for("web-test-file-hooks");

/**
 * Downloads one file through the app's downloader. Call it from the click itself. Resolves to the
 * row's id once it is listed, or to null when the save dialog was dismissed.
 */
export function startDownload(request: DownloadRequest): Promise<string | null> {
  const g = globalThis as Record<symbol, Set<() => void> | undefined>;
  (g[FILE_HOOKS_KEY] ??= new Set()).add(clearDownloads);
  return downloads.start(request);
}

/** One row as the surface that started it shows it in place (download-view.ts); null once it is gone. */
export function useDownload(id: string | null): DownloadView | null {
  const item = useDownloadItem(downloadsStore, id);
  return item === null ? null : downloadView(item);
}

/** The row's Retry, as the panel offers it. */
export function retryDownload(id: string): Promise<void> {
  return downloads.retry(id);
}

/** The row's Show in folder (the desktop shell's only), as the panel offers it. */
export function revealDownload(id: string): void {
  downloads.reveal(id);
}

/**
 * Forgets every download on sign-out, the stored list and the panel's state included, so the next
 * person on a shared browser finds no file names behind; the moving ones stop.
 */
export function clearDownloads(): void {
  downloads.reset();
  try {
    storage?.removeItem(STORAGE_KEY);
    storage?.removeItem(PANEL_KEY);
  } catch {
    // A refused storage holds nothing to clear.
  }
}

/** The list and the panel's state, re-rendering on every change. */
export function useDownloads<T>(select: (state: DownloadsState) => T): T {
  return useStore(downloadsStore, select);
}
