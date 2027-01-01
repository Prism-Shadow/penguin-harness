/**
 * The modes of a conversation, as the composer offers them. A plugin whose card sets
 * `composerMode` (`PluginItem.composerMode`) is one: a switch in the menu beside "+" of every
 * conversation whose Agent has its hook package installed. Which are on is kept on the Session
 * (`SessionInfo.modes`), so every device, the CLI and the API share one list, and the server takes
 * them along with each message a person sends. Nothing here knows a mode by name.
 *
 * A draft has no Session yet: it carries its choice in its cache (`DraftCache.promptHooks`) and
 * the Session is created with it. A mode the Agent has lost is not shown, and stays on the list.
 *
 * A mode the Agent lacks is offered too, with one press to add it, through the same path as goal
 * mode's install (hook-plugin-install.ts). Agents that exist get nothing by themselves when a mode
 * is preinstalled on the Default Agent, so this offer is how they find it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AgentPluginsInstallResponse,
  IconRef,
  PluginItem,
  PluginLibraryResponse,
} from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  api,
  localizedText,
  toastApiError,
  useFreshRead,
  useLocale,
} from "@prismshadow/penguin-web/internal";

import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { hookPluginInstall } from "./hook-plugin-install";

/** One mode as the composer shows it. */
export interface PromptMode {
  /** The plugin, which names its hook package too: what `SessionInfo.modes` lists. */
  name: string;
  title: string;
  description: string;
  composerCommand?: string;
  /** One line under the switch while the mode is on. */
  notice?: string;
  icon?: IconRef;
  /** The modes that are never on beside it (`PluginItem.composerExcludes`). */
  excludes?: readonly string[];
}

/** A mode the Agent lacks, offered in the menu. */
export interface PromptModeOffer extends PromptMode {
  /** Its install is on its way. */
  installing: boolean;
}

/** What the Agent offers the composer: its switches, the modes it could install, and the install. */
export interface PromptModes {
  modes: PromptMode[];
  offers: PromptModeOffer[];
  /**
   * Installs an offered mode on the Agent. Resolves true once its switch is offered on the same
   * Agent; false when the install was refused (the reason is toasted) or the composer has moved
   * to another Agent meanwhile.
   */
  install: (name: string) => Promise<boolean>;
}

/** The composer's side of the modes: the ones the Agent has, the ones on, and the change. */
export interface ComposerSwitches {
  modes: PromptMode[];
  on: string[];
  onChange: (names: string[]) => void;
  /**
   * Resolves once the server has the last change, so that the message sent next goes by it; false
   * when it refused. A draft, whose Session is created with its modes, has nothing to wait for.
   */
  settled?: () => Promise<boolean>;
  /** The modes the Agent lacks, each with an install (none without an Agent to install on). */
  offers?: PromptModeOffer[];
  install?: (name: string) => Promise<boolean>;
}

type ModeSource = Pick<
  PluginItem,
  | "name"
  | "title"
  | "titleZh"
  | "description"
  | "descriptionZh"
  | "shortDescription"
  | "shortDescriptionZh"
  | "composerCommand"
  | "composerTitle"
  | "composerTitleZh"
  | "composerDescription"
  | "composerDescriptionZh"
  | "composerNotice"
  | "composerNoticeZh"
  | "composerExcludes"
  | "icon"
>;

/** The library's composer-mode plugins, in library order. */
const composerModePlugins = (library: PluginLibraryResponse): ModeSource[] =>
  library.groups.flatMap((group) => group.plugins).filter((plugin) => plugin.composerMode === true);

const hookNames = (installs: AgentPluginsInstallResponse): Set<string> =>
  new Set(installs.hooks.map((hook) => hook.name));

/** The library's composer-mode plugins whose hook package the Agent has, in library order. */
export function promptModeSources(
  library: PluginLibraryResponse,
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return composerModePlugins(library).filter((plugin) => installed.has(plugin.name));
}

/** The library's composer-mode plugins the Agent lacks, in library order: what the menu offers to add. */
export function promptModeOffers(
  library: PluginLibraryResponse,
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return composerModePlugins(library).filter((plugin) => !installed.has(plugin.name));
}

