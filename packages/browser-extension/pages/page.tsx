/**
 * What every page of the extension stands in: the kit's providers in the person's language and
 * theme, followed live, and what the pages say about a server's connection.
 */
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  KitProvider,
  StatusIcon,
  TooltipProvider,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  parseLanguagePref,
  parseThemePref,
  readPagePrefs,
  type ConnectionStatus,
  type PairedServer,
  type ServerStatus,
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

/** `read()` now and after every change to the extension's storage, its two switches aside. */
export function useStored<T>(read: () => Promise<T>): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    void read().then((next) => live && setValue(next));
    return () => {
      live = false;
    };
  }, [read, again]);
  useEffect(() => {
    const changed = (changes: Record<string, unknown>) => {
      if (Object.keys(changes).some((key) => key !== "uiLanguage" && key !== "uiTheme"))
        setAgain((n) => n + 1);
    };
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  return [value, () => setAgain((n) => n + 1)];
}

const WORD: Record<ConnectionStatus, keyof Strings> = {
  connected: "statusConnected",
  connecting: "statusConnecting",
  waiting: "statusWaiting",
  replaced: "statusReplaced",
  revoked: "statusRevoked",
  protocol_mismatch: "statusProtocolMismatch",
  disabled: "statusDisabled",
  stopped: "statusStopped",
};

const MARK: Record<ConnectionStatus, RunStatus> = {
  connected: "success",
  connecting: "running",
  waiting: "warning",
  disabled: "warning",
  replaced: "error",
  revoked: "error",
  protocol_mismatch: "error",
  stopped: "idle",
};

/**
 * A paired server: its name, how the connection stands, and what the page offers for it. `name` is
 * the host unless the page has room for more.
 */
export function ServerRow(props: {
  server: PairedServer;
  name?: string;
  state: ServerStatus | undefined;
  facts?: ReactNode;
  actions?: ReactNode;
}) {
  const strings = useStrings();
  const status = props.state?.status ?? "stopped";
  return (
    <Item size="sm" data-origin={props.server.origin} data-status={status}>
      <ItemMedia>
        <StatusIcon status={MARK[status]} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{props.name ?? props.server.label}</ItemTitle>
        <ItemDescription>{strings[WORD[status]] as string}</ItemDescription>
        {props.facts}
      </ItemContent>
      <ItemActions>{props.actions}</ItemActions>
    </Item>
  );
}

/** Whether only the person can bring this connection back. */
export const needsReconnect = (state: ServerStatus | undefined): boolean =>
  state?.status === "replaced" || state?.status === "protocol_mismatch";

export function reconnect(origin: string): void {
  void chrome.runtime.sendMessage({ type: "reconnect", origin });
}
