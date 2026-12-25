/**
 * One download as the surface that started it shows it in place — Settings › Storage & backup's
 * row, through the plugin face's `useDownload` — read from the app's one list, so the row and the
 * download panel never disagree: no second record, no second notification. The failure is in
 * the panel's own words (download-words.ts), in the language on screen.
 */
import { useStore } from "zustand/react";
import { failureWords } from "./download-words";
import type { DownloadItem, DownloadState, DownloadsStore } from "./download-store";

export interface DownloadView {
  readonly name: string;
  readonly state: DownloadState;
  readonly received: number;
  /** The whole size; null while the server has not said. */
  readonly total: number | null;
  /** Why it stopped short, in the reader's words; null unless it failed. */
  readonly failure: string | null;
  /** The landed file can be shown in the system's file manager (the desktop shell's only). */
  readonly revealable: boolean;
}

export function downloadView(item: DownloadItem): DownloadView {
  return {
    name: item.name,
    state: item.state,
    received: item.received,
    total: item.total,
    failure: item.state === "failed" ? failureWords(item) : null,
    revealable: item.revealable,
  };
}

/** The row with this id, re-rendering as it moves; null when there is none (never started, removed). */
export function useDownloadItem(store: DownloadsStore, id: string | null): DownloadItem | null {
  return useStore(store, (s) =>
    id === null ? null : (s.items.find((item) => item.id === id) ?? null),
  );
}
