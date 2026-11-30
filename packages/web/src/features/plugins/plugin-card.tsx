/**
 * One plugin in the market — every plugin is one, a library plugin of Skills and hooks and a
 * server module such as an Agent Sandbox backend alike — on one of three surfaces:
 *
 * - `card`, the market's grid (the UI package's `StoreCard`): the plugin's cover (plugin-cover.tsx:
 *   the curation's picture, else the generated one) with its version in the corner, its title
 *   (the package's display name, else the plugin's name) and its one-line description, a short
 *   line of facts (the machine it came from, who uses it, its category outside its own section)
 *   and its one action button. A press on the card opens the plugin's page (`href`, `onOpen`).
 * - `row`, its list: the same with the icon in the cover's place.
 * - `page`, the plugin's own page (plugin-detail.tsx `PluginPageView`): the cover as its key art,
 *   the same button at the head, with the page's secondary actions beside it.
 *
 * The button is the same on every surface (plugin-action.ts). A press that installs opens the
 * install popover (plugin-install-flow.tsx) anchored to it — the one decision the install needs:
 * the agents to add it to, one pre-selected — and once that is pressed the install runs to the
 * end with no further question (server-installs.ts `runInstall`): the button says each step over
 * the install's staged bar, the card's cover dims under the turning install ring (the icon does,
 * in a row and on the page), and the button ends on what the plugin is for — Open, Quick start —
 * with a toast saying where it went; a download the server makes itself fills the ring with its
 * percent. On the page the run stands under the buttons as it goes — the bar, the step, the bytes
 * — over its log, folded. A run that stopped says why under the name and on the page, and its
 * button reads Retry, which runs again what had not happened, with the same agents. Enabling a
 * module the build ships, with nothing for agents, is the one install with nothing to decide: its
 * press starts it.
 *
 * Uninstall, beside the page's button, is the install backwards: one decision in the same
 * popover — the agents that have it, all ticked, and for an admin whether it leaves the server too
 * — then one run (server-installs.ts `runUninstall`) off each agent, then off the server, with the
 * same bar and log, the button ending back on Install. One that stopped stands where it stopped,
 * with why and Retry, which carries on from there.
 *
 * The plugin's agents — every Agent of the Project with Add / Added (Uninstall, for the Project
 * owner, whose alone an uninstall is) / Update, this server's and each machine's own in one list,
 * a machine's named `[SSH: alias]` after the Agent's name — are a dialog of their own
 * (`AgentsDialog`), opened from the page's count of them, or from the button when the count is
 * what it says. A machine out of reach keeps its rows, greyed and inert with the reason, as it
 * last answered; an Agent whose installs have not been answered yet keeps its row too, its Add
 * held until they are. The list's first row, 「新建空白 Agent」, opens the Create agent dialog over
 * it, prefilled with the plugin (blank-agent.tsx). Installing a plugin with a stdio MCP server on
 * an Agent that lacks it shows the command it runs on the Agent's server before it does — in the
 * popover, or in a confirmation from the agents list — and an update's confirmation shows it too
 * (the reinstall writes the servers again). Beside an Agent whose copy of the plugin's MCP servers
 * waits for vault values or a sign-in, marks say so, and the Project owner gets Set up.
 *
 * The page's More menu holds what else changes the server, an admin's — disabling a server module
 * the build ships for this Project — and the package's export, any member's.
 * Fix with AI stands beside what this build cannot run of the plugin, on the page's note.
 *
 * Until this server has said what its own Agents hold (or, for a module, what its tables list),
 * the button is Install, held, rather than a count the first answer would overturn.
 */
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

