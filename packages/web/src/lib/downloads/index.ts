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
import { shellDownloads } from "./shell-bridge";

export type { DownloadRequest } from "./download-manager";
export type { DownloadItem, DownloadState } from "./download-store";

const storage = typeof localStorage === "undefined" ? null : localStorage;
const shell = shellDownloads();

const panelWasOpen = restorePanelOpen(storage);

export const downloadsStore = createDownloadsStore(
  shell === null ? restoreDownloads(storage) : [],
  panelWasOpen,
);

export const downloads = createDownloadManager({
  store: downloadsStore,
  storage,
  picker: savePicker(),
  memorySink: () => new MemorySink(),
  shell,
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

/** Downloads one file through the app's downloader. Call it from the click itself. */
export function startDownload(request: DownloadRequest): Promise<void> {
  return downloads.start(request);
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
