/**
 * The composer's switches. A plugin whose card sets `composerMode` (`PluginItem.composerMode`)
 * offers its hook package as a switch in the "+" menu of every conversation whose Agent has that
 * package installed. While a switch is on, every Task the composer sends names the package in
 * `TaskCreateRequest.promptHooks`: the server runs the package's `trigger: "host"` `user_prompt`
 * command and sends its context right behind the message, where the conversation shows it as a
 * folded "injected by harness" card. Nothing here knows a package by name.
 *
 * Which switches are on is the composer's state for one conversation, kept in this browser: a
 * draft carries it in its cache (`DraftCache.promptHooks`), a Session under a key of its own, since
 * a Session's draft is discarded on every send and a switch stays on until it is turned off. A
 * switch the Agent no longer offers is neither shown nor sent; until it is known what the Agent
 * offers, every switch turned on is sent (`modesOn`).
 *
 * After a reload the composer starts from the modes known last time on this device, so its "+" menu
 * is complete before the server answers; the answer then replaces them.
 *
 * A composer mode the Agent lacks is offered too: listed greyed with an install, which goes
 * through the same path as goal mode's (hook-plugin-install.ts). Existing Agents get no sweep
 * when a mode becomes a default install, so this offer is how they find it (PRFC-0033, compat C5
 * option a, pending the user's choice: `promptModeOffers` is the one place that decides it).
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

/** One switch as the composer shows it. */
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

/** What the Agent offers the composer: its switches, the modes it could install, and the install. */
export interface PromptModes {
  modes: PromptMode[];
  offers: PromptModeOffer[];
  /** The Agent has answered, and nothing changed since. */
  settled: boolean;
  /** The Agent, as what it has installed is asked for (`installsKey`); null without one. */
  agent: string | null;
  /**
   * Installs an offered mode on the Agent. Resolves true once its switch is offered on the same
   * Agent; false when the install was refused (the reason is toasted) or the composer has moved
   * to another Agent meanwhile.
   */
  install: (name: string) => Promise<boolean>;
}

/** The composer's side of the switches: the ones the Agent offers, the ones on, and the change. */
export interface ComposerSwitches {
  modes: PromptMode[];
  on: string[];
  onChange: (names: string[]) => void;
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
  | "icon"
>;

/** The library's composer-mode plugins, in library order. */
export const composerModePlugins = (library: PluginLibraryResponse): ModeSource[] =>
  library.groups.flatMap((group) => group.plugins).filter((plugin) => plugin.composerMode === true);

/** The storage key of the composer modes a server's library held: this server's under `-`. */
const libraryModesKey = (machineId: string | null): string =>
  `penguin.libraryModes.${machineId ?? "-"}`;

/** Remembers a server's library, as much of it as its composer modes need. */
function rememberLibraryModes(machineId: string | null, library: PluginLibraryResponse): void {
  const cards = composerModePlugins(library).map((plugin) => ({
    name: plugin.name,
    title: plugin.title,
    titleZh: plugin.titleZh,
    description: plugin.description,
    descriptionZh: plugin.descriptionZh,
    shortDescription: plugin.shortDescription,
    shortDescriptionZh: plugin.shortDescriptionZh,
    composerCommand: plugin.composerCommand,
    icon: plugin.icon,
  }));
  try {
    localStorage.setItem(libraryModesKey(machineId), JSON.stringify(cards));
  } catch {
    /* Storage refused or full: the next page load waits for the server. */
  }
}

/** The composer modes a server's library was last seen holding; null when none are remembered. */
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

/** Of a library's composer modes, those whose hook package the Agent has, in library order. */
export function promptModeSources(
  cards: readonly ModeSource[],
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return cards.filter((plugin) => installed.has(plugin.name));
}

/**
 * Of a library's composer modes, those the Agent lacks, in library order: what the "+" menu offers
 * to install. Compat C5 (a), pending the user's choice: return none here to offer nothing.
 */
export function promptModeOffers(
  cards: readonly ModeSource[],
  installs: AgentPluginsInstallResponse,
): ModeSource[] {
  const installed = hookNames(installs);
  return cards.filter((plugin) => !installed.has(plugin.name));
}

/** The modes installed, or being installed, in this mount, per Agent key. */
interface Installed {
  key: string;
  names: readonly string[];
}

/**
 * The switches the Agent offers and the modes it lacks, from the server that holds it
 * (`machineId`, null = this one): none without an Agent. Until that server said what the Agent has
 * installed and what its library offers, they are the ones known last time on this device. Every conversation of the Agent shares the first
 * answer and every one on that server the second (`useInstalledOn`, `usePluginLibrary`); an
 * install brings the Agent's lists back, so its mode moves from the offers to the switches at
 * once. `ask` false asks nothing yet, while a conversation's messages are on their way.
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
    // A mode installed while this menu is up goes after the switches it already showed, so none
    // of them moves; the next mount lists them all in library order.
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

/** The names among `names` that `modes` offers. */
export function offered(names: readonly string[], modes: readonly PromptMode[]): string[] {
  return names.filter((name) => modes.some((mode) => mode.name === name));
}

/**
 * The switches on, of the `names` turned on: those the Agent offers. While that is not settled, all
 * of them: a message sent early must not go without one, and the server refuses a message that
 * names one the Agent lacks.
 */
export function modesOn(
  names: readonly string[],
  { modes, settled }: Pick<PromptModes, "modes" | "settled">,
): string[] {
  return settled ? offered(names, modes) : [...names];
}

/**
 * {@link modesOn} on screen. A name the Agent doesn't offer stays on while the Agent is asked
 * again, too; a composer with no such name doesn't render for the asking.
 */
export function useModesOn(names: readonly string[], offer: PromptModes): string[] {
  const { modes, settled, agent } = offer;
  const lacks = settled && offered(names, modes).length < names.length;
  const asked = useInstallsAsked(lacks ? agent : null);
  return useMemo(
    () => modesOn(names, { modes, settled: settled && !asked }),
    [names, modes, settled, asked],
  );
}

/** The `promptHooks` part of a Task request: the switches on, or nothing when none is. */
export function promptHooksField(on: readonly string[]): { promptHooks?: string[] } {
  return on.length > 0 ? { promptHooks: [...on] } : {};
}

/** `names` with `name` turned on, or off when it was on. */
export function toggled(names: readonly string[], name: string): string[] {
  return names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
}

/** The storage key of one Session's switches: per account, so another sign-in never inherits them. */
const sessionKey = (userId: string, sessionId: string): string =>
  `penguin.promptModes.${userId}.${sessionId}`;

/** A Session's switches as stored; none when nothing is stored or storage cannot be read. */
export function loadSessionPromptModes(userId: string, sessionId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(sessionKey(userId, sessionId)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

/** Stores a Session's switches (none removes the key); a refused write keeps them for this page only. */
export function saveSessionPromptModes(userId: string, sessionId: string, names: string[]): void {
  try {
    if (names.length === 0) localStorage.removeItem(sessionKey(userId, sessionId));
    else localStorage.setItem(sessionKey(userId, sessionId), JSON.stringify(names));
  } catch {
    /* Storage refused (quota, blocked site data): the switches hold until the page goes. */
  }
}

/** One Session's switches: the ones turned on, as stored for the Session, and what the Agent offers. */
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
  // Another Session (the page keeps this hook across conversations): read its own switches now.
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
