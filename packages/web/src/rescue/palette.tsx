/**
 * The search palette's commands and its keys: which commands exist, the chords that open the
 * panel (`search.open`, ⌘K / Ctrl+K, on All; `palette.toggle`, ⌘⇧P / Ctrl+Shift+P, on Commands),
 * and the root host that draws it when the signed-in shell does not. The panel itself is
 * components/palette/palette-dialog.tsx; this file is the registry of commands: a command here,
 * never a new global shortcut.
 *
 * The palette also carries the host's commands — what the process hosting the server can do
 * on the page's behalf. Under the desktop shell that is installing the bundled `penguin`
 * command, checking for a desktop update, and opening DevTools — all of them application-menu
 * items; the menu bar is hidden there (a lone Alt used to take the keyboard), so the palette
 * is where a person finds them. The host says what it offers AND what to call it, so it can
 * offer something this build has never heard of; a plain server offers none, and a non-admin
 * is told nothing.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { HostCommand, HostCommandOffer } from "@prismshadow/penguin-server/api";
import { toastInfo } from "@prismshadow/penguin-ui";
import {
  AppWindowIcon,
  CodeIcon,
  CommandIcon,
  DownloadIcon,
  ExternalLinkIcon,
  HistoryIcon,
  LanguagesIcon,
  MoonIcon,
  ShieldIcon,
  SunIcon,
  SunMoonIcon,
  TerminalIcon,
} from "kubai-icons-react/line";
import type { KubaiIconComponent } from "kubai-icons-react";
import * as api from "../api/endpoints";
import { toastApiError } from "../lib/toast-api-error";
import { setSafeMode, useSafeMode } from "./safe-mode";
import { type PaletteAction, useAddedPaletteActions } from "../lib/palette-actions";
import { offersNewWindow } from "../lib/desktop-window";
import { onCommand } from "../lib/shortcuts/dispatcher";
import { S } from "../lib/strings";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { useTheme, type ThemeMode } from "../state/theme";
import { matchItems } from "../lib/palette/palette-match";
import { togglePalette, useShellPaletteHosted } from "../lib/palette/palette-store";
import type { PaletteItem, PalettePlace, PaletteSource } from "../lib/palette/palette-types";
import { PaletteDialog } from "../components/palette/palette-dialog";
import { LineIcon } from "../components/ui/group-list";
import { HarnessHistoryOverlay } from "./harness-history-overlay";

/** A mount point with nothing to add shares one empty list, so the action memo stays put. */
const NO_EXTRA: readonly PaletteAction[] = [];

const REPO_URL = "https://github.com/Prism-Shadow/penguin-harness";

/** One host command's words, and what to say once it is handed over. */
interface HostAction {
  label: () => string;
  keywords: string[];
  /** For a button beside words that already say what it is about. */
  short?: () => string;
  after?: () => string;
}

/** The palette action for each host command. */
const HOST_ACTIONS: Record<HostCommand, HostAction> = {
  "install-cli": {
    label: () => S.commandPalette.installCli,
    short: () => S.commandPalette.installCliShort,
    keywords: ["penguin", "cli", "command", "install", "path"],
  },
  "check-updates": {
    label: () => S.commandPalette.checkUpdates,
    keywords: ["update", "upgrade", "version", "desktop"],
    after: () => S.commandPalette.checkingUpdates,
  },
  "open-devtools": {
    label: () => S.commandPalette.openDevTools,
    // English words for a person hunting an error message, whichever language the app is in.
    keywords: ["devtools", "developer", "console", "inspect", "debug", "error"],
  },
};

/**
 * What the palette shows for the host's commands.
 *
 * The host is a separate program on its own schedule — it reaches users through an installer,
 * this page through a hot push — so a host offering a command this build has never heard of
 * is the ordinary case, not the exception. It is therefore RENDERED, in the words the host
 * sent with it. A list of ids alone would have made the whole exchange pointless: the host
 * could never offer anything the page did not already carry, and reading words the page did
 * not have threw inside the actions `useMemo`, which blanked the App.
 *
 * A command this build DOES know keeps this file's words: they are translated properly and
 * carry search terms, and the page can improve them without waiting for an installer. The
 * host's words are the floor, not an instruction.
 *
 * An offer with no words at all — an older host, which sends bare ids — is shown only if this
 * build knows it. Such a host has nothing else to offer.
 */
