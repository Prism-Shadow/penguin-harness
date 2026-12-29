/**
 * "Try it": shows one real notification, the one a finished task sends, also while the window is in
 * front, and says whether the system showed it. It never touches the account's wish.
 */
import {
  requestNotificationPermission,
  tryShellNotice,
  type NotificationAccess,
} from "@prismshadow/penguin-web/internal";

export type Tried =
  /** The system took it and says it is on the screen, or says nothing: some never tell. */
  | "sent"
  /** Allowed, and still not shown: the system refused this one. */
  | "failed"
  /** Not allowed: what the system answered. */
  | Exclude<NotificationAccess, "granted">;

/** How long a system gets to report a failure. One that says nothing by then has taken it. */
const ANSWER_MS = 1500;

export async function tryNotice(title: string, body: string, icon: string): Promise<Tried> {
  const access = await requestNotificationPermission();
  if (access !== "granted") return access;
  const shell = tryShellNotice(title, body);
  if (shell !== null) return (await shell.catch(() => false)) ? "sent" : "failed";
  try {
    // No tag: a second try is a second notice, not a silent change of the first.
    const notice = new Notification(title, { body, icon });
    notice.onclick = () => {
      notice.close();
      window.focus();
    };
    return await new Promise<Tried>((resolve) => {
      const timer = setTimeout(() => resolve("sent"), ANSWER_MS);
      const answer = (tried: Tried) => () => {
        clearTimeout(timer);
        resolve(tried);
      };
      notice.onshow = answer("sent");
      notice.onerror = answer("failed");
    });
  } catch {
    // A phone's browser has the permission and no constructor.
    return "failed";
  }
}
