/**
 * What every page of the extension stands in: the kit's providers in the person's language and
 * theme, followed live.
 */
import { KitProvider, TooltipProvider } from "@prismshadow/penguin-kit";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  parseLanguagePref,
  parseThemePref,
  readPagePrefs,
  type ThemePref,
} from "../src/storage.js";
import {
  LANGUAGE_TAGS,
  resolveLanguage,
  stringsFor,
  type LanguagePref,
  type Strings,
} from "../src/strings.js";

export interface PagePrefs {
  language: LanguagePref;
  theme: ThemePref;
}

const PageContext = createContext<{ strings: Strings; prefs: PagePrefs }>({
  strings: stringsFor("en"),
  prefs: { language: "system", theme: "system" },
});

export const useStrings = (): Strings => useContext(PageContext).strings;
export const usePrefs = (): PagePrefs => useContext(PageContext).prefs;

const systemDark = matchMedia("(prefers-color-scheme: dark)");

function paint(theme: ThemePref): void {
  const dark = theme === "dark" || (theme === "system" && systemDark.matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Draws `children` once the person's choices are read, and again whenever any page changes one. */
function Page({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<PagePrefs | null>(null);
  useEffect(() => {
    let live = true;
    void readPagePrefs().then((read) => live && setPrefs(read));
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !("uiLanguage" in changes || "uiTheme" in changes)) return;
      setPrefs((before) => ({
        language:
          "uiLanguage" in changes
            ? parseLanguagePref(changes.uiLanguage?.newValue)
            : (before?.language ?? "system"),
        theme:
          "uiTheme" in changes
            ? parseThemePref(changes.uiTheme?.newValue)
            : (before?.theme ?? "system"),
      }));
    };
    chrome.storage.onChanged.addListener(changed);
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, []);

  const theme = prefs?.theme ?? "system";
  useEffect(() => {
    const repaint = () => paint(theme);
    repaint();
    systemDark.addEventListener("change", repaint);
    return () => systemDark.removeEventListener("change", repaint);
  }, [theme]);

  if (prefs === null) return null;
  const language = resolveLanguage(prefs.language);
  document.documentElement.lang = LANGUAGE_TAGS[language];
  return (
    <PageContext.Provider value={{ strings: stringsFor(language), prefs }}>
      <KitProvider locale={language}>
        <TooltipProvider>{children}</TooltipProvider>
      </KitProvider>
    </PageContext.Provider>
  );
}

export function openPage(page: ReactNode): void {
  // The system's own setting until the person's is read: right for most, and never a white flash.
  paint("system");
  createRoot(document.getElementById("root")!).render(<Page>{page}</Page>);
}
