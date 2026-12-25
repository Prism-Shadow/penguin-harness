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
 * install control, which opens the install guide (plugin-install-guide.tsx): the server first when
 * the plugin is not there yet (an admin installs it, a member asks an admin), then the Agents —
 * every Agent of the Project with Install / Installed (Uninstall on hover, for the Project owner,
 * whose alone an uninstall is) / Update: this server's and each machine's own in one list, a
 * machine's named `[SSH: alias]` after the Agent's name, every action on such a row going to that
 * machine. A machine out of reach keeps its rows, greyed and inert with the reason, as it last
 * answered; an Agent whose installs have not been answered yet keeps its row too, its Install held
 * until they are. Beside it: the update nudge while an Agent is behind (the plugins trail's last
 * stop) and quick start.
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
 * In the market (`marketCard`) the card has exactly one action, by the plugin's state
 * (market-action.ts): Install opens the guide, Open opens the plugin with the Agent that most
 * recently installed it, a server module alone reads "Installed"; everything else is in the detail.
 *
 * The card and its facts line are the kit's (`EntityCard`, `MetaLine`); its buttons are
 * {@link CardAction}, the status mark plugin-marks.tsx's; this module fills them for one plugin and
 * owns its dialogs.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  AppWindowIcon,
  DownloadIcon,
  HandIcon,
  MinusIcon,
  PenLineIcon,
  RotateCwIcon,
  SendIcon,
  SettingsIcon,
  Trash2Icon,
  WandSparklesIcon,
} from "lucide-react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type {
  PluginArt,
  PluginDataFolder,
  PluginHoldersResponse,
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
  Button,
  Checkbox,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  MetaLine,
  MetaLineItem,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  useAgentAvatarSrc,
  S,
  apiUrl,
  locatedAppKey,
  downloadArchive,
  useLocale,
  agentDisplayName,
  toastApiError,
  createDeferredAction,
  DEFAULT_AGENT_ID,
} from "@prismshadow/penguin-web/internal";
import { packageUpdate } from "./plugin-package-update";
import { marketIcons, rowPackage } from "./plugin-market";
import { MarketPluginCard, StateBadge, type PluginStateBadge } from "./plugin-market-card";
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
import type { DeferredActionController, InstallStage } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { installPlan, installStepWords } from "./install-progress";
import { InstallFailureNote, type InstallFailure, type ServerStep } from "./plugin-install-flow";
import { PluginCover, PluginTile } from "./plugin-cover";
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
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The same target names the selected action and its confirmation. */
function installTargetLabel(name: string, id: string | null, machine: string | null): string {
  const label = id === null ? name : `${name} (${id})`;
  return machine === null ? label : S.plugins.onMachine(label, machine);
}

