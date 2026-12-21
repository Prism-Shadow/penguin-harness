/**
 * Settings › Notifications: whether a finished task is announced while the window is in the
 * background (the account's wish, applied at once), and what this device's platform allows.
 *
 * Turning the switch on asks the platform for permission then and there (lib/notification-pref
 * explains why the prompt hangs off this switch), so the switch settles on what that request
 * answered rather than on the click. The permission belongs to this browser or desktop app alone,
 * so the switch shows what THIS device will do: on only where the account wants notifications
 * and the platform granted them here; the second card says what the platform answered.
 */
import { useState, useSyncExternalStore } from "react";
import {
  S,
  enableNotifications,
  notificationHintFor,
  notificationPermission,
  notificationsEnabledVersion,
  readNotificationsEnabled,
  subscribeNotificationsEnabled,
  writeNotificationsEnabled,
  type NotificationAccess,
} from "@prismshadow/penguin-web/internal";
import { BellRingIcon, ShieldCheckIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsRow, SettingsSwitchRow } from "./settings-kit";

export function NotificationsPage() {
  useSyncExternalStore(subscribeNotificationsEnabled, notificationsEnabledVersion);
  const notificationsOn = readNotificationsEnabled();
  // What the platform last answered: a refusal has to stay on screen after the click.
  const [access, setAccess] = useState<NotificationAccess>(notificationPermission);
  const [asked, setAsked] = useState(false);

  const hint = notificationHintFor(access, asked, notificationsOn);
  const status =
    hint === "unsupported"
      ? S.settings.notificationsUnsupported
      : hint === "denied"
        ? S.settings.notificationsDenied
        : hint === "dismissed"
          ? S.settings.notificationsDismissed
          : hint === "notAllowedHere"
            ? S.settings.notificationsNotAllowedHere
            : undefined;
  const permission =
    access === "granted"
      ? S.settingsPage.permissionGranted
      : access === "denied"
        ? S.settingsPage.permissionDenied
        : access === "default"
          ? S.settingsPage.permissionDefault
          : S.settingsPage.permissionUnsupported;

  return (
    <>
      <SettingsCard>
        <SettingsSwitchRow
          anchor="notifications"
          icon={BellRingIcon}
          label={S.settings.notifications}
          description={S.settings.notificationsInfo}
          status={status}
          checked={notificationsOn && access === "granted"}
          disabled={access === "unsupported"}
          onChange={(on) => {
            if (!on) {
              writeNotificationsEnabled(false);
              return;
            }
            // Only a granted request stores the preference; anything else leaves the switch
            // where it was and says why under it.
            void enableNotifications().then((answer) => {
              setAccess(answer);
              setAsked(true);
            });
          }}
        />
      </SettingsCard>
      <SettingsCard title={S.settingsPage.scopeDevice}>
        <SettingsRow
          anchor="notification-permission"
          icon={ShieldCheckIcon}
          label={S.settingsPage.permission}
          description={S.settingsPage.permissionFootnote}
        >
          <span className="text-sm text-muted-foreground">{permission}</span>
        </SettingsRow>
      </SettingsCard>
    </>
  );
}