/** One Agent's read: its switches' sources and the modes it could install. */
interface ModeRead {
  modes: ModeSource[];
  offers: ModeSource[];
}

/** The last answer per Agent in this page load, so a remount starts from it. */
const reads = new Map<string, ModeRead>();

/** The modes installed in this mount since the read landed, per Agent key. */
interface Installed {
  key: string;
  names: readonly string[];
}

/**
 * The switches the Agent offers and the modes it lacks, read from the server that holds it
 * (`machineId`, null = this one) on mount and whenever the Agent changes; none without an Agent,
 * or until the reads land. An install moves its mode from the offers to the switches at once.
 */
export function usePromptModes(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
): PromptModes {
  const key = projectId && agentId ? [projectId, machineId ?? "", agentId].join("\0") : "";
  const { value } = useFreshRead(reads, key, async (): Promise<ModeRead> => {
    if (!projectId || !agentId) return { modes: [], offers: [] };
    const [library, installs] = await Promise.all([
      api.getPluginLibrary(machineId),
      api.getAgentPlugins(projectId, agentId, machineId),
    ]);
    return {
      modes: promptModeSources(library, installs),
      offers: promptModeOffers(library, installs),
    };
  });
  const [installed, setInstalled] = useState<Installed>({ key, names: [] });
  const [installing, setInstalling] = useState<Installed>({ key, names: [] });
  /** The Agent the composer is on now, for an install that answers after it moved on. */
  const current = useRef(key);
  current.current = key;
  const { locale } = useLocale();

  const install = useCallback(
    async (name: string): Promise<boolean> => {
      if (!projectId || !agentId) return false;
      const at = key;
      const add = (s: Installed): Installed => ({
        key: at,
        names: [...(s.key === at ? s.names : []), name],
      });
      const drop = (s: Installed): Installed =>
        s.key === at ? { key: at, names: s.names.filter((n) => n !== name) } : s;
      setInstalling(add);
      try {
        if (!(await hookPluginInstall(projectId, agentId, machineId, name).install())) return false;
        // A remount starts from the installed state; its own read confirms it.
        const cached = reads.get(at);
        const source = cached?.offers.find((plugin) => plugin.name === name);
        if (cached && source) {
          reads.set(at, {
            modes: [...cached.modes, source],
            offers: cached.offers.filter((plugin) => plugin.name !== name),
          });
        }
        setInstalled(add);
        return current.current === at;
      } catch (err) {
        toastApiError(err);
        return false;
      } finally {
        setInstalling(drop);
      }
    },
    [key, projectId, agentId, machineId],
  );

  return useMemo(() => {
    const added = installed.key === key ? installed.names : [];
    const busy = installing.key === key ? installing.names : [];
    const offers = value?.offers ?? [];
    // Library order holds across the move: the offers keep theirs, and a just-installed mode
    // goes after the switches the read found.
    const modes = [
      ...(value?.modes ?? []),
      ...offers.filter((plugin) => added.includes(plugin.name)),
    ];
    const view = (plugin: ModeSource): PromptMode => ({
      name: plugin.name,
      title: localizedText(
        locale,
        plugin.composerTitle ?? (plugin.title || plugin.name),
        plugin.composerTitleZh ?? plugin.titleZh,
      ),
      description:
        locale === "zh"
          ? plugin.composerDescriptionZh ||
            plugin.shortDescriptionZh ||
            plugin.descriptionZh ||
            plugin.shortDescription ||
            plugin.description
          : plugin.composerDescription || plugin.shortDescription || plugin.description,
      ...(plugin.composerNotice
        ? { notice: localizedText(locale, plugin.composerNotice, plugin.composerNoticeZh) }
        : {}),
      ...(plugin.icon !== undefined ? { icon: plugin.icon } : {}),
      ...(plugin.composerCommand ? { composerCommand: plugin.composerCommand } : {}),
      ...(plugin.composerExcludes ? { excludes: plugin.composerExcludes } : {}),
    });
    return {
      modes: modes.map(view),
      offers: offers
        .filter((plugin) => !added.includes(plugin.name))
        .map((plugin) => ({ ...view(plugin), installing: busy.includes(plugin.name) })),
      install,
    };
  }, [value, installed, installing, key, locale, install]);
}

