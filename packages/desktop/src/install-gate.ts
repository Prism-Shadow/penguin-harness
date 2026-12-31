/**
 * The order of the update's "stop everything" step (the design's 「安装前清场」, #2126), before
 * ShipIt, NSIS or the AppImage swap replaces the app:
 *
 * 1. Close every window of the app. A page with unsaved edits asks first; "Keep editing" calls
 *    the whole update off, and at that point nothing has been stopped yet.
 * 2. Stop the server the app started itself (it is the app's own child, so it goes first and
 *    gracefully, through the shutdown endpoint).
 * 3. Stop every other process of this installation (update-drain.ts): the data root's lock
 *    server when it runs this installation, a `penguin web` in a terminal, a launchd job's
 *    server — each named in the log with how it was stopped.
 *
 * Only then does the caller hand over to the updater. When something would not stop, the user
 * is told which process (its pid, command and parent) and the caller brings the app back.
 *
 * Pure orchestration over injected ports, so every exit path is decided by what they answer.
 */
import type { Blocker, DrainResult } from "./update-drain.js";

export interface InstallGateDeps {
  /** Asks every window to close; a page with unsaved edits raises its prompt. */
  closeWindows(): void;
  /** How many windows are still open. */
  openWindows(): number;
  /** Whether the user kept their edits at a prompt, which calls the update off. */
  keptEditing(): boolean;
  /** Stops the server the app started itself; resolves once it is gone (or there was none). */
  stopOwnServer(): Promise<void>;
  drain(): Promise<DrainResult>;
  /** Tells the user which processes would not stop. */
  showBlocked(blockers: Blocker[]): void;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

export type InstallGateOutcome = "ready" | "cancelled" | "blocked";

/**
 * A window that neither closes nor asks: a renderer hung on its unload handler. The update is
 * called off rather than waiting for ever on a page nobody can see.
 */
export const WINDOW_CLOSE_TIMEOUT_MS = 60_000;
const WINDOW_POLL_MS = 100;

export async function prepareInstall(deps: InstallGateDeps): Promise<InstallGateOutcome> {
  deps.log("[update] closing the windows before installing");
  deps.closeWindows();
  const deadline = deps.now() + WINDOW_CLOSE_TIMEOUT_MS;
  while (deps.openWindows() > 0) {
    if (deps.keptEditing()) {
      deps.log("[update] cancelled: a window kept its unsaved edits");
      return "cancelled";
    }
    if (deps.now() >= deadline) {
      deps.log("[update] cancelled: a window did not close");
      return "cancelled";
    }
    await deps.sleep(WINDOW_POLL_MS);
  }
  await deps.stopOwnServer();
  // The drain logs every process it stops, and every one it could not, with the method.
  const result = await deps.drain();
  if (!result.ok) {
    deps.showBlocked(result.blockers);
    return "blocked";
  }
  deps.log("[update] every process of this installation is stopped; installing");
  return "ready";
}
