/**
 * One plugin's card — every plugin wears the same one, a library plugin of Skills and hooks and
 * a server module such as an Agent Sandbox backend alike, in one of two layouts:
 *
 * - `cover`, the market's grid (the kit's `EntityCard`, upright): the plugin's cover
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
 * - `row` (the default), for a list with no room for covers: the kit's `EntityCard`, a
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
 *   which writes those values into the Agent's vault. The list's first row, 「新建空白 Agent」,
 *   opens the Create agent dialog over it, prefilled with the plugin (blank-agent.tsx); the new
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
 * The card and its facts line are the kit's (`EntityCard`, `MetaLine`); its buttons are
 * {@link CardAction}, the status mark plugin-marks.tsx's; this module fills them for one plugin and
 * owns its dialogs.
 */
import { useId, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import {
  AppWindowIcon,
  DownloadIcon,
  PenLineIcon,
  RotateCwIcon,
  SendIcon,
  ServerIcon,
  SparklesIcon,
  SquareTerminalIcon,
  TriangleAlertIcon,
} from "lucide-react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type {
  PluginArt,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardFooter,
  EntityCardTitle,
  MetaLine,
  MetaLineItem,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { avatarInitial } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  useAgentAvatarSrc,
  S,
  apiUrl,
  cardBodyClick,
  locatedAppKey,
  downloadArchive,
  useLocale,
  agentDisplayName,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { packageUpdate } from "./plugin-package-update";
import { MarketPluginCard } from "./plugin-market-card";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { installPlan, installStepWords } from "./install-progress";
import {
  InstallFailureNote,
  InstallFlow,
  type InstallFailure,
  type ServerStep,
} from "./plugin-install-flow";
import { PluginCover, PluginTile } from "./plugin-cover";
import { PluginDetailModal, moduleOnThisServer } from "./plugin-detail";
import type { PluginRow } from "./plugin-groups";
import { McpServerMarks, McpSetUpModal, StdioInstallBody } from "./plugin-mcp";
import {
  PluginStatusMark,
  PluginTag,
  PluginUsedByMark,
  pluginTags,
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
import { BlankAgentDialog, BlankAgentRow, type BlankAgentSource } from "./blank-agent";

/** The same target names the selected action and its confirmation. */
function installTargetLabel(name: string, id: string | null, machine: string | null): string {
  const label = id === null ? name : `${name} (${id})`;
  return machine === null ? label : `${label} ${S.chat.machineTag(machine)}`;
}

/** The install control's icon: the arrow landing in its tray. */
const INSTALL_ICON = DownloadIcon;

type Glyph = ComponentType<ComponentProps<"svg">>;

/**
 * A button that may carry a sentence on hover: the kit's `Tooltip` around it, and the sentence
 * as its accessible description too. A disabled one with a hint keeps the pointer, so the reason
 * it is held still shows.
 */
function HintButton({
  hint,
  ...props
}: ComponentProps<typeof Button> & { hint?: string | undefined }) {
  if (hint === undefined) return <Button {...props} />;
  const button = <Button {...props} focusableWhenDisabled aria-description={hint} />;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/**
 * One of a card's controls, or of its detail's hero and footer: a small button with a glyph and
 * its word. On a card the word shows once the card is wide (`words="wide"`), the glyph alone
 * before that, the word then its tooltip and in its accessible name; `words="always"` shows it at
 * every width. A `hint` says what the word does not. `busy` swaps the glyph for the spinner and
 * holds the button (`aria-busy`); `dot` hangs the update dot on its corner — the last stop on an
 * update trail.
 */
function CardAction({
  glyph: Icon,
  label,
  name,
  hint,
  words = "wide",
  variant = "secondary",
  busy = false,
  dot = false,
  disabled,
  className,
  ...rest
}: Omit<ComponentProps<typeof Button>, "children" | "variant" | "title"> & {
  glyph: Glyph;
  /** The word: shown as `words` says, and the tooltip while it is not. */
  label: string;
  /** The accessible name when it says more than the word ("Install charts"). */
  name?: string;
  /** A hover sentence that says what the word does not. */
  hint?: string;
  words?: "wide" | "always";
  variant?: "primary" | "secondary";
  busy?: boolean;
  dot?: boolean;
}) {
  return (
    <HintButton
      size="sm"
      variant={variant === "primary" ? "default" : "outline"}
      className={cn("shrink-0", dot && "relative", className)}
      aria-label={name ?? label}
      hint={hint ?? (words === "wide" ? label : undefined)}
      {...(busy ? { "aria-busy": true } : {})}
      disabled={disabled === true || busy}
      {...rest}
    >
      {busy ? <Spinner /> : <Icon />}
      {words === "wide" ? (
        <span className="hidden @3xl/entity-card:inline">{label}</span>
      ) : (
        <span>{label}</span>
      )}
      {dot && (
        <span
          aria-hidden
          data-update-dot
          className="absolute end-0.5 top-0.5 size-2 translate-x-1/2 -translate-y-1/2 rounded-full bg-info"
        />
      )}
    </HintButton>
  );
}
/** The plugin's icon in the install flow's head, in px. */
const FLOW_ICON_PX = 44;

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

export interface PluginCardProps {
  /** `row` (default): the icon tile beside the words. `cover`: the market's cover card. */
  layout?: "row" | "cover";
  /** `none` draws no card, only its dialogs: a detail opened by a link to a hidden card. */
  surface?: "card" | "none";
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
  /** The install flow's 「新建空白 Agent」 row (blank-agent.tsx); absent, the list has none. */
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
  /** Another row's is: one at a time, so this one is held rather than queued. */
  blocked: boolean;
  /** The last server install of this row failed: why, and where it stopped. */
  failure?: InstallFailure | null;
  /** A server install of this row is written for another machine, which fetches it itself. */
  remoteInstall?: boolean;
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
  onInstallServer?: () => void;
  /** Asks an admin to install it on the server (a member). */
  onAskAdmin?: () => Promise<void>;
  /** Uninstalls it from the server (an admin; the page confirms first, naming who loses it). */
  onServerUninstall?: () => void;
  onQuickStart: (plugin: PluginItem) => void;
  /** `key` names an install target (see {@link InstallTarget}). */
  onToggleInstall: (key: string, plugin: PluginItem, on: boolean) => Promise<boolean>;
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
  // The install flow: the server first when the plugin is not there, then the Agents.
  const [installOpen, setInstallOpen] = useState(false);
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(null);
  // The Create agent dialog over the flow's Agent list, opened by its first row.
  const [blankOpen, setBlankOpen] = useState(false);
  // The targets the plugin was added to since the flow opened: what its last step reports.
  const [addedKeys, setAddedKeys] = useState<readonly string[]>([]);
  const closeInstall = () => {
    setInstallOpen(false);
    setSelectedTargetKey(null);
    setBlankOpen(false);
    setAddedKeys([]);
  };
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
  const selectedTarget =
    targets.find((target) => target.key === selectedTargetKey) ??
    targets.find((target) => target.key === currentId) ??
    targets[0];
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
  /** Adds the plugin to a target; the flow's last step names the ones that took it. */
  const addTo = async (key: string, item: PluginItem) => {
    if (await props.onToggleInstall(key, item, true)) {
      setAddedKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
      const onboarding = onboardingWorkbench(item);
      const target = targetOf(key);
      if (
        onboarding !== null &&
        props.onOpenApp !== undefined &&
        target !== undefined &&
        target.machine?.live !== false
      ) {
        closeInstall();
        props.onOpenApp(locatedAppKey(target.agent.agentId, onboarding, target.machine?.machineId));
      }
    }
  };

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
  const [firstOpen] = openWorkbench.values();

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
          <CardAction
            key="export"
            glyph={DownloadIcon}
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
      <CardAction
        key="manage"
        {...(where === "hero" && firstOpen === undefined ? { variant: "primary" as const } : {})}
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
      if (firstOpen !== undefined && plugin !== undefined) {
        out.push(
          <CardAction
            key="open"
            variant="primary"
            glyph={AppWindowIcon}
            label={S.plugins.openApp}
            name={`${S.plugins.openApp} ${plugin.name}`}
            hint={S.plugins.openAppHint}
            words={words}
            onClick={firstOpen}
          />,
        );
      } else out.push(manage);
    }
    if (plugin !== undefined && behind.length > 0) {
      // Light (secondary): an update nudge, not the card's primary action. The last stop on the
      // plugins trail, so on the card it carries the dot itself, straddling the button's corner.
      out.push(
        <CardAction
          key="update"
          variant="secondary"
          glyph={RotateCwIcon}
          label={S.plugins.updateOutdated(behind.length)}
          name={`${S.plugins.updateOutdated(behind.length)} ${plugin.name}`}
          words={words}
          dot={where === "card"}
          onClick={() => setPendingUpdate(behind)}
        />,
      );
    }
    if (plugin !== undefined && libraryQuickStart(plugin) !== null) {
      out.push(
        <CardAction
          key="quick"
          glyph={SendIcon}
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
    if (where === "card" || firstOpen !== undefined) out.push(manage);
    const mod = row.module;
    // What changes the server itself is the detail's, an admin's: the package update, a shipped
    // module's enable and disable for this Project, and the uninstall from the server.
    if (where === "hero" && mod !== undefined && props.isAdmin) {
      const localInstall = props.showPackageUpdates ? mod.entry?.localInstall : undefined;
      const update = localInstall ? packageUpdate(mod.entry) : null;
      if (update !== null) {
        const label = S.plugins.updatePackageTo(update.to);
        out.push(
          <CardAction
            key="package-update"
            variant="secondary"
            glyph={RotateCwIcon}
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
          <CardAction
            key="module-remove"
            glyph={ServerIcon}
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
    if (props.onRepair != null && row.module?.unsatisfied !== undefined) {
      out.push(
        <CardAction
          key="repair"
          glyph={SparklesIcon}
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
      <span key="version" className="font-mono">
        v{version}
      </span>
    ),
    props.pending === true ? (
      <Skeleton key="status" className={`h-3 ${cover ? "w-4" : "w-16"}`} />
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
        <Skeleton key="used-by" className={`h-3 ${cover ? "w-8" : "w-24"}`} />
      ) : cover ? (
        // Likewise the used-by count: the people glyph and the number, the sentence on hover.
        <PluginUsedByMark key="used-by" count={usage.usedBy.length} />
      ) : (
        <span key="used-by" data-testid="plugin-used-by">
          {S.plugins.usedByAgents(usage.usedBy.length)}
        </span>
      )),
  ];
  const quickStart = plugin === undefined ? null : libraryQuickStart(plugin);
  /** What the finished install flow offers first: the plugin's app, else its example. */
  const flowNext = () => {
    if (firstOpen !== undefined) {
      return {
        label: S.plugins.openApp,
        onClick: () => {
          closeInstall();
          firstOpen();
        },
      };
    }
    if (plugin !== undefined && quickStart !== null && onAgent && props.canQuickStart) {
      return {
        label: S.plugins.quickAction,
        onClick: () => {
          closeInstall();
          props.onQuickStart(plugin);
        },
      };
    }
    return null;
  };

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
          footer={footerActions.length > 0 ? <>{footerActions}</> : null}
          onClose={() => setDetailOpen(false)}
        />
      )}
      {installOpen && (
        <InstallFlow
          title={title}
          icon={<PluginTile row={row} size={FLOW_ICON_PX} glyph={24} />}
          iconSize={FLOW_ICON_PX}
          {...(description !== S.plugins.noDescription && description !== S.plugins.shippedNoEntry
            ? { description }
            : {})}
          {...(version !== undefined ? { version } : {})}
          steps={agentContent ? 2 : 1}
          plan={plan}
          remote={props.remoteInstall === true}
          added={addedKeys.map(nameOf)}
          next={flowNext()}
          contentsKnown={contentsKnown}
          server={serverStep}
          {...(shippedHybrid
            ? {
                agentPackageAvailable: true,
                moduleStatus:
                  row.module?.state === "none" ? S.plugins.installModel.projectServiceOff : hint,
              }
            : {})}
          {...(row.origin?.label ? { machineLabel: row.origin.label } : {})}
          {...(onServer && props.isAdmin && props.onServerUninstall
            ? { onRemoveServer: props.onServerUninstall }
            : {})}
          busy={props.busy}
          blocked={props.blocked}
          progress={props.progress ?? null}
          stage={props.stage ?? null}
          failure={props.failure ?? null}
          {...(props.onDismissFailure !== undefined
            ? { onDismissFailure: props.onDismissFailure }
            : {})}
          {...(props.onOpenSources !== undefined ? { onOpenSources: props.onOpenSources } : {})}
          {...(props.onConfigureWithAi !== undefined
            ? { onConfigureWithAi: props.onConfigureWithAi }
            : {})}
          {...(props.isAdmin && props.onImportFile !== undefined
            ? { onImportFile: props.onImportFile }
            : {})}
          onServer={() => props.onInstallServer?.()}
          onAsk={() => props.onAskAdmin?.() ?? Promise.resolve()}
          agents={
            plugin === undefined ? null : (
              <>
                {props.blankAgent != null && (
                  <BlankAgentRow
                    disabled={props.projectId === null}
                    onOpen={() => setBlankOpen(true)}
                  />
                )}
                <div
                  role="radiogroup"
                  aria-label={S.plugins.installModel.chooseAgent}
                  className="divide-y divide-border rounded-lg border border-border"
                >
                  {targets.length === 0 && (
                    <p className="px-3 py-1.5 text-xs text-muted-foreground">{S.common.loading}</p>
                  )}
                  {targets.map((t) => (
                    <InstallRow
                      key={t.key}
                      agentId={t.agent.agentId}
                      radioGroup={sharedId}
                      targetKey={t.key}
                      selected={selectedTarget?.key === t.key}
                      onSelect={() => setSelectedTargetKey(t.key)}
                      onDone={closeInstall}
                      name={agentDisplayName(t.agent)}
                      showId={duplicateNames.has(agentDisplayName(t.agent))}
                      avatarSrc={avatarSrc(t.agent.agentId, t.machine?.machineId ?? null)}
                      machine={t.machine?.label ?? null}
                      installed={usage?.usedBy.includes(t.key) ?? false}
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
              </>
            )
          }
          onClose={closeInstall}
        />
      )}
      {/* A sibling of the list's dialog rather than inside it, so the list's panel never handles
          the create dialog's keys; opened later, it sits on top and takes the first Escape. */}
      {plugin !== undefined && installOpen && blankOpen && props.blankAgent != null && (
        <BlankAgentDialog
          plugin={plugin}
          title={title}
          projectId={props.projectId}
          source={props.blankAgent}
          onClose={() => setBlankOpen(false)}
        />
      )}
      {plugin !== undefined && pendingUpdate !== null && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open && !updating) setPendingUpdate(null);
          }}
        >
          {/* Wide enough for a Skill's name beside its `old → new` versions, read whole. */}
          <AlertDialogContent className="sm:max-w-lg">
            <AlertDialogHeader>
              <AlertDialogMedia>
                <PenLineIcon />
              </AlertDialogMedia>
              {/* Headerless, as every confirm here: the body says it; the title names the dialog. */}
              <AlertDialogTitle className="sr-only">
                {S.plugins.updateConfirmTitle(title)}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {S.plugins.updateConfirmWarning(title)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="min-w-0 space-y-3">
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
            <AlertDialogFooter>
              <AlertDialogCancel disabled={updating}>{S.common.cancel}</AlertDialogCancel>
              <AlertDialogAction disabled={updating} onClick={() => void confirmUpdate()}>
                {updating && <Spinner />}
                {S.skills.updateAction}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {plugin !== undefined && pendingUninstall !== null && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingUninstall(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogMedia className="text-destructive">
                <TriangleAlertIcon />
              </AlertDialogMedia>
              {/* Headerless, as every confirm here: the body says it; the title names the dialog. */}
              <AlertDialogTitle className="sr-only">
                {S.plugins.uninstallConfirmTitle(title)}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {S.plugins.uninstallConfirmBody(
                  title,
                  nameOf(pendingUninstall),
                  plugin.mcpServers.length > 0,
                )}
                {(plugin.workbenches?.length ?? 0) > 0 && ` ${S.plugins.uninstallWorkbenchRecords}`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  const key = pendingUninstall;
                  setPendingUninstall(null);
                  void props.onToggleInstall(key, plugin, false);
                }}
              >
                {S.skills.uninstall}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {plugin !== undefined && pendingStdio !== null && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingStdio(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogMedia>
                <SquareTerminalIcon />
              </AlertDialogMedia>
              {/* The body leads with the question itself: the title names it for the dialog. */}
              <AlertDialogTitle className="sr-only">
                {S.plugins.installStdioTitle(title, nameOf(pendingStdio))}
              </AlertDialogTitle>
            </AlertDialogHeader>
            <div className="min-w-0">
              <StdioInstallBody
                plugin={plugin}
                lead={S.plugins.installStdioTitle(title, nameOf(pendingStdio))}
                machine={machineOf([pendingStdio])}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const key = pendingStdio;
                  setPendingStdio(null);
                  void addTo(key, plugin);
                }}
              >
                {S.skills.install}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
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
    const mod = row.module;
    const local = props.showPackageUpdates ? mod?.entry?.localInstall : undefined;
    const release = local ? packageUpdate(mod?.entry) : null;
    const downloadUpdate = release !== null && props.isAdmin;
    const agentPackage = plugin !== undefined && agentInstallable(plugin);
    const updateAgents = behind.filter((key) => !usage?.lastSeen?.includes(key));
    const download = !agentPackage && mod?.state === "none" && !local?.libraryOnly;
    // How many Agents carry it, across the Project: the install action's one state. Installed
    // anywhere, it is that count; installed nowhere, it is Install. Either opens the install
    // flow — on the server's step while the plugin is not there, else on the Agents', where the
    // Agents still without it (the current one too) are one click away. The action is one line
    // and names one state, never Install beside a count. Until this server has said what its own
    // Agents hold, it is Install, held: a count of the machines' Agents alone is one the first
    // answer would overturn.
    const count = props.pending === true ? 0 : (usage?.usedBy.length ?? 0);
    const serverInstalled = mod?.state === "active" || mod?.state === "pending";
    const badgeVersion = local?.version ?? version;
    const installLabel = () => {
      if (props.busy) return installStepWords(props.progress, props.stage, true);
      // The badge keeps the local version. Name the destination only when it differs.
      if (downloadUpdate) return S.plugins.updatePackageTo(release.to);
      if (updateAgents.length > 0) return S.skills.updateAction;
      if (shippedHybrid && serverStep === "enable") return S.skills.install;
      if (shippedHybrid && serverStep === "unavailable") return S.plugins.status[status];
      if (agentPackage) return count > 0 ? S.plugins.marketAgentInstalls(count) : S.skills.install;
      if (serverInstalled) return S.plugins.marketServerInstalled;
      if (mod && mod.state !== "none" && !agentPackage) return S.plugins.status[status];
      return S.skills.install;
    };
    const action = installLabel();
    /** A member cannot act on the server: a package update, or a server module not here yet. */
    const memberHeld = !props.isAdmin && (downloadUpdate || (download && serverStep === "held"));
    const needAgent =
      !props.canQuickStart || (currentId !== undefined && props.unknown?.has(currentId));
    return (
      <>
        <MarketPluginCard
          layout={cover ? "cover" : "row"}
          name={row.name}
          version={badgeVersion}
          title={title}
          description={description}
          origin={row.origin?.label}
          detailsLabel={title}
          cover={<PluginCover row={row} art={props.art ?? null} />}
          icon={<PluginTile row={row} />}
          onOpen={() => {
            if (props.batchMode && props.onToggleBatchSelect) props.onToggleBatchSelect();
            else setDetailOpen(true);
          }}
          install={{
            label:
              props.batchMode && props.onToggleBatchSelect
                ? props.batchSelected
                  ? `✓ ${S.plugins.installModel.batch.selectedCount(1)}`
                  : S.plugins.installModel.batch.selectMode
                : action,
            progress: compactProgress,
            // While its own server install runs it stays live: it reopens the flow to watch.
            disabled:
              props.batchMode && props.onToggleBatchSelect
                ? false
                : props.pending === true || (props.blocked && !props.busy) || memberHeld,
            ...(memberHeld && !props.batchMode ? { hint: S.plugins.installModel.adminOnly } : {}),
            onClick: () => {
              if (props.batchMode && props.onToggleBatchSelect) {
                props.onToggleBatchSelect();
                return;
              }
              if (downloadUpdate) props.onModuleApply(true, release.to);
              else if (updateAgents.length > 0 && !props.busy) setPendingUpdate(updateAgents);
              else setInstallOpen(true);
            },
          }}
          quick={{
            label: S.plugins.quickAction,
            hint:
              plugin === undefined
                ? S.plugins.quickStartAfterInstall
                : quickStart === null
                  ? S.plugins.noQuickAction
                  : onAgent
                    ? S.plugins.quickStartHint
                    : S.plugins.quickStartAfterInstall,
            disabled: needAgent === true || !onAgent || quickStart === null,
            onClick: () => {
              if (plugin && onAgent && quickStart) props.onQuickStart(plugin);
            },
          }}
        />
        {dialogs}
      </>
    );
  }
  const open = () => setDetailOpen(true);
  // The package's display name, else the plugin's name (its id), set in the UI font as a title;
  // monospace is kept for what is code — the specifier on hover, the version.
  const titleLine = (
    <Tooltip>
      <TooltipTrigger
        render={
          <EntityCardTitle
            render={<span />}
            className={cn("max-w-full", cover ? "text-base" : "text-sm")}
          />
        }
      >
        {title}
      </TooltipTrigger>
      <TooltipContent className="font-mono">{row.module?.specifier ?? row.name}</TooltipContent>
    </Tooltip>
  );
  const facts = (
    <MetaLine className="text-xs text-muted-foreground">
      {meta.filter(Boolean).map((item, i) => (
        <MetaLineItem key={i}>{item}</MetaLineItem>
      ))}
    </MetaLine>
  );
  const tagLine = tags.length > 0 && (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">{tags}</div>
  );
  if (cover) {
    return (
      <EntityCard
        orientation="vertical"
        data-plugin={row.name}
        className="gap-0 overflow-hidden p-0 hover:ring-foreground/20"
      >
        <button
          type="button"
          onClick={open}
          className="flex min-w-0 flex-1 flex-col text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <PluginCover row={row} art={props.art ?? null} />
          <span className="flex min-w-0 flex-col gap-1 px-4 pt-3.5">
            {titleLine}
            <span className="line-clamp-2 min-h-[2.9em] text-xs leading-5 text-muted-foreground">
              {description}
            </span>
          </span>
        </button>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3.5 pt-2.5 pb-3">
          {tagLine && <div className="col-span-full">{tagLine}</div>}
          {facts}
          {/* The actions' words show only on a card wider than any grid gives one, so on the
              cover card they are glyphs, their words in the hint. */}
          <EntityCardActions className="gap-1">{cardActions}</EntityCardActions>
        </div>
        {dialogs}
      </EntityCard>
    );
  }
  return (
    <EntityCard
      data-plugin={row.name}
      onClick={cardBodyClick(open)}
      className={cn(
        "cursor-pointer items-center hover:bg-muted/60",
        props.framed === false && "bg-transparent ring-0",
      )}
    >
      <EntityCardContent>
        <button
          type="button"
          onClick={open}
          className="flex w-full min-w-0 items-center gap-3 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex shrink-0">
            <PluginTile row={row} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {titleLine}
            <span className="truncate text-xs leading-5 text-muted-foreground">{description}</span>
          </span>
        </button>
        {props.failure != null ? (
          <div className="mt-2 text-xs text-muted-foreground">
            <InstallFailureNote
              failure={props.failure.failure}
              onOpenSources={props.onOpenSources}
              onConfigureWithAi={props.onConfigureWithAi}
              onImportFile={props.isAdmin ? props.onImportFile : undefined}
              onDismiss={props.onDismissFailure}
            />
          </div>
        ) : (
          note !== undefined && <div className="mt-2 text-xs text-muted-foreground">{note}</div>
        )}
        <EntityCardFooter className="flex-col items-stretch gap-2">
          {facts}
          {tagLine}
        </EntityCardFooter>
      </EntityCardContent>
      {cardActions.length > 0 && <EntityCardActions>{cardActions}</EntityCardActions>}
      {dialogs}
    </EntityCard>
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
 * One Agent row in the install flow's Agent step: an Agent without the plugin shows "Install";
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
  onDone,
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
  onDone: () => void;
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
  const hold = held === null ? {} : { disabled: true, hint: held.reason };
  return (
    <div className={held?.off ? "opacity-60" : undefined}>
      <label className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-sm hover:bg-muted">
        <input
          type="radio"
          name={radioGroup}
          value={targetKey}
          checked={selected}
          onChange={onSelect}
          className="shrink-0 accent-primary"
        />
        <Avatar size="sm" className="size-[22px] shrink-0 rounded after:rounded">
          {avatarSrc !== undefined && <AvatarImage src={avatarSrc} alt="" className="rounded" />}
          <AvatarFallback className="rounded text-[0.625rem]">
            {avatarInitial(name, agentId)}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1 break-words">
          {name}
          {showId && <span className="block text-xs text-muted-foreground">{agentId}</span>}
        </span>
        {machine !== null && (
          <span className="max-w-[35%] break-words text-xs text-muted-foreground">
            {S.chat.machineTag(machine)}
          </span>
        )}
        {installed && (
          <span className="text-xs text-muted-foreground">
            {S.plugins.installModel.addedToAgent}
          </span>
        )}
      </label>
      {selected && (
        <div className="flex flex-wrap items-center justify-end gap-2 px-3 pb-2.5">
          {held && <span className="mr-auto text-xs text-muted-foreground">{held.reason}</span>}
          {mcp !== null && (
            <McpServerMarks
              keys={mcp.missingKeys}
              where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
              signIn={mcp.signIn}
            />
          )}
          {mcp !== null && isOwner && mcp.missingKeys.length > 0 && (
            <HintButton
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-label={`${S.plugins.setUp} ${who}`}
              onClick={onSetUp}
              {...hold}
            >
              {S.plugins.setUp}
            </HintButton>
          )}
          {installed && outdated && (
            <HintButton
              size="sm"
              variant="outline"
              className="shrink-0"
              aria-label={`${S.skills.updateAction} ${who}`}
              onClick={onUpdate}
              {...hold}
            >
              {S.skills.updateAction}
            </HintButton>
          )}
          {installed && isOwner ? (
            <HintButton
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-label={`${S.skills.uninstall} ${who}`}
              onClick={() => onToggle(false)}
              {...hold}
            >
              {S.skills.uninstall}
            </HintButton>
          ) : !installed ? (
            <HintButton
              size="sm"
              variant="default"
              className="shrink-0"
              aria-label={S.plugins.installModel.addToAgent(
                installTargetLabel(name, showId ? agentId : null, machine),
              )}
              onClick={() => onToggle(true)}
              {...hold}
              {...(held?.busy === true ? { "aria-busy": true } : {})}
            >
              {S.plugins.installModel.add}
            </HintButton>
          ) : null}
          {installed && (
            <Button size="sm" onClick={onDone}>
              {S.plugins.installModel.finish}
            </Button>
          )}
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
      <p className="text-xs text-muted-foreground">
        {S.plugins.applyConfirmWarning(mode === "install" || mode === "enable")}
      </p>
    </div>
  );
}
