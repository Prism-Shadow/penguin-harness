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
 * notifications and the platform granted them here.
 */
import { useState, useSyncExternalStore } from "react";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  FieldSet,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { guardLeave } from "@prismshadow/penguin-ui";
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
  useCompany,
  resolveSystemLocale,
  useLocale,
  type LangPref,
  useTheme,
  type Currency,
} from "@prismshadow/penguin-web/internal";

import { TraceImportRow } from "./trace-import-row";
import { SettingsSection, SwitchField } from "./settings-kit";

export function GeneralSection() {
  const { lang, locale, setLang } = useLocale();
  const { currency, setCurrency } = useTheme();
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
  const currencyOptions: ReadonlyArray<{ value: Currency; label: string }> = [
    { value: "USD", label: S.models.currencyUsd },
    { value: "CNY", label: S.models.currencyCny },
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
    <SettingsSection>
      <FieldSet>
        <FieldGroup>
          <Field orientation="responsive">
            <FieldLabel id="settings-language" info={S.settings.languageInfo}>
              {S.settings.language}
            </FieldLabel>
            <Segmented
              aria-labelledby="settings-language"
              value={lang}
              onValueChange={(next) => changeLang(next as LangPref)}
            >
              {langOptions.map((option) => (
                <SegmentedItem key={option.value} value={option.value}>
                  {option.label}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
          <Field orientation="responsive">
            <FieldLabel id="settings-currency" info={S.settings.currencyInfo}>
              {S.models.currency}
            </FieldLabel>
            <Segmented
              aria-labelledby="settings-currency"
              value={currency}
              onValueChange={(next) => setCurrency(next as Currency)}
            >
              {currencyOptions.map((option) => (
                <SegmentedItem key={option.value} value={option.value}>
                  {option.label}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
        </FieldGroup>
      </FieldSet>
      <FieldSeparator />
      <FieldGroup>
        <SwitchField
          label={S.settings.notifications}
          description={notificationHint}
          info={S.settings.notificationsInfo}
          checked={notificationsOn && access === "granted"}
          disabled={access === "unsupported"}
          onChange={(on) => {
            if (!on) {
              writeNotificationsEnabled(false);
              return;
            }
            // Only a granted request stores the preference, so anything else leaves the
            // switch where it was and turns the hint on instead.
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
          <SwitchField
            label={S.settings.companyModePersonal}
            info={S.settings.companyModePersonalInfo}
            checked={personalEnabled}
            onChange={setPersonalEnabled}
          />
        )}
      </FieldGroup>
      <FieldSeparator />
      <TraceImportRow />
    </SettingsSection>
  );
}
