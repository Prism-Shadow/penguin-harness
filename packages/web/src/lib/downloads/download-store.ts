/**
 * The download list: one store for the whole app, not any component's state, so navigating away,
 * switching Session or opening another panel never loses it. What it holds is what the panel
 * draws — each download's name, where it stands, how far it got and how fast — plus whether the
 * panel is open and which row it should bring into view. The transfer machinery
 * (download-manager.ts) is the only writer.
 *
 * A browser's list survives a reload through localStorage: the rows come back as they were, except
 * that a row that was moving or waiting comes back `interrupted` with nothing received, since the
 * transfer and the bytes it held died with the page; Retry starts it over. Nothing that cannot be
 * stored (a file handle, the bytes) is written. The desktop shell keeps its own list in the main
 * process and is asked for it again instead (shell-bridge.ts).
 *
 * Whether the panel is open survives a reload too, in either: it stays open until the user closes
 * it, and closed until the next download opens it again (PANEL_KEY).
 */
import { createStore } from "zustand/vanilla";

export type DownloadState = "waiting" | "running" | "done" | "failed" | "cancelled" | "interrupted";

/** Which machinery moves the bytes: the page's own fetch, or the desktop shell's downloader. */
export type DownloadEngine = "browser" | "shell";

/** Why a download stopped short: the server's answer when it gave one, or the link's failure. */
export interface DownloadFailure {
  /** The HTTP status; null when no answer came (the connection dropped, the file could not be written). */
  status: number | null;
  code: string;
  message: string;
}

export interface DownloadItem {
  id: string;
  url: string;
  name: string;
  state: DownloadState;
  received: number;
  /** The whole size; null while the server has not said. */
  total: number | null;
  /** Bytes per second, smoothed; null until measured. */
  speed: number | null;
  /** Seconds left; null until the speed has settled. */
  remaining: number | null;
  failure: DownloadFailure | null;
  engine: DownloadEngine;
  /** The landed file can be opened from here. */
  openable: boolean;
  /** The landed file can be shown in the system's file manager (the desktop shell's only). */
  revealable: boolean;
  createdAt: number;
}

export interface DownloadsState {
  items: DownloadItem[];
  /** The panel is open (the close cross hides it; the next download opens it again). */
  visible: boolean;
  /** The newest download this page started: the row the panel brings into view. */
  latest: string | null;
}

/** The states a row can be acted on as finished: cleared by "Clear finished", removable. */
export const FINISHED: ReadonlySet<DownloadState> = new Set([
  "done",
  "failed",
  "cancelled",
  "interrupted",
]);

export const STORAGE_KEY = "penguin.downloads";
/** Whether the panel was open when the page last changed it: `open` or `closed`. */
export const PANEL_KEY = "penguin.downloads.panel";

/** What a stored row may hold: the fields the panel draws, none of the live machinery. */
type StoredItem = Omit<DownloadItem, "speed" | "remaining" | "openable" | "revealable">;

/** The rows a page left behind, as this page shows them; empty when nothing usable is stored. */
export function restoreDownloads(storage: Pick<Storage, "getItem"> | null): DownloadItem[] {
  let raw: unknown;
  try {
    raw = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): DownloadItem[] => {
    const row = entry as Partial<StoredItem> | null;
    if (
      row === null ||
      typeof row !== "object" ||
      typeof row.id !== "string" ||
      typeof row.url !== "string" ||
      typeof row.name !== "string" ||
      typeof row.state !== "string"
    ) {
      return [];
    }
    const moving = row.state === "running" || row.state === "waiting";
    return [
      {
        id: row.id,
        url: row.url,
        name: row.name,
        state: moving ? "interrupted" : (row.state as DownloadState),
        received: moving ? 0 : typeof row.received === "number" ? row.received : 0,
        total: typeof row.total === "number" ? row.total : null,
        speed: null,
        remaining: null,
        failure: row.failure ?? null,
        engine: "browser",
        // The bytes and the handle that could open them stayed with the page that saved them.
        openable: false,
        revealable: false,
        createdAt: typeof row.createdAt === "number" ? row.createdAt : 0,
      },
    ];
  });
}

/** Writes the browser's rows, the live fields left out. */
export function storeDownloads(
  storage: Pick<Storage, "setItem"> | null,
  items: readonly DownloadItem[],
): void {
  if (storage === null) return;
  const rows: StoredItem[] = items
    .filter((item) => item.engine === "browser")
    .map(({ speed: _s, remaining: _r, openable: _o, revealable: _v, ...rest }) => rest);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // A full or refused storage costs the list's survival across a reload, nothing else.
  }
}

/** Whether the panel was left open; false when nothing usable is stored. */
export function restorePanelOpen(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(PANEL_KEY) === "open";
  } catch {
    return false;
  }
}

/** Remembers whether the panel is open. */
export function storePanelOpen(storage: Pick<Storage, "setItem"> | null, open: boolean): void {
  try {
    storage?.setItem(PANEL_KEY, open ? "open" : "closed");
  } catch {
    // A refused storage costs the panel's state across a reload, nothing else.
  }
}

/**
 * `panelOpen`: the panel was open when the last page left. A list comes back with the panel as
 * it was, and open anyway when a download died with that page: its row asks for a retry.
 */
export function createDownloadsStore(initial: DownloadItem[] = [], panelOpen = false) {
  return createStore<DownloadsState>(() => ({
    items: initial,
    visible:
      initial.length > 0 && (panelOpen || initial.some((item) => item.state === "interrupted")),
    latest: null,
  }));
}

export type DownloadsStore = ReturnType<typeof createDownloadsStore>;
