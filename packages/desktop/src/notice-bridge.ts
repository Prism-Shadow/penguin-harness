/**
 * The page's end of the notifications for a finished conversation, as the preload hands it over:
 * `window.penguinNotices`.
 *
 * - `finished(notice)`: a conversation has finished. Every window's page sees it finish and says
 *   so; the shell makes one notification of it (notices.ts).
 * - `onOpen(listener)`: a notification was clicked, and this window is to show the conversation.
 *   Returns its own unsubscribe.
 * - `openSettings()`: the system's own notification settings, where a refusal is lifted. Absent on
 *   a system that has no address for them.
 *
 * Pure, the renderer's IPC is handed in, and no imports, so a sandboxed preload can carry it.
 */

export const NOTICE_CHANNEL = {
  /** Page → shell: a conversation has finished. */
  finished: "penguin-notice:finished",
  /** Shell → page: show this conversation. */
  open: "penguin-notice:open",
  /** Page → shell: open the system's notification settings. */
  openSettings: "penguin-notice:open-settings",
} as const;

export interface FinishedNotice {
  sessionId: string;
  /** The notification's two lines, in the page's language. */
  title: string;
  body: string;
}

export interface NoticeBridgeIpc {
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  send(channel: string, ...args: unknown[]): void;
}

export interface NoticeBridge {
  finished(notice: FinishedNotice): void;
  onOpen(listener: (sessionId: string) => void): () => void;
  openSettings?(): void;
}

export function noticeBridge(ipc: NoticeBridgeIpc, platform: string): NoticeBridge {
  const listeners = new Set<(sessionId: string) => void>();
  ipc.on(NOTICE_CHANNEL.open, (_event, sessionId) => {
    if (typeof sessionId !== "string") return;
    for (const listener of listeners) listener(sessionId);
  });
  return {
    finished: (notice) => ipc.send(NOTICE_CHANNEL.finished, notice),
    onOpen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ...(platform === "darwin" || platform === "win32"
      ? { openSettings: () => ipc.send(NOTICE_CHANNEL.openSettings) }
      : {}),
  };
}
