/**
 * Settings › General: the app's language, how chats show their work (moved here from Appearance:
 * they change behaviour, not looks), the workbench launcher, and whether company mode is in this
 * user's sidebar. Everything applies the moment it is touched and follows the account
 * (lib/account-sync), so the page has no Save.
 *
 * A language that changes what is on screen remounts the whole tree, which drops every unsaved
 * draft in the app, so it asks first like any other way of leaving. The company-mode switch is
 * offered only while the server allows company mode at all: the admin's switch for the whole
 * server is on Users & organization.
 */
import { useSyncExternalStore } from "react";
import { guardLeave } from "@prismshadow/penguin-ui";
import {
  S,
  resolveSystemLocale,
  useCompany,
  useLocale,
  useTheme,
  type LangPref,
} from "@prismshadow/penguin-web/internal";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "@prismshadow/penguin-web/internal-hub";
import { SettingsCard, SettingsSelectRow, SettingsSwitchRow, sentences } from "./settings-kit";

export function GeneralPage() {
  const { lang, locale, setLang } = useLocale();
  const { toolAliases, setToolAliases, activityDisplayMode, setActivityDisplayMode } = useTheme();
  const { serverEnabled, personalEnabled, setPersonalEnabled } = useCompany();
  // The fan's "hide launcher" entry writes the same preference, so this row follows it.
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const launcherShown = !readLauncherHidden();

  const changeLang = (next: LangPref) => {
    const shown = next === "system" ? resolveSystemLocale(navigator.language) : next;
    if (shown === locale) setLang(next);
    else void guardLeave(() => setLang(next));
  };

  return (
    <>
      <SettingsCard>
        <SettingsSelectRow<LangPref>
          anchor="language"
          label={S.settings.language}
          value={lang}
          options={[
            { value: "zh", label: S.settings.langZh },
            { value: "en", label: S.settings.langEn },
            { value: "system", label: S.settings.followSystem },
          ]}
          onChange={changeLang}
        />
      </SettingsCard>
      <SettingsCard
        label={S.settingsPage.chatCard}
        footnote={sentences(S.settings.activityDisplayModeInfo, S.settings.toolAliasesInfo)}
      >
        <SettingsSelectRow
          anchor="activity-display"
          label={S.settings.activityDisplayMode}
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
          label={S.settings.toolAliases}
          checked={toolAliases}
          onChange={setToolAliases}
        />
      </SettingsCard>
      <SettingsCard footnote={S.settings.launcherInfo}>
        <SettingsSwitchRow
          anchor="launcher"
          label={S.settings.launcher}
          checked={launcherShown}
          onChange={(shown) => writeLauncherHidden(!shown)}
        />
      </SettingsCard>
      {serverEnabled && (
        <SettingsCard footnote={S.settings.companyModePersonalInfo}>
          <SettingsSwitchRow
            anchor="company-mode"
            label={S.settings.companyModePersonal}
            checked={personalEnabled}
            onChange={setPersonalEnabled}
          />
        </SettingsCard>
      )}
    </>
  );
}
