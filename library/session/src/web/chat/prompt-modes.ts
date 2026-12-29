/**
 * The message box's modes, such as plan mode. A plugin whose card says `composerMode` offers its
 * hook package as a switch in the "+" menu; while one is on, every Task the box sends names it in
 * `promptHooks`, and the server runs it with the message. The names are the plugins' own.
 *
 * What is on belongs to one conversation and is kept in this browser: in the draft's cache for a
 * new one, under a key of its own for a Session, since a mode stays on after a send. A mode the
 * Agent has no package for is offered with an install.
 *
 * After a reload the menu starts from the modes last seen, until the server has answered.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AgentPluginsInstallResponse,
  IconRef,
  PluginItem,
  PluginLibraryResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { localizedText, toastApiError, useLocale } from "@prismshadow/penguin-web/internal";
import {
  installsKey,
  useInstalledOn,
  useInstallsAsked,
  usePluginLibrary,
} from "@prismshadow/penguin-web/internal-hub";

import { hookPluginInstall } from "./hook-plugin-install";

export interface PromptMode {
  /** The plugin, which names its hook package too: what a Task lists in `promptHooks`. */
  name: string;
  title: string;
  description: string;
  composerCommand?: string;
  icon?: IconRef;
}

/** A composer mode the Agent lacks, offered for install in the "+" menu. */
export interface PromptModeOffer extends PromptMode {
  /** Its install is on its way. */
  installing: boolean;
}

export interface PromptModes {
  modes: PromptMode[];
  offers: PromptModeOffer[];
  /** The Agent has answered, and nothing changed since. */
  settled: boolean;
  /** The Agent, as `installsKey` names it. */
  agent: string | null;
  /** True once the same Agent offers it; false when that was refused, or the box has moved on. */
  install: (name: string) => Promise<boolean>;
}

/** The modes as the message box takes them. */
export interface ComposerSwitches {
  modes: PromptMode[];
  on: string[];
  onChange: (names: string[]) => void;
  offers?: PromptModeOffer[];
  install?: (name: string) => Promise<boolean>;
}

const CARD_FIELDS = [
  "name",
  "title",
  "titleZh",
  "description",
  "descriptionZh",
  "shortDescription",
  "shortDescriptionZh",
  "composerCommand",
  "icon",
] as const satisfies readonly (keyof PluginItem)[];
type ModeSource = Pick<PluginItem, (typeof CARD_FIELDS)[number]>;

export const composerModePlugins = (library: PluginLibraryResponse): ModeSource[] =>
  library.groups.flatMap((group) => group.plugins).filter((plugin) => plugin.composerMode === true);

const libraryModesKey = (machineId: string | null): string =>
  `penguin.libraryModes.${machineId ?? "-"}`;

function rememberLibraryModes(machineId: string | null, library: PluginLibraryResponse): void {
  const cards = composerModePlugins(library).map((plugin) =>
    Object.fromEntries(CARD_FIELDS.map((field) => [field, plugin[field]])),
  );
  try {
    localStorage.setItem(libraryModesKey(machineId), JSON.stringify(cards));
  } catch {
    // Full, or refused: the next page waits for the server.
  }
}

function rememberedLibraryModes(machineId: string | null): ModeSource[] | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(libraryModesKey(machineId)) ?? "null");
    return Array.isArray(parsed)
      ? parsed.filter((card): card is ModeSource => typeof card?.name === "string")
      : null;
  } catch {
    return null;
  }
}

const hookNames = (installs: AgentPluginsInstallResponse): Set<string> =>
  new Set(installs.hooks.map((hook) => hook.name));

/** Those the Agent has the package of. */
export function promptModeSources(
  cards: readonly ModeSource[],
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return cards.filter((plugin) => installed.has(plugin.name));
}

/** Those it lacks. */
export function promptModeOffers(
  cards: readonly ModeSource[],
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return cards.filter((plugin) => !installed.has(plugin.name));
}

/** The modes installed, or being installed, since the box came, for one Agent. */
interface Installed {
  key: string;
  names: readonly string[];
}

/**
 * What the Agent offers, as the server it is on says: every conversation of the Agent shares the
 * answers. `ask` false asks nothing yet, while a conversation's messages are on their way.
 */
