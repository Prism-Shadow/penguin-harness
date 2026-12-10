/**
 * The downloads bridge's wire: its four IPC channels and what crosses them, shared by the main
 * process's end (shell-downloads.ts) and the preload's (preload.ts). Imports nothing, so the
 * sandboxed preload can bundle it: it may require nothing but Electron's renderer modules.
 */

export const DOWNLOAD_CHANNEL = {
  start: "penguin-downloads:start",
  act: "penguin-downloads:act",
  list: "penguin-downloads:list",
  update: "penguin-downloads:update",
} as const;

/** One download as the page is told it (packages/web/src/lib/downloads/shell-bridge.ts). */
export interface ShellDownload {
  id: string;
  url: string;
  name: string;
  state: "running" | "done" | "cancelled" | "failed";
  received: number;
  /** 0 while the size is unknown. */
  total: number;
  reason?: string;
}

export type ShellDownloadAction = "cancel" | "retry" | "open" | "show" | "forget";
