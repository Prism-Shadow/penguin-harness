/**
 * The last step of a quit on macOS: the shell ends its own process.
 *
 * With every window closed and the server stopped, Electron still takes its own way out, and on a
 * busy Mac that has lasted from 15 s to more than 90 s. All that time the icon stays in the Dock, a
 * click on it reaches an app that opens nothing any more, and whoever waits for the end waits on.
 * `app.exit()` takes the same way. So the process ends itself at Electron's `quit`, the last event
 * there is, once every other listener has had it.
 *
 * Electron's own way out also finishes what Chromium has begun, and a hard end would cut that off.
 * So the shell sees to it before:
 * - what the pages stored and Chromium still holds in memory (a message being typed, the built-in
 *   browser's cookies) is written;
 * - a running download is cancelled, which deletes its unfinished file. Left behind, that file would
 *   stand in the Downloads folder under its final name;
 * - a zoom is compared with Chromium's own file. Chromium writes one some ten seconds after it was
 *   set, and nothing can hurry it.
 *
 * Only when all of that is on the disk does the process end itself. Otherwise the rest is left to
 * Electron, slow and complete.
 */
import fs from "node:fs";
import path from "node:path";

/** How long the disk is waited for: this much later than before a quit ends at worst. */
export const STORED_WITHIN_MS = 1000;

/** The part of a DownloadItem this uses. */
export interface RunningDownload {
  getSavePath(): string;
  cancel(): void;
  once(event: "done", listener: () => void): unknown;
}

/** The part of a Session this uses. */
export interface StoringSession {
  readonly cookies: { flushStore(): Promise<void> };
  flushStorageData(): void;
  clearStorageData(options: { origin: string; storages: ["localstorage"] }): Promise<void>;
  on(
    event: "will-download",
    listener: (event: unknown, download: RunningDownload) => void,
  ): unknown;
}

/** The part of a WebContents this uses. */
export interface ZoomedPage {
  getURL(): string;
  getZoomLevel(): number;
  readonly session: { readonly storagePath: string | null };
}

interface ClosingWindow {
  on(event: "close", listener: () => void): unknown;
}

/** The part of Electron's `app` this uses. */
export interface LeavingApp {
  on(event: "session-created", listener: (session: StoringSession) => void): unknown;
  on(
    event: "browser-window-created",
    listener: (event: unknown, window: ClosingWindow) => void,
  ): unknown;
}

/**
 * Whether a quit may end hard at all. An update's installer takes over from Electron's own way out,
 * so a quit during a restart for an update keeps that one, whoever asked for it.
 */
export function mayEndHard(quit: { platform: NodeJS.Platform; updating: boolean }): boolean {
  return quit.platform === "darwin" && !quit.updating;
}

/** An origin no page has: `.invalid` is reserved for that. */
const NOWHERE = "http://nothing.invalid";

async function store(session: StoringSession): Promise<void> {
  session.flushStorageData();
  // The flush gives no answer. The storage takes its orders one after another, so the answer to the
  // next one, which deletes nothing, says that the flush is through.
  await Promise.all([
    session.cookies.flushStore(),
    session.clearStorageData({ origin: NOWHERE, storages: ["localstorage"] }),
  ]);
}

/** Resolves once `file` is gone. Chromium deletes it after it has called the download done. */
async function gone(file: string): Promise<void> {
  while (file !== "" && fs.existsSync(file)) await new Promise((wait) => setTimeout(wait, 20));
}

/** The zoom Chromium's own file has for a host; 0, the normal size, where it has none. */
function writtenZoom(folder: string, host: string): number {
  try {
    const file = fs.readFileSync(path.join(folder, "Preferences"), "utf8");
    const zooms = JSON.parse(file)?.partition?.per_host_zoom_levels ?? {};
    return Object.values<Record<string, number>>(zooms).find((hosts) => host in hosts)?.[host] ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Watches what the app's pages leave to be written, from its first session on: the app's own and
 * the built-in browser's alike. `pages` are the pages there are now.
 *
 * The answer finishes all of it, and says whether it is on the disk within `STORED_WITHIN_MS`.
 */
export function watchUnwritten(
  app: LeavingApp,
  pages: () => readonly ZoomedPage[],
): () => Promise<boolean> {
  const sessions: StoringSession[] = [];
  const downloads = new Set<RunningDownload>();
  app.on("session-created", (session) => {
    sessions.push(session);
    session.on("will-download", (_event, download) => {
      downloads.add(download);
      download.once("done", () => downloads.delete(download));
    });
  });

  // A page's zoom, as its window closes: the last moment it can be read.
  const zooms = new Map<string, { folder: string; host: string; level: number }>();
  app.on("browser-window-created", (_event, window) =>
    window.on("close", () => {
      for (const page of pages()) {
        const folder = page.session.storagePath;
        const host = URL.parse(page.getURL())?.hostname;
        if (folder === null || !host) continue;
        zooms.set(`${folder} ${host}`, { folder, host, level: page.getZoomLevel() });
      }
    }),
  );
  const zoomsWritten = () =>
    [...zooms.values()].every(
      ({ folder, host, level }) => Math.abs(writtenZoom(folder, host) - level) < 0.01,
    );

  return async () => {
    const unfinished = [...downloads].map((download) => {
      const file = download.getSavePath();
      download.cancel();
      return gone(file);
    });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), STORED_WITHIN_MS);
    });
    const written = Promise.all([...sessions.map(store), ...unfinished]).then(
      zoomsWritten,
      () => false,
    );
    const answer = await Promise.race([written, late]);
    clearTimeout(timer);
    return answer;
  };
}

/** Ends the process at Electron's `quit`, after the listeners that are there by now. */
export function endAtQuit(
  app: { once(event: "quit", listener: () => void): unknown },
  end: () => void = () => process.kill(process.pid, "SIGKILL"),
): void {
  app.once("quit", end);
}
