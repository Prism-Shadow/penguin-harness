/**
 * The app's command palette: which actions exist, the shortcut that opens it (the
 * `palette.toggle` command, ⌘⇧P / Ctrl+Shift+P by default), and its words. Mounted once in
 * App. The UI package's CommandPalette is the mechanism; this file is the registry: an
 * action here, never a new global shortcut. An action opens an overlay over the current page
 * rather than navigating — closing it leaves the user exactly where they were.
 *
 * The palette also carries the host's commands — what the process hosting the server can do
 * on the page's behalf. Under the desktop shell that is installing the bundled `penguin`
 * command, checking for a desktop update, and opening DevTools — all of them application-menu
 * items; the menu bar is hidden there (a lone Alt used to take the keyboard), so the palette
 * is where a person finds them. The host says what it offers AND what to call it, so it can
 * offer something this build has never heard of; a plain server offers none, and a non-admin
 * is told nothing.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { HostCommand, HostCommandOffer } from "@prismshadow/penguin-server/api";
import {
  isCommandOutcome,
  type CommandDescriptor,
  type CommandOutcome,
} from "@prismshadow/penguin-core/commands";
import { CommandPalette, toastInfo, type PaletteAction } from "@prismshadow/penguin-ui";
import * as api from "../api/endpoints";
import {
  addRemoteCommandProvider,
  canExecuteCommand,
  executeCommand,
  listCommands,
  watchCommandRegistry,
} from "../lib/commands";
import { toastApiError } from "../lib/toast-api-error";
import { setSafeMode, useSafeMode } from "./safe-mode";
import { useAddedPaletteActions } from "../lib/palette-actions";
import { offersNewWindow } from "../lib/desktop-window";
import { onCommand } from "../lib/shortcuts/dispatcher";
import { useShortcutLabel } from "../lib/shortcuts/use-keymap";
import { S } from "../lib/strings";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { HarnessHistoryOverlay } from "./harness-history-overlay";

/** A mount point with nothing to add shares one empty list, so the action memo stays put. */
const NO_EXTRA: readonly PaletteAction[] = [];

const REPO_URL = "https://github.com/Prism-Shadow/penguin-harness";

/** One host command's words, and what to say once it is handed over. */
interface HostAction {
  label: () => string;
  keywords: string[];
  after?: () => string;
}

