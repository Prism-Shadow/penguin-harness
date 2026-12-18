/**
 * One plugin's card — every plugin wears the same one, a library plugin of Skills and hooks and
 * a server module such as an Agent Sandbox backend alike, in one of two layouts:
 *
 * - `cover`, the market's grid (the UI package's `CoverCard`): the plugin's cover
 *   (plugin-cover.tsx: the curation's picture, else the generated one), its title (the
 *   package's display name, else the plugin's name) on one line, the one-line description on
 *   two (the "no description" placeholder, in the same muted ink, when the package carries
 *   none), the tag line — "Selected" first for a plugin the curation selects, then
 *   plugin-marks.tsx `pluginTags` (the category outside its own tab, "built in", where a module
 *   runs) — and the facts line, with the card's controls at its end. There the facts are marks:
 *   `v<version>`, the status as its glyph alone and the people glyph with the count of Agents
 *   using it, their words on hover and for assistive technology, since a card that narrow has
 *   no room for the sentence beside two controls. A server module's unmet requirement, which
 *   the row card writes on a line of its own, follows the status's hover sentence.
 * - `row` (the default), for a list with no room for covers: the UI package's `EntityCard`, a
 *   rounded icon tile beside the same words, the facts in words —
 *   `v<npm version> · <status> · used by N agents`.
 *
 * The card body opens the detail; the actions sit beside it, light icon buttons whose words show
 * once the card is wide enough (never on a cover card, their words in the hint). There is one
 * install control, which opens the install flow (plugin-install-flow.tsx): the server first when
 * the plugin is not there yet (an admin installs it, a member asks an admin), then the Agents —
 * every Agent of the Project with Install / Installed (Uninstall on hover, for the Project owner,
 * whose alone an uninstall is) / Update: this server's and each machine's own in one list, a
 * machine's named `[SSH: alias]` after the Agent's name, every action on such a row going to that
 * machine. A machine out of reach keeps its rows, greyed and inert with the reason, as it last
 * answered; an Agent whose installs have not been answered yet keeps its row too, its Install held
 * until they are. Beside it: the update nudge while an Agent is behind (the plugins trail's last
 * stop, so it carries the dot) and quick start.
 *   Installing a plugin with a stdio MCP server on an Agent that lacks it asks first, showing the
 *   command it runs on the Agent's server, and an update's confirmation shows it too (the
 *   reinstall writes the servers again). Beside an Agent whose copy of the plugin's MCP
 *   servers waits for vault values or a sign-in, marks say so, and the Project owner gets Set up,
 *   which writes those values into the Agent's vault. The location's last choice, 「新建空白
 *   Agent」, has the install create a blank Agent carrying the plugin (blank-agent.ts); the new
 *   Agent then joins the list.
 * What changes the server itself lives in the detail, an admin's: uninstalling the plugin from the
 * server (from every Agent first, which the page's confirm names), enabling or disabling a server
 * module the build ships for this Project, and a package update.
 *
 * The detail's hero repeats the actions with their words, led by "Open" for a plugin whose
 * workbench is installed on an Agent of this server (the App Center's window) — "Install on
 * Agent" leads instead when there is nothing to open — and its footer bar holds Export: the
 * package as a zip another server imports, for any member whenever its package is on this
 * server.
 *
 * `surface="none"` draws no card at all, only the dialogs: the market opens a detail its link
 * names even when the tab or the search hides that card. The detail is open while `detailOpen`
 * says so when the caller passes it (the market keeps it in the URL), else the card keeps it
 * itself.
 *
 * Until this server has said what its own Agents hold (or, for a module, what its tables list),
 * the status and "used by" on the metadata line are fixed-width placeholders, so the first answer
 * replaces a bar rather than a word.
 *
 * The card, its buttons, its status mark and its facts line are the UI package's (`EntityCard` /
 * `CoverCard`, `EntityCardAction`, `StatusMark` through plugin-marks.tsx, `MetaLine`); this
 * module fills them for one plugin and owns its dialogs.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type {
  PluginArt,
  PluginDataFolder,
  PluginHoldersResponse,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Checkbox,
  ConfirmModal,
  CoverCard,
  EntityCard,
  EntityCardAction,
  ICONS,
  MetaLine,
  Skeleton,
  STORE_ROW_ICON_PX,
  StoreRow,
  StoreRowAction,
  StoreRowState,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import {
  useAgentAvatarSrc,
  S,
  cardBodyClick,
  apiUrl,
  locatedAppKey,
  downloadArchive,
  useLocale,
  agentDisplayName,
  toastApiError,
  DEFAULT_AGENT_ID,
} from "@prismshadow/penguin-web/internal";
import { packageUpdate } from "./plugin-package-update";
import { marketIcons, rowPackage } from "./plugin-market";
import { MarketPluginCard } from "./plugin-market-card";
import { marketAction } from "./market-action";
import {
  defaultLocation,
  openingTarget,
  readInstallHistory,
  recordInstall,
} from "./install-history";
import { InstallGuide, type GuideAdds, type GuideTarget } from "./plugin-install-guide";
import type { RunLogLine } from "./install-run";
import { PluginSourceLine, pluginSource } from "./plugin-source";
import type { AppPrepared, ServerCancel, ServerOutcome, UndoneAgent } from "./use-install-run";
import { UninstallRunDialog, type UninstallStep } from "./uninstall-run";
import { KeptPluginData } from "./plugin-kept-data";
import type { UninstallOutcome } from "./agent-plugin-writes";
import { InstalledOnSection } from "./plugin-installed-on";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { installPlan, installStepWords } from "./install-progress";
import { InstallFailureNote, type InstallFailure, type ServerStep } from "./plugin-install-flow";
import { PluginCover } from "./plugin-cover";
import { PluginDetailModal, moduleOnThisServer } from "./plugin-detail";
import type { PluginRow } from "./plugin-groups";
import { McpSetUpModal, StdioInstallBody } from "./plugin-mcp";
import {
  PluginStatusMark,
  PluginTag,
  PluginUsedByMark,
  pluginTags,
  rowDetails,
  rowNote,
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
import { createBlankAgent, type BlankAgentSource } from "./blank-agent";

/** The same target names the selected action and its confirmation. */
function installTargetLabel(name: string, id: string | null, machine: string | null): string {
  const label = id === null ? name : `${name} (${id})`;
  return machine === null ? label : `${label} ${S.chat.machineTag(machine)}`;
}

/** The install control's icon: the arrow landing in its tray. */
const INSTALL_ICON = ICONS.download;
/** The plugin's icon in the install flow's head, in px. */
const FLOW_ICON_PX = 44;
/** The install guide's icon: the app-store size, the page's largest mark. */
const GUIDE_ICON_PX = 64;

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

