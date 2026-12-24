/**
 * The page's notification part: the switch for the notice a finished task sends.
 * The switch shows what this device will do: on only where the account wants notices and the system
 * allows them here. "Try it" shows a real one and the row says what came of it. Where the system
 * stands in the way, the button leads to its settings instead, if this window can open them.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, Switch } from "@prismshadow/penguin-kit";
import {
  PENGUIN_LOGO_URL,
  S,
  enableNotifications,
  notificationHintFor,
  notificationPermission,
  notificationSettingsOpener,
  notificationsEnabledVersion,
  readNotificationsEnabled,
  shellShowsNotices,
  subscribeNotificationsEnabled,
  writeNotificationsEnabled,
  type NotificationAccess,
} from "@prismshadow/penguin-web/internal";
import { BellRingIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsRow } from "../../settings-kit";
import { T } from "./strings";
import { tryNotice, type Tried } from "./try-notice";

/** The row's one line: what came of the last press, else what this device does. */
function lineOf(access: NotificationAccess, asked: boolean, wanted: boolean, tried: Tried | null) {
  // An answer stands while the system allows notices; once it refuses, that is what there is to say.
  if (access === "granted" && (tried === "sent" || tried === "failed")) return T.notice[tried];
  const hint = notificationHintFor(access, asked, wanted);
  if (hint !== null) return T.notice[hint];
  if (access !== "granted") return T.notice.offNotAsked;
  const does = T.notice[wanted ? "on" : "off"];
  // In the desktop app the system says what it allows only when one is tried.
  return shellShowsNotices() ? does : T.notice.allowed(does);
}

export function NoticeCard() {
  useSyncExternalStore(subscribeNotificationsEnabled, notificationsEnabledVersion);
  const wanted = readNotificationsEnabled();
  const [access, setAccess] = useState<NotificationAccess>(notificationPermission);
  const [asked, setAsked] = useState(false);
  const [tried, setTried] = useState<Tried | null>(null);
  // Whether the system's settings were opened since the last refusal: then the button tries again.
  const [beenThere, setBeenThere] = useState(false);
  // A refusal is lifted in the system's settings, away from this window.
  useEffect(() => {
    const read = () => setAccess(notificationPermission());
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  const on = wanted && access === "granted";
  const blocked = access === "denied" || (access === "granted" && tried === "failed");
  const openSettings = blocked && !beenThere ? notificationSettingsOpener() : null;
  const title = S.notify.taskCompleteTitle;
  const body = S.notify.taskCompleteBody(T.preview.chat);

  return (
    <SettingsCard anchor="notification-permission">
      <SettingsRow
        anchor="notifications"
        icon={BellRingIcon}
        label={S.settings.notifications}
        labelFor="chat-notifications"
        description={<span role="status">{lineOf(access, asked, wanted, tried)}</span>}
      >
        {(describedBy) => (
          <>
            <Button
              variant="secondary"
              size="sm"
              {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
              // Nothing would show; the line under the name says why. The keyboard's place stays on it.
              focusableWhenDisabled
              disabled={access === "unsupported" || (access === "denied" && openSettings === null)}
              onClick={() => {
                if (openSettings !== null) {
                  // What the system said stands until the next try: nothing else tells of a change.
                  openSettings();
                  setBeenThere(true);
                  return;
                }
                // The last answer stands until the next: the row does not change twice for one press.
                void tryNotice(title, body, PENGUIN_LOGO_URL).then((answer) => {
                  setAccess(notificationPermission());
                  setAsked(true);
                  setTried(answer);
                  setBeenThere(false);
                });
              }}
            >
              {openSettings !== null ? T.systemSettings : T.tryNotice}
            </Button>
            <Switch
              id="chat-notifications"
              checked={on}
              disabled={access === "unsupported"}
              aria-label={S.settings.notifications}
              {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
              onCheckedChange={(next) => {
                // A refusal is as true with the switch on as off.
                if (tried !== "failed") setTried(null);
                if (!next) {
                  writeNotificationsEnabled(false);
                  return;
                }
                // Only a granted request stores the wish; the switch settles on the answer.
                void enableNotifications().then((answer) => {
                  setAccess(answer);
                  setAsked(true);
                });
              }}
            />
          </>
        )}
      </SettingsRow>
    </SettingsCard>
  );
}
