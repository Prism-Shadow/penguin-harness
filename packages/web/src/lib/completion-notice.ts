/**
 * The system notification for a conversation that has finished, from the page's side.
 *
 * In the desktop app every window has a page that sees the conversation finish. Each tells the
 * shell, which knows all the windows: it makes one notification of it, none while the App is in
 * front, and on a click brings forward the window that shows the conversation, or has the main
 * window's page open it (packages/desktop/src/notices.ts). A browser has no such shell, nor has a
 * desktop app older than this: there the page notifies by itself, with the standard Web
 * Notification API, while its own window is hidden or unfocused.
 */
import { PENGUIN_LOGO_URL } from "./brand-logo";

export interface FinishedNotice {
  sessionId: string;
  title: string;
  body: string;
}

/** What the shell's preload hands the page (packages/desktop/src/notice-bridge.ts). */
interface NoticeBridge {
  finished(notice: FinishedNotice): void;
  onOpen(listener: (sessionId: string) => void): () => void;
  /** Shows one now; false when the system did not. Absent in an older desktop app. */
  tryNotice?(text: { title: string; body: string }): Promise<boolean>;
  /** Absent in an older desktop app, and where the system has no address for them. */
  openSettings?(): void;
}

function noticeBridge(): NoticeBridge | null {
  const bridge = (window as unknown as { penguinNotices?: Partial<NoticeBridge> }).penguinNotices;
  return typeof bridge?.finished === "function" && typeof bridge.onOpen === "function"
    ? (bridge as NoticeBridge)
    : null;
}

/** Tells the person of it; `open` shows the conversation in this window. */
export function announceFinished(notice: FinishedNotice, open: () => void): void {
  const shell = noticeBridge();
  if (shell !== null) {
    shell.finished(notice);
    return;
  }
  if (!document.hidden && document.hasFocus()) return;
  try {
    const notification = new Notification(notice.title, {
      body: notice.body,
      // One notification per Session: a newer completion replaces the stale one.
      tag: `penguin-task-${notice.sessionId}`,
      icon: PENGUIN_LOGO_URL,
    });
    notification.onclick = () => {
      notification.close();
      window.focus();
      open();
    };
  } catch {
    // Notification construction is best-effort; a platform refusing it must not
    // break the app.
  }
}

/**
 * Whether the desktop shell shows the notifications here. It hears of a refusal only when it tries:
 * the page's own permission reads as given in the desktop app, whatever the system does.
 */
export const shellShowsNotices = (): boolean => noticeBridge() !== null;

/** Shows one through the desktop shell; null where there is none that can. */
export function tryShellNotice(title: string, body: string): Promise<boolean> | null {
  return noticeBridge()?.tryNotice?.({ title, body }) ?? null;
}

/** Opens the system's notification settings; null where this window can't. */
export function notificationSettingsOpener(): (() => void) | null {
  const shell = noticeBridge();
  return shell?.openSettings === undefined ? null : () => shell.openSettings?.();
}

/** Calls `open` with each conversation the shell has this window show; returns its unsubscribe. */
export function onNoticeOpened(open: (sessionId: string) => void): () => void {
  return noticeBridge()?.onOpen(open) ?? (() => undefined);
}