import type {
  AgentSummary,
  PluginArt,
  PluginHolder,
  PluginHoldersResponse,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-server/api";
import {
  AgentAvatar,
  AppIconShape,
  Button,
  ConfirmModal,
  Dropdown,
  GlyphIcon,
  ICON_GAP,
  ICON_SIZE,
  ICONS,
  InstallButton,
  LogFold,
  Menu,
  MenuItem,
  Modal,
  STORE_ROW_ICON_PX,
  StoreCard,
} from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { useAgentAvatarSrc } from "../../lib/agent-avatar";
import { S } from "../../lib/strings";
import { apiUrl } from "../../lib/server-context";
import { locatedAppKey } from "../../lib/app-center-path";
import { downloadArchive } from "../agents/archive-download";
import { useLocale } from "../../state/locale";
import { agentDisplayName } from "../../state/project";
import { SkillTile } from "../skills";
import { packageUpdate } from "./plugin-package-update";
import { InstallProgress } from "./install-bar";
import {
  installAmount,
  installBytes,
  installFraction,
  installPlan,
  installStepWords,
  logLines,
  uninstallPlan,
  uninstallStepWords,
  type InstallStep,
} from "./install-progress";
import {
  InstallFailureNote,
  InstallIcon,
  InstallPopover,
  type AgentChoice,
  type UninstallServerChoice,
} from "./plugin-install-flow";
import { actionSizes, pluginAction, type ServerStep } from "./plugin-action";
import { PluginPageView, moduleOnThisServer } from "./plugin-detail";
import { PluginCover } from "./plugin-cover";
import type { PluginRow } from "./plugin-groups";
import { marketIcon } from "./plugin-market";
import { McpServerMarks, McpSetUpModal, StdioInstallBody } from "./plugin-mcp";
import {
  PluginStatusMark,
  rowShortDescription,
  rowTitle,
  rowVersion,
  statusHint,
} from "./plugin-marks";
import {
  agentInstallable,
  pluginComplete,
  installNeedsConfirm,
  pluginMcpState,
  stdioServers,
  type InstalledMap,
  type LibraryUsage,
  type PluginStatus,
} from "./plugin-status";
import { PluginUpdateParts } from "./plugin-update-parts";
import { BlankAgentDialog, BlankAgentRow, type BlankAgentSource } from "./blank-agent";
import type { AttachTarget, FinishedRun, ServerRun } from "./server-installs";
import { toastApiError } from "../../lib/toast-api-error";
import { apiErrorText } from "../../lib/api-error";

/** The same target names the selected action and its confirmation. */
function installTargetLabel(name: string, id: string | null, machine: string | null): string {
  const label = id === null ? name : `${name} (${id})`;
  return machine === null ? label : `${label} ${S.chat.machineTag(machine)}`;
}

/** The plugin's icon at the head of its page, and in the bar that stands in for the head. */
const PAGE_ICON_PX = 56;
const BAR_ICON_PX = 28;

/**
 * An Agent a library plugin can be installed on: one of this server's, or a machine's own.
 * `key` is what the page's install map and a usage's lists name it by (lib/agent-location.ts
 * `agentKey`): the id for this server's, so two machines' `default_agent`s stay two rows.
 */
export interface InstallTarget {
  key: string;
  agent: AgentSummary;
  /** The machine the Agent lives on, where installing it runs; null for this server. */
  machine: InstallMachine | null;
}

/** The machine an install target lives on, as the dialog reads it. */
export interface InstallMachine {
  machineId: string;
  /** Its ssh alias, written after the Agent's name. */
  label: string;
  /**
   * Whether its Agents can be acted on right now: connected, and its list answered in this page
   * load (lib/machine-agent-lists.ts). Absent reads as live.
   */
  live?: boolean;
  /** Why it is not live, in words; null while a connected machine's first answer is awaited. */
  reason?: string | null;
}

/** What the popover's press starts: the server's part when it has one, then the agents. */
export interface InstallChoice {
  /** The install puts the plugin on a server (or enables its module) first. */
  server: boolean;
  /** The agents to add it to, in the order they were listed. */
  targets: AttachTarget[];
  /** The person was shown its stdio servers' commands before pressing: the plugin was known. */
  commandsShown: boolean;
  /** The bar's stages for this install. */
  stages: InstallStep[];
}

/** What the uninstall popover's press starts: off the agents ticked, then off the server. */
export interface UninstallChoice {
  /** The agents to take it off, in the order they were listed. */
  targets: AttachTarget[];
  /** Off the server too, which takes it from every other agent there. */
  server: boolean;
  /** The bar's stages for this uninstall. */
  stages: InstallStep[];
}

/**
 * A library plugin's quick start: what its package.json's `penguin.quick_start` declares, else its
 * first skill invoked by name (the prompt read at click time, in the UI language); null for a
 * plugin with neither.
 */
export function libraryQuickStart(
  plugin: Pick<PluginItem, "skills" | "quickStart">,
): QuickStartItem | null {
  if (plugin.quickStart !== undefined) return plugin.quickStart;
  const skill = plugin.skills[0];
  return skill === undefined
    ? null
    : { prompt: S.skills.quickInvokeText(skill.name), skills: [skill.name] };
}

/** Where a row's package downloads as a zip — a library plugin's, or a server module's on this server — or null when its package is not here. */
export function pluginArchiveUrl(row: PluginRow): string | null {
  if (row.library !== undefined) return api.libraryPluginArchiveUrl(row.library.name);
  if (row.module !== undefined && moduleOnThisServer(row.module)) {
    return api.registryPluginArchiveUrl(row.module.specifier);
  }
  return null;
}

/** The plugin's icon on the app icon's outline, the App Center's, at a surface's size. */
function PluginIcon({ row, art, size }: { row: PluginRow; art: PluginArt | null; size: number }) {
  return (
    <AppIconShape size={size}>
      <SkillTile
        icon={marketIcon(row, art)}
        name={row.name}
        fallback={ICONS.puzzle}
        size={size}
        glyph={Math.round(size * 0.5)}
      />
    </AppIconShape>
  );
}

export interface PluginCardProps {
  /** `card` (default): the market's grid. `row`: its list. `page`: the plugin's own page. */
  surface?: "card" | "row" | "page";
  /**
   * The agent an install pre-selects: the agent of the conversation or the Agent settings the
   * person came from, else the Project's default agent (a machine's card: that machine's).
   */
  defaultTargetKey?: string;
  /** The plugin's page, for its card's opener: an address, and how a press goes there. */
  href?: string;
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
  /** Opens the plugin's page from its button, when the button has nothing else to do there. */
  onShowPage?: () => void;
  /** The curation's art for the plugin's package: the cover and the page's screenshots. */
  art?: PluginArt | null;
  /** The curation selects the plugin: the line over the page's title. */
  selected?: boolean;
  /**
   * Opens an app (`<agentId>/<workbench>`) of the plugin's installed on an Agent of this server;
   * absent, nothing offers "Open".
   */
  onOpenApp?: (appId: string) => void;
  row: PluginRow;
  status: PluginStatus;
  /** The Agents its Skills and hooks are on; null for a server module alone. */
  usage: LibraryUsage | null;
  categoryTitle: string;
  /** Whether the card's facts name its category: not inside its category's own section. */
  showCategory: boolean;
  /** Every Agent a library plugin can go on, in the Agents page's order. */
  targets: readonly InstallTarget[];
  /** The 「新建空白 Agent」 row (blank-agent.tsx); absent, there is none. */
  blankAgent?: BlankAgentSource | null;
  installed: InstalledMap;
  /** Targets whose installs are not known yet (not answered, or failed): their rows wait. */
  unknown?: ReadonlySet<string>;
  /** Targets whose installs could not be read, with the failure in words. */
  failed?: ReadonlyMap<string, string>;
  /**
   * This server has not said yet what its own Agents (or, for a module, its tables) hold: the
   * button is Install, held, rather than a guess that the answer would overturn.
   */
  pending?: boolean;
  /** Only an admin changes what the server runs. */
  isAdmin: boolean;
  /** The reader owns the Project: the vault is theirs to write, so Set up is too. */
  isOwner: boolean;
  /** The Project the Set up form writes an Agent's vault in; null before one is chosen. */
  projectId: string | null;
  /** This row's install or server change, running or stopped, as the store holds it. */
  run: ServerRun | null;
  /** The log of this row's last run that ended, in this page load; its page can still show it. */
  lastRun?: FinishedRun | null;
  /** Another row's server change runs: one at a time, so this one is held rather than queued. */
  blocked: boolean;
  /** A server install of this row is written for another machine, which fetches it itself. */
  remoteInstall?: boolean;
  onDismissFailure?: () => void;
  /** A failed download's next steps: the Plugin Sources settings, and the zip import. */
  onOpenSources?: () => void;
  onImportFile?: () => void;
  /** Starts the install the popover settled: the server's part when it needs one, then the agents. */
  onInstall: (choice: InstallChoice) => void;
  /** Runs a stopped install again: what had not happened, with the same agents. */
  onRetry: () => void;
  /** Asks an admin to install it on the server (a member). */
  onAskAdmin?: () => Promise<void>;
  /**
   * Starts the uninstall the popover settled: off the agents ticked, then off the server when
   * that was ticked too. Absent, the page offers no Uninstall.
   */
  onUninstall?: (choice: UninstallChoice) => void;
  /**
   * Who has it on the server the card is from, for an admin's uninstall (whether it may leave the
   * server, and who else loses it then); absent, the popover does not offer the server.
   */
  loadHolders?: () => Promise<PluginHoldersResponse>;
  /** Opens a quick-start draft on the named target (or the market's current one). */
  onQuickStart: (plugin: PluginItem, targetKey?: string) => void;
  /** `key` names an install target (see {@link InstallTarget}). */
  onToggleInstall: (key: string, plugin: PluginItem, on: boolean) => Promise<boolean>;
  onUpdateOutdated: (name: string, keys: string[]) => Promise<void>;
  /** Asks to install (true) or remove (false) the server module, or update it to a version; the market confirms first. */
  onModuleApply: (install: boolean, updateTo?: string) => void;
  /** Package updates apply to the machine whose registry supplied the card. */
  showPackageUpdates?: boolean;
  /** Opens Fix with AI for a module the build cannot fully run; null without. */
  onRepair?: (() => void) | null;
  /** An Agent's vault changed under the plugin's MCP servers (Set up saved): its servers are read again. */
  onMcpChanged: (key: string) => void;
}

export function PluginCard(props: PluginCardProps) {
  const { row, status, usage, categoryTitle, targets, installed, run } = props;
  const surface = props.surface ?? "card";
  const { locale } = useLocale();
  const avatarSrc = useAgentAvatarSrc();
  const sharedId = useId();
  const plugin = row.library;
  const words = S.plugins.installModel;
  // The install popover, the control it hangs from (the head's button, or the bar's on a page
  // scrolled past its head), and the agents ticked in it.
  const [popover, setPopover] = useState<"main" | "bar" | "uninstall" | null>(null);
  const mainAnchor = useRef<HTMLSpanElement>(null);
  const barAnchor = useRef<HTMLSpanElement>(null);
  const uninstallAnchor = useRef<HTMLSpanElement>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  // The uninstall popover's server choice: null until the person ticks or unticks it (its
  // default is read off who else has the plugin), and who that is, once asked.
  const [leaveServer, setLeaveServer] = useState<boolean | null>(null);
  const [holders, setHolders] = useState<{
    value: PluginHoldersResponse | null;
    error: string | null;
  } | null>(null);
  // The plugin's agents: the list of every Agent with its own actions.
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(null);
  // The Create agent dialog, opened from the popover or the agents list.
  const [blankOpen, setBlankOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Agents pending an update confirmation (null = none): an update is an overwriting reinstall,
  // so it is confirmed against the list of parts it rewrites before it runs.
  const [pendingUpdate, setPendingUpdate] = useState<string[] | null>(null);
  const [updating, setUpdating] = useState(false);
  // Agent pending an uninstall confirmation (null = none): uninstalling deletes the installed
  // files, local edits included.
  const [pendingUninstall, setPendingUninstall] = useState<string | null>(null);
  // Agent pending the stdio confirm (null = none): installing runs a command on this server.
  const [pendingStdio, setPendingStdio] = useState<string | null>(null);
  // Agent whose Set up form is open (null = none).
  const [setUpAgent, setSetUpAgent] = useState<string | null>(null);
  // Count names only while a list or a confirmation is open, not for every card in the market.
  const duplicateNames = new Set<string>();
  if (popover !== null || agentsOpen || pendingUpdate !== null) {
    const seen = new Set<string>();
    for (const { agent } of targets) {
      const name = agentDisplayName(agent);
      if (seen.has(name)) duplicateNames.add(name);
      seen.add(name);
    }
  }
  const targetOf = (key: string) => targets.find((t) => t.key === key);
  /** An install target's name, its machine after it as the lists name it. */
  const nameOf = (key: string) => {
    const target = targetOf(key);
    if (target === undefined) return key;
    const name = agentDisplayName(target.agent);
    return installTargetLabel(
      name,
      duplicateNames.has(name) ? target.agent.agentId : null,
      target.machine?.label ?? null,
    );
  };
  /** Where an install on these targets runs commands: the one machine they share, or this server. */
  const machineOf = (keys: readonly string[]): string | undefined => {
    const labels = new Set(keys.map((key) => targetOf(key)?.machine?.label ?? null));
    const [only] = labels;
    return labels.size === 1 && only !== null && only !== undefined ? only : undefined;
  };

  const hint = statusHint(row, status, usage);
  const version = rowVersion(row);
  const description = rowShortDescription(row, locale);
  // What the dialogs below call the plugin: what its card does.
  const title = rowTitle(row, locale);
  const behind = usage?.behind ?? [];
  const usedBy = usage?.usedBy ?? [];

  // Where the package stands on this server: built in (the build ships it — never uninstalled
  // from the server), on the server (an admin put it there, or a Project lists its module), or
  // not here yet.
  const builtIn =
    row.module?.shipped === true || (plugin !== undefined && plugin.source !== "installed");
  const onServer =
    !builtIn &&
    (plugin?.source === "installed" || (row.module !== undefined && row.module.state !== "none"));
  /** Not on the server yet, and the build's offline archive says it carries Agent content. */
  const preServerAgent =
    plugin === undefined && !builtIn && row.module?.entry?.offline?.library === true;
  /** It has something for Agents. */
  const agentContent = (plugin !== undefined && agentInstallable(plugin)) || preServerAgent;
  const contentsKnown = plugin !== undefined || builtIn || row.module?.entry?.offline !== undefined;
  // An Agent can already have a shipped Skill while its Project has yet to list the module.
  const shippedHybrid = plugin?.modules === true && row.module?.shipped === true;
  /** The server's part of an install, for this plugin and this reader. */
  function installServerStep(): ServerStep {
    if (shippedHybrid && row.module?.state !== "active") {
      if (row.module?.state !== "none") return "unavailable";
      // A member's agent install asks for the module by itself (the module-request rule).
      return props.isAdmin ? "enable" : "done";
    }
    if (plugin !== undefined || onServer || (builtIn && row.module?.state !== "none"))
      return "done";
    if (props.isAdmin) return builtIn ? "enable" : "install";
    return "ask";
  }
  const serverStep = installServerStep();
  const serverPart = serverStep === "install" || serverStep === "enable";
  /** The bar's stages for an install from here: the server's (when it has a part), then the agents'. */
  const planFor = (agents: boolean): InstallStep[] =>
    installPlan({
      server: serverPart ? serverStep : "none",
      remote: props.remoteInstall === true,
      modules: row.module?.entry?.offline?.modules ?? null,
      agents,
    });

  // The agents it can go on from here. An install that puts it on this server reaches this
  // server's agents; a plugin already here, or a machine's card, every agent of the card's.
  const reachable =
    serverPart && row.origin === undefined ? targets.filter((t) => t.machine === null) : targets;
  const heldOf = (t: InstallTarget) => heldRow(t, props.unknown, props.failed);
  const firstFree = reachable.find((t) => !usedBy.includes(t.key) && heldOf(t) === null);
  const preferred = reachable.find(
    (t) => t.key === props.defaultTargetKey && !usedBy.includes(t.key) && heldOf(t) === null,
  );
  const preselect = preferred ?? firstFree;
  // Two agents the popover lists under one name on one server are told apart by their ids; a
  // machine's is told apart by its machine already.
  const listedAs = (t: InstallTarget) =>
    `${agentDisplayName(t.agent)}\u0000${t.machine?.label ?? ""}`;
  const namesakes = new Set(
    reachable.map(listedAs).filter((label, i, all) => all.indexOf(label) !== i),
  );
  /** The popover's agents: the pre-selected one first, then the rest in the list's order. */
  const choices: AgentChoice[] = [
    ...(preselect !== undefined ? [preselect] : []),
    ...reachable.filter((t) => t !== preselect),
  ].map((t) => {
    const name = agentDisplayName(t.agent);
    return {
      key: t.key,
      agentId: t.agent.agentId,
      name: namesakes.has(listedAs(t)) ? `${name} (${t.agent.agentId})` : name,
      avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
      machine: t.machine?.label ?? null,
      added: usedBy.includes(t.key),
      held: heldOf(t)?.reason ?? null,
    };
  });
  const chosenKeys = choices
    .filter((c) => chosen.has(c.key) && !c.added && c.held === null)
    .map((c) => c.key);

  /** The uninstall popover's agents: those that have it, in the list's order. */
  const carrying = plugin === undefined ? [] : targets.filter((t) => usedBy.includes(t.key));
  const carryingNamesakes = new Set(
    carrying.map(listedAs).filter((label, i, all) => all.indexOf(label) !== i),
  );
  const carriers: AgentChoice[] = carrying.map((t) => {
    const name = agentDisplayName(t.agent);
    return {
      key: t.key,
      agentId: t.agent.agentId,
      name: carryingNamesakes.has(listedAs(t)) ? `${name} (${t.agent.agentId})` : name,
      avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
      machine: t.machine?.label ?? null,
      added: false,
      held: heldOf(t)?.reason ?? null,
    };
  });

  /** The agent quick start opens on: the market's current one when it has the plugin, else the first here that does. */
  const quickTarget =
    plugin === undefined
      ? undefined
      : (targets.find(
          (t) => t.key === props.defaultTargetKey && pluginComplete(plugin, installed.get(t.key)),
        ) ??
        targets.find(
          (t) => t.machine?.live !== false && pluginComplete(plugin, installed.get(t.key)),
        ));

  /** An agent as the popover lists it, its machine after it: how the run's words name it. */
  const spoken = (key: string) => {
    const choice = choices.find((c) => c.key === key) ?? carriers.find((c) => c.key === key);
    if (choice === undefined) return nameOf(key);
    return choice.machine === null
      ? choice.name
      : `${choice.name} ${S.chat.machineTag(choice.machine)}`;
  };
  const openPopover = (at: "main" | "bar") => {
    setChosen(new Set(preselect !== undefined ? [preselect.key] : []));
    setPopover(at);
  };
  const closePopover = () => setPopover(null);
  /** An agent the run goes to, as the store keeps it. */
  const attachTargetOf = (key: string): AttachTarget[] => {
    const t = targetOf(key);
    return t === undefined
      ? []
      : [
          {
            key,
            agentId: t.agent.agentId,
            machineId: t.machine?.machineId ?? null,
            name: spoken(key),
            ...(t.machine !== null ? { machineLabel: t.machine.label } : {}),
          },
        ];
  };
  const install = (keys: readonly string[]) => {
    closePopover();
    props.onInstall({
      server: serverPart,
      targets: keys.flatMap(attachTargetOf),
      commandsShown: plugin !== undefined,
      stages: planFor(keys.length > 0),
    });
  };

  // The uninstall's server choice: offered to an admin on a plugin the server holds, or one the
  // build ships (which says it stays). It goes when nothing else there still uses it, unless the
  // person says otherwise; every agent there loses it then, so their rows stay ticked.
  const serverOffered = props.isAdmin && props.loadHolders !== undefined && (onServer || builtIn);
  const cardMachine = row.origin?.machineId ?? null;
  /** A holder the popover lists already: an agent of this Project on the card's server. */
  const listed = (h: PluginHolder) =>
    h.projectId === props.projectId &&
    carrying.some(
      (t) => t.agent.agentId === h.agentId && (t.machine?.machineId ?? null) === cardMachine,
    );
  const elsewhere = holders?.value?.agents.filter((h) => !listed(h)).length ?? 0;
  const serverChoice = ((): UninstallServerChoice | null => {
    if (!serverOffered) return null;
    const label =
      props.remoteInstall === true && row.origin !== undefined
        ? words.alsoMachine(row.origin.label)
        : words.alsoServer;
    const held = (note: string): UninstallServerChoice => ({
      label,
      available: false,
      on: false,
      onToggle: () => {},
      note,
    });
    if (builtIn || holders?.value?.shipped === true) return held(words.builtInStays);
    if (holders?.error != null) {
      return { ...held(words.holdersFailed(holders.error)), onRetry: readHolders };
    }
    const known = holders?.value ?? null;
    if (known === null) return held(words.holdersLoading);
    if (known.shared.length > 0) {
      return held(
        words.sharedRefused(known.shared.map((p) => p.projectName).join(S.todo.listSeparator)),
      );
    }
    const on = leaveServer ?? elsewhere === 0;
    return {
      label,
      available: true,
      on,
      onToggle: setLeaveServer,
      note: !on
        ? null
        : elsewhere > 0
          ? `${words.serverTakesAll} ${words.elsewhere(elsewhere)}`
          : words.serverTakesAll,
    };
  })();
  const canUninstall =
    props.onUninstall !== undefined &&
    props.pending !== true &&
    run?.phase !== "running" &&
    ((plugin !== undefined && usedBy.length > 0) || (serverOffered && onServer));
  /** Asks who has it on the card's server, for the server choice. */
  function readHolders() {
    if (props.loadHolders === undefined) return;
    setHolders({ value: null, error: null });
    props.loadHolders().then(
      (value) => setHolders({ value, error: null }),
      (e: unknown) => setHolders({ value: null, error: apiErrorText(e) }),
    );
  }
  const openUninstall = () => {
    if (popover === "uninstall") {
      closePopover();
      return;
    }
    setChosen(new Set(carriers.filter((c) => c.held === null).map((c) => c.key)));
    setLeaveServer(null);
    setHolders(null);
    setPopover("uninstall");
    if (serverOffered && !builtIn) readHolders();
  };
  const uninstall = () => {
    const all = serverChoice?.available === true && serverChoice.on;
    const keys = carriers
      .filter((c) => c.held === null && (all || chosen.has(c.key)))
      .map((c) => c.key);
    closePopover();
    props.onUninstall?.({
      targets: keys.flatMap(attachTargetOf),
      server: all,
      stages: uninstallPlan({ agents: keys.length > 0, server: all }),
    });
  };

  /** Adds the plugin to a target from the agents list. */
  const addTo = async (key: string, item: PluginItem) => {
    await props.onToggleInstall(key, item, true);
  };

  const confirmUpdate = async () => {
    if (pendingUpdate === null || plugin === undefined) return;
    setUpdating(true);
    await props.onUpdateOutdated(plugin.name, pendingUpdate);
    setUpdating(false);
    setPendingUpdate(null);
  };

  const archivePath = pluginArchiveUrl(row);
  const archiveUrl =
    archivePath && row.origin?.live !== false ? apiUrl(archivePath, row.origin?.machineId) : null;
  const exportPlugin = async (url: string) => {
    try {
      await downloadArchive(url, row.name);
    } catch (e) {
      toastApiError(e);
    }
  };

  /**
   * The workbenches of the plugin that open here, by name: each installed from this plugin on an
   * Agent of this server (the first such Agent in the list), opening as the caller says (the
   * market: the App Center's window). Without `onOpenApp`, none does.
   */
  const openWorkbench = new Map<string, () => void>();
  const openApp = props.onOpenApp;
  for (const workbench of openApp === undefined ? [] : (plugin?.workbenches ?? [])) {
    const on = targets.find(
      (t) =>
        t.machine?.live !== false &&
        installed.get(t.key)?.workbenches?.get(workbench.name)?.plugin === plugin!.name,
    );
    if (on === undefined) continue;
    openWorkbench.set(workbench.name, () =>
      openApp!(locatedAppKey(on.agent.agentId, workbench.name, on.machine?.machineId)),
    );
  }
  const [firstOpen] = openWorkbench.values();
  const quickStart = plugin === undefined ? null : libraryQuickStart(plugin);

  // The one button, the same on the card, the row and the page (plugin-action.ts).
  const mod = row.module;
  const local = props.showPackageUpdates ? mod?.entry?.localInstall : undefined;
  const release = local ? packageUpdate(mod?.entry) : null;
  const agentPackage = plugin !== undefined && agentInstallable(plugin);
  const updateAgents = behind.filter((key) => !usage?.lastSeen?.includes(key));
  const count = props.pending === true ? 0 : usedBy.length;
  const failure = run?.phase === "failed" ? run.failure : null;
  const action = pluginAction({
    pending: props.pending === true,
    run:
      run === null
        ? null
        : {
            phase: run.phase,
            stage: run.stage,
            progress: run.progress,
            attach: run.attach,
            uninstall: run.uninstall ? { step: run.step } : undefined,
          },
    blocked: props.blocked && run?.phase !== "running",
    isAdmin: props.isAdmin,
    server: serverStep,
    agentContent,
    onServer: agentPackage,
    installedByAdmin: onServer,
    shippedHybrid,
    agents: count,
    behind: plugin === undefined ? 0 : updateAgents.length,
    packageUpdate: release?.to ?? null,
    canOpen: firstOpen !== undefined,
    canQuickStart: quickStart !== null && quickTarget !== undefined,
    module: mod?.state,
    status,
  });
  /** Whether a press of the button opens the install popover. */
  const popsOver = (kind: typeof action.kind) =>
    kind === "running" ||
    kind === "add" ||
    kind === "ask" ||
    (kind === "install" && (agentContent || !contentsKnown || serverStep === "install"));
  const press = (at: "main" | "bar") => {
    if (popsOver(action.kind)) {
      if (popover === at) closePopover();
      else openPopover(at);
      return;
    }
    switch (action.kind) {
      case "failed":
        props.onRetry();
        return;
      case "package-update":
        if (release !== null) props.onModuleApply(true, release.to);
        return;
      case "update":
        setPendingUpdate(updateAgents);
        return;
      case "open":
        firstOpen?.();
        return;
      case "quick":
        if (plugin !== undefined) props.onQuickStart(plugin, quickTarget?.key);
        return;
      case "agents":
        setAgentsOpen(true);
        return;
      case "server":
        props.onShowPage?.();
        return;
      case "install":
        // Enabling a module the build ships, with nothing for agents: nothing to decide.
        install([]);
        return;
    }
  };

  // The run's bar: its own stages, taken when it started, so the plugin's state moving under it
  // (it lands in the library) does not reshape the bar.
  const stages =
    run?.stages ??
    installPlan({
      server: run?.server === true ? "install" : "none",
      remote: props.remoteInstall === true,
      modules: row.module?.entry?.offline?.modules ?? null,
      agents: run?.plan != null,
    });
  const bar = (size: "xs" | "sm", valueText?: string) =>
    run === null ? undefined : (
      <InstallProgress
        plan={stages}
        phase={run.phase}
        stage={run.phase === "failed" ? (run.failure?.stage ?? run.stage) : run.stage}
        progress={run.phase === "failed" ? (run.failure?.progress ?? run.progress) : run.progress}
        attach={run.attach}
        removingServer={run.uninstall && run.step === "server"}
        size={size}
        label={words.progressLabel(title)}
        valueText={valueText}
      />
    );
  const progressBar = bar("xs");
  const addingNames =
    run?.step === "agents" && run.plan !== null
      ? run.plan.targets.map((t) => t.name).join(S.todo.listSeparator)
      : null;
  const removingNames =
    run?.uninstall === true && run.step === "agents" && run.detach !== null
      ? run.detach.map((t) => t.name).join(S.todo.listSeparator)
      : null;
  const sentence =
    run === null
      ? ""
      : run.uninstall
        ? uninstallStepWords(run.step, removingNames)
        : installStepWords(
            run.progress,
            run.stage,
            false,
            props.remoteInstall === true,
            addingNames,
          );
  // On the page the next action takes the accent; in a grid of many, every button is the quiet
  // one, as a store's list of Get buttons is, so the names lead and no row of fills shouts. The
  // page's head draws the run's full bar under its buttons, so its own button carries only words;
  // a card's button, and the page's bar once the head has scrolled away, carry the small one.
  const button = (size: "sm" | "md", accent: boolean, at: "main" | "bar") => (
    <span ref={at === "main" ? mainAnchor : barAnchor} className="flex">
      <InstallButton
        size={size}
        label={action.label}
        sizes={actionSizes(action)}
        variant={accent && action.primary ? "primary" : "secondary"}
        running={action.kind === "running"}
        progress={surface === "page" && at === "main" ? undefined : progressBar}
        disabled={action.disabled || (action.kind === "server" && props.onShowPage === undefined)}
        aria-label={`${action.name ?? action.label} · ${title}`}
        {...(popsOver(action.kind)
          ? { "aria-haspopup": "dialog" as const, "aria-expanded": popover === at }
          : {})}
        {...(action.kind === "failed" && failure !== null
          ? { title: failure.failure.text, "data-tooltip-extra": true }
          : action.kind === "quick" && quickTarget !== undefined
            ? { title: S.plugins.quickStartOn(nameOf(quickTarget.key)), "data-tooltip-extra": true }
            : action.hint !== undefined
              ? { title: action.hint, "data-tooltip-extra": true }
              : {})}
        data-action={action.kind}
        onClick={() => press(at)}
      />
    </span>
  );
  const iconMark = run?.phase === "running" ? "running" : failure !== null ? "failed" : null;

  // The run's words for a screen reader, said politely as they change: its start, its last
  // stage, why it stopped, and that it is ready.
  const [ready, setReady] = useState(false);
  const wasRunning = useRef<"install" | "uninstall" | null>(null);
  useEffect(() => {
    if (wasRunning.current === "install" && run === null) setReady(true);
    if (run !== null) setReady(false);
    wasRunning.current = run?.phase !== "running" ? null : run.uninstall ? "uninstall" : "install";
  }, [run]);
  const announcement =
    run?.phase === "running"
      ? run.uninstall
        ? sentence
        : addingNames !== null
          ? words.adding(addingNames)
          : words.installingTitle(title)
      : failure !== null
        ? failure.failure.text
        : ready
          ? words.doneTitle(title)
          : "";

  // The commands the plugin's stdio servers run, said before the press for the agents ticked
  // that lack them.
  const commands =
    plugin !== undefined &&
    chosenKeys.some((key) => installNeedsConfirm(plugin, installed.get(key))) ? (
      <StdioInstallBody plugin={plugin} machine={machineOf(chosenKeys)} />
    ) : null;
  const where = !serverPart
    ? null
    : serverStep === "enable"
      ? words.whereEnable
      : props.remoteInstall === true && row.origin !== undefined
        ? words.whereMachine(row.origin.label)
        : words.whereServer;
  const anchor =
    popover === "bar" ? barAnchor : popover === "uninstall" ? uninstallAnchor : mainAnchor;
  // The page's head starts with the button, so the popover opens towards the page; a card's and
  // a bar's button ends its row, so the popover opens back over it.
  const align = surface === "page" && popover !== "bar" ? "start" : "end";
  const popoverNode =
    popover === null ? null : popover === "uninstall" ? (
      <InstallPopover
        open
        onClose={closePopover}
        anchor={anchor}
        align={align}
        title={title}
        mode="uninstall"
        agents={plugin === undefined ? null : carriers}
        chosen={chosen}
        onChoose={(key, on) =>
          setChosen((now) => {
            const next = new Set(now);
            if (on) next.add(key);
            else next.delete(key);
            return next;
          })
        }
        server={serverChoice}
        copies={plugin === undefined ? null : words.uninstallCopies}
        onConfirm={uninstall}
      />
    ) : action.kind === "running" && run !== null ? (
      <InstallPopover
        open
        onClose={closePopover}
        anchor={anchor}
        align={align}
        title={title}
        mode="running"
        running={{
          plan: stages,
          stage: run.stage,
          progress: run.progress,
          attach: run.attach,
          uninstall: run.uninstall ? run.step : undefined,
          sentence,
          amount: run.uninstall ? null : installAmount(run.progress),
        }}
      />
    ) : action.kind === "ask" ? (
      <InstallPopover
        open
        onClose={closePopover}
        anchor={anchor}
        align={align}
        title={title}
        mode="ask"
        onAsk={() => props.onAskAdmin?.() ?? Promise.resolve()}
      />
    ) : action.kind === "install" || action.kind === "add" ? (
      <InstallPopover
        open
        onClose={closePopover}
        anchor={anchor}
        align={align}
        title={title}
        mode={action.kind}
        agents={agentContent || !contentsKnown ? choices : null}
        chosen={chosen}
        onChoose={(key, on) =>
          setChosen((now) => {
            const next = new Set(now);
            if (on) next.add(key);
            else next.delete(key);
            return next;
          })
        }
        {...(plugin !== undefined && props.blankAgent != null && props.projectId !== null
          ? {
              // A dialog opened from a popover lands under it: the popover closes first.
              onBlankAgent: () => {
                closePopover();
                setBlankOpen(true);
              },
            }
          : {})}
        commands={commands}
        where={where}
        onConfirm={() => install(agentContent || !contentsKnown ? chosenKeys : [])}
      />
    ) : null;

  const dialogs = (
    <>
      {mod?.shared === true && (
        <span id={`${sharedId}-hint`} className="sr-only">
          {S.plugins.sharedHint}
        </span>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {popoverNode}
      {agentsOpen && plugin !== undefined && (
        <Modal
          open
          title={words.agentsTitle(title)}
          onClose={() => {
            setAgentsOpen(false);
            setSelectedTargetKey(null);
          }}
          footer={
            <Button size="sm" variant="primary" onClick={() => setAgentsOpen(false)}>
              {words.finish}
            </Button>
          }
        >
          <div className="space-y-3" data-testid="plugin-agents">
            <p className="text-sm text-fg-muted">{words.chooseAgentHelp}</p>
            {props.blankAgent != null && (
              <BlankAgentRow
                disabled={props.projectId === null}
                onOpen={() => setBlankOpen(true)}
              />
            )}
            <div
              role="radiogroup"
              aria-label={words.chooseAgent}
              className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-lg border border-line"
            >
              {targets.length === 0 && (
                <p className="px-3 py-1.5 text-xs text-fg-muted">{S.common.loading}</p>
              )}
              {targets.map((t) => (
                <InstallRow
                  key={t.key}
                  agentId={t.agent.agentId}
                  radioGroup={sharedId}
                  targetKey={t.key}
                  selected={
                    (selectedTargetKey ?? props.defaultTargetKey ?? targets[0]?.key) === t.key
                  }
                  onSelect={() => setSelectedTargetKey(t.key)}
                  name={agentDisplayName(t.agent)}
                  showId={duplicateNames.has(agentDisplayName(t.agent))}
                  avatarSrc={avatarSrc(t.agent.agentId, t.machine?.machineId ?? null)}
                  machine={t.machine?.label ?? null}
                  installed={usedBy.includes(t.key)}
                  outdated={behind.includes(t.key)}
                  mcp={pluginMcpState(plugin, installed.get(t.key))}
                  held={heldRow(t, props.unknown, props.failed)}
                  isOwner={props.isOwner}
                  onToggle={(on) => {
                    // Install runs directly, unless it brings a stdio server: that runs a
                    // command on the Agent's server, so it confirms first. Uninstall deletes
                    // the installed files, so it confirms too.
                    if (!on) setPendingUninstall(t.key);
                    else if (installNeedsConfirm(plugin, installed.get(t.key))) {
                      setPendingStdio(t.key);
                    } else void addTo(t.key, plugin);
                  }}
                  onUpdate={() => setPendingUpdate([t.key])}
                  onSetUp={() => setSetUpAgent(t.key)}
                />
              ))}
            </div>
          </div>
        </Modal>
      )}
      {/* A sibling of the agents list rather than inside it, so the list never handles the
          create dialog's keys; opened later, it sits on top and takes the first Escape. */}
      {plugin !== undefined && blankOpen && props.blankAgent != null && (
        <BlankAgentDialog
          plugin={plugin}
          title={title}
          projectId={props.projectId}
          source={props.blankAgent}
          onClose={() => setBlankOpen(false)}
        />
      )}
      {plugin !== undefined && pendingUpdate !== null && (
        <ConfirmModal
          open
          title={S.plugins.updateConfirmTitle(title)}
          tone="primary"
          // Wide enough for a Skill's name beside its `old → new` versions, read whole.
          widthClass="sm:max-w-lg"
          confirmLabel={S.skills.updateAction}
          cancelLabel={S.common.cancel}
          busy={updating}
          onClose={() => setPendingUpdate(null)}
          onConfirm={() => void confirmUpdate()}
        >
          <div className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {S.plugins.updateConfirmWarning(title)}
            </p>
            {/* Per Agent, the parts the reinstall rewrites, old → new, so it is clear exactly what gets overwritten. */}
            <PluginUpdateParts
              plugin={plugin}
              agents={pendingUpdate.map((key) => ({
                key,
                name: nameOf(key),
                installs: installed.get(key),
              }))}
            />
            {/* The reinstall writes the plugin's stdio servers again — perhaps one the Agent did
                not carry, or a changed command: what each runs here is said before it does. */}
            {stdioServers(plugin).length > 0 && (
              <StdioInstallBody plugin={plugin} machine={machineOf(pendingUpdate)} />
            )}
          </div>
        </ConfirmModal>
      )}
      {plugin !== undefined && pendingUninstall !== null && (
        <ConfirmModal
          open
          title={S.plugins.uninstallConfirmTitle(title)}
          confirmLabel={S.skills.uninstall}
          cancelLabel={S.common.cancel}
          onClose={() => setPendingUninstall(null)}
          onConfirm={() => {
            const key = pendingUninstall;
            setPendingUninstall(null);
            void props.onToggleInstall(key, plugin, false);
          }}
        >
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {S.plugins.uninstallConfirmBody(
              title,
              nameOf(pendingUninstall),
              plugin.mcpServers.length > 0,
            )}
            {(plugin.workbenches?.length ?? 0) > 0 && ` ${S.plugins.uninstallWorkbenchRecords}`}
          </p>
        </ConfirmModal>
      )}
      {plugin !== undefined && pendingStdio !== null && (
        <ConfirmModal
          open
          title={S.plugins.installStdioTitle(title, nameOf(pendingStdio))}
          tone="primary"
          glyph={ICONS.terminalPrompt}
          confirmLabel={S.skills.install}
          cancelLabel={S.common.cancel}
          onClose={() => setPendingStdio(null)}
          onConfirm={() => {
            const key = pendingStdio;
            setPendingStdio(null);
            void addTo(key, plugin);
          }}
        >
          <StdioInstallBody
            plugin={plugin}
            lead={S.plugins.installStdioTitle(title, nameOf(pendingStdio))}
            machine={machineOf([pendingStdio])}
          />
        </ConfirmModal>
      )}
      {plugin !== undefined && setUpAgent !== null && props.projectId !== null && (
        <McpSetUpModal
          projectId={props.projectId}
          agentId={targetOf(setUpAgent)?.agent.agentId ?? setUpAgent}
          machineId={targetOf(setUpAgent)?.machine?.machineId ?? null}
          agentName={nameOf(setUpAgent)}
          title={title}
          plugin={plugin}
          onClose={() => setSetUpAgent(null)}
          onSaved={() => props.onMcpChanged(setUpAgent)}
        />
      )}
    </>
  );

  if (surface === "page") {
    // Under the buttons, the run as it goes — the bar, the step and the bytes, as a phone's store
    // shows a download — or where it stopped and why; then its log, folded. The last run's log
    // stays to read once it has ended.
    const bytes = run?.phase === "running" && !run.uninstall ? installBytes(run.progress) : null;
    const log = run?.log ?? props.lastRun?.log ?? [];
    const runStatus =
      run === null && log.length === 0 ? undefined : (
        <div className="space-y-2" data-testid="plugin-run">
          {run !== null && bar("sm", sentence)}
          {run?.phase === "running" && (
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 break-words text-fg">{sentence}</span>
              {bytes !== null && (
                <span
                  className="shrink-0 tabular-nums text-fg-muted"
                  data-testid="plugin-run-bytes"
                >
                  {bytes}
                </span>
              )}
            </p>
          )}
          {failure !== null && (
            <div className="text-sm">
              <InstallFailureNote
                failure={failure.failure}
                atAgents={run?.step === "agents" || run?.uninstall === true}
                onOpenSources={props.onOpenSources}
                onImportFile={props.isAdmin ? props.onImportFile : undefined}
                onDismiss={props.onDismissFailure}
              />
            </div>
          )}
          {log.length > 0 && (
            <LogFold
              lines={logLines(log)}
              running={run?.phase === "running"}
              startOpen={false}
              label={words.showLog}
              copyLabel={words.copyLog}
              logLabel={words.logLabel(title)}
            />
          )}
        </div>
      );
    // Beside the button: the quick start, Uninstall, the Agents that carry it (when the button
    // says something else), and a More menu of what else changes the server or takes the package
    // away.
    const secondary: ReactNode[] = [];
    if (plugin !== undefined && quickStart !== null && action.kind !== "quick") {
      secondary.push(
        <Button
          key="quick"
          size="md"
          variant="secondary"
          disabled={quickTarget === undefined}
          title={
            quickTarget !== undefined
              ? S.plugins.quickStartOn(nameOf(quickTarget.key))
              : S.plugins.quickStartAfterInstall
          }
          data-tooltip-extra
          onClick={() => props.onQuickStart(plugin, quickTarget?.key)}
        >
          <GlyphIcon d={ICONS.paperPlane} />
          {S.skills.quickInvoke}
        </Button>,
      );
    }
    if (canUninstall) {
      secondary.push(
        <span key="uninstall" ref={uninstallAnchor} className="flex">
          <Button
            size="md"
            variant="secondary"
            aria-haspopup="dialog"
            aria-expanded={popover === "uninstall"}
            disabled={props.blocked}
            data-action="uninstall"
            onClick={openUninstall}
          >
            {S.skills.uninstall}
          </Button>
        </span>,
      );
    }
    if (agentPackage && count > 0 && action.kind !== "agents") {
      secondary.push(
        <Button
          key="agents"
          size="md"
          variant="secondary"
          data-testid="plugin-agents-count"
          onClick={() => setAgentsOpen(true)}
        >
          {S.plugins.marketAgentInstalls(count)}
        </Button>,
      );
    }
    const more: ReactNode[] = [];
    const pick = (go: () => void) => () => {
      setMoreOpen(false);
      go();
    };
    const busy = run?.phase === "running";
    if (mod !== undefined && props.isAdmin && builtIn && mod.state !== "none") {
      const blockedWhy = mod.removeBlocked;
      more.push(
        <MenuItem
          key="module-remove"
          glyph={ICONS.server}
          label={words.disableModule}
          {...(blockedWhy !== undefined ? { trailing: blockedWhy } : {})}
          disabled={busy || props.blocked || blockedWhy !== undefined}
          onSelect={pick(() => props.onModuleApply(false))}
        />,
      );
    }
    if (archiveUrl !== null) {
      more.push(
        <MenuItem
          key="export"
          glyph={ICONS.download}
          label={S.plugins.exportPlugin}
          description={S.plugins.exportPluginHint}
          onSelect={pick(() => void exportPlugin(archiveUrl))}
        />,
      );
    }
    if (more.length > 0) {
      secondary.push(
        <Dropdown
          key="more"
          open={moreOpen}
          setOpen={setMoreOpen}
          portal={{ direction: "down", align: "right" }}
          menuClass="w-72"
          button={
            <Button
              size="md"
              variant="secondary"
              aria-label={S.plugins.moreActions(title)}
              title={S.plugins.moreActionsHint}
              onClick={() => setMoreOpen(!moreOpen)}
            >
              <GlyphIcon d={ICONS.ellipsis} />
            </Button>
          }
        >
          <Menu label={S.plugins.moreActionsHint}>{more}</Menu>
        </Dropdown>,
      );
    }
    return (
      <>
        <PluginPageView
          row={row}
          machineId={row.origin?.machineId ?? null}
          icon={
            <InstallIcon
              icon={<PluginIcon row={row} art={props.art ?? null} size={PAGE_ICON_PX} />}
              size={PAGE_ICON_PX}
              mark={iconMark}
            />
          }
          compactIcon={<PluginIcon row={row} art={props.art ?? null} size={BAR_ICON_PX} />}
          action={button("md", true, "main")}
          compactAction={button("sm", true, "bar")}
          secondary={secondary}
          status={runStatus}
          head={{
            status: <PluginStatusMark status={status} hint={hint} />,
            categoryTitle,
            usedBy: usage === null ? null : usedBy.length,
          }}
          art={props.art ?? null}
          selected={props.selected === true}
          quickStart={
            plugin === undefined || quickStart === null
              ? null
              : {
                  item: quickStart,
                  onStart: () => props.onQuickStart(plugin, quickTarget?.key),
                  disabled: quickTarget === undefined,
                }
          }
          openWorkbench={openWorkbench}
          repair={
            props.onRepair != null && mod?.unsatisfied !== undefined && !busy
              ? props.onRepair
              : undefined
          }
        />
        {dialogs}
      </>
    );
  }

  // The line of facts: where it came from (a machine), who uses it when the button does not say
  // so, and its category outside its own section. On a card, narrower than a row, who uses it is
  // the agent glyph and the count, its words on hover and for a screen reader.
  const usedWords =
    count > 0 && action.kind !== "agents" ? S.plugins.usedByAgents(count) : undefined;
  const facts: ReactNode[] = [
    ...(row.origin?.label ? [row.origin.label] : []),
    ...(usedWords === undefined
      ? []
      : surface === "row"
        ? [usedWords]
        : [
            <span
              key="used-by"
              data-store="used-by"
              data-tooltip={usedWords}
              className={`inline-flex items-center ${ICON_GAP.tight}`}
            >
              <GlyphIcon d={ICONS.robot} size={ICON_SIZE.rowMark} />
              <span aria-hidden className="tabular-nums">
                {count}
              </span>
              <span className="sr-only">{usedWords}</span>
            </span>,
          ]),
    ...(props.showCategory && categoryTitle !== "" ? [categoryTitle] : []),
  ];
  return (
    <StoreCard
      layout={surface === "row" ? "row" : "card"}
      data-plugin={row.name}
      aria-label={title}
      cover={<PluginCover row={row} art={props.art ?? null} />}
      icon={
        <InstallIcon
          icon={<PluginIcon row={row} art={props.art ?? null} size={STORE_ROW_ICON_PX} />}
          size={STORE_ROW_ICON_PX}
          mark={iconMark}
        />
      }
      {...(version !== undefined ? { version: `v${version}` } : {})}
      install={iconMark}
      installValue={
        run?.phase === "running" && !run.uninstall ? installFraction(run.progress) : null
      }
      title={title}
      titleHint={mod?.specifier ?? row.name}
      description={description}
      {...(failure !== null
        ? {
            alert:
              run?.step === "agents" || run?.uninstall === true
                ? failure.failure.text
                : words.failedNote(failure.failure.text),
          }
        : {})}
      {...(facts.length > 0
        ? {
            meta: (
              <span className="flex min-w-0 gap-3">
                {facts.map((fact, i) =>
                  typeof fact === "string" ? (
                    <span
                      key={i}
                      className={i === facts.length - 1 ? "min-w-0 truncate" : "shrink-0"}
                    >
                      {fact}
                    </span>
                  ) : (
                    <span key={i} className="flex shrink-0">
                      {fact}
                    </span>
                  ),
                )}
              </span>
            ),
          }
        : {})}
      action={button("sm", false, "main")}
      {...(props.href !== undefined ? { href: props.href } : {})}
      {...(props.onOpen !== undefined ? { onOpen: props.onOpen } : {})}
    >
      {dialogs}
    </StoreCard>
  );
}

/** Why a target's row cannot act right now, or null when it can (see {@link InstallRow}'s `held`). */
function heldRow(
  target: InstallTarget,
  unknown: ReadonlySet<string> | undefined,
  failed: ReadonlyMap<string, string> | undefined,
): RowHold | null {
  const machine = target.machine;
  if (machine !== null && machine.live === false) {
    return {
      reason: machine.reason ?? S.plugins.waitingFor(machine.label),
      off: true,
      busy: false,
    };
  }
  if (unknown?.has(target.key) !== true) return null;
  const failure = failed?.get(target.key);
  if (failure !== undefined) return { reason: failure, off: false, busy: false };
  return {
    reason: machine === null ? S.common.loading : S.plugins.waitingFor(machine.label),
    off: false,
    busy: true,
  };
}

/** A row held from acting: why, whether its machine is out of reach, and whether it is being asked. */
export interface RowHold {
  reason: string;
  /** The machine cannot be acted on: the row is greyed, as the Agents page greys its cards. */
  off: boolean;
  /** The Agent's installs are being asked for: the Install button says it is busy. */
  busy: boolean;
}

/**
 * One Agent row in the plugin's agents list: an Agent without the plugin shows "Install";
 * an installed copy shows its status and a separate removal action for the Project owner; a copy the server lists as behind additionally shows "Update" (reinstall =
 * update). Install and uninstall go through the page's optimistic updates, rolling back on
 * failure. Where the Agent carries the plugin's MCP servers, marks beside its name say what
 * they wait for — vault values, a sign-in — and a Project owner gets Set up for the values. A
 * machine's Agent names its machine after its name, the way a machine's Workspace group does.
 *
 * A held row keeps its place and its last state, every button disabled with the reason as its
 * hint: a machine out of reach greys the row; an Agent whose installs are still unknown shows
 * Install, held, until they are answered — never "not installed" on the strength of no answer.
 */
export function InstallRow({
  targetKey,
  radioGroup,
  selected,
  onSelect,
  agentId,
  name,
  showId = false,
  avatarSrc,
  machine = null,
  installed,
  outdated,
  mcp,
  held = null,
  isOwner,
  onToggle,
  onUpdate,
  onSetUp,
}: {
  targetKey: string;
  radioGroup: string;
  selected: boolean;
  onSelect: () => void;
  agentId: string;
  name: string;
  showId?: boolean;
  /** The Agent's own picture, when it has one (lib/agent-avatar.ts). */
  avatarSrc?: string | undefined;
  /** The ssh alias of the machine the Agent lives on; null for this server. */
  machine?: string | null;
  installed: boolean;
  outdated: boolean;
  /** What the plugin's MCP servers on this Agent wait for; null when it carries none. */
  mcp: { missingKeys: string[]; signIn: boolean } | null;
  /** Why the row cannot act right now; null when it can. */
  held?: RowHold | null;
  isOwner: boolean;
  onToggle: (on: boolean) => void;
  onUpdate: () => void;
  onSetUp: () => void;
}) {
  /** Who the row's buttons act on, for their names: two machines' Agents can share an id. */
  const who = machine === null ? agentId : `${agentId} ${S.chat.machineTag(machine)}`;
  /** A held row's buttons: disabled, the reason as their hint. */
  const hold =
    held === null
      ? {}
      : { disabled: true, title: held.reason, "data-tooltip-extra": true as const };
  return (
    <div className={held?.off ? "opacity-60" : undefined}>
      <label className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-sm text-fg hover:bg-surface-2">
        <input
          type="radio"
          name={radioGroup}
          value={targetKey}
          checked={selected}
          onChange={onSelect}
          className="shrink-0 accent-current"
        />
        <AgentAvatar id={agentId} size={22} className="shrink-0 rounded" src={avatarSrc} />
        <span className="min-w-0 flex-1 break-words">
          {name}
          {showId && <span className="block text-xs text-fg-muted">{agentId}</span>}
        </span>
        {machine !== null && (
          <span className="max-w-[35%] break-words text-xs text-fg-muted">
            {S.chat.machineTag(machine)}
          </span>
        )}
        {installed && (
          <span className="text-xs text-fg-muted">{S.plugins.installModel.addedToAgent}</span>
        )}
      </label>
      {selected && (
        <div className="flex flex-wrap items-center justify-end gap-2 px-3 pb-2.5">
          {held && <span className="mr-auto text-xs text-fg-muted">{held.reason}</span>}
          {mcp !== null && (
            <McpServerMarks
              keys={mcp.missingKeys}
              where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
              signIn={mcp.signIn}
            />
          )}
          {mcp !== null && isOwner && mcp.missingKeys.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-label={`${S.plugins.setUp} ${who}`}
              onClick={onSetUp}
              {...hold}
            >
              {S.plugins.setUp}
            </Button>
          )}
          {installed && outdated && (
            <Button
              size="sm"
              variant="secondary"
              className="shrink-0"
              aria-label={`${S.skills.updateAction} ${who}`}
              onClick={onUpdate}
              {...hold}
            >
              {S.skills.updateAction}
            </Button>
          )}
          {installed && isOwner ? (
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-label={`${S.skills.uninstall} ${who}`}
              onClick={() => onToggle(false)}
              {...hold}
            >
              {S.skills.uninstall}
            </Button>
          ) : !installed ? (
            <Button
              size="sm"
              variant="primary"
              className="shrink-0"
              aria-label={S.plugins.installModel.addToAgent(
                installTargetLabel(name, showId ? agentId : null, machine),
              )}
              onClick={() => onToggle(true)}
              {...hold}
              {...(held?.busy === true ? { "aria-busy": true } : {})}
            >
              {S.plugins.installModel.add}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * The body of a server module's confirm — an install, a removal, or a shipped module's enable or
 * disable for this Project: what it does to the server, naming the plugin (the compact confirm
 * card renders no title), then — in small, quiet type, not a warning box — what it costs the runs
 * in progress.
 */
export function ModuleApplyBody({
  mode,
  name,
}: {
  mode: "install" | "remove" | "enable" | "disable";
  name: string;
}) {
  const words = S.plugins.installModel;
  return (
    <div className="space-y-2 text-sm">
      <p>
        {mode === "install"
          ? S.plugins.applyConfirmInstallBody(name)
          : mode === "remove"
            ? S.plugins.applyConfirmRemoveBody(name)
            : mode === "enable"
              ? words.enableBody(name)
              : words.disableBody(name)}
      </p>
      <p className="text-xs text-fg-muted">
        {S.plugins.applyConfirmWarning(mode === "install" || mode === "enable")}
      </p>
    </div>
  );
}
