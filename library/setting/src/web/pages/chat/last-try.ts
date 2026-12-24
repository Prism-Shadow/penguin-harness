/**
 * What the notification row knows: what the system allows, the try that is waiting and what came of
 * the last one. It is kept outside the row, because a system may answer after the reader has left
 * the page, and nothing but another try tells that a refusal no longer holds.
 */
import {
  PENGUIN_LOGO_URL,
  notificationPermission,
  type NotificationAccess,
} from "@prismshadow/penguin-web/internal";
import { tryNotice, type Tried } from "./try-notice";

export interface LastTry {
  access: NotificationAccess;
  /** The system was asked and its answer is not undone since: a "default" is then a prompt without one. */
  asked: boolean;
  tried: Tried | null;
  /** The system's settings were opened since the last refusal: the button tries again. */
  settingsOpened: boolean;
  /** "shown" once the wait is long enough to say so. */
  waiting: false | "quiet" | "shown";
}

/** A wait shorter than this shows nothing (patterns/loading). */
const SHOW_WAIT_MS = 1000;

let state: LastTry = {
  access: "default",
  asked: false,
  tried: null,
  settingsOpened: false,
  waiting: false,
};
const listeners = new Set<() => void>();

function set(next: Partial<LastTry>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Read with the system's word of this moment. A permission taken back to "default" was not asked for since. */
export function readLastTry(): LastTry {
  const access = notificationPermission();
  if (access !== state.access)
    state = { ...state, access, asked: access !== "default" && state.asked };
  return state;
}

/** The permission changes in the system's or the browser's settings, away from this window. */
export function subscribeLastTry(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("focus", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("focus", listener);
    // Only a refusal is still worth saying on the next visit.
    if (listeners.size === 0) set(forgotten());
  };
}

const forgotten = (): Partial<LastTry> => ({
  asked: false,
  tried: state.tried === "failed" ? "failed" : null,
});

/** One at a time: an older answer can't overrule a newer one. */
export async function startTry(title: string, body: string): Promise<void> {
  if (state.waiting !== false) return;
  set({ waiting: "quiet" });
  const slow = setTimeout(() => set({ waiting: "shown" }), SHOW_WAIT_MS);
  const tried = await tryNotice(title, body, PENGUIN_LOGO_URL);
  clearTimeout(slow);
  readLastTry();
  set({ asked: true, tried, settingsOpened: false, waiting: false });
  if (listeners.size === 0) set(forgotten());
}

/** The switch was turned. A refusal is as true with it on as off; any other answer has had its time. */
export function switchTurned(): void {
  if (state.tried !== "failed") set({ tried: null });
}

/** The switch asked the system, and it answered or the prompt was closed. */
export function systemAsked(): void {
  readLastTry();
  set({ asked: true });
}

export function systemSettingsOpened(): void {
  set({ settingsOpened: true });
}
