/**
 * Whether assistive technology (a screen reader, say) is reading the app, told to the app's own
 * pages. A page leaves parts of a long reply undrawn until someone comes near them; with a reader
 * that goes through the text itself it draws them all. A browser never tells a page this.
 *
 * The preload takes its channel names from here and runs sandboxed, so nothing this imports may
 * reach a Node module (preload-bundle.test.ts).
 */
import { senderWindow, type ControlledWindow, type WindowControlIpc } from "./window-controls.js";

export const ASSISTIVE_CHANNEL = {
  inUse: "penguin-window:assistive-in-use",
  changed: "penguin-window:assistive-changed",
} as const;

/** The part of Electron's `app` that knows. */
export interface AssistiveApp {
  readonly accessibilitySupportEnabled: boolean;
  on(
    event: "accessibility-support-changed",
    listener: (event: unknown, enabled: boolean) => void,
  ): unknown;
}

export function installAssistiveTechnology(
  ipc: WindowControlIpc,
  app: AssistiveApp,
  windows: () => Iterable<ControlledWindow>,
  log: (line: string) => void,
): void {
  ipc.handle(
    ASSISTIVE_CHANNEL.inUse,
    (event) =>
      senderWindow(windows(), event.sender, "question about assistive technology", log) !== null &&
      app.accessibilitySupportEnabled,
  );
  app.on("accessibility-support-changed", (_event, enabled) => {
    for (const target of windows())
      if (!target.isDestroyed()) target.webContents.send(ASSISTIVE_CHANNEL.changed, enabled);
  });
}
