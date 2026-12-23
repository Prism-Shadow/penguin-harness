/**
 * What a page stores as its window goes is on the disk soon after. The page writes its last words
 * then (a message still being typed), and Chromium keeps such a write in memory: for seconds, and
 * for minutes while another window of the app is open. An app that ended hard meanwhile lost it.
 *
 * A window goes by closing or by being hidden, which is what closing the main window does while the
 * app stays in the tray. Chromium waits for the page of a closing window, about a second at most, so
 * its words are there to be written at once. A hidden one's page lives on and stores them itself a
 * moment later.
 */

/** How long a hidden window's page gets: it stores typed text 300 ms after the last key. */
export const HIDDEN_PAGE_MS = 1000;

/** The part of a BrowserWindow this reads. */
export interface ClosingWindow {
  readonly webContents: { readonly session: { flushStorageData(): void } };
  on(event: "closed" | "hide", listener: () => void): unknown;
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
    window.on("hide", () => {
      setTimeout(() => session.flushStorageData(), HIDDEN_PAGE_MS).unref();
    });
  });
}
