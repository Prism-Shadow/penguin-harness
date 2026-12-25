/**
 * The interface's language. It applies the moment it is chosen and follows the account
 * (lib/account-sync). One that changes what is on screen remounts the whole tree, which drops every
 * unsaved draft in the app, so it asks first like any other way of leaving.
 */
import { useEffect } from "react";
import { guardLeave } from "@prismshadow/penguin-kit";
import {
  S,
  resolveSystemLocale,
  useLocale,
  type LangPref,
} from "@prismshadow/penguin-web/internal";
import { LanguagesIcon } from "kubai-icons-react/line";
import { SettingsSelectRow } from "./settings-kit";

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