/**
 * A library plugin's onboarding workbench: only the one explicitly declared by its card's
 * `onboarding` field (and present in its shipped workbenches); null when undeclared.
 */
export function onboardingWorkbench(
  plugin: Pick<PluginItem, "workbenches" | "onboarding">,
): string | null {
  if (plugin.onboarding === undefined) return null;
  return (plugin.workbenches ?? []).some((w) => w.name === plugin.onboarding)
    ? plugin.onboarding
    : null;
}

/** Where a row's package downloads as a zip — a library plugin's, or a server module's on this server — or null when its package is not here. */
export function pluginArchiveUrl(row: PluginRow): string | null {
  if (row.library !== undefined) return api.libraryPluginArchiveUrl(row.library.name);
  if (row.module !== undefined && moduleOnThisServer(row.module)) {
    return api.registryPluginArchiveUrl(row.module.specifier);
  }
  return null;
}

/**
 * A write said by the surface that asked for it rather than by a toast: a failure's words go to
 * `onError`; an uninstall takes `deleteData` (the workbenches' data too) and hands its outcome to
 * `onRemoved`.
 */
export interface QuietWrite {
  quiet: true;
  onError: (why: string) => void;
  deleteData?: boolean;
  onRemoved?: (outcome: UninstallOutcome) => void;
}

export interface PluginCardProps {
  /** `row` (default): the icon tile beside the words. `cover`: the market's cover card. */
  layout?: "row" | "cover";
  /** `none` draws no card, only its dialogs: a detail opened by a link to a hidden card. */
  surface?: "card" | "none";
  /** The market keeps each guide mounted independently of its row and layout. */
  onOpenGuide?: () => void;
  guide?: {
    open: boolean;
    running: boolean;
    onClose: () => void;
    onRunningChange: (running: boolean) => void;
  };
  /** The market offers a versioned install and a quick-start draft on the selected Agent. */
  marketCard?: boolean;
  currentAgentId?: string;
  /** Whether the detail is open, when the caller keeps it (the market: in the URL). */
  detailOpen?: boolean;
  /** The detail asks to open or close; with `detailOpen`, the caller decides. */
  onDetailOpenChange?: (open: boolean) => void;
  /** The curation's art for the plugin's package: the cover, and the detail's screenshots. */
  art?: PluginArt | null;
  /** The curation selects the plugin: a tag on the card, the eyebrow over the detail's name. */
  selected?: boolean;
  /**
   * Opens an app (`<agentId>/<workbench>`) of the plugin's installed on an Agent of this server;
   * absent, the detail offers no "Open".
   */
  onOpenApp?: (appId: string) => void;
  /** The surrounding group owns the card surface when false. */
  framed?: boolean;
  row: PluginRow;
  status: PluginStatus;
  /** The Agents its Skills and hooks are on; null for a server module alone. */
  usage: LibraryUsage | null;
  categoryTitle: string;
  /**
   * Whether the card's tags name its category: not inside a category's own section, whose title
   * already does. The detail dialog names it either way.
   */
  showCategory: boolean;
  /** Every Agent a library plugin can go on, in the Agents page's order: the flow's Agent step. */
  targets: readonly InstallTarget[];
  /** The install location's 「新建空白 Agent」 (blank-agent.ts); absent, the location has none. */
  blankAgent?: BlankAgentSource | null;
  installed: InstalledMap;
  /** Targets whose installs are not known yet (not answered, or failed): their rows wait. */
  unknown?: ReadonlySet<string>;
  /** Targets whose installs could not be read, with the failure in words. */
  failed?: ReadonlyMap<string, string>;
  /**
   * This server has not said yet what its own Agents (or, for a module, its tables) hold: the
   * status and "used by" are placeholders rather than a guess that the answer would overturn.
   */
  pending?: boolean;
  /**
   * This server's Agents are still being read (their list, or what one of them holds): the
   * install guide cannot say where the plugin goes yet, and its Install waits for the answer.
   */
  locating?: boolean;
  /** Whether there is a current Agent for quick start to open a draft on. */
  canQuickStart: boolean;
  /** Only an admin changes what the server runs. */
  isAdmin: boolean;
  /** The reader owns the Project: the vault is theirs to write, so Set up is too. */
  isOwner: boolean;
  /** The Project the Set up form writes an Agent's vault in; null before one is chosen. */
  projectId: string | null;
  /** This row's module install or removal is running. */
  busy: boolean;
  /** The install under way is a channel download: bytes received so far, the total when known. */
  progress?: { received: number; total: number | null } | null;
  /** The step the server install under way has reached, as its stream says (api/endpoints.ts). */
  stage?: InstallStage | null;
  /** The target is unavailable or another operation owns this package on it. */
  blocked: boolean;
  /** The last server install of this row failed: why, and where it stopped. */
  failure?: InstallFailure | null;
  /** A server install of this row is written for another machine, which fetches it itself. */
  remoteInstall?: boolean;
  /** The server's `log` lines of this row's install under way, for the guide's log. */
  serverLog?: readonly RunLogLine[];
  /** Reads the library this row's plugin lands in again, while the guide waits for it. */
  onRefreshLibrary?: () => void;
  onDismissFailure?: () => void;
  /** The failure's next steps: the Plugin Sources settings, AI config assist, and the zip import. */
  onOpenSources?: () => void;
  onConfigureWithAi?: () => void;
  onImportFile?: () => void;
  /** Batch selection mode on the Plugins page for downloading multiple plugins in one modal. */
  batchMode?: boolean;
  batchSelected?: boolean;
  onToggleBatchSelect?: () => void;
  /**
   * Installs it on the server (an admin), or enables a shipped module: the flow's step 1, which
   * says what it does, so the page asks nothing more.
   */
  onInstallServer?: () => Promise<ServerOutcome> | void;
  /** Whether this row's server install under way can still be cancelled; null until it says. */
  serverRun?: { cancellable: boolean } | null;
  /** Asks the server to cancel this row's install under way (05 「中途取消」). */
  onCancelServer?: () => Promise<ServerCancel>;
  /**
   * Takes the package out of the server's library again (an admin's): a cancelled install's undo
   * of what its server step put there. Null once it is out, else why not.
   */
  onRemoveFromLibrary?: () => Promise<string | null>;
  /** Asks an admin to install it on the server (a member). */
  onAskAdmin?: () => Promise<void>;
  /** Uninstalls it from the server (an admin; the page confirms first, naming who loses it). */
  onServerUninstall?: () => void;
  onQuickStart: (plugin: PluginItem) => void;
  /**
   * Opens a new chat with `target` for a plugin with no app to open: its quick start written into
   * the draft when it has one (never sent). Absent, a plugin without an app has no Open.
   */
  onOpenChat?: (plugin: PluginItem, target: InstallTarget) => void;
  /**
   * `key` names an install target (see {@link InstallTarget}). `report` writes without a toast
   * (see {@link QuietWrite}): the install guide and the uninstall run say it in their step lines.
   */
  onToggleInstall: (
    key: string,
    plugin: PluginItem,
    on: boolean,
    report?: QuietWrite,
  ) => Promise<boolean>;
  /**
   * An admin's per-Agent uninstall may take the plugin out of the library too, when no other
   * Agent holds it: who holds it, and the steps that remove it. Absent, it is not offered.
   */
  libraryRemoval?: {
    holders: () => Promise<PluginHoldersResponse>;
    /** `reloadLater` holds the re-reads until the dialog closes (the card would move under it). */
    steps: (deleteData: boolean, reloadLater: (reload: () => void) => void) => UninstallStep[];
  };
  onUpdateOutdated: (name: string, keys: string[]) => Promise<void>;
  /** Asks to install (true) or remove (false) the server module; the page confirms first. */
  onModuleApply: (install: boolean, updateTo?: string) => void;
  /** Package updates apply to the machine whose registry supplied the card. */
  showPackageUpdates?: boolean;
  /** An Agent's vault changed under the plugin's MCP servers (Set up saved): its servers are read again. */
  onRepair?: (() => void) | null;
  onMcpChanged: (key: string) => void;
}

