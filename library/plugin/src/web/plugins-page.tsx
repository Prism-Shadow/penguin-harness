/**
 * The plugin market (06 「插件库页」, 2026-12-08): an app store's list — every plugin one row
 * (plugin-card.tsx: its icon, name, one line, a quiet meta line and exactly one action, Install or
 * Open) — over the library's plugins (Skills and/or a hook package, loaded by core from the
 * @penguinharness/* packages and installed on Agents) and the server modules a Project can ask for
 * (the Agent Sandbox backends and whatever the registry lists, installed on the server by an
 * admin). The header holds the machine picker, an admin's 「导入插件」 button and one overflow
 * menu (an admin's: plugin sources, module requests, batch download); the filter bar under it the search box, a list /
 * cards switch and the compatibility toggle.
 * - **The tabs**: "All", then one tab per category — the one control over what shows. The tab is
 *   in the URL (`?tab=<category>`), so a tab can be linked; one that does not exist reads as All.
 * - **The list** is the tab's rows, narrowed by the search, in the curation's order (the selected
 *   plugins first, the rest by name); the cover cards, the switch's other view, show the same rows.
 *   A search that finds nothing here but something in another tab says so and offers "All".
 * - **The detail** is in the URL too (`?plugin=<name>`): opening one pushes a history entry, so
 *   Back closes it; closing one a link opened replaces the entry. The plugin a link names shows
 *   its detail even while the tab or the search hides its card.
 *
 * A notice counts the plugins this build cannot fully run. The status rules are in plugin-status.ts.
 *
 * - A library plugin is installed per Agent, by any member, through its card's "manage
 *   installs" dialog, and uninstalled there by the Project owner; the update nudge appears when
 *   the server lists some Agent's copy as behind (`AgentSummary.pluginUpdates` — the page never
 *   compares versions itself), and the notice under the title updates every outdated plugin at
 *   once. Installed means the whole plugin: every one of its skills in the Agent's installed
 *   skills, its hook package (when it ships one) in the Agent's installed hooks, and each of its
 *   MCP servers among the Agent's servers as an entry it installed — which is why the page reads
 *   the three lists per Agent (agent-installs.ts). Uninstall is one request, which the server
 *   carries out part by part. The dialog lists this server's Agents and each machine's
 *   own in one list, in the Agents page's order (lib/machine-agent-lists.ts `mixAgents`): a
 *   machine's Agent is installed on, read back from and updated on that machine, from that
 *   machine's library, and counts towards the card's "used by" and status — with what the
 *   machine last answered while it is out of reach. The update notice and the nav badge it
 *   answers are this server's alone.
 * - A server module is installed on the whole server for every Project, by an admin only (a
 *   member sees the card read-only). Installing or removing one re-assembles the App, which stops
 *   the agent runs in progress in every Project, so the confirm says what the install does and,
 *   in small type below, what it costs.
 * - **Machines**: for an administrator of a Project with machines, the header's machine picker
 *   opens on "All machines" — this server's cards, then each machine's card that says something
 *   this server's does not, named after its machine — and narrows to this server or one machine.
 *   Every machine is read (machine-markets.ts); a server module is written only through this
 *   server's Project tables, which the fleet sync hands to the machine, and an Agent's plugin on
 *   the Agent's own server (market-rows.ts). A machine out of reach keeps its cards, and a note
 *   under the title names it.
 *
 * Every read the page makes keeps its last answer (lib/read-store.ts): coming back to the page
 * shows what it showed, an answer is read again behind it, and a status, a count or a row's state
 * changes only when an answer says something different — never because a read is in flight,
 * failed, or a machine dropped out of reach. Until this server has answered at least once, the
 * card's status and "used by" are placeholders (plugin-card.tsx).
 */