/** An Agent's name within its machine's section of the list: what two rows may not share. */
function sectionName(target: InstallTarget): string {
  return `${target.machine?.machineId ?? ""}\u0000${agentDisplayName(target.agent)}`;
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
 * every width. A `hint` says what the word does not. `busy` swaps the glyph for the spinner
 * (`aria-busy`); the button still presses, since the install it speaks of can be watched.
 */
function CardAction({
  glyph: Icon,
  label,
  name,
  hint,
  words = "wide",
  variant = "secondary",
  busy = false,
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
}) {
  return (
    <HintButton
      size="sm"
      variant={variant === "primary" ? "default" : "outline"}
      className={cn("shrink-0", className)}
      aria-label={name ?? label}
      hint={hint ?? (words === "wide" ? label : undefined)}
      {...(busy ? { "aria-busy": true } : {})}
      disabled={disabled}
      {...rest}
    >
      {busy ? <Spinner /> : <Icon />}
      {words === "wide" ? (
        <span className="hidden @3xl/entity-card:inline">{label}</span>
      ) : (
        <span>{label}</span>
      )}
    </HintButton>
  );
}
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
  /** Opens the plugin's own options; absent for a plugin that has none for this viewer. */
  onOpenOptions?: () => void;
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
  /** Another row's is: one at a time, so this one is held rather than queued. */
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
  const [closingDetail, setClosingDetail] = useState(false);
  const detailCloseRef = useRef<DeferredActionController | null>(null);
  const onDetailOpenChangeRef = useRef(props.onDetailOpenChange);
  onDetailOpenChangeRef.current = props.onDetailOpenChange;
  if (props.detailOpen !== true && closingDetail) setClosingDetail(false);
  useEffect(() => {
    if (props.detailOpen !== true) detailCloseRef.current?.cancel();
  }, [props.detailOpen]);
  useEffect(() => () => detailCloseRef.current?.cancel(), []);
  const detailOpen = (props.detailOpen ?? ownDetailOpen) && !closingDetail;
  const setDetailOpen = (open: boolean) => {
    if (!open && props.onDetailOpenChange !== undefined) {
      setClosingDetail(true);
      if (detailCloseRef.current === null) detailCloseRef.current = createDeferredAction();
      detailCloseRef.current.schedule(() => {
        onDetailOpenChangeRef.current?.(false);
      });
      if (props.detailOpen === undefined) setOwnDetailOpen(false);
      return;
    }
    detailCloseRef.current?.cancel();
    if (open && closingDetail) setClosingDetail(false);
    if (props.onDetailOpenChange !== undefined) props.onDetailOpenChange(open);
    if (props.detailOpen === undefined) setOwnDetailOpen(open);
  };
  // The install guide (plugin-install-guide.tsx). It stays mounted while it installs, closed
  // or not, so the Agents chosen still get the plugin once the server has it.
  const [installOpen, setInstallOpen] = useState(false);
  const [guideRunning, setGuideRunning] = useState(false);
  // Whether the guide's dialog has played its exit since it last opened: it stays mounted until it
  // has (and, while it installs, until the install ends), so it closes with the kit's motion.
  const [guideExited, setGuideExited] = useState(true);
  if (installOpen && guideExited) setGuideExited(false);
  const guideMounted = installOpen || guideRunning || !guideExited;
  // From the server's first step to the Agent's last: an Agent can hold the plugin before its app
  // is ready, so nothing offers Open until the run is over.
  const installing = props.busy || guideRunning;
  const closeInstall = () => setInstallOpen(false);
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
  const prevPendingUninstallRef = useRef<string | null>(null);
  useEffect(() => {
    if (pendingUninstall === null && prevPendingUninstallRef.current === null) return;
    prevPendingUninstallRef.current = pendingUninstall;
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
    // Within one machine: the list is a section per machine, and a name says its machine.
    const seen = new Set<string>();
    for (const target of targets) {
      const name = sectionName(target);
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
      duplicateNames.has(sectionName(target)) ? target.agent.agentId : null,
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
  // One rule for the card and the sheet: a plugin installed anywhere (a server module in any state
  // but none, or on an Agent) is managed, incompatible or not, since the flow is where it is
  // removed; one this build cannot run and installed nowhere holds its install on both, with the
  // same reason on hover.
  const installedAnywhere =
    (row.module !== undefined && row.module.state !== "none") ||
    (props.pending !== true && (usage?.usedBy.length ?? 0) > 0);
  const incompatibleHeld = status === "incompatible" && !installedAnywhere;
  const incompatibleHint = rowNote(row) ?? hint;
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
  /** The same bar under the card's words, while the install runs. */
  const compactProgress = props.busy ? (
    <InstallProgress
      plan={plan}
      phase="running"
      stage={props.stage}
      progress={props.progress}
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
  const opener = installing ? null : openAction(openKey());
  /** Where a running install stands, in the words of a one-line control. */
  const stepNow = installStepWords(
    props.busy ? props.progress : null,
    props.busy ? props.stage : null,
    true,
  );
  /**
   * What the install control says: Install, the word its row in the market has. Once an Agent
   * has the plugin, it says that this is for one more.
   */
  const installWords =
    serverStep === "ask"
      ? S.plugins.installModel.askAdmin
      : serverStep === "done" && (usage?.usedBy.length ?? 0) > 0
        ? S.plugins.installModel.installAgent
        : S.skills.install;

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
    // The one install control: the flow, on the server's step while the plugin is not there; while
    // it installs, its step, and a press brings the guide back. A member's, for a plugin of server
    // modules alone, is held, saying why. One that is there with nothing for an Agent has nothing
    // left to install: its status stands in the control's place.
    const held = !agentContent && serverStep === "held";
    const manage = installing ? (
      <CardAction
        key="manage"
        glyph={INSTALL_ICON}
        label={stepNow}
        name={`${stepNow} · ${row.name}`}
        // The step is said in words at every width: a spinner alone says nothing.
        words="always"
        busy
        onClick={() => setInstallOpen(true)}
      />
    ) : !agentContent && serverStep === "done" ? (
      <PluginStatusMark key="manage" status={status} hint={hint} />
    ) : (
      <CardAction
        key="manage"
        {...(where === "hero" && opener === null ? { variant: "primary" as const } : {})}
        glyph={serverStep === "ask" ? HandIcon : INSTALL_ICON}
        label={installWords}
        name={`${installWords} ${row.name}`}
        words={words}
        disabled={props.blocked || held || incompatibleHeld}
        {...(held
          ? { hint: S.plugins.installModel.adminOnly }
          : incompatibleHeld
            ? { hint: incompatibleHint }
            : {})}
        onClick={() => setInstallOpen(true)}
      />
    );
    if (where === "hero") {
      if (opener !== null && plugin !== undefined) {
        out.push(
          <CardAction
            key="open"
            variant="primary"
            glyph={AppWindowIcon}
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
      // Light (secondary): an update nudge, not the card's primary action.
      const label =
        where === "hero"
          ? S.plugins.updateOnAgents(behind.length)
          : S.plugins.updateOutdated(behind.length);
      out.push(
        <CardAction
          key="update"
          variant="secondary"
          glyph={RotateCwIcon}
          label={label}
          name={`${label} ${plugin.name}`}
          words={words}
          onClick={() => setPendingUpdate(behind)}
        />,
      );
    }
    // The detail's own Quick start section carries it there; the hero keeps to Open and Install.
    if (where === "card" && plugin !== undefined && libraryQuickStart(plugin) !== null) {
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
    if (where === "card" || opener !== null) out.push(manage);
    const mod = row.module;
    // What changes the server itself is the detail's, an admin's: the package update, and the
    // removal, which says what it reaches. A module the build ships leaves this Project alone.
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
            disabled={props.busy || props.blocked}
            onClick={() => props.onModuleApply(true, update.to)}
          />,
        );
      }
      if (builtIn && mod.state !== "none") {
        // A removal another Project still needs says why it cannot run, as its marked hint.
        const blockedWhy = mod.removeBlocked;
        const label = S.plugins.uninstallRun.fromProject;
        out.push(
          <CardAction
            key="module-remove"
            glyph={MinusIcon}
            label={label}
            name={`${label} · ${row.name}`}
            {...(blockedWhy !== undefined ? { hint: blockedWhy } : {})}
            words={words}
            aria-describedby={mod.shared === true ? `${sharedId}-tag ${sharedId}-hint` : undefined}
            disabled={props.busy || props.blocked || blockedWhy !== undefined}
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
      const label = S.plugins.uninstallRun.fromServer;
      out.push(
        <CardAction
          key="server-uninstall"
          glyph={Trash2Icon}
          label={label}
          name={`${label} · ${row.name}`}
          words={words}
          disabled={props.busy || props.blocked}
          onClick={props.onServerUninstall}
        />,
      );
    }
    if (where === "hero" && props.onOpenOptions !== undefined) {
      out.push(
        <CardAction
          key="options"
          glyph={SettingsIcon}
          label={S.plugins.options}
          name={`${S.plugins.options} · ${row.name}`}
          words={words}
          onClick={props.onOpenOptions}
        />,
      );
    }
    if (props.onRepair != null && row.module?.unsatisfied !== undefined) {
      out.push(
        <CardAction
          key="repair"
          glyph={WandSparklesIcon}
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

  const surfaceNone = props.surface === "none";
  const marketView = !surfaceNone && props.marketCard === true;

  const cardActions = !surfaceNone && !marketView ? actions("card") : [];
  const selected = props.selected === true;
  const tags =
    !surfaceNone && !marketView
      ? [
          // The curation's pick, first: a plain tag, no colour of its own.
          ...(selected ? [<PluginTag key="selected">{S.plugins.selected}</PluginTag>] : []),
          ...pluginTags(row, {
            categoryTitle: props.showCategory ? categoryTitle : undefined,
            sharedTagId: `${sharedId}-tag`,
          }),
        ]
      : [];
  const cover = props.layout === "cover";
  // What the build cannot run of a server module: the row card's note line. The cover card has
  // none, so there the status's hover sentence carries it after its own.
  const note = rowNote(row);
  const meta =
    !surfaceNone && !marketView
      ? [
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
        ]
      : [];
  /**
   * Where the plugin stands, as a Badge beside its name (never as its install action's label):
   * incompatible in the warning tone; not on that machine, on N Agents, or on the server neutral.
   * Until this server has said what its own Agents hold, none: a count it would overturn.
   */
  const installCount = props.pending === true ? 0 : (usage?.usedBy.length ?? 0);
  const serverInstalled = row.module?.state === "active" || row.module?.state === "pending";
  /** Whether that badge is the number of Agents: nothing else in the row repeats it then. */
  const badgeCounts =
    status !== "incompatible" &&
    status !== "not-here" &&
    plugin !== undefined &&
    agentInstallable(plugin) &&
    installCount > 0;
  const stateBadge: PluginStateBadge | null =
    props.pending === true
      ? null
      : status === "incompatible"
        ? { label: S.plugins.status.incompatible, tone: "warning", hint: note ?? hint }
        : status === "not-here"
          ? { label: S.plugins.status["not-here"], tone: "secondary", hint }
          : badgeCounts
            ? { label: S.plugins.marketAgentInstalls(installCount), tone: "secondary" }
            : serverInstalled
              ? { label: S.plugins.marketServerInstalled, tone: "secondary" }
              : null;
  /**
   * Whether the guide asks where to install: the plugin carries something for Agents, or nobody
   * has read it yet — most market packages do, and skipping the question would leave a plugin
   * with a workbench on the server and on no Agent, to be installed a second time.
   */
  const guideForAgents = agentContent || !contentsKnown;
  const publisher = guideMounted ? rowDetails(row).author : undefined;
  /** What the guide's About page counts; unknown while a market package is not downloaded. */
  const guideAdds: GuideAdds | null = !guideMounted
    ? null
    : plugin !== undefined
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
  /** What the run's plan can know the package carries before it is downloaded. */
  const indexKeywords = row.module?.entry?.keywords ?? [];
  const guideContents = !guideMounted
    ? { modules: null, workbench: null }
    : {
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
    guideMounted && blank != null && props.projectId !== null && props.remoteInstall !== true
      ? {
          name: title,
          create: async (): Promise<string> => {
            const projectId = props.projectId!;
            const name = plugin?.name ?? row.name;
            const agent = await createBlankAgent({
              projectId,
              plugin: name,
              title,
              library: blank.library,
              taken: targets.filter((t) => t.machine === null).map((t) => t.agent.agentId),
            });
            await blank.onCreated(agent);
            recordInstall(projectId, name, [agent.agentId], Date.now());
            // This server's Agent: its install-target key is its id.
            return agent.agentId;
          },
        }
      : null;
  /** The guide's location: every Agent, whether it has the plugin, and why it may not. */
  const guideTargets: GuideTarget[] = guideMounted
    ? targets.map((t) => ({
        key: t.key,
        agentId: t.agent.agentId,
        name: agentDisplayName(t.agent),
        machine: t.machine?.label ?? null,
        avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
        installed: usage?.usedBy.includes(t.key) ?? false,
        held: heldRow(t, props.unknown, props.failed)?.reason ?? null,
      }))
    : [];
  const sharedHintNode =
    row.module?.shared === true ? (
      <span id={`${sharedId}-hint`} className="sr-only">
        {S.plugins.sharedHint}
      </span>
    ) : null;
  // Keep every DialogPresence mounted from the card's first render so every dialog plays its
  // enter transition on its very first open (DialogPresence renders null while idle, and all
  // expensive detail/guide values stay computed lazily inside the render callbacks).
  const dialogs = (
    <>
      {sharedHintNode}

      <DialogPresence when={detailOpen}>
        {(_, presence) => {
          const heroActions = actions("hero");
          const footerActions = actions("footer");
          const quickStart = plugin !== undefined ? libraryQuickStart(plugin) : null;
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
          return (
            <PluginDetailModal
              {...presence}
              machineId={row.origin?.machineId}
              row={row}
              head={{
                // Said once: the badge beside the name, when it is the status's own word.
                status:
                  stateBadge?.label === S.plugins.status[status] ? null : (
                    <PluginStatusMark status={status} hint={hint} />
                  ),
                // The count of Agents is the facts line's "used by"; the other states sit by the name.
                ...(stateBadge !== null &&
                stateBadge.label !== S.plugins.marketAgentInstalls(installCount)
                  ? { badge: <StateBadge {...stateBadge} /> }
                  : {}),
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
                        pending={props.pending === true}
                        unread={targets
                          .filter((t) => t.machine === null)
                          .map((t) => props.failed?.get(t.key))
                          .find((reason) => reason !== undefined)}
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
          );
        }}
      </DialogPresence>
      {guideMounted && (
        <InstallGuide
          open={installOpen}
          onClosed={() => setGuideExited(true)}
          title={title}
          icon={<PluginTile row={row} art={props.art ?? null} size={GUIDE_ICON_PX} />}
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
      <DialogPresence
        when={plugin !== undefined && pendingUpdate !== null ? { plugin, pendingUpdate } : null}
      >
        {({ plugin, pendingUpdate }, presence) => (
          <AlertDialog
            {...presence}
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
                <AlertDialogTitle>{S.plugins.updateConfirmTitle(title)}</AlertDialogTitle>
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
                <AlertDialogCancel variant="outline" disabled={updating}>
                  {S.common.cancel}
                </AlertDialogCancel>
                <AlertDialogAction disabled={updating} onClick={() => void confirmUpdate()}>
                  {updating && <Spinner />}
                  {S.skills.updateAction}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </DialogPresence>
      <DialogPresence
        when={
          plugin !== undefined && pendingUninstall !== null ? { plugin, pendingUninstall } : null
        }
      >
        {({ plugin, pendingUninstall }, presence) => (
          <UninstallRunDialog
            {...presence}
            title={title}
            icon={<PluginTile row={row} art={props.art ?? null} size={FLOW_ICON_PX} />}
            iconSize={FLOW_ICON_PX}
            scope={libraryAllowed && alsoLibrary ? "server" : "agent"}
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
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`${sharedId}-also-library`}
                      checked={alsoLibrary}
                      onCheckedChange={setAlsoLibrary}
                    />
                    <FieldContent>
                      <FieldLabel htmlFor={`${sharedId}-also-library`}>
                        {S.plugins.uninstallRun.alsoLibrary}
                      </FieldLabel>
                      <FieldDescription>{S.plugins.uninstallRun.alsoLibraryHint}</FieldDescription>
                    </FieldContent>
                  </Field>
                )}
              </>
            }
          />
        )}
      </DialogPresence>
      <DialogPresence
        when={
          plugin !== undefined && setUpAgent !== null && props.projectId !== null
            ? { plugin, setUpAgent, projectId: props.projectId }
            : null
        }
      >
        {({ plugin, setUpAgent, projectId }, presence) => (
          <McpSetUpModal
            {...presence}
            projectId={projectId}
            agentId={targetOf(setUpAgent)?.agent.agentId ?? setUpAgent}
            machineId={targetOf(setUpAgent)?.machine?.machineId ?? null}
            agentName={nameOf(setUpAgent)}
            title={title}
            plugin={plugin}
            onClose={() => setSetUpAgent(null)}
            onSaved={() => props.onMcpChanged(setUpAgent)}
          />
        )}
      </DialogPresence>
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
      busy: installing,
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
            label: stepNow,
            disabled: false,
            onClick: () => setInstallOpen(true),
          }
        : state.kind === "open"
          ? {
              kind: "open",
              label: S.plugins.openApp,
              disabled: false,
              ...(opener !== null ? { hint: opener.hint } : {}),
              onClick: () => opener?.run(),
            }
          : state.kind === "install"
            ? {
                kind: "install",
                label: S.skills.install,
                disabled: state.held || props.blocked,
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
    /** The quiet line under the description: who uses it, unless the badge has said so. */
    const metaWords = [
      installCount > 0 && !badgeCounts ? S.plugins.usedByAgents(installCount) : null,
      behind.length > 0 ? S.plugins.market.updatable : null,
      row.module?.unsatisfied !== undefined ? S.plugins.market.cannotRunHere : null,
      row.origin?.label ? S.chat.machineTag(row.origin.label) : null,
    ].filter((w): w is string => w !== null);
    // `note`: why this build cannot run it, on hover; the detail says it in full.
    return (
      <>
        <MarketPluginCard
          layout={cover ? "cover" : "row"}
          name={row.name}
          version={version}
          title={title}
          description={description}
          state={stateBadge}
          {...(metaWords.length > 0 ? { meta: metaWords.join(" · ") } : {})}
          {...(note !== undefined ? { metaHint: note } : {})}
          detailsLabel={title}
          cover={cover ? <PluginCover row={row} art={props.art ?? null} /> : null}
          icon={cover ? null : <PluginTile row={row} art={props.art ?? null} />}
          onOpen={() => setDetailOpen(true)}
          {...(props.onOpenOptions !== undefined ? { onOptions: props.onOpenOptions } : {})}
          action={
            state.kind === "pending" && !batch
              ? "pending"
              : !batch && (state.kind === "installed" || (state.kind === "open" && opener === null))
                ? {
                    mark: (
                      <PluginStatusMark
                        // On an Agent out of reach there is nothing to open: it is installed.
                        status={state.kind === "installed" ? status : "installed"}
                        hint={hint}
                      />
                    ),
                  }
                : {
                    kind: main.kind,
                    label: main.label,
                    ...(cover ? {} : { ariaLabel: named }),
                    disabled: main.disabled,
                    busy: main.kind === "busy",
                    ...(main.hint !== undefined ? { hint: main.hint } : {}),
                    ...(state.kind === "busy" && !batch ? { progress: compactProgress } : {}),
                    onClick: main.onClick,
                  }
          }
        />
        {dialogs}
      </>
    );
  }
  const open = () => setDetailOpen(true);
  const facts = (
    <MetaLine className="text-xs text-muted-foreground">
      {meta.filter(Boolean).map((item, i) => (
        <MetaLineItem key={i}>{item}</MetaLineItem>
      ))}
    </MetaLine>
  );
  // The package's display name, else the plugin's name (its id); the id behind it on hover.
  const titleOpener = (
    <EntityCardTitle
      render={<button type="button" onClick={open} />}
      title={row.module?.specifier ?? row.name}
    >
      {title}
    </EntityCardTitle>
  );
  const failureNote =
    props.failure != null ? (
      <InstallFailureNote
        failure={props.failure.failure}
        onOpenSources={props.onOpenSources}
        onConfigureWithAi={props.onConfigureWithAi}
        onImportFile={props.isAdmin ? props.onImportFile : undefined}
        onDismiss={props.onDismissFailure}
      />
    ) : null;
  return (
    <EntityCard
      orientation={cover ? "vertical" : "horizontal"}
      data-plugin={row.name}
      className={cn(props.framed === false && "bg-transparent ring-0")}
    >
      {cover ? (
        <EntityCardMedia variant="image" className="aspect-video">
          <PluginCover row={row} art={props.art ?? null} />
        </EntityCardMedia>
      ) : (
        <PluginTile row={row} />
      )}
      <EntityCardContent>
        {titleOpener}
        <EntityCardDescription>{description}</EntityCardDescription>
        {/* What the build cannot run, or why the last install failed: the row's own line. */}
        {!cover &&
          (failureNote ??
            (note !== undefined && <p className="text-xs text-muted-foreground">{note}</p>))}
        <EntityCardFooter>
          {facts}
          {tags}
        </EntityCardFooter>
      </EntityCardContent>
      {cardActions.length > 0 && <EntityCardActions>{cardActions}</EntityCardActions>}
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
      <p className="text-xs text-muted-foreground">
        {S.plugins.applyConfirmWarning(mode === "install" || mode === "enable")}
      </p>
    </div>
  );
}
