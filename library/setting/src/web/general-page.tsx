/**
 * Settings › General: the app's language, the key that sends a message, how chats show their work
 * (moved here from Appearance: they change behaviour, not looks), the workbench launcher, and whether company mode is in this
 * user's sidebar. Everything applies the moment it is touched and follows the account
 * (lib/account-sync), so the page has no Save.
 *
 * A language that changes what is on screen remounts the whole tree, which drops every unsaved
 * draft in the app, so it asks first like any other way of leaving. The company-mode switch is
 * offered only while the server allows company mode at all: the admin's switch for the whole
 * server is on Users & organization.
 */
import { useEffect, useSyncExternalStore } from "react";
import { guardLeave } from "@prismshadow/penguin-ui";
import {
  S,
  resolveSystemLocale,
  sendShortcutLabel,
  setSendShortcut,
  useCompany,
  useLocale,
  useSendShortcut,
  useTheme,
  type LangPref,
} from "@prismshadow/penguin-web/internal";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "@prismshadow/penguin-web/internal-hub";
import {
  BuildingIcon,
  CircleDotIcon,
  LanguagesIcon,
  ListTreeIcon,
  SendIcon,
  WrenchIcon,
} from "kubai-icons-react/line";
import { SettingsCard, SettingsSelectRow, SettingsSwitchRow } from "./settings-kit";

/** The app is being drawn again in the language just chosen: the select takes focus back then. */
let languageChosen = false;

function useFocusAfterLanguage(): void {
  useEffect(() => {
    if (!languageChosen) return;
    languageChosen = false;
    document
      .querySelector<HTMLElement>('[data-settings-anchor="language"] [data-slot="select-trigger"]')
      ?.focus({ preventScroll: true });
  }, []);
}

/** The interface's language. */
export function LanguageRow() {
  const { lang, locale, setLang } = useLocale();
  const changeLang = (next: LangPref) => {
    const shown = next === "system" ? resolveSystemLocale(navigator.language) : next;
    if (shown === locale) setLang(next);
    else
      void guardLeave(() => {
        languageChosen = true;
        setLang(next);
      });
  };
  useFocusAfterLanguage();
  return (
    <SettingsSelectRow<LangPref>
      anchor="language"
      icon={LanguagesIcon}
      label={S.settings.language}
      description={S.settingsPage.hints.language}
      value={lang}
      options={[
        { value: "zh", label: S.settings.langZh },
        { value: "en", label: S.settings.langEn },
        { value: "system", label: S.settings.followSystem },
      ]}
      onChange={changeLang}
    />
  );
}

export function LanguageCard() {
  return (
    <SettingsCard title={S.settingsPage.sections.interface}>
      <LanguageRow />
    </SettingsCard>
  );
}

/** How chats send and show their work. */
export function ChatCard() {
  const { toolAliases, setToolAliases, activityDisplayMode, setActivityDisplayMode } = useTheme();
  // The fan's "hide launcher" entry writes the same preference, so this row follows it.
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const launcherShown = !readLauncherHidden();
  const sendShortcut = useSendShortcut();
  return (
    <SettingsCard title={S.settingsPage.chatCard}>
      <SettingsSelectRow
        anchor="send-shortcut"
        icon={SendIcon}
        label={S.settings.sendShortcut}
        description={S.settings.sendShortcutInfo(sendShortcutLabel("mod-enter"))}
        value={sendShortcut}
        options={[
          { value: "enter", label: sendShortcutLabel("enter") },
          { value: "mod-enter", label: sendShortcutLabel("mod-enter") },
        ]}
        onChange={setSendShortcut}
      />
      <SettingsSelectRow
        anchor="activity-display"
        icon={ListTreeIcon}
        label={S.settings.activityDisplayMode}
        description={S.settings.activityDisplayModeInfo}
        value={activityDisplayMode}
        options={[
          { value: "standard", label: S.settings.activityDisplayStandard },
          { value: "expanded", label: S.settings.activityDisplayExpanded },
          { value: "compact", label: S.settings.activityDisplayCompact },
        ]}
        onChange={setActivityDisplayMode}
      />
      <SettingsSwitchRow
        anchor="tool-aliases"
        icon={WrenchIcon}
        label={S.settings.toolAliases}
        description={S.settings.toolAliasesInfo}
        checked={toolAliases}
        onChange={setToolAliases}
      />
      <SettingsSwitchRow
        anchor="launcher"
        icon={CircleDotIcon}
        label={S.settings.launcher}
        description={S.settings.launcherInfo}
        checked={launcherShown}
        onChange={(shown) => writeLauncherHidden(!shown)}
      />
    </SettingsCard>
  );
}

/** The person's own switch: whether company mode is in their Project menu. */
export function CompanyPersonalRow({
  label = S.settings.companyModePersonal,
  description = S.settings.companyModePersonalInfo,
}: {
  label?: string;
  description?: string;
}) {
  const { personalEnabled, setPersonalEnabled } = useCompany();
  return (
    <SettingsSwitchRow
      anchor="company-mode"
      icon={BuildingIcon}
      label={label}
      description={description}
      checked={personalEnabled}
      onChange={setPersonalEnabled}
    />
  );
}

/** Whether company mode is in this person's Project menu; only while the server allows it. */
export function CompanyPersonalCard() {
  const { serverEnabled } = useCompany();
  if (!serverEnabled) return null;
  return (
    <SettingsCard title={S.settings.companyModeTitle}>
      <CompanyPersonalRow />
    </SettingsCard>
  );
}

export function GeneralPage() {
  return (
    <>
      <LanguageCard />
      <ChatCard />
      <CompanyPersonalCard />
    </>
  );
}
