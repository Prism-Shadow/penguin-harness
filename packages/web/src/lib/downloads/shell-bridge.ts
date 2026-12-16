/**
 * The desktop shell's downloads, as its preload hands them to the page
 * (`window.penguinWindow.downloads`, packages/desktop/src/preload.ts and shell-downloads.ts).
 *
 * In the shell's own window a download is the shell's: the page hands it the URL, Chromium writes
 * the file into the system's Downloads folder, and the main process reports every change back
 * here. That gives the panel what a page alone cannot have — a path to open the file at and to
 * show in the file manager — and it also brings in the downloads the app did not start (a plain
 * link inside a workbench), which would otherwise be saved with nothing in the app knowing.
 *
 * A browser, or a window of an older shell, has no such object, and the page moves the bytes
 * itself (download-manager.ts).
 */

/** One download as the shell reports it. */
export interface ShellDownload {
  id: string;
  url: string;
  name: string;
  state: "running" | "done" | "cancelled" | "failed";
  received: number;
  /** 0 while the size is unknown. */
  total: number;
  /** Chromium's reason for a failed or stalled transfer, when it gave one. */
  reason?: string;
}

export type ShellDownloadAction = "cancel" | "retry" | "open" | "show" | "forget";

export interface ShellDownloads {
  /** Every download the shell holds, for a page that just loaded. */
  list(): Promise<ShellDownload[]>;
  /** Calls `listener` with a download each time it changes; returns the unsubscribe. */
  onUpdate(listener: (download: ShellDownload) => void): () => void;
  /** Downloads `url` (on the page's own origin) under the page's id for it. */
  start(id: string, url: string): void;
  act(id: string, action: ShellDownloadAction): void;
}

/** The shell's downloads, when the page runs in its window; null anywhere else. */
export function shellDownloads(): ShellDownloads | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { penguinWindow?: { downloads?: Partial<ShellDownloads> } })
    .penguinWindow?.downloads;
  return bridge !== undefined &&
    typeof bridge.start === "function" &&
    typeof bridge.onUpdate === "function"
    ? (bridge as ShellDownloads)
    : null;
}
