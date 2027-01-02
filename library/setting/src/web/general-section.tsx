/**
 * General page of the Settings dialog: per-account preferences that are neither appearance nor
 * credentials. Everything applies the moment it is touched — the stores persist each value to
 * the account (lib/account-sync), so language, currency and notifications follow the person to
 * every browser — and the page carries no Save button and no draft state to lose.
 *
 * The notification row is the one that reaches outside the app: turning it on asks the
 * platform for permission then and there (lib/notification-pref explains why the prompt
 * hangs off this switch rather than off a page load), so it settles on whatever that
 * request answered rather than on what was clicked. The permission belongs to this browser
 * alone, so the switch shows what THIS browser will do: on only where the account wants
 * notifications and the platform granted them here. The automatic update check (UpdateCheckRow)
 * is the desktop app's, shown in its own window only.
 */
import { useState, useSyncExternalStore } from "react";
import {
  PrefRow,
  Segmented,
  type SegmentedOption,
  SettingsGroup,
  ToggleRow,
  guardLeave,
} from "@prismshadow/penguin-ui";
import {
  S,
  sendShortcutLabel,
  setSendShortcut,
  useSendShortcut,
  type SendShortcut,
  enableNotifications,
  notificationHintFor,
  notificationPermission,
  notificationsEnabledVersion,
  readNotificationsEnabled,
  subscribeNotificationsEnabled,
  writeNotificationsEnabled,
  type NotificationAccess,
  useCompany,
  resolveSystemLocale,
  useLocale,
  type LangPref,
  useTheme,
  type CurrencyPref,
} from "@prismshadow/penguin-web/internal";

import { AgentStateEngineRow } from "./agent-state-engine-row";
import { TraceImportRow } from "./trace-import-row";
import { UpdateCheckRow } from "./update-check-row";

export function GeneralSection() {
  const { lang, locale, setLang } = useLocale();
  const { currencyPref, setCurrency } = useTheme();
  const sendShortcut = useSendShortcut();
  const { serverEnabled, personalEnabled, setPersonalEnabled } = useCompany();

  useSyncExternalStore(subscribeNotificationsEnabled, notificationsEnabledVersion);
  const notificationsOn = readNotificationsEnabled();
  // What the platform last answered: its own state, because a refusal has to stay on screen
  // as a hint after the click that produced it. `asked` goes with it, so a prompt closed
  // without an answer is told apart from a browser that was simply never asked.
  const [access, setAccess] = useState<NotificationAccess>(notificationPermission);
  const [asked, setAsked] = useState(false);

  const langOptions: ReadonlyArray<{ value: LangPref; label: string }> = [
    { value: "en", label: S.settings.langEn },
    { value: "zh", label: S.settings.langZh },
    { value: "system", label: S.settings.followSystem },
  ];
  const sendOptions: ReadonlyArray<{ value: SendShortcut; label: string }> = [
    { value: "enter", label: sendShortcutLabel("enter") },
    { value: "mod-enter", label: sendShortcutLabel("mod-enter") },
  ];
  const currencyOptions: ReadonlyArray<SegmentedOption<CurrencyPref>> = [
    { value: "USD", label: S.models.currencyUsd },
    { value: "CNY", label: S.models.currencyCny },
    {
      value: "language",
      label: S.settings.currencyFollowLanguage,
      shortLabel: S.settings.currencyFollowLanguageShort,
    },
  ];

  /**
   * A language that changes what is on screen remounts the whole tree (LocaleScope), which
   * drops every unsaved draft in the app — so it asks first, like any other way of leaving.
   */
  const changeLang = (next: LangPref) => {
    const shown = next === "system" ? resolveSystemLocale(navigator.language) : next;
    if (shown === locale) setLang(next);
    else void guardLeave(() => setLang(next));
  };

  const hint = notificationHintFor(access, asked, notificationsOn);
  const notificationHint =
    hint === "unsupported"
      ? S.settings.notificationsUnsupported
      : hint === "denied"
        ? S.settings.notificationsDenied
        : hint === "dismissed"
          ? S.settings.notificationsDismissed
          : hint === "notAllowedHere"
            ? S.settings.notificationsNotAllowedHere
            : undefined;

  return (
    <SettingsGroup>
      <PrefRow label={S.settings.language} info={S.settings.languageInfo}>
        <Segmented options={langOptions} value={lang} onChange={changeLang} />
      </PrefRow>
      <PrefRow label={S.models.currency} info={S.settings.currencyInfo} wrapControl>
        <Segmented options={currencyOptions} value={currencyPref} onChange={setCurrency} />
      </PrefRow>
      <PrefRow
        label={S.settings.sendShortcut}
        info={S.settings.sendShortcutInfo(sendShortcutLabel("mod-enter"))}
      >
        <Segmented options={sendOptions} value={sendShortcut} onChange={setSendShortcut} cols={2} />
      </PrefRow>
      <ToggleRow
        label={S.settings.notifications}
        status={notificationHint}
        info={S.settings.notificationsInfo}
        checked={notificationsOn && access === "granted"}
        disabled={access === "unsupported"}
        onChange={(on) => {
          if (!on) {
            writeNotificationsEnabled(false);
            return;
          }
          // Only a granted request stores the preference, so anything else leaves the
          // switch where it was and turns the status line on instead.
          void enableNotifications().then((answer) => {
            setAccess(answer);
            setAsked(true);
          });
        }}
      />
      {/* The personal company-mode switch: off hides this user's mode switch and nothing else.
          Offered only while the server allows company mode at all — a switch that changes
          nothing would only invite the question of why. */}
      {serverEnabled && (
        <ToggleRow
          label={S.settings.companyModePersonal}
          info={S.settings.companyModePersonalInfo}
          checked={personalEnabled}
          onChange={setPersonalEnabled}
        />
      )}
      <UpdateCheckRow />
      <TraceImportRow />
      <AgentStateEngineRow />
    </SettingsGroup>
  );
}