/** The palette action for each host command. */
const HOST_ACTIONS: Record<HostCommand, HostAction> = {
  "install-cli": {
    label: () => S.commandPalette.installCli,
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

/**
 * `extra` is what the mount point adds ahead of the standing actions — the full-page
 * workbench route registers its way out here, which is why it exists at all on that route.
 */
export function AppPalette({ extra = NO_EXTRA }: { extra?: readonly PaletteAction[] }) {
  const added = useAddedPaletteActions();
  const safe = useSafeMode();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // The chord is the keymap's (lib/shortcuts): the window dispatcher matches it, calls this
  // handler and prevents the browser default once it is handled. A functional update reads
  // the latest `open`, so the handler registers once.
  useEffect(
    () =>
      onCommand("palette.toggle", () => {
        setOpen((o) => !o);
      }),
    [],
  );
  const toggleShortcut = useShortcutLabel("palette.toggle");
  const { sessionVia } = useAuth();
  const newWindow = offersNewWindow({ sessionVia });

  const { user } = useAuth();
  const isAdmin = user?.isAdmin === true;
  const { locale } = useLocale();
  const [offers, setOffers] = useState<HostCommandOffer[]>([]);
  const [registryTick, setRegistryTick] = useState(0);
  useEffect(() => watchCommandRegistry(() => setRegistryTick((t) => t + 1)), []);

  // Federate `/api/command` offers into the browser command registry so programmatic and
  // future browser-side harness callers execute remote server/host commands through the same
  // `executeCommand(id, input)` contract as local commands.
  const offersRef = useRef<readonly HostCommandOffer[]>(offers);
  const offerListenersRef = useRef(new Set<() => void>());
  useEffect(() => {
    offersRef.current = offers;
    for (const listener of offerListenersRef.current) listener();
  }, [offers]);
  useEffect(() => {
    return addRemoteCommandProvider({
      list: (): readonly CommandDescriptor[] =>
        offersRef.current.map((offer) => ({
          id: offer.command,
          title: offer.label || undefined,
          titleZh: offer.labelZh || undefined,
          notice: offer.notice,
          surface: "palette",
          auth: "admin",
        })),
      execute: async (id: string, input: unknown): Promise<CommandOutcome> => {
        const res = await api.runHostCommand<unknown>(id, input);
        if (isCommandOutcome(res)) return res;
        return { status: "handled", accepted: true, ...(res !== undefined ? { output: res } : {}) };
      },
      subscribe: (listener) => {
        offerListenersRef.current.add(listener);
        return () => {
          offerListenersRef.current.delete(listener);
        };
      },
    });
  }, []);

  useEffect(() => {
    // The palette now outlives a logout (it is mounted beside the route tree, not inside
    // RequireAuth), so a demotion has to drop the cached admin-only offers too — not just
    // stop refetching them — or the next non-admin session still lists them and eats a 403.
    if (!isAdmin) {
      setOffers([]);
      return;
    }
    let cancelled = false;
    void api
      .getHostCommands()
      .then((res) => {
        if (cancelled) return;
        // A server older than `offers` answers with ids alone; this build has words for
        // every command such a server's host can offer.
        setOffers(
          res.offers ?? res.commands.map((command) => ({ command, label: "", labelZh: "" })),
        );
      })
      .catch(() => {
        // An older server without the route: the host's commands simply stay out.
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const actions = useMemo<PaletteAction[]>(
    () => [
      ...added,
      ...extra,
      // The shell opens the window; the page only asks (see lib/desktop-window.ts).
      ...(newWindow
        ? [
            {
              id: "new-window",
              label: S.commandPalette.newWindow,
              keywords: ["new window", "open window", "second window"],
              run: () => {
                void api.openDesktopWindow().catch((err: unknown) => toastApiError(err));
              },
            },
          ]
        : []),
      {
        id: "safe-mode",
        label: safe ? S.rescue.leaveAction : S.rescue.enterAction,
        keywords: ["safe mode", "contributions", "plugins"],
        run: () => setSafeMode(!safe),
      },
      {
        id: "harness-history",
        label: S.commandPalette.harnessHistory,
        keywords: ["harness history", "version", "hmr", "ifaces"],
        run: () => setHistoryOpen(true),
      },
      ...hostCommandActions(offers, locale).map(({ command, action }): PaletteAction => {
        return {
          id: `host-${command}`,
          label: action.label(),
          keywords: action.keywords,
          run: () => {
            void api
              .runHostCommand(command)
              .then(() => {
                if (action.after) toastInfo(action.after());
              })
              .catch((err) => toastApiError(err));
          },
        };
      }),
      ...listCommands()
        .filter(
          (cmd) => cmd.origin === "local" && cmd.surface === "palette" && canExecuteCommand(cmd.id),
        )
        .flatMap((cmd): PaletteAction[] => {
          const label = (locale === "zh" ? cmd.titleZh : cmd.title) || cmd.title || cmd.titleZh;
          if (!label) return [];
          return [
            {
              id: `cmd-${cmd.id}`,
              label,
              keywords: [...(cmd.keywords ?? cmd.id.split(/[-_.]/))],
              run: () => {
                void executeCommand(cmd.id, undefined, { caller: "ui" }).then((outcome) => {
                  if (outcome.status === "failed") {
                    toastApiError(new Error(outcome.message));
                  }
                });
              },
            },
          ];
        }),
      {
        id: "project-on-github",
        label: S.commandPalette.projectOnGitHub,
        keywords: ["github", "repo", "source", "issue"],
        run: () => {
          window.open(REPO_URL, "_blank", "noopener");
        },
      },
    ],
    [added, safe, extra, offers, locale, newWindow, registryTick],
  );

  return (
    <>
      <CommandPalette
        open={open}
        onClose={() => setOpen(false)}
        actions={actions}
        title={S.commandPalette.title}
        placeholder={S.commandPalette.placeholder}
        emptyText={S.commandPalette.noResults}
        hint={S.commandPalette.hint(toggleShortcut)}
      />
      <HarnessHistoryOverlay open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

/** Recovery mounts beside the module tree; reuse main's palette and history unchanged — the
 * palette reads the registered actions and adds the safe-mode toggle itself, so the wrapper is
 * the palette as it is, without re-feeding it the same lists. */
export function RescuePalette() {
  return <AppPalette />;
}