export function PluginCard(props: PluginCardProps) {
  const { row, status, usage, categoryTitle, targets, installed } = props;
  const { locale } = useLocale();
  const avatarSrc = useAgentAvatarSrc();
  const sharedId = useId();
  const plugin = row.library;
  const [ownDetailOpen, setOwnDetailOpen] = useState(false);
  const detailOpen = props.detailOpen ?? ownDetailOpen;
  const setDetailOpen = (open: boolean) => {
    if (props.onDetailOpenChange !== undefined) props.onDetailOpenChange(open);
    if (props.detailOpen === undefined) setOwnDetailOpen(open);
  };
  // The install guide (plugin-install-guide.tsx). It stays mounted while it installs, closed
  // or not, so the Agents chosen still get the plugin once the server has it.
  const [ownInstallOpen, setOwnInstallOpen] = useState(false);
  const [ownGuideRunning, setOwnGuideRunning] = useState(false);
  const installOpen = props.guide?.open ?? ownInstallOpen;
  const guideRunning = props.guide?.running ?? ownGuideRunning;
  const setGuideRunning = props.guide?.onRunningChange ?? setOwnGuideRunning;
  const setInstallOpen = (open: boolean) => {
    if (open && props.onOpenGuide) props.onOpenGuide();
    else setOwnInstallOpen(open);
  };
  const closeInstall = props.guide?.onClose ?? (() => setOwnInstallOpen(false));
  // Agents pending an update confirmation (null = none): an update is an overwriting reinstall,
  // so it is confirmed against the list of parts it rewrites before it runs.
  const [pendingUpdate, setPendingUpdate] = useState<string[] | null>(null);
  const [updating, setUpdating] = useState(false);
  // Agent pending an uninstall confirmation (null = none): uninstalling deletes the installed
  // files, local edits included.
  const [pendingUninstall, setPendingUninstall] = useState<string | null>(null);
  // The uninstall's confirmation: the data it keeps (null while measured, "legacy" for a server
  // whose uninstall deletes it anyway), its box that deletes it too, and — for an admin, when no
  // other Agent holds the plugin — the box that takes it out of the library as well.
  const [keptData, setKeptData] = useState<readonly PluginDataFolder[] | "legacy" | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [libraryAllowed, setLibraryAllowed] = useState(false);
  const [alsoLibrary, setAlsoLibrary] = useState(false);
  /** The re-reads a library removal holds until the uninstall dialog closes. */
  const libraryReload = useRef<(() => void) | null>(null);
  useEffect(() => {
    setKeptData(null);
    setDeleteData(false);
    setLibraryAllowed(false);
    setAlsoLibrary(false);
    const plugin = row.library;
    const target = pendingUninstall === null ? undefined : targetOf(pendingUninstall);
    if (plugin === undefined || target === undefined || props.projectId === null) return;
    let live = true;
    const machineId = target.machine?.machineId ?? null;
    if ((plugin.workbenches?.length ?? 0) === 0) setKeptData([]);
    else {
      api.getAgentPluginData(props.projectId, target.agent.agentId, plugin.name, machineId).then(
        (res) => live && setKeptData(res.folders),
        // A 404 is a server older than the rule that an uninstall keeps the data; any other
        // failure leaves the default (keep) unmeasured.
        (e: unknown) =>
          live && setKeptData(e instanceof api.ApiError && e.status === 404 ? "legacy" : []),
      );
    }
    const projectId = props.projectId;
    props.libraryRemoval?.holders().then(
      (holders) => {
        const others = holders.agents.filter(
          (a) => !(a.projectId === projectId && a.agentId === target.agent.agentId),
        );
        live &&
          setLibraryAllowed(!holders.shipped && holders.shared.length === 0 && others.length === 0);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per confirmation
  }, [pendingUninstall]);
  /**
   * The uninstall's steps, the install's in reverse: off the Agent (its data kept unless the box
   * says otherwise), then — when asked — out of the library.
   */
  const uninstallSteps = (key: string, item: PluginItem): UninstallStep[] => {
    const words = S.plugins.uninstallRun;
    const agentName = nameOf(key);
    const removeData = deleteData;
    return [
      {
        key: `agent:${key}`,
        name: words.agent(agentName),
        run: async (log) => {
          let why: string | null = null;
          let outcome: UninstallOutcome | null = null;
          const ok = await props.onToggleInstall(key, item, false, {
            quiet: true,
            deleteData: removeData,
            onError: (text) => (why = text),
            onRemoved: (o) => (outcome = o),
          });
          if (!ok) return why ?? S.plugins.guide.agentFailed;
          const done = outcome as UninstallOutcome | null;
          if (done === null || done.kind === "nothing-left") {
            log(words.log.nothingLeft(agentName));
            return null;
          }
          log(words.log.agentRemoved(agentName));
          for (const k of done.keptData) log(words.log.keptData(k.path));
          if (removeData) log(words.log.deletedData);
          for (const f of done.failed) log(words.log.partFailed(f.name, f.error));
          return done.failed.length > 0
            ? S.agentPlugins.uninstallPartly(
                item.name,
                done.failed
                  .map((f) => S.agentPlugins.failedPart(f.name, f.error))
                  .join(S.todo.listSeparator),
              )
            : null;
        },
      },
      ...(alsoLibrary && libraryAllowed && props.libraryRemoval !== undefined
        ? props.libraryRemoval.steps(false, (reload) => (libraryReload.current = reload))
        : []),
    ];
  };
  // Agent whose Set up form is open (null = none).
  const [setUpAgent, setSetUpAgent] = useState<string | null>(null);
  // Count names only for an open chooser or confirmation, not for every card in the market.
  const duplicateNames = new Set<string>();
  if (installOpen || pendingUpdate !== null) {
    const seen = new Set<string>();
    for (const { agent } of targets) {
      const name = agentDisplayName(agent);
      if (seen.has(name)) duplicateNames.add(name);
      seen.add(name);
    }
  }
  const targetOf = (key: string) => targets.find((t) => t.key === key);
  /** An install target's name, its machine after it as the dialog lists it. */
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
  const currentId = props.currentAgentId;
  const onAgent =
    currentId !== undefined &&
    plugin !== undefined &&
    pluginComplete(plugin, installed.get(currentId));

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
  /** It has something for Agents: two steps; a plugin of server modules alone has one. */
  const agentContent = (plugin !== undefined && agentInstallable(plugin)) || preServerAgent;
  const contentsKnown = plugin !== undefined || builtIn || row.module?.entry?.offline !== undefined;
  // An Agent can already have a shipped Skill while its Project has yet to list the module.
  const shippedHybrid = plugin?.modules === true && row.module?.shipped === true;
  /** The flow's server step, for this plugin and this reader. */
  function installServerStep(): ServerStep {
    if (shippedHybrid && row.module?.state !== "active") {
      if (row.module?.state !== "none") return "unavailable";
      return props.isAdmin ? "enable" : "held";
    }
    if (plugin !== undefined || onServer || (builtIn && row.module?.state !== "none"))
      return "done";
    if (props.isAdmin) return builtIn ? "enable" : "install";
    return !builtIn && (agentContent || !contentsKnown) ? "ask" : "held";
  }
  const serverStep = installServerStep();
  /** The stages a server install of this plugin has for this reader: the bar's segments. */
  const plan = installPlan({
    server: serverStep === "install" || serverStep === "enable" ? serverStep : "none",
    remote: props.remoteInstall === true,
    modules: row.module?.entry?.offline?.modules ?? null,
    agents:
      agentContent &&
      (serverStep === "done" ||
        serverStep === "install" ||
        serverStep === "enable" ||
        shippedHybrid),
  });
  /** The same bar at the size of a card's one-line control, while the install runs. */
  const compactProgress = props.busy ? (
    <InstallProgress
      plan={plan}
      phase="running"
      stage={props.stage}
      progress={props.progress}
      size="xs"
      label={S.plugins.installModel.progressLabel(title)}
    />
  ) : undefined;
  /**
   * Adds the plugin to a target for the guide's run, noting it in this browser's install record
   * (install-history.ts): null once it took it, else why not — said in the run's step line, so
   * no toast.
   */
  const addTo = async (key: string, item: PluginItem): Promise<string | null> => {
    let why: string | null = null;
    const ok = await props
      .onToggleInstall(key, item, true, { quiet: true, onError: (text) => (why = text) })
      .catch((e: unknown) => {
        why = api.apiErrorText(e);
        return false;
      });
    if (ok && props.projectId !== null)
      recordInstall(props.projectId, item.name, [key], Date.now());
    return ok ? null : (why ?? S.plugins.guide.agentFailed);
  };
  /**
   * Loads the plugin's apps on these targets, as opening them would (`reload` re-imports a
   * folder whose load failed): what each load came to, for the run's last step.
   */
  const prepareApps = async (
    keys: readonly string[],
    reload: boolean,
    signal?: AbortSignal,
  ): Promise<AppPrepared[]> => {
    const projectId = props.projectId;
    if (plugin === undefined || projectId === null) return [];
    const out: AppPrepared[] = [];
    for (const key of keys) {
      const target = targetOf(key);
      if (target === undefined) continue;
      const machineId = target.machine?.machineId ?? null;
      for (const { name: app } of plugin.workbenches ?? []) {
        // A cancel stops between apps: the load in flight finishes before its Agent is undone.
        if (signal?.aborted === true) return out;
        try {
          const info = reload
            ? (await api.reloadWorkbench(projectId, target.agent.agentId, app, machineId)).workbench
            : (
                await api.getWorkbench(projectId, target.agent.agentId, app, machineId)
              ).workbenches.find((w) => w.id === app);
          out.push({ target: key, app, error: info === undefined ? null : info.error });
        } catch (e) {
          out.push({ target: key, app, error: api.apiErrorText(e) });
        }
      }
    }
    return out;
  };

  /**
   * A cancelled install's undo on one Agent: the plugin taken off again, its apps' data kept —
   * a folder may hold what an earlier install of it wrote (06 「安装导引」).
   */
  const removeFrom = async (key: string): Promise<UndoneAgent> => {
    if (plugin === undefined) return { error: null, keptData: [] };
    let why: string | null = null;
    let outcome: UninstallOutcome | null = null;
    const ok = await props
      .onToggleInstall(key, plugin, false, {
        quiet: true,
        deleteData: false,
        onError: (text) => (why = text),
        onRemoved: (o) => (outcome = o),
      })
      .catch((e: unknown) => {
        why = api.apiErrorText(e);
        return false;
      });
    const said = outcome as UninstallOutcome | null;
    const kept = said?.kind === "removed" ? said.keptData : [];
    return ok
      ? { error: null, keptData: kept.map((k) => k.path) }
      : { error: why ?? S.plugins.guide.agentFailed, keptData: [] };
  };
  /** A cancelled install's undo of the blank Agent it created (this server's: its key is its id). */
  const deleteCreatedAgent = async (key: string): Promise<string | null> => {
    if (props.projectId === null) return null;
    try {
      await api.deleteAgent(props.projectId, key, null);
    } catch (e) {
      return api.apiErrorText(e);
    }
    await props.blankAgent?.onDeleted?.(key);
    return null;
  };

  /** The targets Open may use: they carry the whole plugin and can be acted on now. */
  const openCandidates =
    plugin === undefined
      ? []
      : targets
          .filter((t) => t.machine?.live !== false && pluginComplete(plugin, installed.get(t.key)))
          .map((t) => t.key);
  /**
   * The Agent Open uses: the latest of `preferred` it may use (the guide's just-added Agents),
   * else the one this browser saw install it most recently, the current Agent, the first.
   */
  const openKey = (preferred: readonly string[] = []): string | null => {
    if (plugin === undefined) return null;
    const fresh = [...preferred].reverse().find((key) => openCandidates.includes(key));
    if (fresh !== undefined) return fresh;
    const history =
      props.projectId === null ? { plugins: {}, last: null } : readInstallHistory(props.projectId);
    return openingTarget(history, plugin.name, openCandidates, currentId);
  };
  /** The app a target opens for this plugin: its onboarding workbench, else its first one there. */
  const appOn = (key: string): string | null => {
    if (plugin === undefined) return null;
    const own = installed.get(key)?.workbenches;
    const mine = (plugin.workbenches ?? []).filter((w) => own?.get(w.name)?.plugin === plugin.name);
    const onboarding = onboardingWorkbench(plugin);
    if (onboarding !== null && mine.some((w) => w.name === onboarding)) return onboarding;
    return mine[0]?.name ?? null;
  };
  /** What Open does with `key`, or null when it can do nothing there. */
  const openAction = (key: string | null): { hint: string; run: () => void } | null => {
    const target = key === null ? undefined : targetOf(key);
    if (plugin === undefined || target === undefined) return null;
    const name = installTargetLabel(
      agentDisplayName(target.agent),
      null,
      target.machine?.label ?? null,
    );
    const app = appOn(target.key);
    if (app !== null && props.onOpenApp !== undefined) {
      const openApp = props.onOpenApp;
      return {
        hint: S.plugins.market.openAppWith(name),
        run: () => openApp(locatedAppKey(target.agent.agentId, app, target.machine?.machineId)),
      };
    }
    if (props.onOpenChat === undefined) return null;
    const openChat = props.onOpenChat;
    return { hint: S.plugins.market.openChatWith(name), run: () => openChat(plugin, target) };
  };
  const opener = openAction(openKey());

  function manageLabel(): string {
    if (serverStep === "ask") return S.plugins.installModel.askAdmin;
    if (serverStep === "enable") {
      return shippedHybrid ? S.skills.install : S.plugins.installModel.enableModule;
    }
    if (agentContent) return S.plugins.installModel.installAgent;
    return serverStep === "done"
      ? S.plugins.marketServerInstalled
      : S.plugins.installModel.installServer;
  }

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

  /**
   * The card's actions: on the card their words show once it is wide (the glyph alone before
   * that). The detail splits them: its hero holds the main ones with their words, "Open" or
   * "Install on Agent" primary and first, then an admin's changes to the server; its footer bar
   * the export of the package.
   */
  const actions = (where: "card" | "hero" | "footer"): ReactNode[] => {
    const out: ReactNode[] = [];
    const words = where === "card" ? "wide" : "always";
    if (where === "footer") {
      // What any member may take away — the package itself.
      if (archiveUrl !== null) {
        out.push(
          <EntityCardAction
            key="export"
            glyph={ICONS.download}
            label={S.plugins.exportPlugin}
            name={`${S.plugins.exportPlugin} ${row.name}`}
            hint={S.plugins.exportPluginHint}
            words={words}
            onClick={() => void exportPlugin(archiveUrl)}
          />,
        );
      }
      return out;
    }
    // The one install control: the flow, on the server's step while the plugin is not there. A
    // member's, for a plugin of server modules alone, is held, saying why.
    const installWords = manageLabel();
    const held = !agentContent && serverStep === "held";
    const manage = (
      <EntityCardAction
        key="manage"
        {...(where === "hero" && opener === null ? { variant: "primary" as const } : {})}
        glyph={INSTALL_ICON}
        label={props.busy ? installStepWords(props.progress, props.stage, true) : installWords}
        name={`${installWords} ${row.name}`}
        // Under way, the step is said in words at every width: a spinner alone says nothing.
        words={props.busy ? "always" : words}
        busy={props.busy}
        disabled={props.blocked || held}
        {...(held ? { hint: S.plugins.installModel.adminOnly } : {})}
        onClick={() => setInstallOpen(true)}
      />
    );
    if (where === "hero") {
      if (opener !== null && plugin !== undefined) {
        out.push(
          <EntityCardAction
            key="open"
            variant="primary"
            glyph={ICONS.appWindow}
            label={S.plugins.openApp}
            name={`${S.plugins.openApp} ${plugin.name}`}
            hint={opener.hint}
            words={words}
            onClick={opener.run}
          />,
        );
      } else out.push(manage);
    }
    if (plugin !== undefined && behind.length > 0) {
      // Light (secondary): an update nudge, not the card's primary action. The last stop on the
      // plugins trail, so on the card it carries the dot itself, straddling the button's corner.
      out.push(
        <EntityCardAction
          key="update"
          variant="secondary"
          glyph={ICONS.rotateCw}
          label={S.plugins.updateOutdated(behind.length)}
          name={`${S.plugins.updateOutdated(behind.length)} ${plugin.name}`}
          words={words}
          dot={where === "card"}
          onClick={() => setPendingUpdate(behind)}
        />,
      );
    }
    // The detail's own Quick start section carries it there; the hero keeps to Open and Install.
    if (where === "card" && plugin !== undefined && libraryQuickStart(plugin) !== null) {
      out.push(
        <EntityCardAction
          key="quick"
          glyph={ICONS.paperPlane}
          label={S.skills.quickInvoke}
          name={`${S.skills.quickInvoke} ${plugin.name}`}
          hint={onAgent ? S.plugins.quickStartHint : S.plugins.quickStartAfterInstall}
          words={words}
          disabled={!props.canQuickStart}
          onClick={() => props.onQuickStart(plugin)}
        />,
      );
    }
    // In the hero it leads unless "Open" does.
    if (where === "card" || opener !== null) out.push(manage);
    const mod = row.module;
    // What changes the server itself is the detail's, an admin's: the package update, a shipped
    // module's enable and disable for this Project, and the uninstall from the server.
    if (where === "hero" && mod !== undefined && props.isAdmin) {
      const localInstall = props.showPackageUpdates ? mod.entry?.localInstall : undefined;
      const update = localInstall ? packageUpdate(mod.entry) : null;
      if (update !== null) {
        const label = S.plugins.updatePackageTo(update.to);
        out.push(
          <EntityCardAction
            key="package-update"
            variant="secondary"
            glyph={ICONS.rotateCw}
            label={label}
            name={`${label} ${row.name}`}
            words={words}
            busy={props.busy}
            disabled={props.blocked}
            onClick={() => props.onModuleApply(true, update.to)}
          />,
        );
      }
      if (builtIn && mod.state !== "none") {
        // A removal another Project still needs says why it cannot run, as its marked hint.
        const blockedWhy = mod.removeBlocked;
        const label = S.plugins.installModel.disableModule;
        out.push(
          <EntityCardAction
            key="module-remove"
            glyph={ICONS.server}
            label={label}
            name={`${label} ${row.name}`}
            {...(blockedWhy !== undefined ? { hint: blockedWhy } : {})}
            words={words}
            busy={props.busy}
            aria-describedby={mod.shared === true ? `${sharedId}-tag ${sharedId}-hint` : undefined}
            disabled={props.blocked || blockedWhy !== undefined}
            onClick={() => props.onModuleApply(false)}
          />,
        );
      }
    }
    // The package's removal from the server, a non-shipped one's: the page confirms it first,
    // naming the Agents that lose it.
    if (
      where === "hero" &&
      props.isAdmin &&
      onServer &&
      !builtIn &&
      props.onServerUninstall !== undefined
    ) {
      const label = S.plugins.installModel.uninstallServer;
      out.push(
        <EntityCardAction
          key="server-uninstall"
          glyph={ICONS.trash}
          label={label}
          name={`${label} ${row.name}`}
          words={words}
          disabled={props.busy || props.blocked}
          onClick={props.onServerUninstall}
        />,
      );
    }
    if (props.onRepair != null && row.module?.unsatisfied !== undefined) {
      out.push(
        <EntityCardAction
          key="repair"
          glyph={ICONS.sparkles}
          label={S.plugins.repair}
          name={`${S.plugins.repair} ${row.name}`}
          words={words}
          disabled={props.busy || props.blocked}
          onClick={props.onRepair}
        />,
      );
    }
    return out;
  };

  const cardActions = actions("card");
  const heroActions = actions("hero");
  const footerActions = actions("footer");
  const selected = props.selected === true;
  const tags = [
    // The curation's pick, first: a plain tag, no colour of its own.
    ...(selected ? [<PluginTag key="selected">{S.plugins.selected}</PluginTag>] : []),
    ...pluginTags(row, {
      categoryTitle: props.showCategory ? categoryTitle : undefined,
      sharedTagId: `${sharedId}-tag`,
    }),
  ];
  const cover = props.layout === "cover";
  // What the build cannot run of a server module: the row card's note line. The cover card has
  // none, so there the status's hover sentence carries it after its own.
  const note = rowNote(row);
  const meta = [
    version !== undefined && (
      <span key="version" className="shrink-0 font-mono">
        v{version}
      </span>
    ),
    props.pending === true ? (
      <Skeleton key="status" className={`h-3 shrink-0 ${cover ? "w-4" : "w-16"}`} />
    ) : cover ? (
      // The cover card's facts share their line with its controls: the status is its glyph,
      // its word and sentence on hover and for assistive technology.
      <PluginStatusMark
        key="status"
        status={status}
        hint={note === undefined ? hint : `${hint} ${note}`}
        wordless
      />
    ) : (
      <PluginStatusMark key="status" status={status} hint={hint} />
    ),
    usage !== null &&
      (props.pending === true ? (
        <Skeleton key="used-by" className={`h-3 shrink-0 ${cover ? "w-8" : "w-24"}`} />
      ) : cover ? (
        // Likewise the used-by count: the people glyph and the number, the sentence on hover.
        <PluginUsedByMark key="used-by" count={usage.usedBy.length} />
      ) : (
        <span key="used-by" className="min-w-0 truncate" data-testid="plugin-used-by">
          {S.plugins.usedByAgents(usage.usedBy.length)}
        </span>
      )),
  ];
  const quickStart = plugin === undefined ? null : libraryQuickStart(plugin);
  const publisher = rowDetails(row).author;
  /** What the guide's About page counts; unknown while a market package is not downloaded. */
  const guideAdds: GuideAdds | null =
    plugin !== undefined
      ? {
          skills: plugin.skills.length,
          apps: plugin.workbenches?.length ?? 0,
          tools: plugin.mcpServers.length,
          hooks: plugin.hooks.length,
          // The package says whether it runs a server module; an index row is no module.
          module: plugin.modules === true,
        }
      : contentsKnown && !preServerAgent
        ? { skills: 0, apps: 0, tools: 0, hooks: 0, module: row.module !== undefined }
        : null;
  /**
   * Whether the guide asks where to install: the plugin carries something for Agents, or nobody
   * has read it yet — most market packages do, and skipping the question would leave a plugin
   * with a workbench on the server and on no Agent, to be installed a second time.
   */
  const guideForAgents = agentContent || !contentsKnown;
  /** What the run's plan can know the package carries before it is downloaded. */
  const indexKeywords = row.module?.entry?.keywords ?? [];
  const guideContents = {
    modules:
      plugin !== undefined
        ? plugin.modules === true
        : (row.module?.entry?.offline?.modules ??
          (contentsKnown ? row.module !== undefined : null)),
    workbench:
      plugin !== undefined
        ? (plugin.workbenches?.length ?? 0) > 0
        : indexKeywords.includes("workbench") || indexKeywords.includes("workbenches")
          ? true
          : null,
  };
  /**
   * The location's 「新建空白 Agent」: the run creates it on this server, carrying the plugin, and
   * the page reads it into the list. Not for a plugin another machine installs, whose library
   * this server does not hold.
   */
  const blank = props.blankAgent;
  const newAgent =
    blank != null && props.projectId !== null && props.remoteInstall !== true
      ? {
          name: title,
          create: async (): Promise<string> => {
            const projectId = props.projectId!;
            const name = plugin?.name ?? row.name;
            let agent;
            try {
              agent = await createBlankAgent({
                projectId,
                plugin: name,
                title,
                library: blank.library,
                taken: targets.filter((t) => t.machine === null).map((t) => t.agent.agentId),
              });
            } catch (e) {
              throw new Error(api.apiErrorText(e));
            }
            await blank.onCreated(agent);
            recordInstall(projectId, name, [agent.agentId], Date.now());
            // This server's Agent: its install-target key is its id.
            return agent.agentId;
          },
        }
      : null;
  /** The guide's location: every Agent, whether it has the plugin, and why it may not. */
  const guideTargets: GuideTarget[] = targets.map((t) => ({
    key: t.key,
    agentId: t.agent.agentId,
    name: agentDisplayName(t.agent),
    machine: t.machine?.label ?? null,
    avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
    installed: usage?.usedBy.includes(t.key) ?? false,
    held: heldRow(t, props.unknown, props.failed)?.reason ?? null,
  }));
  /** The detail's 「已安装到」 rows: the Agents that carry the plugin. */
  const installedOnRows =
    plugin === undefined
      ? []
      : targets
          .filter((t) => usage?.usedBy.includes(t.key) === true)
          .map((t) => ({
            key: t.key,
            agentId: t.agent.agentId,
            name: agentDisplayName(t.agent),
            machine: t.machine?.label ?? null,
            avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
            outdated: behind.includes(t.key),
            mcp: pluginMcpState(plugin, installed.get(t.key)),
            held: heldRow(t, props.unknown, props.failed)?.reason ?? null,
          }));
  const dialogs = (
    <>
      {row.module?.shared === true && (
        <span id={`${sharedId}-hint`} className="sr-only">
          {S.plugins.sharedHint}
        </span>
      )}

      {detailOpen && (
        <PluginDetailModal
          machineId={row.origin?.machineId}
          row={row}
          head={{
            status: <PluginStatusMark status={status} hint={hint} />,
            categoryTitle,
            usedBy: usage === null ? null : usage.usedBy.length,
          }}
          art={props.art ?? null}
          selected={selected}
          {...(heroActions.length > 0 ? { actions: <>{heroActions}</> } : {})}
          quickStart={
            plugin === undefined || quickStart === null
              ? null
              : {
                  item: quickStart,
                  onStart: () => props.onQuickStart(plugin),
                  disabled: !props.canQuickStart,
                }
          }
          openWorkbench={openWorkbench}
          {...(plugin !== undefined && agentInstallable(plugin)
            ? {
                afterAbout: (
                  <InstalledOnSection
                    rows={installedOnRows}
                    isOwner={props.isOwner}
                    {...(!props.blocked ? { onInstall: () => setInstallOpen(true) } : {})}
                    onUpdate={(key) => setPendingUpdate([key])}
                    onSetUp={(key) => setSetUpAgent(key)}
                    onUninstall={(key) => setPendingUninstall(key)}
                  />
                ),
              }
            : {})}
          footer={footerActions.length > 0 ? <>{footerActions}</> : null}
          onClose={() => setDetailOpen(false)}
        />
      )}
      {(installOpen || guideRunning) && (
        <InstallGuide
          open={installOpen}
          title={title}
          icon={
            <SkillTile
              {...marketIcons(row, props.art)}
              name={rowPackage(row) ?? row.name}
              fallback={ICONS.puzzle}
              size={GUIDE_ICON_PX}
              glyph={32}
            />
          }
          iconSize={GUIDE_ICON_PX}
          {...(description !== S.plugins.noDescription && description !== S.plugins.shippedNoEntry
            ? { description }
            : {})}
          {...(version !== undefined ? { version } : {})}
          {...(publisher !== undefined ? { publisher } : {})}
          {...(row.origin?.label ? { machineLabel: row.origin.label } : {})}
          source={<PluginSourceLine source={pluginSource(row)} />}
          adds={guideAdds}
          forAgents={guideForAgents}
          contents={guideContents}
          server={serverStep}
          {...(shippedHybrid
            ? {
                agentPackageAvailable: true,
                moduleStatus:
                  row.module?.state === "none" ? S.plugins.installModel.projectServiceOff : hint,
              }
            : serverStep === "unavailable"
              ? { moduleStatus: hint }
              : {})}
          remote={props.remoteInstall === true}
          busy={props.busy}
          blocked={props.blocked}
          progress={props.progress ?? null}
          stage={props.stage ?? null}
          failure={props.failure ?? null}
          serverLog={props.serverLog ?? []}
          onOpenSources={props.onOpenSources}
          onConfigureWithAi={props.onConfigureWithAi}
          onImportFile={props.isAdmin ? props.onImportFile : undefined}
          onServer={() => props.onInstallServer?.()}
          serverRun={props.serverRun ?? null}
          {...(props.onCancelServer !== undefined ? { cancelServer: props.onCancelServer } : {})}
          removeFrom={removeFrom}
          deleteAgent={deleteCreatedAgent}
          {...(props.onRemoveFromLibrary !== undefined
            ? { removeFromLibrary: props.onRemoveFromLibrary }
            : {})}
          onAsk={() => props.onAskAdmin?.() ?? Promise.resolve()}
          libraryReady={plugin !== undefined}
          locating={props.locating === true}
          {...(props.onRefreshLibrary !== undefined
            ? { refreshLibrary: props.onRefreshLibrary }
            : {})}
          targets={guideTargets}
          initialLocation={defaultLocation(
            props.projectId === null
              ? { plugins: {}, last: null }
              : readInstallHistory(props.projectId),
            guideTargets.filter((t) => !t.installed && t.held === null).map((t) => t.key),
            currentId,
            targets.find((t) => t.machine === null && t.agent.agentId === DEFAULT_AGENT_ID)?.key,
          )}
          newAgent={newAgent}
          disclosure={(keys) =>
            plugin !== undefined &&
            keys.some((key) => installNeedsConfirm(plugin, installed.get(key))) ? (
              <StdioInstallBody plugin={plugin} machine={machineOf(keys)} />
            ) : null
          }
          addTo={(key) =>
            plugin === undefined
              ? Promise.resolve(S.plugins.run.libraryTimeout)
              : addTo(key, plugin)
          }
          prepareApps={prepareApps}
          onOpenPlugin={
            guideForAgents
              ? (added: readonly string[]) => {
                  const action = openAction(openKey(added));
                  if (action === null) return;
                  closeInstall();
                  action.run();
                }
              : null
          }
          onRunningChange={setGuideRunning}
          onClose={closeInstall}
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
        <UninstallRunDialog
          title={title}
          icon={
            <SkillTile
              {...marketIcons(row, props.art)}
              name={rowPackage(row) ?? row.name}
              fallback={ICONS.puzzle}
              size={FLOW_ICON_PX}
              glyph={24}
            />
          }
          iconSize={FLOW_ICON_PX}
          confirmLabel={S.skills.uninstall}
          plan={() => uninstallSteps(pendingUninstall, plugin)}
          onClose={() => {
            setPendingUninstall(null);
            libraryReload.current?.();
            libraryReload.current = null;
          }}
          body={
            <>
              <p>
                {S.plugins.uninstallConfirmBody(
                  title,
                  nameOf(pendingUninstall),
                  plugin.mcpServers.length > 0,
                )}
                {/* No data folder measured: the workbenches' going, and their data's staying, in words. */}
                {(plugin.workbenches?.length ?? 0) > 0 &&
                  Array.isArray(keptData) &&
                  keptData.length === 0 &&
                  ` ${S.plugins.uninstallWorkbenchRecords}`}
              </p>
              {(plugin.workbenches?.length ?? 0) > 0 && (
                <KeptPluginData
                  folders={keptData === "legacy" ? [] : keptData}
                  legacy={keptData === "legacy"}
                  deleteData={deleteData}
                  onDeleteData={setDeleteData}
                />
              )}
              {libraryAllowed && (
                <Checkbox
                  size="sm"
                  className="w-full"
                  checked={alsoLibrary}
                  onChange={setAlsoLibrary}
                  label={S.plugins.uninstallRun.alsoLibrary}
                  hint={S.plugins.uninstallRun.alsoLibraryHint}
                />
              )}
            </>
          }
        />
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

  if (props.surface === "none") return dialogs;
  if (props.marketCard) {
    // One action, by state (market-action.ts): Install opens the guide, Open opens the plugin with
    // the Agent that most recently installed it; everything else lives in the detail.
    // A member asks an admin from the guide; only a package nobody can ask for is held.
    const memberHeld = !props.isAdmin && !agentContent && serverStep === "held";
    const state = marketAction({
      pending: props.pending === true,
      busy: props.busy,
      agentContent,
      usedBy: usage?.usedBy.length ?? 0,
      moduleRunning:
        row.module !== undefined &&
        (row.module.state === "active" || row.module.state === "pending"),
      memberHeld: memberHeld || serverStep === "unavailable",
    });
    const openGuide = () => {
      if (props.batchMode && props.onToggleBatchSelect) props.onToggleBatchSelect();
      else setInstallOpen(true);
    };
    const batch = props.batchMode === true && props.onToggleBatchSelect !== undefined;
    /** The action as words, whether it acts, and what it does. */
    const main: {
      kind: string;
      label: string;
      disabled: boolean;
      hint?: string;
      onClick: () => void;
    } = batch
      ? {
          kind: "batch",
          label: props.batchSelected
            ? `✓ ${S.plugins.installModel.batch.selectedCount(1)}`
            : S.plugins.installModel.batch.selectMode,
          disabled: false,
          onClick: openGuide,
        }
      : state.kind === "busy"
        ? {
            kind: "busy",
            label: installStepWords(props.progress, props.stage, true),
            disabled: false,
            onClick: () => setInstallOpen(true),
          }
        : state.kind === "open"
          ? {
              kind: "open",
              label: S.plugins.openApp,
              disabled: opener === null,
              ...(opener !== null ? { hint: opener.hint } : {}),
              onClick: () => opener?.run(),
            }
          : state.kind === "install"
            ? {
                kind: "install",
                label: S.skills.install,
                disabled: state.held || (props.blocked && !props.busy),
                ...(state.held ? { hint: S.plugins.installModel.adminOnly } : {}),
                onClick: openGuide,
              }
            : {
                kind: state.kind,
                label: S.plugins.market.installed,
                disabled: true,
                onClick: () => undefined,
              };
    const named =
      main.kind === "open"
        ? S.plugins.market.openNamed(title)
        : main.kind === "install"
          ? S.plugins.market.installNamed(title)
          : `${main.label} · ${title}`;
    const actionNode =
      state.kind === "pending" && !batch ? (
        <Skeleton className="h-6 w-16 shrink-0 rounded-control" />
      ) : state.kind === "installed" && !batch ? (
        <StoreRowState>{S.plugins.market.installed}</StoreRowState>
      ) : (
        <div className="flex flex-col items-stretch gap-1">
          <StoreRowAction
            data-market-action={main.kind}
            aria-label={named}
            disabled={main.disabled}
            {...(main.kind === "busy" ? { "aria-busy": true } : {})}
            {...(main.hint !== undefined
              ? { title: main.hint, "data-tooltip-extra": true as const }
              : {})}
            onClick={main.onClick}
          >
            {main.label}
          </StoreRowAction>
          {state.kind === "busy" && !batch && compactProgress}
        </div>
      );
    /** The quiet line under the description: version, who uses it, where it comes from. */
    const metaWords = [
      version !== undefined ? `v${version}` : null,
      usage !== null && props.pending !== true && usage.usedBy.length > 0
        ? S.plugins.usedByAgents(usage.usedBy.length)
        : null,
      behind.length > 0 ? S.plugins.market.updatable : null,
      row.module?.unsatisfied !== undefined ? S.plugins.market.cannotRunHere : null,
      row.origin?.label ? S.chat.machineTag(row.origin.label) : null,
    ].filter((w): w is string => w !== null);
    // `note`: why this build cannot run it, on hover; the detail says it in full.
    if (cover) {
      return (
        <>
          <MarketPluginCard
            name={row.name}
            version={version}
            title={title}
            description={description}
            origin={row.origin?.label}
            detailsLabel={title}
            cover={<PluginCover row={row} art={props.art ?? null} />}
            onOpen={() => setDetailOpen(true)}
            action={{
              label: main.label,
              disabled: state.kind === "pending" || main.disabled,
              ...(main.hint !== undefined ? { hint: main.hint } : {}),
              progress: compactProgress,
              onClick: main.onClick,
            }}
          />
          {dialogs}
        </>
      );
    }
    return (
      <>
        <StoreRow
          data-plugin={row.name}
          icon={
            <SkillTile
              {...marketIcons(row, props.art)}
              name={rowPackage(row) ?? row.name}
              fallback={ICONS.puzzle}
              size={STORE_ROW_ICON_PX}
              glyph={24}
            />
          }
          title={title}
          description={description}
          {...(metaWords.length > 0
            ? {
                meta:
                  note === undefined ? (
                    metaWords.join(" · ")
                  ) : (
                    <span data-tooltip={note}>{metaWords.join(" · ")}</span>
                  ),
              }
            : {})}
          action={actionNode}
          onOpen={() => setDetailOpen(true)}
        />
        {dialogs}
      </>
    );
  }
  if (cover) {
    return (
      <CoverCard
        // Its own container: the actions' words show only on a card wider than any grid gives
        // one, so on the cover card they are glyphs, their words in the hint.
        className="@container"
        data-plugin={row.name}
        cover={<PluginCover row={row} art={props.art ?? null} />}
        title={title}
        titleHint={row.module?.specifier ?? row.name}
        description={description}
        tags={tags}
        meta={<MetaLine>{meta}</MetaLine>}
        actions={cardActions}
        onOpen={() => setDetailOpen(true)}
      >
        {dialogs}
      </CoverCard>
    );
  }
  return (
    <EntityCard
      {...(props.framed !== undefined ? { framed: props.framed } : {})}
      data-plugin={row.name}
      lead={
        <SkillTile
          {...marketIcons(row, props.art)}
          name={rowPackage(row) ?? row.name}
          fallback={ICONS.puzzle}
          size={36}
          glyph={20}
        />
      }
      // The package's display name, else the plugin's name (its id), set in the UI font as a
      // title; monospace is kept for what is code — the specifier on hover, the version.
      title={title}
      titleHint={row.module?.specifier ?? row.name}
      description={description}
      {...(props.failure != null
        ? {
            note: (
              <InstallFailureNote
                failure={props.failure.failure}
                onOpenSources={props.onOpenSources}
                onConfigureWithAi={props.onConfigureWithAi}
                onImportFile={props.isAdmin ? props.onImportFile : undefined}
                onDismiss={props.onDismissFailure}
              />
            ),
          }
        : note !== undefined
          ? { note }
          : {})}
      meta={meta}
      tags={tags}
      actions={cardActions}
      onOpen={() => setDetailOpen(true)}
      onBodyClick={cardBodyClick(() => setDetailOpen(true))}
    >
      {dialogs}
    </EntityCard>
  );
}

/** Why a target's row cannot act right now, or null when it can (the guide's location page and the detail's 「已安装到」). */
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
