/**
 * A system notification a plugin's web half asks for (`notifySystem` on
 * `@prismshadow/penguin-web-plugin`), behind the same two gates as the task-completion
 * notification (lib/notification-pref): the person turned notifications on, and the platform
 * grants permission at this moment. In the desktop window it is an OS notification.
 *
 * A plugin never reads the preference's storage key itself, and never asks for permission: the
 * prompt belongs to the person's own switch. Clicking the notification brings the window
 * forward. With a `tag`, a newer notification replaces the one it would otherwise stack on.
 */
import type { SystemNotice } from "@prismshadow/penguin-web-plugin";
import { PENGUIN_LOGO_URL } from "./brand-logo";
import { notificationPermission, readNotificationsEnabled } from "./notification-pref";

/** Shows `notice` when the person's switch is on and the platform allows it; answers whether it showed. */
export function notifySystem(notice: SystemNotice): boolean {
  if (!readNotificationsEnabled()) return false;
  if (notificationPermission() !== "granted") return false;
  try {
    const notification = new Notification(notice.title, {
      body: notice.body,
      ...(notice.tag !== undefined ? { tag: notice.tag } : {}),
      icon: PENGUIN_LOGO_URL,
    });
    notification.onclick = () => {
      notification.close();
      if (typeof window !== "undefined") window.focus();
    };
    return true;
  } catch {
    // A platform that refuses to construct one shows nothing, and says so.
    return false;
  }
}
