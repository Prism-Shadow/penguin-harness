/**
 * What a page stores as its window closes is on the disk right after. The page writes its last
 * words then (a message still being typed), and while another window of the app is open Chromium
 * keeps such a write in memory for minutes: an app that ended hard meanwhile lost it.
 *
 * The page itself is waited for by Chromium, which gives a closing one about a second.
 */

/** The part of a BrowserWindow this reads. */
export interface ClosingWindow {
  readonly webContents: { readonly session: { flushStorageData(): void } };
  on(event: "closed", listener: () => void): unknown;
}

/** Watches every window the app opens from now on. */
export function storeWhenWindowsClose(app: {
  on(
    event: "browser-window-created",
    listener: (event: unknown, window: ClosingWindow) => void,
  ): unknown;
}): void {
  app.on("browser-window-created", (_event, window) => {
    // Asked for now: a closed window has no webContents.
    const { session } = window.webContents;
    window.on("closed", () => session.flushStorageData());
  });
}