/** The names among `names` that `modes` offers. */
export function offered(names: readonly string[], modes: readonly PromptMode[]): string[] {
  return names.filter((name) => modes.some((mode) => mode.name === name));
}

/**
 * What the first message of a Session has to say of its modes: nothing, since the Session was
 * created with them — except on a server from before that, which answers without the field and
 * takes them with the message.
 */
export function promptHooksField(
  created: Pick<SessionInfo, "modes">,
  on: readonly string[],
): { promptHooks?: string[] } {
  return created.modes === undefined && on.length > 0 ? { promptHooks: [...on] } : {};
}

/**
 * `on` with `name` turned on, or off when it was on. Turning it on turns off the modes it does not
 * go with, as the server does when it stores the change, so the switches show it at once.
 */
export function toggled(
  on: readonly string[],
  name: string,
  known: readonly Pick<PromptMode, "name" | "excludes">[],
): string[] {
  if (on.includes(name)) return on.filter((n) => n !== name);
  const excludes = known.find((mode) => mode.name === name)?.excludes ?? [];
  return [...on.filter((n) => !excludes.includes(n)), name];
}

/** The words for a refusal about this conversation, with the modes named as the menu shows them; undefined for any other failure. */
function refusalText(err: unknown, modes: readonly PromptMode[]): string | undefined {
  const { code, details } = err as { code?: string; details?: { mode?: string; running?: string } };
  if (code === "session_archived") return S.chat.modesArchived;
  if (code !== "mode_under_way") return undefined;
  const titleOf = (name = "") => modes.find((mode) => mode.name === name)?.title ?? name;
  return S.chat.modeUnderWay(titleOf(details?.running), titleOf(details?.mode));
}

/** A change of this tab's that the server has not confirmed yet. */
interface Writing {
  sessionId: string;
  modes: string[];
}

/**
 * One Session's modes: those its Agent has, the ones on as the server keeps them, and the offers.
 * A change shows at once and is written at once; while writes are on their way the last choice
 * stands, so that an answer to an earlier one never flips a switch back. Undefined where there is
 * nowhere to keep them: no Session, or a server from before `SessionInfo.modes`. `applySession`
 * takes the row the server answers a change with.
 */
export function useSessionModes(
  session: Pick<SessionInfo, "sessionId" | "modes"> | null,
  { modes, offers, install }: PromptModes,
  applySession: (session: SessionInfo) => void,
): ComposerSwitches | undefined {
  const [writing, setWriting] = useState<Writing | null>(null);
  /** The writes of this composer, one after another; each resolves to whether it was taken. */
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const last = useRef<Writing | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const sessionId = session?.sessionId;
  const kept = writing !== null && writing.sessionId === sessionId ? writing.modes : session?.modes;

  const onChange = useCallback(
    (next: string[]) => {
      if (sessionId === undefined || kept === undefined) return;
      // The modes the composer does not show (their plugin has left the Agent) stay as they are.
      const unseen = kept.filter((name) => !modes.some((mode) => mode.name === name));
      const write: Writing = { sessionId, modes: [...unseen, ...next] };
      last.current = write;
      setWriting(write);
      queue.current = queue.current.then(async () => {
        // A later choice for the same Session is on its way: only the last one counts.
        if (last.current !== write && last.current?.sessionId === sessionId) return true;
        try {
          const res = await api.patchSession(sessionId, { modes: write.modes });
          applySession(res.session);
          return true;
        } catch (err) {
          const text = refusalText(err, modes);
          toastApiError(err, text === undefined ? undefined : { text });
          return false;
        } finally {
          if (last.current === write) {
            last.current = null;
            // A refusal has been said, and concerns the message that waited for it alone.
            queue.current = Promise.resolve(true);
            if (alive.current) setWriting(null);
          }
        }
      });
    },
    [sessionId, kept, modes, applySession],
  );
  const settled = useCallback(() => queue.current, []);
  const on = useMemo(() => offered(kept ?? [], modes), [kept, modes]);
  return useMemo(
    () => (kept === undefined ? undefined : { modes, on, onChange, settled, offers, install }),
    [kept, modes, on, onChange, settled, offers, install],
  );
}