export function hostCommandActions(
  offers: readonly HostCommandOffer[],
  locale: "en" | "zh",
): { command: string; action: HostAction }[] {
  return offers.flatMap(({ command, label, labelZh }) => {
    // Own properties only: the host writes the id, so "constructor", "toString" or
    // "__proto__" must reach the host's-words path below, not an inherited object member
    // that would pass the check and then throw inside label().
    const known = Object.hasOwn(HOST_ACTIONS, command)
      ? HOST_ACTIONS[command as HostCommand]
      : undefined;
    if (known !== undefined) return [{ command, action: known }];
    const words = (locale === "zh" ? labelZh : label) || label || labelZh;
    if (words === "") return [];
    // The id doubles as search terms: "open-devtools" finds it typed either way.
    return [{ command, action: { label: () => words, keywords: command.split(/[-_.]/) } }];
  });
}

/** The Harness history overlay's open state: the command that opens it runs in either host. */
let historyOpen = false;
const historyListeners = new Set<() => void>();
function setHistoryOpen(open: boolean): void {
  historyOpen = open;
  for (const fn of [...historyListeners]) fn();
}
function useHistoryOpen(): boolean {
  return useSyncExternalStore(
    (fn) => {
      historyListeners.add(fn);
      return () => void historyListeners.delete(fn);
    },
    () => historyOpen,
    () => false,
  );
}

/** The host's commands, read once per page load while an administrator is signed in. */
let hostOffers: readonly HostCommandOffer[] | null = null;
let hostOffersRead: Promise<readonly HostCommandOffer[]> | null = null;

/** A command row's line glyph. */
const glyph = (icon: KubaiIconComponent): ReactNode => <LineIcon icon={icon} />;

/**
 * The palette's own commands, which need nothing of the signed-in shell: what a page registered,
 * the desktop shell's commands, safe mode, Harness history, the appearance and the language.
 * `extra` is what the mount point adds ahead of them — the full-page workbench route registers
 * its way out here, which is why it exists at all on that route.
 */