import {
  Activity,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type RefObject,
} from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type {
  PluginGroupItem,
  PluginHoldersResponse,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  RefreshCwIcon,
  BotIcon,
  CheckIcon,
  CircleAlertIcon,
  DownloadIcon,
  HandIcon,
  LayoutGridIcon,
  ListIcon,
  PackageIcon,
  SearchXIcon,
  ServerIcon,
  TriangleAlertIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertTitle,
  Spinner,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EntityCard,
  EntityCardContent,
  EntityCardMedia,
  InfoPopover,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderMore,
  PageHeaderContent,
  PageHeaderTitle,
  SearchInput,
  Section,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
  Tabs,
  TabsList,
  TabsTrigger,
  Toggle,
  cn,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  MachinePicker,
  DRAFT_SESSION_ID,
  draftKey,
  loadDraft,
  saveDraft,
  prepareNewChatDraft,
} from "@prismshadow/penguin-web/internal-hub";
import type { MachineChoice } from "@prismshadow/penguin-web/internal-hub";
import { useMarketLayout } from "./market-layout";
import {
  S,
  PluginIcon,
  isConversationAgent,
  apiErrorText,
  useDocumentTitle,
  bulkOutcome,
  failedList,
  firstFailure,
  noticeCounts,
  useUpdateBadges,
  dismissTodo,
  pickDefaultAgent,
  useAuth,
  useLocale,
  agentDisplayName,
  useProject,
  useMachines,
  useSessions,
  agentKey,
  mixAgents,
  useMachineAgents,
  readKey,
  useRead,
  localizedText,
  appWindowPath,
  notifyPluginsChanged,
  toastInstall,
  useOnPluginModulesChanged,
  usePluginModuleRequests,
  toastApiError,
  toastFailure,
  failureOf,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import { PackageUpdateDialog, packageUpdate, type PackageUpdate } from "./plugin-package-update";
import { usePluginRepair } from "./plugin-repair";
import { useMachineMarkets } from "./machine-markets";
import {
  marketRows,
  moduleTarget,
  offersPackageUpdate,
  rowBlocked,
  rowCurrentTarget,
  rowTargets,
} from "./market-rows";
import { viewedMachine } from "./viewed-machine";
import { useOpenPluginOptions } from "./plugin-options";
import { MarketViewPage, useMarketView, useOpenMarketView } from "./market-view";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import { ModuleApplyBody, PluginCard, libraryQuickStart } from "./plugin-card";
import type { InstallTarget, PluginCardProps, QuietWrite } from "./plugin-card";
import type { InstallFailure } from "./plugin-install-flow";
import type { RunLogLine } from "./install-run";
import type { ServerCancel, ServerOutcome } from "./use-install-run";
import { useStableOrder } from "./stable-order";
import { rowBuiltin, rowLinked, rowTitle } from "./plugin-marks";
import { UninstallRunDialog, type UninstallStep } from "./uninstall-run";
import { ALL_TAB, artOf, isSelected, rowPackage, sortRows, tabRows } from "./plugin-market";
import { PluginTile } from "./plugin-cover";
import {
  INDEX_KEY,
  LIBRARY_KEY,
  MARKET_KEY,
  installedPlugins,
  installedPluginsKey,
  pluginIndex,
  pluginLibrary,
  pluginMarket,
  useLocalPluginIndex,
} from "./plugin-reads";
import {
  agentInstalls,
  readNewAgentInstalls,
  rereadInstalls,
  useAgentInstalls,
  type InstallsTarget,
} from "./agent-installs";
import {
  installOnAgent,
  toastWriteError,
  uninstallFromAgent,
  writeErrorText,
} from "./agent-plugin-writes";
import { StdioDisclosure, StdioInstallBody } from "./plugin-mcp";
import { ServerKeptPluginData } from "./plugin-kept-data";
import { SourceFailuresNotice } from "./source-failures-notice";
import { ImportPluginModal } from "./plugin-import-modal";
import { PluginBatchInstallModal, type BatchPluginItem } from "./plugin-batch-install";
import { usePluginSourceAssist } from "./plugin-source-assist";
import {
  groupRows,
  machineSections,
  pluginCategories,
  rowMatches,
  type PluginRow,
} from "./plugin-groups";
import {
  installNeedsConfirm,
  libraryUsage,
  pluginComplete,
  pluginStatus,
  type AgentInstalls,
  type InstalledMap,
  type LibraryUsage,
  type PluginStatus,
} from "./plugin-status";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

const NO_INSTALLS: AgentInstalls = { skills: new Map(), hooks: new Map(), mcp: new Map() };

export { INDEX_RECHECK_MS } from "./plugin-reads";

/** This server's reads are read again on every visit, however recent the last answer. */
const EVERY_VISIT = { minAgeMs: 0 };

const readLibrary = () => api.getPluginLibrary(null);

/**
 * Another write can land while the library is already stale: a read starts after this write even
 * then, in place of the older request. A poll joins the read that is under way.
 */
function reloadLibrary() {
  pluginLibrary.invalidate(LIBRARY_KEY);
  void pluginLibrary.read(LIBRARY_KEY, readLibrary);
}

/** The picker's value for this server until its id is read: no machine id is empty. */
const SELF_PENDING = "";
/** The picker's value for every machine at once; no machine id is `*`. */
const ALL_MACHINES = "*";

/**
 * The query naming the tab on show (absent: All), the plugin whose detail is open, and — for a
 * machine's card — the machine it came from (a stale one falls back to this server's card).
 */
const TAB_PARAM = "tab";
const PLUGIN_PARAM = "plugin";
const DETAIL_MACHINE_PARAM = "machine";

/**
 * What updating EVERY outdated plugin on this page would write, grouped the way it is sent.
 *
 * Read off `AgentSummary.pluginUpdates` — the same field the plugins gate counts — so the plan
 * and the notice above the button cannot describe different work. One request per Agent rather
 * than one per (Agent, plugin): the install endpoint already takes a list of names, and an Agent
 * behind on four plugins is one overwrite either way.
 *
 * `plugins` is the distinct library plugins across the whole plan, sorted, which is what the
 * confirmation lists and what the notice counts — the page shows the library once, so an update
 * touching five Agents is still one plugin to the reader.
 */
export interface PluginUpdatePlan {
  perAgent: { agentId: string; names: string[] }[];
  plugins: string[];
}

export function pluginUpdatePlan(
  agents: ReadonlyArray<Pick<AgentSummary, "agentId" | "pluginUpdates">>,
): PluginUpdatePlan {
  const perAgent: { agentId: string; names: string[] }[] = [];
  const plugins = new Set<string>();
  for (const agent of agents) {
    const names = agent.pluginUpdates.map((u) => u.name).sort();
    if (names.length === 0) continue;
    perAgent.push({ agentId: agent.agentId, names });
    for (const name of names) plugins.add(name);
  }
  return { perAgent, plugins: [...plugins].sort() };
}

/** A row's plugin, the same across its market and library forms: its name, and its machine's. */
const rowIdentity = (row: PluginRow) =>
  row.origin === undefined ? row.name : `${row.origin.machineId}/${row.name}`;

/**
 * Stable row key distinguishing packages that share a plugin name on the same machine while
 * surviving the market -> library transition for the same package.
 */
const rowStableKey = (row: PluginRow) =>
  `${row.origin?.machineId ?? ""}\0${row.name}\0${row.library?.package ?? row.module?.specifier ?? row.key}`;

function DeferredPluginSearch({
  value,
  placeholder,
  onCommit,
}: {
  value: string;
  placeholder: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const [isPending, startSearchTransition] = useTransition();
  if (value !== prevValue) {
    setPrevValue(value);
    if (!isPending) setDraft(value);
  }
  return (
    <SearchInput
      size="sm"
      className="min-w-0 flex-1 sm:basis-56"
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onValueChange={(next) => {
        setDraft(next);
        startSearchTransition(() => onCommit(next));
      }}
    />
  );
}

/**
 * The page: the market, or one of its sub-pages in its place (market-view.tsx), an administrator's.
 * The market stays as it is under a sub-page, and is first drawn when it is first on screen.
 */
export function PluginsPage() {
  const isAdmin = useAuth().user?.isAdmin === true;
  const { view, machine } = useMarketView();
  const [seen, setSeen] = useState(view === null);
  if (view === null && !seen) setSeen(true);
  // Back from a sub-page, whose arrow went with the focus: to the menu that opened it.
  const header = useRef<HTMLElement>(null);
  const last = useRef(view);
  useEffect(() => {
    const from = last.current;
    last.current = view;
    if (from === null || view !== null) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    header.current
      ?.querySelector<HTMLElement>('[data-slot="page-header-actions"] [aria-haspopup="dialog"]')
      ?.focus({ preventScroll: true });
  }, [view]);
  if (view !== null && !isAdmin) return <Navigate replace to="/plugins" />;
  return (
    <>
      {seen && (
        <Activity mode={view === null ? "visible" : "hidden"}>
          <Market shown={view === null} header={header} />
        </Activity>
      )}
      {view !== null && <MarketViewPage key={view} view={view} machine={machine} />}
    </>
  );
}

/**
 * The market's header goes with the market: it hangs in the window's top bar, which the
 * `<Activity>` around the market does not hide. A ref is let go as an Activity hides its content
 * and set again as it shows it, in the same frame. The hidden market then drops the header, and
 * with it the "…" menu that was closing.
 */
function goesWithMarket(header: HTMLElement | null) {
  if (header === null) return;
  header.hidden = false;
  return () => {
    header.hidden = true;
  };
}

/** The market: tabs, filter bar, plugin list/grid, dialogs. */
function Market({
  shown,
  header,
}: {
  shown: boolean;
  /** Has the market's header while the market is on screen. */
  header: RefObject<HTMLElement | null>;
}) {
  const headerRef = useCallback(
    (el: HTMLElement | null) => {
      header.current = el;
      return goesWithMarket(el);
    },
    [header],
  );
  useDocumentTitle(S.nav.plugins);
  const openView = useOpenMarketView();
  const navigate = useNavigate();
  const { locale } = useLocale();
  const { user } = useAuth();
  const userId = user?.userId ?? null;
  const { currentProject, agents, agentsLoading, currentAgent, setCurrentAgentId, reloadAgents } =
    useProject();
  const configureSourcesWithAi = usePluginSourceAssist(agents);
  const projectId = currentProject?.projectId ?? null;
  /** Batch multi-plugin download selection mode (keyed by `machineId::specifier`) and active modal job. */
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelected, setBatchSelected] = useState<string[]>([]);
  const [batchModal, setBatchModal] = useState<{
    jobId: string;
    projectId: string;
    visit: unknown;
    items: BatchPluginItem[];
  } | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const batchRunningRef = useRef(false);
  const batchJobSeq = useRef(0);
  const batchSelectKey = (machineId: string, specifier: string) => `${machineId}::${specifier}`;

  /** The plugins trail's raised badge, or undefined — the notice under the title acts on it or clears it. */
  const todo = useUpdateBadges().todos.plugins;
  /** The bulk update's confirmation is open (null = closed); it holds the plan it will run. */
  const [pendingBulk, setPendingBulk] = useState<PluginUpdatePlan | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);

  /** The library, as last answered; a failed read shows only while there is no answer at all. */
  const library = useRead(pluginLibrary, LIBRARY_KEY, readLibrary, EVERY_VISIT);
  const groups = library.value?.groups ?? null;
  const error = groups === null ? library.failure : null;
  /** The same library as the Create agent dialog's picker rows, for 「新建空白 Agent」. */
  const pickLibrary = useMemo(
    () => (groups === null ? null : groups.flatMap((g) => g.plugins)),
    [groups],
  );
  // A return to the same Project is a new visit, not permission for an old reply: a write that
  // answers in a later visit is not taken (its Project's list is read again on entry anyway).
  const projectVisit = useRef({ projectId, userId, generation: 0 });
  if (projectVisit.current.projectId !== projectId || projectVisit.current.userId !== userId) {
    projectVisit.current = { projectId, userId, generation: projectVisit.current.generation + 1 };
  }
  const visit = projectVisit.current;
  const isCurrentVisit = () => projectVisit.current === visit;
  /** What this Project asks for of the module plugins, and which of those this server runs. */
  const deploymentKey = projectId === null ? null : installedPluginsKey(projectId, null);
  const deploymentRead = useRead(
    installedPlugins,
    deploymentKey,
    () => api.getInstalledPlugins(projectId!, null),
    EVERY_VISIT,
  );
  const deployment = deploymentRead.value;
  /** The registry, as last answered; a failed re-read keeps the rows it listed. */
  const registry = useLocalPluginIndex(true);
  const index = registry.value?.plugins ?? (registry.error !== null ? [] : null);
  /**
   * Sources that answered with nothing. A published index that is down shortens the list
   * instead of emptying it (the server merges tolerantly), so the page has to say so — a
   * silently shorter list reads as "that plugin does not exist".
   */
  const indexFailures = registry.value?.failures ?? [];
  /**
   * How many sources the server was still reading when it last answered. It answers without a
   * published index that is slow to arrive (on a network that cannot reach it, that is every
   * retry the fetch is allowed), so the shipped entries list at once, and the page reads again
   * until the source has answered or failed. A re-read that failed stops the reading.
   */
  const indexPending = registry.error === null ? (registry.value?.pending?.length ?? 0) : 0;
  /** The specifier whose install or removal is running: the list is written one verb at a time. */
  const [pendingSpecifier, setPendingSpecifier] = useState<string | null>(null);
  /**
   * The channel download under that install: which specifier it is for and how far the bytes
   * have come. npm's own installs answer no progress, so they leave this null.
   */
  const [installProgress, setInstallProgress] = useState<{
    specifier: string;
    received: number;
    total: number | null;
  } | null>(null);
  /** The step that install has reached, as its stream says: the source tried, or the re-assembly. */
  const [installStage, setInstallStage] = useState<{
    specifier: string;
    stage: api.InstallStage;
  } | null>(null);
  /** What the server install under way has said in its own words (its stream's `log` lines). */
  const [installLog, setInstallLog] = useState<{
    specifier: string;
    lines: readonly RunLogLine[];
  } | null>(null);
  /**
   * The run of the server install under way (05 「中途取消」): its id, for a cancel to name, and
   * whether the server still lets it stop — null until the server says, and for good on a server
   * older than cancelling.
   */
  const [installRun, setInstallRun] = useState<{
    specifier: string;
    run: string;
    projectId: string;
    cancellable: boolean | null;
  } | null>(null);
  /** The last server install that failed, per specifier: said under its card with the next steps. */
  const [installFailures, setInstallFailures] = useState<ReadonlyMap<string, InstallFailure>>(
    new Map(),
  );
  const failInstall = (specifier: string, why: InstallFailure | null) =>
    setInstallFailures((m) => {
      const next = new Map(m);
      if (why === null) next.delete(specifier);
      else next.set(specifier, why);
      return next;
    });
  /**
   * A server uninstall waiting for its confirmation (05 「插件库」 「安装模型」): the package, its
   * name, the machine in view, and who would lose it — null until the server has said — and the
   * confirm's unticked box that deletes the workbenches' data too.
   */
  const [pendingServerUninstall, setPendingServerUninstall] = useState<{
    specifier: string;
    name: string;
    machineId: string;
    /** The row it was asked from, for the dialog's icon. */
    row: PluginRow | null;
    holders: PluginHoldersResponse | null;
    error: string | null;
    deleteData: boolean;
  } | null>(null);
  const [serverUninstalling, setServerUninstalling] = useState(false);
  /** The re-reads a server uninstall's run holds until its dialog closes. */
  const serverUninstallReload = useRef<(() => void) | null>(null);
  const isAdmin = user?.isAdmin === true;
  const isOwner = currentProject?.role === "owner";
  /** The requests to run plugins' server modules on this server that wait for the administrator. */
  const waitingRequests = usePluginModuleRequests(null, isAdmin).value?.pending ?? 0;
  /** The import dialog (admin) is open. */
  const [importOpen, setImportOpen] = useState(false);
  /** Free text over names, descriptions and keywords. */
  const [query, setQuery] = useState("");
  // The list is the default view (06 「插件库页」, 2026-12-08); the switch beside the search box
  // turns on the cards, and the choice follows the account (market-layout.ts).
  const [layout, chooseLayout] = useMarketLayout();
  /** Display-only compatibility filter (`package.json#penguin.compatible.penguin`); turning it off allows force-installing incompatible plugins. */
  const [compatibleOnly, setCompatibleOnly] = useState(true);

  /**
   * The curation: what is selected, what may lead, and the art; null until it answers, and for
   * good when it cannot (a server older than the market answers 404) — generated covers.
   */
  const market = useRead(pluginMarket, MARKET_KEY, () => api.getPluginMarket(), EVERY_VISIT).value;

  // The tab and the open detail live in the URL. A tab switch replaces the entry; a detail
  // opened here pushes one, so Back closes it, and closing it steps back; closing one a link
  // opened replaces the entry instead.
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get(TAB_PARAM);
  const openName = params.get(PLUGIN_PARAM);
  const openedHere = (location.state as { pluginDetail?: boolean } | null)?.pluginDetail === true;
  const withParam = (name: string, value: string | null) => (prev: URLSearchParams) => {
    const next = new URLSearchParams(prev);
    if (value === null) next.delete(name);
    else next.set(name, value);
    return next;
  };
  const selectTab = (key: string) =>
    setParams(withParam(TAB_PARAM, key === ALL_TAB ? null : key), { replace: true });
  /** A machine's card opens its detail with the machine named beside the plugin. */
  const openDetail = (row: PluginRow) => {
    const stableKey = rowStableKey(row);
    setParams(
      (prev) =>
        withParam(
          DETAIL_MACHINE_PARAM,
          row.origin?.machineId ?? null,
        )(withParam(PLUGIN_PARAM, row.name)(prev)),
      { state: { pluginDetail: true, pluginDetailKey: stableKey } },
    );
  };
  const closeDetail = () => {
    if (openedHere) void navigate(-1);
    else
      setParams(
        (prev) => withParam(DETAIL_MACHINE_PARAM, null)(withParam(PLUGIN_PARAM, null)(prev)),
        { replace: true },
      );
  };

  const { machineIds, machineLabels } = useSessions();
  /** Every machine of the Project with its Agents, reachable or not (lib/machine-agent-lists.ts). */
  const { lists: machineLists, reload: reloadMachineAgents } = useMachineAgents(projectId);
  /** The machine picked in the header; null shows every machine's cards ("All machines"). */
  const [pickedMachine, setPickedMachine] = useState<string | null>(null);
  /** Installs written on an Agent and not answered yet, by target key: what the dialog shows meanwhile. */
  const [writing, setWriting] = useState<ReadonlyMap<string, AgentInstalls>>(() => new Map());
  useEffect(() => {
    setPickedMachine(null);
    setPendingSpecifier(null);
    setPendingApply(null);
    setWriting((m) => (m.size === 0 ? m : new Map()));
    setBatchSelected([]);
    setBatchMode(false);
    // This runs too as the page comes back to the screen: what its own download came to stays.
    setBatchModal((prev) => (batchRunningRef.current || prev?.visit === visit ? prev : null));
  }, [visit]);
  const selfId = deployment?.machineId;
  /** Each machine's library, index and running modules, read on that machine (machine-markets.ts). */
  const machineMarkets = useMachineMarkets(projectId);
  /** What each server holds and runs: as it changes, so do the plugins that have options. */
  const held = useMemo(() => {
    const packages = (of: PluginGroupItem[] | null) =>
      of?.flatMap((g) => g.plugins.map((p) => [p.package, p.version])) ?? null;
    const running = (of: InstalledPluginsResponse | null) =>
      of?.plugins.map((p) => [p.specifier, p.active]) ?? null;
    return JSON.stringify([
      packages(groups),
      running(deployment),
      ...machineMarkets.map((m) => [m.machineId, packages(m.library), running(m.running)]),
    ]);
  }, [groups, deployment, machineMarkets]);
  const openOptions = useOpenPluginOptions({ library: pickLibrary, held });
  const allMachines = pickedMachine === null;
  /** The machines whose cards on screen stand as last answered: named in a note under the header. */
  const offlineMarkets = machineMarkets.filter(
    (m) => m.unavailable && (allMachines || pickedMachine === m.machineId),
  );
  /** The Project's machines as the machine list has them: alias, and whether each can be asked now. */
  const listedMachine = (machineId: string) =>
    machineLists.find((list) => list.machine.machineId === machineId)?.machine;
  const nameOf = (machineId: string) =>
    machineId === selfId
      ? S.plugins.thisServer
      : (listedMachine(machineId)?.label ?? machineLabels.get(machineId) ?? machineId);
  /** A machine of the list that cannot be asked right now (one only a table names is not known to be). */
  const outOfReach = (machineId: string) => {
    const link = listedMachine(machineId)?.link;
    return link !== undefined && link !== "connected";
  };
  // The picker offers this server, then every machine of the Project — reachable or not — and
  // any a table names; a deployment with none has one machine, and no picker. A machine that
  // drops out of reach keeps its place in the list, so the picker never leaves the header.
  const otherMachines = [
    ...new Set([
      ...machineLists.map((list) => list.machine.machineId),
      ...machineIds,
      ...(deployment?.plugins ?? []).flatMap((p) => p.machines ?? []),
    ]),
  ].filter((id) => id !== selfId);
  /** The machine the page shows and edits — undefined only until this server's id is read. */
  const viewMachine = viewedMachine(
    pickedMachine,
    [selfId ?? SELF_PENDING, ...otherMachines],
    selfId,
  );
  /**
   * The header's choices: this server first — standing in under {@link SELF_PENDING} until its id
   * is read, so the picker takes its place at once — then the other machines. One out of reach
   * says so in its entry; the one in view keeps its plain name, so the picker's own text and
   * width never move with a machine's link.
   */
  const machineChoices: MachineChoice[] = [
    { value: ALL_MACHINES, label: S.plugins.allMachines },
    { value: selfId ?? SELF_PENDING, label: S.plugins.thisServer },
    ...otherMachines.map((id) => ({
      value: id,
      label:
        id !== viewMachine && outOfReach(id) ? S.plugins.machineOutOfReach(nameOf(id)) : nameOf(id),
    })),
  ];
  /**
   * A machine picked in the header that is not one of the enrolled machines whose market is read
   * (one only a table names): what it runs is read through the proxy instead, and its rows are
   * the modules the Project's tables list for it. Its last answer stands while it is asked again.
   */
  const fallbackKey =
    projectId !== null &&
    !allMachines &&
    viewMachine !== undefined &&
    viewMachine !== selfId &&
    !machineMarkets.some((m) => m.machineId === viewMachine)
      ? installedPluginsKey(projectId, viewMachine)
      : null;
  const fallback = useRead(installedPlugins, fallbackKey, () =>
    api.getInstalledPlugins(projectId!, viewMachine!),
  );
  // A module that changed on this server, or on a machine, changes what that server's rows say:
  // its answer is read again (at once while it is in view).
  useOnPluginModulesChanged((server) => {
    if (projectId !== null) installedPlugins.invalidate(installedPluginsKey(projectId, server));
    if (server !== null) void machineMarkets.find((m) => m.machineId === server)?.rereadRunning();
  });
  /** Whether the machine in view is this server itself. */
  const viewingHere = viewMachine === selfId;
  /** The machine an import installs into: the one picked in the header, null for this server. */
  const importMachine =
    !allMachines && viewMachine !== undefined && !viewingHere ? viewMachine : null;
  /** This server's tables have not answered yet: every module row's status is a placeholder. */
  const tablesPending = deployment === null && deploymentRead.error === null;
  /**
   * A module row's state is not known yet: the tables have not answered, or the machine the row
   * is about has not said what it runs. Its status is a placeholder until then.
   */
  const modulesPendingFor = (row: PluginRow) =>
    tablesPending ||
    (row.origin !== undefined
      ? machineMarkets.find((m) => m.machineId === row.origin!.machineId)?.runningPending === true
      : fallbackKey !== null && fallback.value === null && fallback.error === null);

  /**
   * A server module change waiting for its confirmation (null = none). Applying one
   * re-assembles the App for every Project on the server; the runs in flight carry on, but it
   * changes what the whole server runs, so it is said before it is done.
   */
  const [pendingApply, setPendingApply] = useState<{
    specifier: string;
    name: string;
    install: boolean;
    /** The build ships it: the change enables or disables its module for this Project. */
    shipped: boolean;
    version?: string;
    release?: PackageUpdate | null;
    projectId: string;
    machineId: string;
  } | null>(null);

  /**
   * Installs the package into the data root (fetched from npm unless this build ships it) and
   * lists it for this Project — writing the list alone would name a package that is not on
   * the machine, which is exactly the state the row would then have to report as broken. The
   * server re-assembles the App where it can, so the row's state afterwards is what the
   * running process has — including a load that failed, which is reported as such rather than
   * toasted as installed; otherwise the row waits for a restart.
   */
  /**
   * Whether a module change still belongs to what the page shows: the same Project, and a machine
   * the view still holds. The write itself is this server's for every machine — it records the
   * change in the Project's tables and the fleet sync hands it on (market-rows.ts) — so a machine
   * out of reach does not hold it up.
   */
  const canApply = (target: { projectId: string; machineId: string }) =>
    target.projectId === projectId && (allMachines || target.machineId === viewMachine);
  /**
   * `quiet` is the install guide's: its run says the outcome in its step line, so no toast says
   * it again. The outcome is answered either way, for the run to go on or stop.
   */
  const runDeploymentInstall = async (
    target: NonNullable<typeof pendingApply>,
    { quiet = false }: { quiet?: boolean } = {},
  ): Promise<ServerOutcome> => {
    const refused = (text: string): ServerOutcome => ({
      ok: false,
      failure: { failure: { text, report: null }, stage: null, progress: null },
    });
    // A confirmation names the target that opened it, never a later picker or Project.
    if (pendingSpecifier !== null) return refused(S.plugins.run.blocked);
    if (!canApply(target)) {
      setPendingApply(null);
      return refused(S.plugins.run.blocked);
    }
    const { specifier, install } = target;
    setPendingSpecifier(specifier);
    const run = api.newInstallRun();
    if (install) {
      failInstall(specifier, null);
      setInstallLog({ specifier, lines: [] });
      setInstallRun({ specifier, run, projectId: target.projectId, cancellable: null });
    }
    // The server's last report, kept for a failure to say where the install stopped.
    let lastStage: api.InstallStage | null = null;
    let lastProgress: { received: number; total: number | null } | null = null;
    try {
      const next = install
        ? await api.installPluginStream(
            target.projectId,
            target.version ? `${specifier}@${target.version}` : specifier,
            target.machineId,
            // A download the user has navigated away from does not write this visit's state;
            // the request itself runs on.
            (received, total) => {
              lastProgress = { received, total };
              if (isCurrentVisit()) setInstallProgress({ specifier, received, total });
            },
            (stage) => {
              lastStage = stage;
              lastProgress = null;
              if (!isCurrentVisit()) return;
              setInstallStage({ specifier, stage });
              // A download belongs to one source: the next step's words replace its percent.
              setInstallProgress(null);
            },
            (line) => {
              if (!isCurrentVisit()) return;
              const said = { at: Date.now(), text: line };
              setInstallLog((l) =>
                l?.specifier === specifier ? { specifier, lines: [...l.lines, said] } : l,
              );
            },
            {
              run,
              onRun: ({ cancellable }) =>
                setInstallRun((r) => (r?.run === run ? { ...r, cancellable } : r)),
            },
          )
        : await api.uninstallPlugin(target.projectId, specifier, target.machineId);
      notifyPluginsChanged(target.projectId);
      // A write that answers in a later visit is not taken: that visit read the list itself.
      if (!isCurrentVisit()) return { ok: true, response: next };
      if (target.machineId !== selfId) {
        // The machine is handed its part in the background: its row keeps the state it has until
        // the machine is asked again, then shows what the machine reports — the tables' new
        // answer is taken together with the machine's, never ahead of it. A machine that cannot
        // answer keeps its last answer; the tables' answer is taken anyway.
        const market = machineMarkets.find((m) => m.machineId === target.machineId);
        if (market !== undefined) {
          await market.rereadRunning();
          // The machine downloads it when the list arrives: its library is read again too.
          if (install) market.refresh();
        } else {
          const machineKey = installedPluginsKey(target.projectId, target.machineId);
          installedPlugins.invalidate(machineKey);
          await installedPlugins
            .read(machineKey, () => api.getInstalledPlugins(target.projectId, target.machineId))
            .catch(() => undefined);
        }
        if (!isCurrentVisit()) return { ok: true, response: next };
      }
      installedPlugins.accept(installedPluginsKey(target.projectId, null), next);
      // What landed may carry Agent content: the library (and the registry's rows) are read
      // again, so the card's install flow moves on to the Agents without a reload.
      if (install && target.machineId === selfId) {
        reloadLibrary();
        pluginIndex.invalidate(INDEX_KEY);
        void reloadAgents().catch(() => undefined);
      }
      const row = next.plugins.find((p) => p.specifier === specifier);
      if (quiet) {
        // The guide's run says how it went.
      } else if (install && next.loading === true) {
        toastSuccess(S.plugins.installModel.loadingToast(specifier));
      } else if (install && next.installed?.from === "offline") {
        toastSuccess(S.plugins.installModel.offlineToast(specifier));
      } else if (install && row?.error !== undefined) {
        toastFailure(
          toldFailure(S.plugins.deploymentFailedToast(specifier, row.error), {
            what: "a plugin failed to load after it was installed",
            facts: [["Plugin", specifier]],
            detail: row.error,
          }),
        );
      } else {
        toastSuccess(install ? S.plugins.deploymentInstalledToast(specifier) : S.common.saved);
      }
      return { ok: true, response: next };
    } catch (e) {
      // A failed install is said under its card, with the next steps; a failed removal toasts.
      const failed: InstallFailure = {
        failure: failureOf(e, { what: "a plugin could not be installed on the server" }),
        stage: lastStage,
        progress: lastProgress,
      };
      // Cancelled and rolled back: nothing failed, and the run that asked says what was undone.
      if (install && api.isInstallCancelled(e))
        return { ok: false, failure: failed, cancelled: true };
      if (isCurrentVisit()) {
        if (install) failInstall(specifier, failed);
        else toastApiError(e);
      }
      return { ok: false, failure: failed };
    } finally {
      setInstallRun((r) => (r?.run === run ? null : r));
      if (isCurrentVisit()) {
        setPendingSpecifier(null);
        setInstallProgress(null);
        setInstallStage(null);
        setPendingApply(null);
      }
    }
  };

  /**
   * Asks the server to cancel the install of `specifier` under way (05 「中途取消」); what it
   * answered, for the run to go on from.
   */
  const cancelServerInstall = async (specifier: string): Promise<ServerCancel> => {
    const current = installRun;
    if (current === null || current.specifier !== specifier) return "missing";
    try {
      await api.cancelPluginInstall(current.projectId, current.run);
      return "cancelling";
    } catch (e) {
      if (e instanceof api.ApiError && e.code === "install_committing") return "committing";
      if (e instanceof api.ApiError && e.code === "install_not_found") return "missing";
      return "failed";
    }
  };

  /**
   * From the server (admin): asks who would lose it first, for the confirm, then uninstalls it from
   * every Agent there and from the server itself (05 「插件库」 「安装模型」). `machineId` is the
   * card's machine (market-rows.ts `moduleTarget`): a machine is asked through this server's
   * tunnel, and its listing in this Project's table for that machine goes too, so the fleet sync
   * does not put it back.
   */
  const askServerUninstall = (
    specifier: string,
    name: string,
    machineId: string | undefined,
    row: PluginRow | null = null,
  ) => {
    if (projectId === null || machineId === undefined) return;
    const server = machineId === selfId ? null : machineId;
    setPendingServerUninstall({
      specifier,
      name,
      machineId,
      row,
      holders: null,
      error: null,
      deleteData: false,
    });
    api.getPluginHolders(specifier, server).then(
      (holders) =>
        setPendingServerUninstall((p) =>
          p?.specifier === specifier && p.machineId === machineId ? { ...p, holders } : p,
        ),
      (e: unknown) =>
        setPendingServerUninstall((p) =>
          p?.specifier === specifier && p.machineId === machineId
            ? { ...p, error: apiErrorText(e) }
            : p,
        ),
    );
  };
  /** What a server uninstall moved: the server, its library and every Agent's installs. */
  const afterServerUninstall = (server: string | null) => {
    reloadServerPlugins();
    if (projectId === null) return;
    if (server !== null) {
      installedPlugins.invalidate(installedPluginsKey(projectId, server));
      // The machine's own library and running modules, which its cards show, moved too.
      machineMarkets.find((m) => m.machineId === server)?.refresh();
      reloadMachineAgents(server);
    } else void reloadAgents();
    for (const t of installsTargets) rereadInstalls(projectId, t.machineId, t.agentId);
  };
  /**
   * The steps of an uninstall from a server (05 「插件库」 「安装模型」): off a machine's list
   * first when it is a machine's, then one request that takes it off every Agent there and out of
   * the library. Each Agent it left, and the data each kept, is a line of the run's log. The
   * per-Agent uninstall dialog ends with the same request when its reader asks for it.
   */
  const serverUninstallSteps = (target: {
    specifier: string;
    name: string;
    machineId: string;
    deleteData: boolean;
    /** The run's last step, named as the dialog it is part of names it. */
    stepName?: string;
    /**
     * Holds the re-reads the run's writes call for until its dialog closes: reading the lists
     * again moves the row, which would mount the plugin's detail again over the dialog (or, for a
     * card's dialog, take the card and its dialog away) before the run has said how it went.
     */
    reloadLater?: (reload: () => void) => void;
  }): UninstallStep[] => {
    const server = target.machineId === selfId ? null : target.machineId;
    const words = S.plugins.uninstallRun;
    const machineLabel = server === null ? null : nameOf(server);
    /** One write at a time on the page: the row shows it running, the other rows hold. */
    const holding = async (work: () => Promise<string | null>) => {
      if (projectId === null) return S.plugins.run.blocked;
      setServerUninstalling(true);
      setPendingSpecifier(target.specifier);
      try {
        return await work();
      } catch (e) {
        return apiErrorText(e);
      } finally {
        setServerUninstalling(false);
        setPendingSpecifier(null);
        const reload = () => afterServerUninstall(server);
        if (target.reloadLater !== undefined) target.reloadLater(reload);
        else reload();
      }
    };
    return [
      ...(server !== null && machineLabel !== null && projectId !== null
        ? [
            {
              key: "list",
              name: words.machineList(machineLabel),
              run: (log: (line: string) => void) =>
                holding(async () => {
                  await api.uninstallPlugin(projectId, target.specifier, server);
                  log(words.log.listRemoved(machineLabel));
                  return null;
                }),
            },
          ]
        : []),
      {
        key: "server",
        name: target.stepName ?? words.server,
        run: (log: (line: string) => void) =>
          holding(async () => {
            const done = await api.uninstallPluginFromServer(
              target.specifier,
              server,
              target.deleteData,
            );
            const failed: string[] = [];
            for (const a of done.agents) {
              log(words.log.serverAgent(a.agentName, a.projectName));
              for (const f of a.failed ?? []) {
                log(words.log.partFailed(f.name, f.error));
                failed.push(S.agentPlugins.failedPart(`${a.agentName} · ${f.name}`, f.error));
              }
              for (const k of a.keptData ?? []) log(words.log.keptData(k.path));
            }
            if (target.deleteData) log(words.log.deletedData);
            log(words.log.libraryRemoved(target.name));
            return failed.length > 0
              ? S.plugins.installModel.uninstalledPartly(
                  target.name,
                  failed.join(S.todo.listSeparator),
                )
              : null;
          }),
      },
    ];
  };

  /**
   * The install flow's server step (plugin-install-flow.tsx), an admin's: the flow itself says what
   * installing on the server does, so it runs without a second confirm — the same install a
   * module's own confirm runs, the version a market entry names included (a shipped module is a
   * list edit, not a download). A machine's card lists it for that machine in this server's
   * tables (market-rows.ts `moduleTarget`), and the machine downloads it when the list arrives.
   */
  const installServer = (row: PluginRow): Promise<ServerOutcome> | void => {
    const machineId = moduleTarget(row, viewMachine);
    if (row.module === undefined || projectId === null || machineId === undefined) return;
    const release = row.module.shipped ? undefined : row.module.entry?.version;
    return runDeploymentInstall(
      {
        specifier: row.module.specifier,
        name: row.name,
        install: true,
        shipped: row.module.shipped,
        ...(release !== undefined ? { version: release } : {}),
        projectId,
        machineId,
      },
      { quiet: true },
    );
  };

  /**
   * A member's server step: asks an admin to install the package on the server, recorded with the
   * current Agent so the admin sees who asked and for which Agent.
   */
  const askAdmin = async (row: PluginRow) => {
    if (projectId === null || row.module === undefined) return;
    try {
      await api.askPluginPackage(projectId, row.module.specifier, currentAgent?.agentId ?? null);
      toastSuccess(S.plugins.installModel.requestedToast(row.name));
    } catch (e) {
      toastApiError(e);
      throw e;
    }
  };

  /**
   * What the server holds changed (an import, a delete): the library, the registry and the
   * Project's list are read again, each standing on screen until its answer lands.
   */
  const reloadServerPlugins = () => {
    if (projectId) notifyPluginsChanged(projectId);
    reloadLibrary();
    pluginIndex.invalidate(INDEX_KEY);
    if (deploymentKey !== null) installedPlugins.invalidate(deploymentKey);
  };

  /**
   * Every Agent a library plugin can be installed on: this server's and each machine's own, in
   * one list in the Agents page's order, keyed so that two servers' Agents of one id stay two
   * (lib/agent-location.ts). A machine out of reach keeps its Agents as it last listed them —
   * its rows held, its installs counted as last seen — so a machine that blinks changes no row
   * and no count. The system Agent takes no plugin and is never one of them.
   */
  const placed = mixAgents(agents, machineLists).filter((row) => isConversationAgent(row.agent));
  const targets: InstallTarget[] = placed.map(({ agent, on }) =>
    on === null
      ? { key: agent.agentId, agent, machine: null }
      : {
          key: agentKey(on.machine.machineId, agent.agentId),
          agent,
          machine: {
            machineId: on.machine.machineId,
            label: on.machine.label,
            live: on.live,
            reason: on.reason,
          },
        },
  );
  // A machine's plugin is repaired there, by one of its Agents.
  const { repair, modal: repairModal } = usePluginRepair(agents, (machineId) =>
    targets.filter((t) => t.machine?.machineId === machineId).map((t) => t.agent),
  );
  const installsTargets: InstallsTarget[] = placed.map(({ agent, on }) => ({
    key: on === null ? agent.agentId : agentKey(on.machine.machineId, agent.agentId),
    agentId: agent.agentId,
    machineId: on?.machine.machineId ?? null,
    readable: on === null || on.machine.link === "connected",
  }));
  // A machine that leaves the Project's list takes what was read from it along: its Agents'
  // installs and the modules it ran are forgotten, here and in storage. Only a list that has
  // answered counts: the empty one a Project switch passes through is not every machine leaving.
  const machinesState = useMachines().state;
  const listedMachines =
    machinesState === null ? null : machineLists.map((list) => list.machine.machineId).join(",");
  const lastListed = useRef<{ projectId: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (projectId === null || listedMachines === null) return;
    const ids = listedMachines === "" ? [] : listedMachines.split(",");
    const before = lastListed.current;
    lastListed.current = { projectId, ids };
    if (before === null || before.projectId !== projectId) return;
    for (const gone of before.ids.filter((id) => !ids.includes(id))) {
      const prefix = readKey(projectId, gone);
      for (const key of agentInstalls.keys(prefix)) agentInstalls.forget(key);
      for (const key of installedPlugins.keys(prefix)) installedPlugins.forget(key);
    }
  }, [projectId, listedMachines]);
  const targetOf = (key: string) => targets.find((t) => t.key === key);
  /** The machine an install target lives on; null for this server. */
  const machineOfTarget = (key: string) => targetOf(key)?.machine?.machineId ?? null;
  /** A target's own Agent id: the key minus its machine. */
  const agentIdOf = (key: string) => targetOf(key)?.agent.agentId ?? key;
  /** After a change to one target: the list its counts and update marks are read from, again. */
  const reloadTargetAgents = (key: string) => {
    const machineId = machineOfTarget(key);
    if (machineId === null) void reloadAgents();
    else reloadMachineAgents(machineId);
  };

  // Installed skills, hook packages and MCP servers of every install target, each read on the
  // server it lives on and kept across visits (agent-installs.ts). An Agent not answered yet, or
  // whose read failed, is unknown — never "nothing installed" — and counts for nothing.
  const {
    installed: known,
    unknown,
    failed: unreadable,
  } = useAgentInstalls(projectId, installsTargets);
  /** What the page shows: the known installs, with a write in flight shown as it will be. */
  const installed: InstalledMap = useMemo(
    () => (writing.size === 0 ? known : new Map([...known, ...writing])),
    [known, writing],
  );
  /**
   * This server has not said yet what its own Agents hold: its Agent list is not in, or an
   * Agent of it has neither answered nor failed. Machines never hold this up.
   */
  const libraryPending =
    agentsLoading ||
    targets.some((t) => t.machine === null && unknown.has(t.key) && !unreadable.has(t.key));

  /**
   * A blank Agent was created from a card's install flow, on this server: its installs
   * are read first and the Agent list after, so its row joins the list already reading Installed.
   * A failed list read is said; the Agent exists either way.
   */
  const blankAgentCreated = async (agent: AgentSummary) => {
    if (!projectId) return;
    await readNewAgentInstalls(projectId, null, agent.agentId);
    try {
      await reloadAgents();
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Reads one target's lists again (Set up wrote its vault): what its MCP servers wait for moved. */
  const refreshAgentMcp = (key: string) => {
    if (!projectId) return;
    rereadInstalls(projectId, machineOfTarget(key), agentIdOf(key));
  };

  /**
   * One Agent's snapshot entry with a plugin marked present — each part at the library's own
   * version of it — or absent: its skills, its hook package when it ships one and its MCP
   * servers, all at once. A server marked present waits for nothing yet: the install's answer
   * says what it really waits for.
   */
  const withPlugin = (installs: AgentInstalls, plugin: PluginItem, on: boolean): AgentInstalls => {
    const skills = new Map(installs.skills);
    const hooks = new Map(installs.hooks);
    const mcp = new Map(installs.mcp);
    const workbenches = new Map(installs.workbenches);
    for (const w of plugin.workbenches ?? []) {
      if (on) workbenches.set(w.name, { plugin: plugin.name, version: w.version });
      else if (workbenches.get(w.name)?.plugin === plugin.name) workbenches.delete(w.name);
    }
    for (const skill of plugin.skills) {
      if (on) skills.set(skill.name, skill.version);
      else skills.delete(skill.name);
    }
    if (plugin.hooks.length > 0) {
      if (on) hooks.set(plugin.name, plugin.hookVersion ?? "");
      else hooks.delete(plugin.name);
    }
    for (const server of plugin.mcpServers) {
      if (on) {
        mcp.set(server.name, {
          name: server.name,
          transport: server.transport,
          target: server.target,
          plugin: plugin.name,
          missingKeys: [],
          signIn: server.signIn,
        });
      } else if (mcp.get(server.name)?.plugin === plugin.name) mcp.delete(server.name);
    }
    return { skills, hooks, mcp, workbenches };
  };

  /**
   * Install (any member) / uninstall (the Project owner) on one Agent: optimistic update, a
   * confirmation toast on success, rollback plus a toast on failure — a server name the Agent
   * already has from someone else is the server's refusal, named in the toast. Each is one
   * request for the whole plugin; an uninstall that could not remove some part still removed the
   * rest, and names what it left with why. The Agent list is re-read afterwards either way: the
   * card's counts and its `pluginUpdates` moved, and both are read off that list.
   */
  const toggleInstall = async (
    key: string,
    plugin: PluginItem,
    on: boolean,
    report?: QuietWrite,
  ) => {
    if (!projectId) return false;
    const prev = installed.get(key) ?? NO_INSTALLS;
    const target = targetOf(key);
    if (!target || target.machine?.live === false) return false;
    const agentId = agentIdOf(key);
    /** Every part goes to the server the Agent lives on. */
    const machineId = machineOfTarget(key);
    const where = { projectId, agentId, machineId };
    // Shown as it will be while the write runs; dropped once the answer is in the store (or
    // the write failed, which leaves the store as it was).
    const optimistic = withPlugin(prev, plugin, on);
    setWriting((m) => new Map(m).set(key, optimistic));
    const written = () =>
      setWriting((m) => {
        if (m.get(key) !== optimistic) return m;
        const next = new Map(m);
        next.delete(key);
        return next;
      });
    // A machine's Agent is named with its machine, as the dialog lists it.
    const agentName =
      target === undefined
        ? agentId
        : target.machine === null
          ? agentDisplayName(target.agent)
          : S.plugins.onMachine(agentDisplayName(target.agent), target.machine.label);
    try {
      if (on) {
        const done = await installOnAgent(where, [plugin.name]);
        if (report === undefined) {
          toastInstall(
            `${S.plugins.installedToast(plugin.name, agentName)}${S.agent.takesEffectSuffix}`,
            plugin.name,
            done.modules,
            target?.machine?.label,
          );
        }
      } else {
        // One request: the server takes every part apart. "Nothing of it is here" is the state
        // asked for (this page's snapshot was behind), so it does not fail the uninstall —
        // otherwise the row would be stuck at "Installed".
        const outcome = await uninstallFromAgent(
          where,
          plugin.name,
          plugin,
          report?.deleteData ?? false,
        );
        const failed = outcome.kind === "removed" ? outcome.failed : [];
        if (report !== undefined) {
          // The uninstall run says what came of it.
          report.onRemoved?.(outcome);
        } else if (failed.length > 0) {
          const named = failed.map((f) => S.agentPlugins.failedPart(f.name, f.error));
          toastFailure(
            toldFailure(
              S.agentPlugins.uninstallPartly(plugin.name, named.join(S.todo.listSeparator)),
              {
                what: "a plugin's parts could not all be removed",
                facts: [["Plugin", plugin.name]],
                detail: failed.map((f) => `${f.name}: ${f.error}`).join("\n"),
              },
            ),
          );
        } else {
          toastSuccess(
            `${S.plugins.uninstalledToast(plugin.name, agentName)}${S.agent.takesEffectSuffix}`,
          );
        }
      }
    } catch (e) {
      written();
      // A 404 of any other kind is a server without the request: a machine older than this page.
      if (report !== undefined) report.onError(writeErrorText(e, machineId));
      else toastWriteError(e, machineId);
      return false;
    }
    written();
    reloadTargetAgents(key);
    return true;
  };

  /**
   * Update reminder action: reinstall the current library copy on every outdated Agent
   * (install-again-is-update semantics). One success toast for the whole batch; on partial
   * failure the succeeded Agents keep their calibrated state and the first error is toasted.
   */
  const updateOutdated = async (name: string, keys: string[]) => {
    if (!projectId || keys.length === 0) return;
    const results = await Promise.allSettled(
      keys.map((key) =>
        installOnAgent({ projectId, agentId: agentIdOf(key), machineId: machineOfTarget(key) }, [
          name,
        ]),
      ),
    );
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (!failed) toastSuccess(S.plugins.updatedToast(name, keys.length));
    else toastApiError(failed.reason);
    // The outdated marks and the nav badge are both read off `AgentSummary.pluginUpdates`,
    // which this page's install map does not feed: without reloading the Agent list the dot
    // would survive the very update it led the user to. Runs after a partial failure too —
    // some Agent moved. A machine's Agents are read from that machine again.
    for (const machineId of new Set(keys.map(machineOfTarget))) {
      if (machineId === null) void reloadAgents();
      else reloadMachineAgents(machineId);
    }
  };

  /**
   * The notice's bulk action: reinstall the library copy of every outdated plugin, on every
   * Agent behind on it — the per-card update, over the whole page. The per-card and per-Agent
   * controls are untouched and remain the way to update just one.
   *
   * `Promise.allSettled` over one request per Agent, the shape the per-plugin update already
   * uses, and the same reload afterwards: the gate reads `AgentSummary.pluginUpdates`, which
   * this page's install map does not feed, so without it the dot would survive the very update
   * it led the user to. What is new is that a partial failure NAMES the Agents that did not take
   * it — on a control whose whole point is "all of them at once", a first-error toast leaves the
   * user unable to tell which half they are looking at.
   */
  const runBulkUpdate = async (plan: PluginUpdatePlan) => {
    if (!projectId || plan.perAgent.length === 0) return;
    setBulkRunning(true);
    const labels = plan.perAgent.map(({ agentId }) => {
      const agent = agents.find((a) => a.agentId === agentId);
      return agent ? agentDisplayName(agent) : agentId;
    });
    const results = await Promise.allSettled(
      // The plan is built from this server's Agents, as the update badge counts them.
      plan.perAgent.map(({ agentId, names }) =>
        installOnAgent({ projectId, agentId, machineId: null }, names),
      ),
    );
    const outcome = bulkOutcome(labels, results);
    if (outcome.allOk) toastSuccess(S.todo.bulkDone(outcome.ok));
    else {
      const failure = firstFailure(results);
      toastApiError(failure, {
        text: `${S.todo.bulkPartial(outcome.ok, failedList(outcome.failed, S.todo.listSeparator))} — ${apiErrorText(failure)}`,
      });
    }
    // Runs after a partial failure too — some Agent moved, and the gate has to see it. Guarded,
    // because `reloadAgents` rejects on a failed list read and the busy flag disables every
    // control here, the dialog's Cancel included: a reload that failed after the writes landed
    // would otherwise leave the page frozen with nothing saying why.
    try {
      await reloadAgents();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBulkRunning(false);
      setPendingBulk(null);
    }
  };

  /**
   * Quick start: a plugin's demo, opened as a new-chat draft on the currently selected Agent —
   * written, never sent, so nothing runs (and no token is spent) until the person sends it. The
   * prompt goes in per UI language, overwriting the draft body (any typed-but-unsent text is
   * parked as a draft conversation first, draft-sessions.ts), with the demo's skills
   * pre-selected, goal mode on when the demo is a goal, and the plugin's composer switch on when
   * it has one. handoffAgentId must be cleared: a leftover handoff target would forward the demo
   * to a different Agent. Without a demo (a plugin of hooks alone, opened from the market's
   * Open) the draft is the plain new chat on that Agent, its text left as it was.
   */
  const openQuickStart = (
    quickStart: QuickStartItem | null,
    plugin: PluginItem,
    target: InstallTarget,
  ) => {
    const agentId = target.agent.agentId;
    const place = target.machine ? { machineId: target.machine.machineId, workspace: "" } : {};
    if (!agentId) return;
    if (userId && projectId) {
      // Typed-but-unsent draft text becomes a parked draft conversation instead of being
      // clobbered by the canned invocation body, and the Workspace and approval mode start on
      // the Project's new-chat defaults (new-chat.ts).
      prepareNewChatDraft(userId, projectId);
      const key = draftKey(userId, projectId);
      const { skills: _skills, goal: _goal, promptHooks: _promptHooks, ...rest } = loadDraft(key);
      saveDraft(key, {
        ...rest,
        ...place,
        agentId,
        ...(quickStart !== null
          ? { text: localizedText(locale, quickStart.prompt, quickStart.promptZh) }
          : {}),
        ...(quickStart?.skills !== undefined && quickStart.skills.length > 0
          ? { skills: quickStart.skills }
          : {}),
        ...(quickStart?.goal === true ? { goal: true as const } : {}),
        ...(plugin.composerMode === true && quickStart?.goal !== true
          ? { promptHooks: [plugin.name] }
          : {}),
        handoffAgentId: undefined,
      });
    }
    if (!target.machine) setCurrentAgentId(agentId);
    navigate(`/chat/${DRAFT_SESSION_ID}`, { state: { agentId, ...place } });
  };

  /** A library plugin waiting for "install on this Agent, then quick start" to be confirmed. */
  const [pendingQuickStart, setPendingQuickStart] = useState<{
    plugin: PluginItem;
    key: string;
    projectId: string | null;
  } | null>(null);
  const [quickStartInstalling, setQuickStartInstalling] = useState(false);

  /** A library plugin's quick start: on an Agent that has all of it, it opens; otherwise installing comes first, and is asked. */
  const quickStartLibrary = (plugin: PluginItem, target: InstallTarget | undefined) => {
    const demo = libraryQuickStart(plugin);
    if (demo === null || !target || target.machine?.live === false) return;
    if (pluginComplete(plugin, installed.get(target.key))) openQuickStart(demo, plugin, target);
    else setPendingQuickStart({ plugin, key: target.key, projectId });
  };

  const quickTarget =
    pendingQuickStart?.projectId === projectId && pendingQuickStart
      ? targetOf(pendingQuickStart.key)
      : undefined;
  const confirmQuickStartInstall = async () => {
    if (!pendingQuickStart || !quickTarget || quickTarget.machine?.live === false) return;
    const { plugin } = pendingQuickStart;
    setQuickStartInstalling(true);
    const ok = await toggleInstall(quickTarget.key, plugin, true);
    setQuickStartInstalling(false);
    setPendingQuickStart(null);
    const demo = libraryQuickStart(plugin);
    if (ok && demo !== null && isCurrentVisit()) openQuickStart(demo, plugin, quickTarget);
  };

  // The rows for the header's choice, and where each one's actions go (market-rows.ts).
  const penguinVersion = registry.value?.penguinVersion ?? library.value?.penguinVersion;
  const here = useMemo(
    () => ({ groups: groups ?? [], tables: deployment, index: index ?? [], penguinVersion }),
    [groups, deployment, index, penguinVersion],
  );
  const view = useMemo(
    () =>
      allMachines ? ({ all: true } as const) : ({ all: false, machineId: viewMachine } as const),
    [allMachines, viewMachine],
  );
  const { allRows, compatibleRows, excludedRows, hiddenIncompatible, rows } = useMemo(() => {
    const all = marketRows(view, here, machineMarkets, fallback.value);
    const compat = marketRows(view, here, machineMarkets, fallback.value, {
      compatibleOnly: true,
    });
    const compatKeys = new Set(compat.map((r) => r.key));
    const excluded = all.filter((r) => !compatKeys.has(r.key));
    return {
      allRows: all,
      compatibleRows: compat,
      excludedRows: excluded,
      hiddenIncompatible: excluded.length,
      rows: compatibleOnly ? compat : all,
    };
  }, [view, here, machineMarkets, fallback.value, compatibleOnly]);
  const categories = useMemo(
    () =>
      pluginCategories(
        [...(groups ?? []), ...machineMarkets.flatMap((m) => m.library ?? [])],
        locale,
      ),
    [groups, machineMarkets, locale],
  );
  const targetsFor = (row: PluginRow) => rowTargets(row, targets);
  const usages = useMemo(() => {
    const map = new Map<string, LibraryUsage>();
    for (const row of [...allRows, ...compatibleRows]) {
      if (row.library !== undefined && !map.has(row.key)) {
        map.set(
          row.key,
          libraryUsage(
            row.library,
            rowTargets(row, targets).map((t) => ({
              agentId: t.key,
              pluginUpdates: t.agent.pluginUpdates,
              lastSeen: t.machine !== null && t.machine.live === false,
            })),
            installed,
          ),
        );
      }
    }
    return map;
  }, [allRows, compatibleRows, targets, installed]);
  /** How the library's server modules stand on the server a row comes from: its own answer says. */
  const moduleStatesOf = (row: PluginRow) =>
    (row.origin === undefined
      ? deployment
      : (machineMarkets.find((m) => m.machineId === row.origin!.machineId)?.running ?? null)
    )?.modules ?? [];
  const statusOf = (row: PluginRow): PluginStatus =>
    pluginStatus(
      row,
      usages.get(row.key) ?? null,
      row.library?.modules === true
        ? moduleStatesOf(row).find((m) => m.plugin === row.library!.name)
        : undefined,
    );
  const unsatisfiedCount = useMemo(
    () => rows.filter((row) => row.module?.unsatisfied !== undefined).length,
    [rows],
  );
  const searching = query.trim() !== "";
  // The tabs come from the whole list, not the search's matches, so typing never moves them.
  // One control picks what shows: the category tabs (06 「插件库页」, 2026-12-08).
  const { sections, tab, sortedTabRows } = useMemo(() => {
    const statusFor = (row: PluginRow): PluginStatus =>
      pluginStatus(
        row,
        usages.get(row.key) ?? null,
        row.library?.modules === true
          ? (
              (row.origin === undefined
                ? deployment
                : (machineMarkets.find((m) => m.machineId === row.origin!.machineId)?.running ??
                  null)
              )?.modules ?? []
            ).find((m) => m.plugin === row.library!.name)
          : undefined,
      );
    const nextSections = groupRows(rows, statusFor, "category", categories);
    const nextTab = tabRows(nextSections, tabParam, rows, query);
    const nextSorted = sortRows(nextTab.rows, "featured", {
      title: (row) => rowTitle(row, locale),
      selected: market?.selected ?? [],
      usedBy: (row) => usages.get(row.key)?.usedBy.length ?? 0,
    });
    return { sections: nextSections, tab: nextTab, sortedTabRows: nextSorted };
  }, [rows, usages, deployment, machineMarkets, categories, tabParam, query, locale, market]);
  const activeTab = tab.active;
  // The curation's order: the selected plugins first, the rest by name — decided when the list
  // first shows and when the reader changes the tab, the search or the filter; rows that arrive
  // later join at the end, so nothing moves under the reader (stable-order.ts).
  const visible = useStableOrder(
    sortedTabRows,
    rowIdentity,
    `${activeTab}\n${query.trim()}\n${compatibleOnly}\n${allMachines ? "*" : viewMachine}\n${locale}`,
  );
  // Only attribute an empty result to compatibility when an excluded row matches this tab + query.
  const hiddenMatchingHere =
    visible.length === 0 && tab.elsewhere === 0 && compatibleOnly && hiddenIncompatible > 0
      ? (() => {
          const excludedSections = groupRows(excludedRows, statusOf, "category", categories);
          const inActiveTab =
            activeTab === ALL_TAB
              ? excludedRows
              : (excludedSections.find((section) => section.id === activeTab)?.rows ?? []);
          return inActiveTab.filter((row) => rowMatches(row, query)).length;
        })()
      : 0;
  const categoryTitle = (id: string) => categories.find((c) => c.id === id)?.title ?? id;
  /**
   * The row a link's `?plugin=` (or pending optimistic open) names; its detail opens even when
   * its card is not in the grid. Matches visible rows by stable identity first so a connected
   * machine's card or a duplicate-name card never mounts a second fallback sheet alongside it.
   */
  const detailMachine = params.get(DETAIL_MACHINE_PARAM);
  const detailMarket = machineMarkets.find((m) => m.machineId === detailMachine);
  const openDetailKey =
    (location.state as { pluginDetailKey?: string } | null)?.pluginDetailKey ?? null;
  const findByStableKey = (key: string) =>
    visible.find((row) => rowStableKey(row) === key) ??
    rows.find((row) => rowStableKey(row) === key) ??
    allRows.find((row) => rowStableKey(row) === key);
  const findByNameAndMachine = (name: string, machineId: string | undefined) => {
    if (machineId !== undefined) {
      return (
        visible.find((row) => row.name === name && row.origin?.machineId === machineId) ??
        rows.find((row) => row.name === name && row.origin?.machineId === machineId) ??
        allRows.find((row) => row.name === name && row.origin?.machineId === machineId) ??
        marketRows({ all: false, machineId }, here, machineMarkets, null).find(
          (row) => row.name === name,
        )
      );
    }
    return (
      visible.find((row) => row.name === name && row.origin === undefined) ??
      rows.find((row) => row.name === name && row.origin === undefined) ??
      allRows.find((row) => row.name === name && row.origin === undefined) ??
      visible.find((row) => row.name === name) ??
      rows.find((row) => row.name === name) ??
      allRows.find((row) => row.name === name)
    );
  };
  const openRow =
    openName === null
      ? undefined
      : ((openDetailKey !== null ? findByStableKey(openDetailKey) : undefined) ??
        (detailMarket !== undefined
          ? findByNameAndMachine(openName, detailMarket.machineId)
          : undefined) ??
        findByNameAndMachine(openName, undefined));
  const openVisibleIndex =
    openRow === undefined
      ? -1
      : visible.findIndex((row) => row === openRow || rowStableKey(row) === rowStableKey(openRow));
  const openVisibleRow = openVisibleIndex === -1 ? undefined : visible[openVisibleIndex];

  const cardProps = (row: PluginRow): PluginCardProps => {
    const choices = targetsFor(row);
    const current = rowCurrentTarget(row, choices, currentAgent?.agentId, (t) =>
      row.library === undefined ? false : pluginComplete(row.library, installed.get(t.key)),
    );
    /** The machine a module change of this row is listed for, in this server's tables. */
    const rowMachine = moduleTarget(row, viewMachine);
    const live = row.origin?.live !== false;
    const ownPackage = offersPackageUpdate(row);
    return {
      marketCard: true,
      layout: layout === "list" ? "row" : "cover",
      currentAgentId: current?.key,
      // Matched against the single resolved visible row so at most one sheet ever opens.
      detailOpen: openVisibleRow !== undefined ? row === openVisibleRow : row === openRow,
      onDetailOpenChange: (open) => (open ? openDetail(row) : closeDetail()),
      art: artOf(market, row),
      selected: isSelected(market, row),
      onOpenApp: (appId) => void navigate(appWindowPath(appId)),
      row,
      status: statusOf(row),
      usage: usages.get(row.key) ?? null,
      categoryTitle: categoryTitle(row.category),
      // Outside its category's own tab, a card names its category.
      showCategory: activeTab === ALL_TAB,
      targets: live
        ? choices
        : choices.map((t) => (t.machine ? { ...t, machine: { ...t.machine, live: false } } : t)),
      blankAgent: {
        library: pickLibrary,
        onCreated: blankAgentCreated,
        onDeleted: () => reloadAgents().catch(() => undefined),
      },
      installed,
      unknown,
      failed: unreadable,
      pending:
        (row.module !== undefined && modulesPendingFor(row)) ||
        (row.library !== undefined && libraryPending),
      locating: libraryPending,
      canQuickStart: live && !!current,
      isAdmin,
      isOwner,
      projectId,
      busy:
        row.module !== undefined &&
        pendingSpecifier === row.module.specifier &&
        !serverUninstalling,
      progress:
        row.module !== undefined && installProgress?.specifier === row.module.specifier
          ? installProgress
          : null,
      stage:
        row.module !== undefined && installStage?.specifier === row.module.specifier
          ? installStage.stage
          : null,
      failure:
        row.module !== undefined ? (installFailures.get(row.module.specifier) ?? null) : null,
      remoteInstall: rowMachine !== undefined && selfId !== undefined && rowMachine !== selfId,
      serverLog:
        row.module !== undefined && installLog?.specifier === row.module.specifier
          ? installLog.lines
          : [],
      serverRun:
        row.module !== undefined &&
        installRun?.specifier === row.module.specifier &&
        installRun.cancellable !== null
          ? { cancellable: installRun.cancellable }
          : null,
      ...(row.module !== undefined
        ? { onCancelServer: () => cancelServerInstall(row.module!.specifier) }
        : {}),
      // A cancelled install's undo of its server step: the package out of this server's library.
      ...(isAdmin && row.module !== undefined && rowMachine !== undefined && rowMachine === selfId
        ? {
            onRemoveFromLibrary: async () => {
              try {
                await api.uninstallPluginFromServer(row.module!.specifier, null, false);
              } catch (e) {
                return api.apiErrorText(e);
              }
              if (projectId !== null) notifyPluginsChanged(projectId);
              reloadLibrary();
              pluginIndex.invalidate(INDEX_KEY);
              if (projectId !== null)
                installedPlugins.invalidate(installedPluginsKey(projectId, null));
              return null;
            },
          }
        : {}),
      onRefreshLibrary: () => {
        // The library the row's plugin lands in: its machine's, else this server's.
        const market =
          rowMachine !== undefined && rowMachine !== selfId
            ? machineMarkets.find((m) => m.machineId === rowMachine)
            : undefined;
        if (market !== undefined) market.refresh();
        else void pluginLibrary.read(LIBRARY_KEY, readLibrary);
      },
      onDismissFailure: () => {
        if (row.module !== undefined) failInstall(row.module.specifier, null);
      },
      ...openOptions(rowPackage(row), row.origin?.machineId ?? null),
      onOpenSources: () => openView("sources"),
      onConfigureWithAi: () => {
        const spec = row.module?.specifier ?? row.name;
        const fail = row.module !== undefined ? installFailures.get(row.module.specifier) : null;
        configureSourcesWithAi([{ specifier: spec, error: fail?.failure.text ?? "" }]);
      },
      onImportFile: () => setImportOpen(true),
      onInstallServer: () => installServer(row),
      onAskAdmin: () => askAdmin(row),
      ...(isAdmin && rowMachine !== undefined && live
        ? {
            onServerUninstall: () =>
              askServerUninstall(
                row.module?.specifier ?? row.library?.package ?? row.name,
                row.name,
                rowMachine,
                row,
              ),
          }
        : {}),
      // An admin's per-Agent uninstall may take a downloaded plugin out of the library too, once
      // no other Agent holds it; a shipped or linked one is not the library's to drop.
      ...(isAdmin &&
      rowMachine !== undefined &&
      live &&
      row.library?.source === "installed" &&
      !rowBuiltin(row) &&
      rowLinked(row) === null
        ? {
            libraryRemoval: {
              holders: () =>
                api.getPluginHolders(
                  row.library!.package,
                  rowMachine === selfId ? null : rowMachine,
                ),
              steps: (deleteData: boolean, reloadLater: (reload: () => void) => void) =>
                serverUninstallSteps({
                  specifier: row.module?.specifier ?? row.library!.package,
                  name: row.name,
                  machineId: rowMachine,
                  deleteData,
                  stepName: S.plugins.uninstallRun.library,
                  reloadLater,
                }),
            },
          }
        : {}),
      blocked: rowBlocked(row, viewMachine, pendingSpecifier),
      onQuickStart: (plugin) => quickStartLibrary(plugin, current),
      onOpenChat: (plugin, target) => openQuickStart(libraryQuickStart(plugin), plugin, target),
      onToggleInstall: toggleInstall,
      onUpdateOutdated: updateOutdated,
      // The update offer reads this server's own install, so only this server's cards make it.
      showPackageUpdates: ownPackage && (allMachines || viewingHere),
      onModuleApply: (install, version) => {
        if (row.module !== undefined && projectId !== null && rowMachine !== undefined) {
          setPendingApply({
            specifier: row.module.specifier,
            name: row.name,
            install,
            shipped: row.module.shipped,
            version,
            ...(ownPackage && version ? { release: packageUpdate(row.module.entry) } : {}),
            projectId,
            machineId: rowMachine,
          });
        }
      },
      onRepair:
        isAdmin && !row.origin && row.module?.unsatisfied !== undefined
          ? () =>
              repair({
                specifier: row.module!.specifier,
                disabled: row.module!.state === "disabled",
                reason: row.module!.unsatisfied!,
                machineId: rowMachine !== undefined && rowMachine !== selfId ? rowMachine : null,
              })
          : null,
      ...(batchMode &&
      isAdmin &&
      row.module !== undefined &&
      !row.module.shipped &&
      row.module.state === "none" &&
      row.library === undefined &&
      rowMachine !== undefined
        ? (() => {
            const key = batchSelectKey(rowMachine, row.module!.specifier);
            return {
              batchMode: true,
              batchSelected: batchSelected.includes(key),
              onToggleBatchSelect: () => {
                setBatchSelected((prev) =>
                  prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
                );
              },
            };
          })()
        : {}),
      onMcpChanged: refreshAgentMcp,
    };
  };
  /** A server module not here yet that an admin can download with others in one batch. */
  const isBatchEligible = (r: PluginRow) =>
    r.module !== undefined &&
    !r.module.shipped &&
    r.module.state === "none" &&
    r.library === undefined &&
    moduleTarget(r, viewMachine) !== undefined;
  const latestRowPropsRef = useRef(new Map<string, PluginCardProps>());
  const nextRowPropsByKey = new Map<string, PluginCardProps>();
  useLayoutEffect(() => {
    latestRowPropsRef.current = nextRowPropsByKey;
  });
  // Keyed by the plugin, not the row: a market row becomes a library row once the server has it
  // and a market row again once it leaves, and the card — with its open detail and the install or
  // uninstall dialog over it — must stay mounted through both, or the detail mounts again on top
  // of that dialog. A machine's card keeps its machine in the key, beside this server's card of
  // the same plugin; namesakes on one machine take their rank.
  const cards = (list: readonly PluginRow[]) => {
    const seen = new Map<string, number>();
    return list.map((row) => {
      const id = rowIdentity(row);
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      const slotKey = n === 0 ? id : `${id}#${n}`;
      const rowProps = cardProps(row);
      nextRowPropsByKey.set(slotKey, rowProps);
      return (
        <MemoPluginCardRow
          key={slotKey}
          slotKey={slotKey}
          props={rowProps}
          latestRowPropsRef={latestRowPropsRef}
        />
      );
    });
  };
  /** Some row can be downloaded in a batch (an admin's server package not here yet). */
  const batchAvailable = rows.some(isBatchEligible);
  // The filter bar sticks to the top of the page's scroller; it takes its hairline only while
  // content is under it, which is while the sentinel above it has scrolled out.
  const barSentinel = useRef<HTMLDivElement>(null);
  const [barStuck, setBarStuck] = useState(false);
  useEffect(() => {
    const sentinel = barSentinel.current;
    if (sentinel === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setBarStuck(entry !== undefined && !entry.isIntersecting),
      { root: sentinel.closest('[data-slot="page-frame"]'), threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);
  const tabs = [
    { key: ALL_TAB, label: S.plugins.tabAll },
    ...sections.map((s) => ({ key: s.id, label: s.title })),
  ];

  const resultsBox = useRef<HTMLDivElement>(null);
  useSwapFade(
    resultsBox,
    error && rows.length === 0
      ? "error"
      : groups === null && rows.length === 0
        ? "loading"
        : visible.length > 0
          ? `${allMachines && visible.some((row) => row.origin !== undefined) ? "machines" : "cards"}:${layout}`
          : "none",
  );

  // The kit's page frame: the scroller with its gutter reserved (a search that shortens the page
  // moves nothing sideways), and the one column every top-level page shares.
  return (
    <PageFrame>
      <>
        {shown && (
          <PageHeader ref={headerRef} hidden>
            <PageHeaderContent>
              <PageHeaderTitle>
                {S.plugins.pageTitle}
                <InfoPopover subject={S.plugins.pageTitle}>{S.plugins.pageDesc}</InfoPopover>
              </PageHeaderTitle>
            </PageHeaderContent>
            <PluginsHeaderActions
              isAdmin={isAdmin}
              batch={
                isAdmin && projectId !== null && (batchMode || rows.some(isBatchEligible))
                  ? {
                      on: batchMode,
                      onToggle: () =>
                        setBatchMode((was) => {
                          if (was) setBatchSelected([]);
                          return !was;
                        }),
                    }
                  : null
              }
              machinePicker={
                otherMachines.length > 0 ? (
                  <MachinePicker
                    aria-label={S.plugins.viewMachine}
                    choices={machineChoices}
                    value={allMachines ? ALL_MACHINES : (viewMachine ?? SELF_PENDING)}
                    onChange={(id) => {
                      if (id !== SELF_PENDING) setPickedMachine(id === ALL_MACHINES ? null : id);
                    }}
                  />
                ) : null
              }
              waiting={waitingRequests}
              onOpenSources={() => openView("sources")}
              onOpenRequests={() => openView("requests")}
              onImport={() => setImportOpen(true)}
            />
          </PageHeader>
        )}
        {/* The page's notices, one stack: what waits, what is degraded, what cannot run. */}
        <div className="flex flex-col gap-3 empty:hidden">
          {/* Last stop on the plugins trail: what the sidebar's dot was pointing at, the control
          that takes all of it in one press, and the way to clear it for someone who has looked
          and decided to stay on the installed copies. A plugin is never NEW here — one nobody
          has installed is not waiting for anyone — so the line states the upgradable count
          alone rather than padding it with a zero. The per-card update buttons below remain
          the way to take just one. */}
          {todo && (
            <TodoNotice
              text={S.plugins.changesUpdatable(noticeCounts(todo).updated)}
              busy={bulkRunning}
              onAction={() => setPendingBulk(pluginUpdatePlan(agents))}
              onDismiss={() => dismissTodo(projectId, "plugins", todo.signature)}
            />
          )}
          {indexFailures.length > 0 && <SourceFailuresNotice failures={indexFailures} />}
          {indexPending > 0 && (
            <PageNotice>{S.pluginRegistry.sourcePending(indexPending)}</PageNotice>
          )}
          {/* While searching, sources still loading mean the results — and especially an empty
            result — are not yet final: say so rather than let noMatch read as "does not exist". */}
          {searching && (indexPending > 0 || (registry.reading && index === null)) && (
            <PageNotice>{S.pluginRegistry.searchWhileDownloading}</PageNotice>
          )}
          {/* A machine whose cards stand as last answered: out of reach, or a read failed. */}
          {offlineMarkets.length > 0 && (
            <PageNotice
              {...(offlineMarkets.some((m) => m.retryable)
                ? {
                    action: {
                      label: S.common.retry,
                      onClick: () =>
                        offlineMarkets.filter((m) => m.retryable).forEach((m) => m.refresh()),
                    },
                  }
                : {})}
            >
              {S.appCenter.machinesOffline(offlineMarkets.map((m) => m.label).join(", "))}
            </PageNotice>
          )}
          {/* Only while there is no answer to show: a failed re-read changes nothing on screen. */}
          {fallbackKey !== null &&
            viewMachine !== undefined &&
            fallback.value === null &&
            fallback.error !== null && (
              <PageNotice>
                {S.plugins.machineUnreadable(nameOf(viewMachine), fallback.error)}
              </PageNotice>
            )}
          {deployment !== null && viewingHere && deployment.restartPending && (
            <PageNotice>{S.plugins.restartPending}</PageNotice>
          )}
          <IncompatibleNotice unsatisfied={unsatisfiedCount} />
          <ModuleRequestsNotice waiting={waitingRequests} onView={() => openView("requests")} />
        </div>
        {isAdmin && projectId !== null && (
          // The import goes into the library of the machine in view; "All machines" and "This
          // server" are this server's own library.
          <ImportPluginModal
            open={importOpen}
            projectId={projectId}
            machine={
              importMachine === null
                ? null
                : { machineId: importMachine, label: nameOf(importMachine) }
            }
            agentId={
              pickDefaultAgent(
                importMachine === null
                  ? agents
                  : targets
                      .filter((t) => t.machine?.machineId === importMachine)
                      .map((t) => t.agent),
              )?.agentId ?? null
            }
            onClose={() => setImportOpen(false)}
            onInstalled={() => {
              reloadServerPlugins();
              if (importMachine !== null) {
                machineMarkets.find((m) => m.machineId === importMachine)?.refresh();
              }
            }}
          />
        )}

        {/* Where the bar's top edge rests: once it scrolls out, the bar below is stuck. On a phone,
            where the bar scrolls away with the page, it stays in view instead. */}
        <div ref={barSentinel} aria-hidden className="-mb-6 h-px max-sm:sticky max-sm:top-0" />
        <div
          data-testid="plugins-filter-bar"
          // Over a wallpaper: clear at rest; stuck, it paints the page colour and the image again.
          data-sticky-head=""
          data-stuck={barStuck ? "" : undefined}
          data-wallpaper-surface={barStuck ? undefined : "canvas"}
          className={cn(
            // A phone keeps the bar in the flow: stuck, its three lines would take a sixth of the screen.
            "z-sticky -mx-1 -mt-2 flex flex-col gap-3 border-b border-transparent bg-background px-1 pt-2 sm:sticky sm:top-0",
            barStuck && "sm:border-border sm:pb-2",
          )}
        >
          {/* The bar: search and layout toggle first, then how the results are grouped and sorted;
              on a phone the grouping and sort selects wrap to a full line underneath. */}
          <div className="flex flex-wrap items-center gap-2">
            <DeferredPluginSearch
              value={query}
              placeholder={S.plugins.searchPlaceholder}
              onCommit={setQuery}
            />
            {/* An exclusive view switch: a Segmented, whose chip slides to the chosen layout. */}
            <Segmented
              className="shrink-0"
              aria-label={S.plugins.layoutLabel}
              size="sm"
              value={layout}
              onValueChange={(picked) => {
                if (picked === "cards" || picked === "list") chooseLayout(picked);
              }}
            >
              <SegmentedItem value="cards" aria-label={S.plugins.cardsLayout}>
                <LayoutGridIcon />
              </SegmentedItem>
              <SegmentedItem value="list" aria-label={S.plugins.listLayout}>
                <ListIcon />
              </SegmentedItem>
            </Segmented>
            <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
              <PluginsListControls
                compatibleOnly={compatibleOnly}
                hiddenIncompatible={hiddenIncompatible}
                onToggleCompatibleOnly={() => setCompatibleOnly((prev) => !prev)}
              />
            </div>
          </div>
          {batchMode &&
            isAdmin &&
            projectId !== null &&
            (() => {
              const downloadable = visible.filter(isBatchEligible);
              const pickedRows = rows.filter((r) => {
                if (!isBatchEligible(r)) return false;
                const target = moduleTarget(r, viewMachine)!;
                return batchSelected.includes(batchSelectKey(target, r.module!.specifier));
              });
              return (
                <Item variant="muted" data-testid="batch-download-bar">
                  <ItemMedia variant="icon">
                    <DownloadIcon />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>
                      {S.plugins.installModel.batch.selectedCount(pickedRows.length)}
                    </ItemTitle>
                  </ItemContent>
                  <ItemActions className="flex-wrap">
                    {downloadable.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid="batch-select-all"
                        onClick={() =>
                          setBatchSelected(
                            downloadable.map((r) =>
                              batchSelectKey(moduleTarget(r, viewMachine)!, r.module!.specifier),
                            ),
                          )
                        }
                      >
                        {S.plugins.installModel.batch.selectAllDownloadable(downloadable.length)}
                      </Button>
                    )}
                    {pickedRows.length > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => setBatchSelected([])}>
                        {S.plugins.installModel.batch.clearSelection}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      disabled={
                        pickedRows.length === 0 || pendingSpecifier !== null || batchRunning
                      }
                      data-testid="batch-download-open"
                      onClick={() => {
                        if (batchRunningRef.current) return;
                        const items: BatchPluginItem[] = [];
                        for (const r of pickedRows) {
                          const targetMachine = moduleTarget(r, viewMachine);
                          if (targetMachine === undefined) continue;
                          const targetLabel =
                            targetMachine === selfId
                              ? S.plugins.installModel.thisServer
                              : (machineChoices.find((c) => c.value === targetMachine)?.label ??
                                targetMachine);
                          const entry = r.module?.entry;
                          const localVer = entry?.localInstall?.version;
                          const reasons: NonNullable<BatchPluginItem["reasons"]> =
                            entry?.localInstall?.updateAvailable &&
                            localVer !== undefined &&
                            entry.version !== undefined
                              ? [
                                  { kind: "update", from: localVer, to: entry.version },
                                  {
                                    kind: "requester",
                                    label: S.plugins.installModel.batch.reasonManual,
                                    manual: true,
                                  },
                                ]
                              : [
                                  {
                                    kind: "requester",
                                    label: S.plugins.installModel.batch.reasonManual,
                                    manual: true,
                                  },
                                ];
                          items.push({
                            specifier: r.module!.specifier,
                            title:
                              entry !== undefined
                                ? localizedText(locale, entry.title ?? r.name, entry.titleZh) ||
                                  r.name
                                : r.name,
                            ...(entry?.version !== undefined ? { version: entry.version } : {}),
                            machineId: targetMachine,
                            machineLabel: targetLabel,
                            reasons,
                            onOpenPlugin: () => openDetail(r),
                          });
                        }
                        if (items.length === 0) return;
                        setBatchModal({
                          jobId: String(++batchJobSeq.current),
                          projectId,
                          visit,
                          items,
                        });
                      }}
                    >
                      {S.plugins.installModel.batch.downloadSelected(pickedRows.length)}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setBatchMode(false);
                        setBatchSelected([]);
                      }}
                    >
                      {S.plugins.installModel.batch.exitSelectMode}
                    </Button>
                  </ItemActions>
                </Item>
              );
            })()}
          {sections.length > 0 && (
            <Tabs value={activeTab} onValueChange={(key) => selectTab(String(key))}>
              <TabsList variant="line" overflow="menu" className="w-full justify-start">
                {tabs.map((t) => (
                  <TabsTrigger key={t.key} value={t.key} className="flex-none">
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
        </div>

        {/* The placeholders, the failure, the cards and the empty notes take turns in one box: each
            arrives with a fade instead of a cut. */}
        <div ref={resultsBox}>
          {error && rows.length === 0 ? (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle className="font-normal">{error}</AlertTitle>
              <AlertAction>
                <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                  {S.common.retry}
                </Button>
              </AlertAction>
            </Alert>
          ) : groups === null && rows.length === 0 ? (
            // The cards' own grid, so the placeholders stand in the columns the cards will take.
            <div role="status" aria-busy="true">
              <span className="sr-only">{S.common.loading}</span>
              <MarketGrid layout={layout}>
                {Array.from({ length: 6 }, (_, i) => (
                  <MarketCardSkeleton key={i} />
                ))}
              </MarketGrid>
            </div>
          ) : visible.length > 0 ? (
            allMachines && visible.some((row) => row.origin !== undefined) ? (
              // Across machines: a section per machine, this server first, each headed by the
              // machine's name; the grouping (the tabs) applies inside each, and no card names its
              // machine.
              <div className="flex flex-col gap-10">
                {machineSections(visible).map((section) => (
                  <Section
                    key={section.machineId ?? ""}
                    data-machine={section.machineId ?? undefined}
                    aria-label={section.label ?? S.plugins.installModel.thisServer}
                  >
                    <SectionHeader>
                      <SectionTitle render={<h2 />} className="gap-2">
                        <ServerIcon aria-hidden className="size-4 text-muted-foreground" />
                        {section.label ?? S.plugins.installModel.thisServer}
                      </SectionTitle>
                    </SectionHeader>
                    <MarketGrid layout={layout}>{cards(section.rows)}</MarketGrid>
                  </Section>
                ))}
              </div>
            ) : (
              <MarketGrid layout={layout}>{cards(visible)}</MarketGrid>
            )
          ) : tab.elsewhere > 0 ? (
            <NoResults
              text={S.plugins.noMatchHere(tab.elsewhere)}
              action={{ label: S.plugins.showAllResults, onClick: () => selectTab(ALL_TAB) }}
            />
          ) : compatibleOnly && hiddenMatchingHere > 0 ? (
            <NoResults
              text={S.plugins.hiddenByCompatibility(hiddenMatchingHere)}
              action={{
                label: S.plugins.showIncompatible,
                onClick: () => setCompatibleOnly(false),
              }}
            />
          ) : (
            <NoResults
              text={
                searching && (indexPending > 0 || (registry.reading && index === null))
                  ? S.pluginRegistry.searchWhileDownloading
                  : S.plugins.noMatch
              }
            />
          )}
        </div>

        {/* The plugin a link names, when its card is not in the grid: its dialogs alone. */}
        {openRow !== undefined && openVisibleRow === undefined && (
          <PluginCard
            key={`open:${rowStableKey(openRow)}`}
            {...cardProps(openRow)}
            surface="none"
          />
        )}

        {/* A server module change: what it does is said before it runs, and what it costs in
          small type under it. An install is primary; a removal is danger. */}
        <DialogPresence
          when={
            pendingApply?.release && canApply(pendingApply) && isAdmin
              ? { pendingApply, release: pendingApply.release }
              : null
          }
        >
          {({ pendingApply, release }, presence) => (
            <PackageUpdateDialog
              {...presence}
              projectId={pendingApply.projectId}
              title={pendingApply.name}
              release={release}
              onClose={() => setPendingApply(null)}
              onUpdated={() => void reloadAgents().catch(() => undefined)}
            />
          )}
        </DialogPresence>
        <DialogPresence
          when={
            pendingApply !== null && !pendingApply.release && canApply(pendingApply)
              ? pendingApply
              : null
          }
        >
          {(pendingApply, presence) => (
            <ConfirmDialog
              {...presence}
              title={
                pendingApply.install
                  ? S.plugins.applyConfirmInstall(pendingApply.name)
                  : S.plugins.applyConfirmRemove(pendingApply.name)
              }
              tone={pendingApply.install ? "primary" : "danger"}
              {...(pendingApply.install ? { glyph: <ServerIcon /> } : {})}
              confirmLabel={
                pendingApply.install ? S.skills.install : S.plugins.uninstallRun.fromProject
              }
              busy={pendingSpecifier !== null}
              onClose={() => setPendingApply(null)}
              onConfirm={() => void runDeploymentInstall(pendingApply)}
            >
              <ModuleApplyBody
                mode={
                  pendingApply.shipped
                    ? pendingApply.install
                      ? "enable"
                      : "disable"
                    : pendingApply.install
                      ? "install"
                      : "remove"
                }
                name={
                  pendingApply.version
                    ? `${pendingApply.name} v${pendingApply.version}`
                    : pendingApply.name
                }
              />
            </ConfirmDialog>
          )}
        </DialogPresence>
        {/* From the server: it leaves every Agent first, which the confirm names before it runs. */}
        <DialogPresence when={pendingServerUninstall}>
          {(pending, presence) => (
            <UninstallRunDialog
              {...presence}
              // The plugin as its card names it, when the confirm was asked from a card.
              title={pending.row !== null ? rowTitle(pending.row, locale) : pending.name}
              icon={
                pending.row !== null ? (
                  <PluginTile row={pending.row} art={artOf(market, pending.row)} size={44} />
                ) : (
                  <PluginIcon plugin={{ package: pending.name }} size={44} />
                )
              }
              iconSize={44}
              scope="server"
              confirmDisabled={
                pending.holders === null ||
                pending.holders.shipped ||
                pending.holders.shared.length > 0
              }
              plan={() =>
                serverUninstallSteps({
                  ...pending,
                  reloadLater: (reload) => (serverUninstallReload.current = reload),
                })
              }
              onClose={() => {
                serverUninstallReload.current?.();
                serverUninstallReload.current = null;
                setPendingServerUninstall(null);
              }}
              body={
                <ServerUninstallBody
                  target={pending}
                  busy={serverUninstalling}
                  onDeleteData={(deleteData) =>
                    setPendingServerUninstall((p) => (p === null ? p : { ...p, deleteData }))
                  }
                  retry={() =>
                    askServerUninstall(
                      pending.specifier,
                      pending.name,
                      pending.machineId,
                      pending.row,
                    )
                  }
                />
              }
            />
          )}
        </DialogPresence>
        {repairModal}
        {batchModal !== null && (
          <PluginBatchInstallModal
            open
            jobId={batchModal.jobId}
            impactNote={S.plugins.applyConfirmWarning(true)}
            items={batchModal.items}
            onRunningChange={(running) => {
              batchRunningRef.current = running;
              setBatchRunning(running);
            }}
            runInstall={async (item, { onProgress, onStage, onRun, signal }) => {
              const jobProjectId = batchModal.projectId;
              const targetMachine = item.machineId;
              if (targetMachine === undefined || targetMachine === "") {
                throw new Error(S.plugins.installModel.batch.statusFailed);
              }
              const spec = item.version ? `${item.specifier}@${item.version}` : item.specifier;
              const next = await api.installPluginStream(
                jobProjectId,
                spec,
                targetMachine,
                onProgress,
                onStage,
                undefined,
                {
                  run: api.newInstallRun(),
                  ...(onRun !== undefined ? { onRun } : {}),
                  ...(signal !== undefined ? { signal } : {}),
                },
              );
              notifyPluginsChanged(jobProjectId);
              if (isCurrentVisit() && projectId === jobProjectId) {
                installedPlugins.accept(installedPluginsKey(jobProjectId, null), next);
                if (targetMachine === selfId) {
                  reloadLibrary();
                  pluginIndex.invalidate(INDEX_KEY);
                  void reloadAgents().catch(() => undefined);
                }
              }
              if (targetMachine !== selfId) {
                return { queued: true };
              }
              const installedRow = next.plugins.find((p) => p.specifier === item.specifier);
              return { loadError: installedRow?.error, loading: next.loading === true };
            }}
            onOpenSources={(failed) => {
              const failedMachine = failed.find((f) => f.machineId !== undefined)?.machineId;
              setBatchModal(null);
              openView(
                "sources",
                failedMachine !== undefined && failedMachine !== selfId ? failedMachine : null,
              );
            }}
            onConfigureWithAi={(failed) => {
              if (configureSourcesWithAi(failed)) {
                setBatchModal(null);
              }
            }}
            onImportFile={() => {
              setBatchModal(null);
              setImportOpen(true);
            }}
            onComplete={({ jobId: completedJobId, failed }) => {
              if (
                completedJobId !== batchModal.jobId ||
                batchModal.visit !== visit ||
                !isCurrentVisit()
              ) {
                return;
              }
              if (failed.length === 0) {
                setBatchSelected([]);
                setBatchMode(false);
              } else {
                const failedKeys = new Set(
                  failed
                    .filter((f) => f.machineId !== undefined)
                    .map((f) => batchSelectKey(f.machineId!, f.specifier)),
                );
                setBatchSelected((prev) => prev.filter((k) => failedKeys.has(k)));
              }
            }}
            onClose={() => setBatchModal(null)}
          />
        )}
        {/* A library plugin's quick start on an Agent that lacks it: installing comes first, and is asked. */}
        <DialogPresence
          when={
            pendingQuickStart !== null && quickTarget && quickTarget.machine?.live !== false
              ? { pendingQuickStart, quickTarget }
              : null
          }
        >
          {({ pendingQuickStart, quickTarget }, presence) => (
            <ConfirmDialog
              {...presence}
              title={S.plugins.quickStartInstallTitle(
                pendingQuickStart.plugin.name,
                [agentDisplayName(quickTarget.agent), quickTarget.machine?.label]
                  .filter(Boolean)
                  .join(" · "),
              )}
              tone="primary"
              confirmLabel={S.plugins.install}
              busy={quickStartInstalling}
              onClose={() => setPendingQuickStart(null)}
              onConfirm={() => void confirmQuickStartInstall()}
            >
              <p className="text-sm">{S.plugins.quickStartAfterInstall}</p>
              {/* The install brings a stdio server: the command it runs here is said before it does. */}
              {installNeedsConfirm(pendingQuickStart.plugin, installed.get(quickTarget.key)) && (
                <div className="mt-3">
                  <StdioInstallBody plugin={pendingQuickStart.plugin} />
                </div>
              )}
            </ConfirmDialog>
          )}
        </DialogPresence>
        {/* Bulk update confirmation. Same warning as the per-plugin confirm — an update is an
          overwriting reinstall — and the same primary (overwrite) tone, with the list naming
          every plugin the batch would rewrite. Confirm-first is the point of the button: it
          overwrites many installs in one press, and a single one already asks. */}
        <DialogPresence when={pendingBulk}>
          {(pendingBulk, presence) => (
            <ConfirmDialog
              {...presence}
              title={S.todo.pluginsConfirmTitle(pendingBulk.plugins.length)}
              tone="primary"
              // As wide as a single plugin's update confirmation, which lists versions.
              wide
              confirmLabel={S.skills.updateAction}
              busy={bulkRunning}
              onClose={() => setPendingBulk(null)}
              onConfirm={() => void runBulkUpdate(pendingBulk)}
            >
              <div className="space-y-3">
                <p className="text-sm">{S.todo.pluginsConfirmBody}</p>
                <p className="text-xs text-muted-foreground">{S.todo.willTouch}</p>
                <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {pendingBulk.plugins.map((name) => (
                    <li key={name} className="px-3 py-1.5 font-mono text-xs">
                      {name}
                    </li>
                  ))}
                </ul>
                {/* The reinstalls write each plugin's stdio servers again: what they run here is
                  said before they do, as a single install says it. */}
                <StdioDisclosure
                  plugins={(groups ?? [])
                    .flatMap((group) => group.plugins)
                    .filter((plugin) => pendingBulk.plugins.includes(plugin.name))}
                />
              </div>
            </ConfirmDialog>
          )}
        </DialogPresence>
      </>
    </PageFrame>
  );
}

function sameTargetList(a: readonly InstallTarget[], b: readonly InstallTarget[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;
    if (
      x.key !== y.key ||
      x.agent !== y.agent ||
      x.machine?.machineId !== y.machine?.machineId ||
      x.machine?.label !== y.machine?.label ||
      x.machine?.live !== y.machine?.live ||
      x.machine?.reason !== y.machine?.reason
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Shallow-compares every computed prop of `PluginCardProps` without a hand-written dependency
 * list: every data prop is compared dynamically (so no input can go stale), while function props
 * and callback bundles only require matching presence because `forwardPluginCardProps` invokes
 * the latest committed closures via `latestRowPropsRef`.
 */
function samePluginCardDataProps(a: PluginCardProps, b: PluginCardProps): boolean {
  const keysA = Object.keys(a) as Array<keyof PluginCardProps>;
  const keysB = Object.keys(b) as Array<keyof PluginCardProps>;
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]!;
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const va = a[key];
    const vb = b[key];
    if (Object.is(va, vb)) continue;
    if (typeof va === "function" && typeof vb === "function") continue;
    if (key === "blankAgent") {
      const ba = va as PluginCardProps["blankAgent"];
      const bb = vb as PluginCardProps["blankAgent"];
      if (
        (ba != null) === (bb != null) &&
        ba?.library === bb?.library &&
        (ba?.onDeleted != null) === (bb?.onDeleted != null)
      ) {
        continue;
      }
      return false;
    }
    if (key === "libraryRemoval") {
      if ((va != null) === (vb != null)) continue;
      return false;
    }
    if (key === "targets") {
      if (sameTargetList(va as readonly InstallTarget[], vb as readonly InstallTarget[])) {
        continue;
      }
      return false;
    }
    if (key === "serverRun") {
      const ra = va as PluginCardProps["serverRun"];
      const rb = vb as PluginCardProps["serverRun"];
      if (ra && rb && ra.cancellable === rb.cancellable) continue;
      return false;
    }
    if (key === "serverLog") {
      const la = va as PluginCardProps["serverLog"];
      const lb = vb as PluginCardProps["serverLog"];
      if (la && lb && la.length === 0 && lb.length === 0) continue;
      return false;
    }
    return false;
  }
  return true;
}

function forwardPluginCardProps(
  props: PluginCardProps,
  getLatest: () => PluginCardProps,
): PluginCardProps {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props) as Array<keyof PluginCardProps>) {
    const val = props[key];
    if (typeof val === "function") {
      out[key] = (...args: unknown[]) => {
        const fn = getLatest()[key];
        if (typeof fn === "function") {
          return (fn as (...a: unknown[]) => unknown)(...args);
        }
        return undefined;
      };
    } else if (key === "blankAgent" && val != null) {
      const ba = val as NonNullable<PluginCardProps["blankAgent"]>;
      out[key] = {
        library: ba.library,
        onCreated: (...args: Parameters<NonNullable<PluginCardProps["blankAgent"]>["onCreated"]>) =>
          getLatest().blankAgent!.onCreated(...args),
        ...(ba.onDeleted !== undefined
          ? {
              onDeleted: (
                ...args: Parameters<
                  NonNullable<NonNullable<PluginCardProps["blankAgent"]>["onDeleted"]>
                >
              ) => getLatest().blankAgent!.onDeleted?.(...args),
            }
          : {}),
      };
    } else if (key === "libraryRemoval" && val != null) {
      out[key] = {
        holders: () => getLatest().libraryRemoval!.holders(),
        steps: (...args: Parameters<NonNullable<PluginCardProps["libraryRemoval"]>["steps"]>) =>
          getLatest().libraryRemoval!.steps(...args),
      };
    } else {
      out[key] = val;
    }
  }
  return out as unknown as PluginCardProps;
}

/** Memoized row wrapper comparing computed props directly and forwarding callbacks through latest refs. */
const MemoPluginCardRow = memo(
  function MemoPluginCardRow({
    slotKey,
    props,
    latestRowPropsRef,
  }: {
    slotKey: string;
    props: PluginCardProps;
    latestRowPropsRef: { current: Map<string, PluginCardProps> };
  }) {
    const fallbackRef = useRef(props);
    fallbackRef.current = props;
    const forwarded = forwardPluginCardProps(
      props,
      () => latestRowPropsRef.current.get(slotKey) ?? fallbackRef.current,
    );
    return <PluginCard {...forwarded} />;
  },
  (prev, next) => prev.slotKey === next.slotKey && samePluginCardDataProps(prev.props, next.props),
);

/** How many listed plugins cannot run on this version of the host. */
export function IncompatibleNotice({ unsatisfied }: { unsatisfied: number }) {
  return unsatisfied > 0 ? (
    <PageNotice>{S.plugins.market.noticeUnsatisfied(unsatisfied)}</PageNotice>
  ) : null;
}

/**
 * The filter bar's end: the compatibility filter, shown only while it hides something or is
 * off. The market is grouped by category (the tabs) in the curation's order; there is no
 * grouping or sort select (06 「插件库页」).
 */
export function PluginsListControls({
  compatibleOnly,
  hiddenIncompatible,
  onToggleCompatibleOnly,
}: {
  /** Whether incompatible plugins are hidden by the compatibility filter. */
  compatibleOnly?: boolean;
  /** Number of plugins excluded by `compatible.penguin` (0 when none). */
  hiddenIncompatible?: number;
  onToggleCompatibleOnly?: () => void;
}) {
  const hidden = hiddenIncompatible ?? 0;
  const active = compatibleOnly !== false;
  return (
    <>
      {onToggleCompatibleOnly !== undefined && (hidden > 0 || !active) && (
        <Toggle
          size="sm"
          variant="outline"
          pressed={active}
          data-testid="compatibility-filter-toggle"
          onPressedChange={onToggleCompatibleOnly}
        >
          {active ? S.plugins.compatibleOnly : S.plugins.allVersions}
          {active && hidden > 0 && (
            <Badge variant="secondary" className="tabular-nums">
              {hidden}
            </Badge>
          )}
        </Toggle>
      )}
    </>
  );
}

/**
 * The administrator's notice beside the incompatible-plugins one, while members' requests to run a
 * plugin's server module wait on this server: how many, and the way to the requests, where they are
 * decided. Nothing while none waits.
 */
export function ModuleRequestsNotice({
  waiting,
  onView,
}: {
  /** How many requests wait for a decision. */
  waiting: number;
  onView: () => void;
}) {
  if (waiting === 0) return null;
  return (
    <PageNotice action={{ label: S.plugins.moduleRequestsView, onClick: onView }}>
      {S.plugins.moduleRequestsNotice(waiting)}
    </PageNotice>
  );
}

/**
 * The page header's actions, an administrator's: the machine whose catalog is on show, Import, and
 * a More menu with the plugin sources, the members' module requests (with the count waiting) and,
 * when there is something to download, batch download.
 * A member sees none: installing on the server is an administrator's.
 */
export function PluginsHeaderActions({
  isAdmin,
  machinePicker,
  batch,
  waiting,
  onOpenSources,
  onOpenRequests,
  onImport,
}: {
  isAdmin: boolean;
  /** The machine picker, when there is another machine to pick; null otherwise. */
  machinePicker: React.ReactNode;
  /** Batch download's switch, when a module could be downloaded; null otherwise. */
  batch: { on: boolean; onToggle: () => void } | null;
  /** How many module requests wait for a decision. */
  waiting: number;
  onOpenSources: () => void;
  onOpenRequests: () => void;
  /** Opens the import dialog (shown to an admin only: installing is the server's). */
  onImport: () => void;
}) {
  if (!isAdmin) return null;
  return (
    <PageHeaderActions>
      {machinePicker}
      <Button size="sm" variant="outline" onClick={onImport}>
        <UploadIcon />
        {S.plugins.importPlugin}
      </Button>
      <PageHeaderMore>
        <Button size="sm" variant="outline" onClick={onOpenSources}>
          <PackageIcon />
          {S.settings.pluginsTitle}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onOpenRequests}
          {...(waiting > 0
            ? { "aria-label": S.settings.moduleRequests.waitingCount(waiting) }
            : {})}
        >
          <HandIcon />
          {S.settings.moduleRequests.title}
          {waiting > 0 && (
            <Badge variant="secondary" className="ms-auto tabular-nums">
              {waiting > 99 ? "99+" : waiting}
            </Badge>
          )}
        </Button>
        {batch !== null && (
          <Button
            size="sm"
            variant="outline"
            data-testid="batch-download-toggle"
            aria-pressed={batch.on}
            onClick={batch.onToggle}
          >
            <DownloadIcon />
            {S.plugins.installModel.batch.selectMode}
            {batch.on && <CheckIcon className="ms-auto" />}
          </Button>
        )}
      </PageHeaderMore>
    </PageHeaderActions>
  );
}

/**
 * The server-uninstall confirm's body: how many Agents lose the plugin and which (named up to five,
 * the rest counted), and that their copies go with it while their workbenches' data stays, with an
 * unticked box to delete it too — or why it cannot run (a Project's shared table lists it). While
 * the holders are being asked for, a line says so and the button waits. A server whose holders
 * carry no data figures is older than the keep rule: its uninstall deletes the data, as it says.
 */
function ServerUninstallBody({
  target,
  retry,
  busy,
  onDeleteData,
}: {
  retry: () => void;
  busy: boolean;
  onDeleteData: (next: boolean) => void;
  target: {
    name: string;
    holders: PluginHoldersResponse | null;
    error: string | null;
    deleteData: boolean;
  };
}) {
  const words = S.plugins.installModel;
  const holders = target.holders;
  if (target.error !== null) {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle className="font-normal">{target.error}</AlertTitle>
        <AlertAction>
          <Button size="sm" variant="outline" onClick={retry}>
            {S.common.retry}
          </Button>
        </AlertAction>
      </Alert>
    );
  }
  if (holders?.shipped) {
    return <p className="text-sm text-muted-foreground">{S.plugins.libraryBuiltinHint}</p>;
  }
  if (holders !== null && holders.shared.length > 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {words.sharedRefused(holders.shared.map((p) => p.projectName).join(S.todo.listSeparator))}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      {holders !== null && (
        <p className="text-muted-foreground">
          {words.uninstallBody(target.name, holders.agents.length)}
        </p>
      )}
      <ImpactList
        items={
          holders === null
            ? null
            : holders.agents.map((a) => ({
                key: `${a.projectId}/${a.agentId}`,
                name: a.agentName,
                where: a.projectName,
              }))
        }
        more={words.moreAgents}
        pending={words.holdersLoading}
      />
      {holders !== null && holders.agents.length > 0 && (
        <ServerKeptPluginData
          agents={holders.agents}
          deleteData={target.deleteData}
          onDeleteData={onDeleteData}
          busy={busy}
        />
      )}
    </div>
  );
}

/** A notice over the market: the warning's glyph and its sentence, and an action when it has one. */
function PageNotice({
  children,
  action,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      {/* The title's slot: a sentence on the glyph's row, beside the action when there is one. */}
      <AlertTitle className="font-normal">{children}</AlertTitle>
      {action !== undefined && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={action.onClick}>
            {action.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

/**
 * The last stop on the plugins trail, an info `Alert` in the shape the Agents and Machines pages
 * draw it: what is waiting, in the trail's own sentence, Update now, and a ✕ to clear it. Each control's name ends in
 * the sentence, so the two read apart from any other notice's.
 */
function TodoNotice({
  text,
  busy,
  onAction,
  onDismiss,
}: {
  text: string;
  /** Holds both controls while the confirmed batch is in flight. */
  busy: boolean;
  onAction: () => void;
  onDismiss: () => void;
}) {
  return (
    <Alert variant="info">
      <RefreshCwIcon aria-hidden data-update-dot />
      <AlertTitle className="font-normal">{text}</AlertTitle>
      <AlertAction className="flex items-center gap-1">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`${S.plugins.updateNow} · ${text}`}
          onClick={onAction}
        >
          {busy && <Spinner />}
          {S.plugins.updateNow}
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                aria-label={`${S.todo.dismiss} · ${text}`}
                onClick={onDismiss}
              />
            }
          >
            <XIcon />
          </TooltipTrigger>
          <TooltipContent>{S.todo.dismiss}</TooltipContent>
        </Tooltip>
      </AlertAction>
    </Alert>
  );
}

/**
 * A confirmation, as the kit's delete-impact block writes one: the question as the title, the
 * body under it (what it does, and whom it reaches), and the action in the tone of what it does —
 * destructive for a removal. While `busy` both buttons hold and the dialog stays.
 */
function ConfirmDialog({
  open = true,
  onOpenChangeComplete,
  title,
  tone,
  confirmLabel,
  busy = false,
  confirmDisabled = false,
  wide = false,
  onClose,
  onConfirm,
  children,
}: {
  title: string;
  tone: "primary" | "danger";
  confirmLabel: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  wide?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
} & DialogPresenceProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogContent className={wide ? "sm:max-w-lg" : undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <div className="min-w-0">{children}</div>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" disabled={busy}>
            {S.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={tone === "danger" ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Who a change reaches, as the delete-impact block lists it: up to `limit` named, each with where
 * it is, the rest counted; while the list is being asked for, the `pending` line in its place.
 */
function ImpactList({
  items,
  limit = 5,
  more,
  pending,
}: {
  items: readonly { key: string; name: string; where?: string }[] | null;
  limit?: number;
  more: (n: number) => string;
  pending: string;
}) {
  if (items === null) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground" aria-busy="true">
        <Spinner />
        {pending}
      </p>
    );
  }
  if (items.length === 0) return null;
  const named = items.slice(0, limit);
  const rest = items.length - named.length;
  return (
    <ItemGroup data-testid="impact-list" className="rounded-lg border bg-muted/50 p-1">
      {named.map((item) => (
        <Item key={item.key} size="xs" className="px-2">
          <ItemMedia variant="icon">
            <BotIcon />
          </ItemMedia>
          <ItemContent className="min-w-0 flex-row items-baseline gap-2">
            <ItemTitle>{item.name}</ItemTitle>
            {item.where !== undefined && (
              <Tooltip>
                <TooltipTrigger
                  render={<span className="truncate text-sm text-muted-foreground" tabIndex={0} />}
                >
                  {item.where}
                </TooltipTrigger>
                <TooltipContent>{item.where}</TooltipContent>
              </Tooltip>
            )}
          </ItemContent>
        </Item>
      ))}
      {rest > 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">{more(rest)}</p>}
    </ItemGroup>
  );
}

/** A result set that came back empty: why, and the way to widen it when there is one. */
function NoResults({
  text,
  action,
}: {
  text: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon />
        </EmptyMedia>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      {action !== undefined && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={action.onClick}>
            {action.label}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

type MarketLayout = "cards" | "list";

/**
 * The market's results. Cards: a grid of `EntityCard`s, as many columns of at least 15 rem as
 * fit. List: one bordered, ruled `ItemGroup` (no gap; the rows' padding spaces them).
 */
function MarketGrid({ layout, children }: { layout: MarketLayout; children: ReactNode }) {
  if (layout === "list") {
    return (
      <ItemGroup className="gap-0 overflow-hidden rounded-xl border *:not-first:border-t-border">
        {children}
      </ItemGroup>
    );
  }
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
      {children}
    </div>
  );
}

/** A card's placeholder while the market is first read, in the card's own shape. */
function MarketCardSkeleton() {
  return (
    <EntityCard orientation="vertical" aria-hidden>
      <EntityCardMedia variant="image" className="aspect-video">
        <Skeleton className="size-full" />
      </EntityCardMedia>
      <EntityCardContent className="gap-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-2/3" />
      </EntityCardContent>
    </EntityCard>
  );
}
