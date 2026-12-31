/**
 * The notification for a finished conversation, made once however many windows are open. Pure, the
 * IPC object, the windows and the system's notification are handed in, so it unit-tests under plain
 * vitest.
 *
 * Every window's page watches the conversations and reports each one that finishes, once
 * (notice-bridge.ts). The shell alone knows of all the windows, so it decides:
 *
 * - The first report of a finish makes the notification. The same from another page soon after is
 *   that finish again and makes none; a page that reports a second time has seen the next one.
 * - While a window of the App is in front the person is looking at the App: no notification.
 * - A click brings forward the window that shows the conversation. With none, the main window comes
 *   forward and goes to it, and every other window stays on its page.
 *
 * A page may also have one shown as a trial, and hears whether the system took it. It may ask for the
 * system's notification settings; it names no address, the shell does.
 */
import { NOTICE_CHANNEL } from "./notice-bridge.js";
import type { FinishedNotice, NoticeText } from "./notice-bridge.js";

/** How late another window's page may report a finish. */
export const LATE_REPORT_MS = 60_000;

/** The system's notification settings, on macOS at this app's own entry; null where none open by address. */
export function notificationSettingsUrl(platform: string, appId: string): string | null {
  if (platform === "darwin")
    return `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${appId}`;
  return platform === "win32" ? "ms-settings:notifications" : null;
}

/** A notice's two lines off a page's message, or null when they are not there. */
function noticeText(value: unknown): NoticeText | null {
  if (typeof value !== "object" || value === null) return null;
  const { title, body } = value as Record<string, unknown>;
  return typeof title === "string" && typeof body === "string" ? { title, body } : null;
}

/** A notice off a page's message, or null when it is not one. */
function finishedNotice(value: unknown): FinishedNotice | null {
  if (typeof value !== "object" || value === null) return null;
  const text = noticeText(value);
  const { sessionId } = value as Record<string, unknown>;
  if (typeof sessionId !== "string" || !/^[\w-]{1,200}$/.test(sessionId)) return null;
  return text === null ? null : { sessionId, ...text };
}

/**
 * How long a trial waits for the system's word. macOS may first ask the person, who takes a while;
 * a system that says nothing at all is taken to have shown it.
 */
export const TRIAL_ANSWER_MS = 15_000;

/** What a trial needs of Electron's `Notification`. */
export interface TrialNotification {
  on(event: "show", listener: () => void): unknown;
  on(event: "failed", listener: (event: unknown, error: string) => void): unknown;
  show(): void;
}

/** Shows a trial and waits for the system's word: false when it says it was not shown. */
export function showTrial(
  notification: TrialNotification,
  log: (line: string) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), TRIAL_ANSWER_MS);
    const answer = (shown: boolean) => {
      clearTimeout(timer);
      resolve(shown);
    };
    notification.on("show", () => answer(true));
    notification.on("failed", (_event, error) => {
      log(`the system did not show a notification: ${error}`);
      answer(false);
    });
    notification.show();
  });
}

export interface NoticeDeps<W, Event> {
  /** The page behind a message, when it is the App's own page in a window of the App; else null. */
  ownPage(event: Event): object | null;
  /** Whether a window of the App is in front. */
  watched(): boolean;
  /** The App's windows, those on screen first. */
  windows(): readonly W[];
  /** The path of the page a window shows. */
  pathOf(window: W): string;
  /** Shows a notification and returns what takes it away. */
  raise(text: { title: string; body: string }, clicked: () => void): () => void;
  /** Brings a window forward, whatever state it is in. */
  bringForward(window: W): void;
  /** Brings the main window forward, and in it the conversation. */
  openInMain(sessionId: string): void;
  /** Shows a notification as a trial; false once the system says it was not shown. */
  trial(text: NoticeText): Promise<boolean>;
  /** Opens the system's notification settings. */
  openSettings(): void;
  now(): number;
}

export interface NoticeIpc<Event> {
  on(channel: string, listener: (event: Event, value: unknown) => void): unknown;
  handle(channel: string, listener: (event: Event, value: unknown) => Promise<boolean>): void;
}

/** The last finish of a conversation: when it was reported first, by whom, and its notification. */
interface Finish {
  at: number;
  by: WeakSet<object>;
  takeAway: () => void;
}

export function installNotices<W, Event>(ipc: NoticeIpc<Event>, deps: NoticeDeps<W, Event>): void {
  const finishes = new Map<string, Finish>();

  const open = (sessionId: string) => {
    const path = `/chat/${sessionId}`;
    const showing = deps.windows().find((window) => deps.pathOf(window) === path);
    if (showing === undefined) deps.openInMain(sessionId);
    else deps.bringForward(showing);
  };

  ipc.on(NOTICE_CHANNEL.finished, (event, value) => {
    const page = deps.ownPage(event);
    const notice = finishedNotice(value);
    if (page === null || notice === null) return;
    const { sessionId, title, body } = notice;
    const last = finishes.get(sessionId);
    const at = deps.now();
    if (last !== undefined && !last.by.has(page) && at - last.at < LATE_REPORT_MS) {
      last.by.add(page);
      return;
    }
    let takeAway = last?.takeAway ?? (() => undefined);
    if (!deps.watched()) {
      // One notification for a conversation: the newer takes the older one's place.
      takeAway();
      takeAway = deps.raise({ title, body }, () => open(sessionId));
    }
    finishes.set(sessionId, { at, by: new WeakSet([page]), takeAway });
  });

  ipc.handle(NOTICE_CHANNEL.trial, async (event, value) => {
    const text = noticeText(value);
    return deps.ownPage(event) !== null && text !== null && deps.trial(text);
  });

  ipc.on(NOTICE_CHANNEL.openSettings, (event) => {
    if (deps.ownPage(event) !== null) deps.openSettings();
  });
}
