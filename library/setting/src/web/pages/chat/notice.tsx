/**
 * The page's notification part: a sample of the notice a finished task sends, and the switch for it.
 * The switch shows what this device will do: on only where the account wants notices and the system
 * allows them here. "Try it" shows a real one and the row says what came of it. Where the system
 * stands in the way, the button leads to its settings instead, if this window can open them.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Button,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Switch,
  cn,
} from "@prismshadow/penguin-kit";
import {
  PENGUIN_LOGO_URL,
  S,
  enableNotifications,
  notificationHintFor,
  notificationPermission,
  notificationSettingsOpener,
  notificationsEnabledVersion,
  readNotificationsEnabled,
  subscribeNotificationsEnabled,
  writeNotificationsEnabled,
  type NotificationAccess,
} from "@prismshadow/penguin-web/internal";
import { BellRingIcon } from "kubai-icons-react/line";
import { SettingsBlock, SettingsCard, SettingsRow } from "../../settings-kit";
import { T } from "./strings";
import { tryNotice, type Tried } from "./try-notice";

/** The row's one line: what came of the last press, else what this device does. */
function lineOf(access: NotificationAccess, asked: boolean, wanted: boolean, tried: Tried | null) {
  // An answer stands while the system allows notices; once it refuses, that is what there is to say.
  if (access === "granted" && (tried === "sent" || tried === "failed")) return T.notice[tried];
  const hint = notificationHintFor(access, asked, wanted);
  if (hint !== null) return T.notice[hint];
  return access === "granted" ? T.notice[wanted ? "on" : "off"] : T.notice.offNotAsked;
}

export function NoticeCard() {
  useSyncExternalStore(subscribeNotificationsEnabled, notificationsEnabledVersion);
  const wanted = readNotificationsEnabled();
  const [access, setAccess] = useState<NotificationAccess>(notificationPermission);
  const [asked, setAsked] = useState(false);
  const [tried, setTried] = useState<Tried | null>(null);
  // A refusal is lifted in the system's settings, away from this window.
  useEffect(() => {
    const read = () => setAccess(notificationPermission());
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  const on = wanted && access === "granted";
  const blocked = access === "denied" || (access === "granted" && tried === "failed");
  const openSettings = blocked ? notificationSettingsOpener() : null;
  const title = S.notify.taskCompleteTitle;
  const body = S.notify.taskCompleteBody(T.preview.chat);

  return (
    <SettingsCard anchor="notification-permission" title={T.notifications}>
      <SettingsBlock className="p-0">
        <div aria-hidden className="flex justify-end bg-muted/60 p-4">
          <Item
            size="sm"
            className={cn(
              "w-80 max-w-full bg-popover text-popover-foreground ring-1 ring-foreground/10",
              "transition-opacity duration-(--duration-state) ease-(--ease-out)",
              !on && "opacity-45",
            )}
          >
            <ItemMedia>
              <img src={PENGUIN_LOGO_URL} alt="" className="size-8" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{title}</ItemTitle>
              <ItemDescription>{body}</ItemDescription>
            </ItemContent>
          </Item>
        </div>
      </SettingsBlock>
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
              // Nothing would show; the line under the name says why.
              disabled={access === "unsupported" || (access === "denied" && openSettings === null)}
              onClick={() => {
                if (openSettings !== null) {
                  // Back from there the row reads the system anew, and a press tries again.
                  openSettings();
                  setTried(null);
                  return;
                }
                setTried(null);
                void tryNotice(title, body, PENGUIN_LOGO_URL).then((answer) => {
                  setAccess(notificationPermission());
                  setAsked(true);
                  setTried(answer);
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
                setTried(null);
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