export function usePaletteCommands(extra: readonly PaletteAction[] = NO_EXTRA): PaletteItem[] {
  const added = useAddedPaletteActions();
  const safe = useSafeMode();
  const { sessionVia, user } = useAuth();
  const newWindow = offersNewWindow({ sessionVia });
  const isAdmin = user?.isAdmin === true;
  const { locale, setLang } = useLocale();
  const { mode, setMode } = useTheme();
  const [offers, setOffers] = useState<readonly HostCommandOffer[]>(() =>
    isAdmin ? (hostOffers ?? []) : [],
  );
  useEffect(() => {
    // The palette outlives a logout (the root host is mounted beside the route tree, not inside
    // RequireAuth), so a demotion has to drop the cached admin-only offers too — not just stop
    // refetching them — or the next non-admin session still lists them and eats a 403.
    if (!isAdmin) {
      hostOffers = null;
      hostOffersRead = null;
      setOffers([]);
      return;
    }
    let cancelled = false;
    // One read per page load: the panel mounts its commands each time it opens.
    hostOffersRead ??= api.getHostCommands().then(
      // A server older than `offers` answers with ids alone; this build has words for every
      // command such a server's host can offer.
      (res) =>
        (hostOffers =
          res.offers ?? res.commands.map((command) => ({ command, label: "", labelZh: "" }))),
      // An older server without the route: the host's commands simply stay out.
      () => (hostOffers = []),
    );
    void hostOffersRead.then((list) => {
      if (!cancelled) setOffers(list);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  return useMemo<PaletteItem[]>(() => {
    const fromAction = (action: PaletteAction): PaletteItem => ({
      id: `cmd:${action.id}`,
      title: action.label,
      ...(action.keywords !== undefined ? { keywords: action.keywords } : {}),
      icon: glyph(CommandIcon),
      run: action.run,
    });
    const themes: Array<{
      id: ThemeMode;
      title: string;
      icon: KubaiIconComponent;
      words: string[];
    }> = [
      {
        id: "light",
        title: S.commandPalette.themeLight,
        icon: SunIcon,
        words: ["light", "theme", "浅色", "主题"],
      },
      {
        id: "dark",
        title: S.commandPalette.themeDark,
        icon: MoonIcon,
        words: ["dark", "theme", "深色", "暗色", "主题"],
      },
      {
        id: "system",
        title: S.commandPalette.themeSystem,
        icon: SunMoonIcon,
        words: ["system", "auto", "theme", "系统", "主题"],
      },
    ];
    return [
      ...added.map(fromAction),
      ...extra.map(fromAction),
      // The shell opens the window; the page only asks (see lib/desktop-window.ts).
      ...(newWindow
        ? [
            {
              id: "cmd:new-window",
              title: S.commandPalette.newWindow,
              keywords: ["new window", "open window", "second window"],
              icon: glyph(AppWindowIcon),
              run: () => {
                void api.openDesktopWindow().catch((err: unknown) => toastApiError(err));
              },
            },
          ]
        : []),
      ...themes
        .filter((t) => t.id !== mode)
        .map((t) => ({
          id: `cmd:theme-${t.id}`,
          title: t.title,
          keywords: t.words,
          icon: glyph(t.icon),
          run: () => setMode(t.id),
        })),
      {
        id: "cmd:language",
        title: S.commandPalette.switchLanguage,
        keywords: ["language", "语言", "english", "中文", "chinese"],
        icon: glyph(LanguagesIcon),
        run: () => setLang(locale === "zh" ? "en" : "zh"),
      },
      {
        id: "cmd:safe-mode",
        title: safe ? S.rescue.leaveAction : S.rescue.enterAction,
        detail: safe ? S.rescue.leaveActionDetail : S.rescue.enterActionDetail,
        keywords: ["safe mode", "contributions", "plugins"],
        icon: glyph(ShieldIcon),
        run: () => setSafeMode(!safe),
      },
      {
        id: "cmd:harness-history",
        title: S.commandPalette.harnessHistory,
        keywords: ["harness history", "version", "hmr", "ifaces"],
        icon: glyph(HistoryIcon),
        run: () => setHistoryOpen(true),
      },
      ...hostCommandActions(offers, locale).map(({ command, action }): PaletteItem => ({
        id: `cmd:host-${command}`,
        title: action.label(),
        keywords: action.keywords,
        icon: glyph(
          command === "open-devtools"
            ? CodeIcon
            : command === "check-updates"
              ? DownloadIcon
              : TerminalIcon,
        ),
        run: () => {
          void api
            .runHostCommand(command)
            .then(() => {
              if (action.after) toastInfo(action.after());
            })
            .catch((err) => toastApiError(err));
        },
      })),
      {
        id: "cmd:project-on-github",
        title: S.commandPalette.projectOnGitHub,
        keywords: ["github", "repo", "source", "issue"],
        icon: glyph(ExternalLinkIcon),
        run: () => {
          window.open(REPO_URL, "_blank", "noopener");
        },
      },
    ];
  }, [added, extra, newWindow, mode, setMode, locale, setLang, safe, offers]);
}

/** A source over a fixed list of items, matched as typed. */
export function listSource(
  id: string,
  tab: PaletteSource["tab"],
  order: number,
  heading: () => string,
  useItems: () => readonly PaletteItem[],
): PaletteSource {
  return {
    id,
    tab,
    order,
    heading,
    use: (query) => {
      const items = useItems();
      const text = query.text;
      return useMemo(() => ({ items: matchItems(items, text) }), [items, text]);
    },
  };
}

/**
 * The palette's keys and its root host. ⌘K (`search.open`) opens it on All, ⌘⇧P
 * (`palette.toggle`) on Commands; either closes it when it is open. While the signed-in shell is
 * mounted, its host draws the panel with every source (web-app/palette/shell-palette.tsx); this
 * one draws it with the commands alone, so it still opens before sign-in, on a bare page, and
 * over the rescue panel when the shell has crashed.
 */
export function AppPalette({ extra = NO_EXTRA }: { extra?: readonly PaletteAction[] }) {
  // The chords are the keymap's (lib/shortcuts): the window dispatcher matches them, calls these
  // handlers and prevents the browser default once one is handled.
  useEffect(() => {
    const offs = [
      onCommand("palette.toggle", () => togglePalette({ scope: "commands" })),
      onCommand("search.open", () => togglePalette()),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
  const shellHosted = useShellPaletteHosted();
  const history = useHistoryOpen();
  return (
    <>
      {!shellHosted && <RootPaletteDialog extra={extra} />}
      <HarnessHistoryOverlay open={history} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

function RootPaletteDialog({ extra }: { extra: readonly PaletteAction[] }) {
  const { user } = useAuth();
  const sources = useMemo(
    () => [
      listSource(
        "commands",
        "commands",
        60,
        () => S.commandPalette.headings.commands,
        () => usePaletteCommands(extra),
      ),
    ],
    [extra],
  );
  return <PaletteDialog sources={sources} place={ROOT_PLACE} userId={user?.userId ?? null} />;
}

const ROOT_PLACE: PalettePlace = { projectId: null, machine: null };

/** Recovery mounts beside the module tree; reuse main's palette and history unchanged — the
 * palette reads the registered actions and adds the safe-mode toggle itself, so the wrapper is
 * the palette as it is, without re-feeding it the same lists. */
export function RescuePalette() {
  return <AppPalette />;
}