export function usePromptModes(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  ask = true,
): PromptModes {
  const key = projectId && agentId ? [projectId, machineId ?? "", agentId].join("\0") : "";
  const installs = useInstalledOn(projectId, agentId, machineId, ask);
  const onAgent = installs.value;
  const library = usePluginLibrary(machineId, ask && key !== "").value;
  useEffect(() => {
    if (library !== null) rememberLibraryModes(machineId, library);
  }, [machineId, library]);
  const cards = useMemo(
    () => (library !== null ? composerModePlugins(library) : rememberedLibraryModes(machineId)),
    [machineId, library],
  );
  const [installed, setInstalled] = useState<Installed>({ key, names: [] });
  const [installing, setInstalling] = useState<Installed>({ key, names: [] });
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

  const settled = installs.fresh && library !== null && !installs.stale;
  const agent = projectId && agentId ? installsKey(projectId, machineId, agentId) : null;
  const offering = useMemo(() => {
    const busy = installing.key === key ? installing.names : [];
    // One installed meanwhile goes after the others: none of them moves in the open menu.
    const added = [...(installed.key === key ? installed.names : []), ...busy];
    const known = key !== "" && cards !== null && onAgent !== null;
    const sources = known ? promptModeSources(cards, onAgent) : [];
    const modes = [
      ...sources.filter((plugin) => !added.includes(plugin.name)),
      ...sources.filter((plugin) => added.includes(plugin.name)),
    ];
    const view = (plugin: ModeSource): PromptMode => ({
      name: plugin.name,
      title: localizedText(locale, plugin.title || plugin.name, plugin.titleZh),
      description:
        locale === "zh"
          ? plugin.shortDescriptionZh ||
            plugin.descriptionZh ||
            plugin.shortDescription ||
            plugin.description
          : plugin.shortDescription || plugin.description,
      ...(plugin.icon !== undefined ? { icon: plugin.icon } : {}),
      ...(plugin.composerCommand ? { composerCommand: plugin.composerCommand } : {}),
    });
    return {
      modes: modes.map(view),
      offers: (known ? promptModeOffers(cards, onAgent) : []).map((plugin) => ({
        ...view(plugin),
        installing: busy.includes(plugin.name),
      })),
      install,
    };
  }, [cards, onAgent, installed, installing, key, locale, install]);
  return useMemo(() => ({ ...offering, settled, agent }), [offering, settled, agent]);
}

export function offered(names: readonly string[], modes: readonly PromptMode[]): string[] {
  return names.filter((name) => modes.some((mode) => mode.name === name));
}

/**
 * Of the modes turned on, those the Agent offers. Until that is known, all: a message must not go
 * without one, and the server refuses a name the Agent lacks.
 */
export function modesOn(
  names: readonly string[],
  { modes, settled }: Pick<PromptModes, "modes" | "settled">,
): string[] {
  return settled ? offered(names, modes) : [...names];
}

/** The same on screen: a name that isn't offered counts again while the Agent is asked anew. */
export function useModesOn(names: readonly string[], offer: PromptModes): string[] {
  const { modes, settled, agent } = offer;
  const lacks = settled && offered(names, modes).length < names.length;
  const asked = useInstallsAsked(lacks ? agent : null);
  return useMemo(
    () => modesOn(names, { modes, settled: settled && !asked }),
    [names, modes, settled, asked],
  );
}

export function promptHooksField(on: readonly string[]): { promptHooks?: string[] } {
  return on.length > 0 ? { promptHooks: [...on] } : {};
}

export function toggled(names: readonly string[], name: string): string[] {
  return names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
}

const sessionKey = (userId: string, sessionId: string): string =>
  `penguin.promptModes.${userId}.${sessionId}`;

export function loadSessionPromptModes(userId: string, sessionId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(sessionKey(userId, sessionId)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

export function saveSessionPromptModes(userId: string, sessionId: string, names: string[]): void {
  try {
    if (names.length === 0) localStorage.removeItem(sessionKey(userId, sessionId));
    else localStorage.setItem(sessionKey(userId, sessionId), JSON.stringify(names));
  } catch {
    // Full, or refused: they hold until the page goes.
  }
}

export function useSessionSwitches(
  userId: string | null,
  sessionId: string | null,
  offer: PromptModes,
): ComposerSwitches {
  const key = userId && sessionId ? `${userId}\0${sessionId}` : "";
  const read = () => ({
    key,
    names: userId && sessionId ? loadSessionPromptModes(userId, sessionId) : [],
  });
  const [stored, setStored] = useState(read);
  // The page keeps this hook across conversations.
  let current = stored;
  if (stored.key !== key) {
    current = read();
    setStored(current);
  }
  const names = current.names;
  const onChange = useCallback(
    (next: string[]) => {
      if (!userId || !sessionId) return;
      saveSessionPromptModes(userId, sessionId, next);
      setStored({ key, names: next });
    },
    [key, userId, sessionId],
  );
  const { modes, offers, install } = offer;
  const on = useModesOn(names, offer);
  return useMemo(
    () => ({ modes, on, onChange, offers, install }),
    [modes, on, onChange, offers, install],
  );
}
