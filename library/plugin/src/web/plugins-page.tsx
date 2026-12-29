/**
 * The plugin market: every plugin one row (plugin-card.tsx) in groups by what the
 * reader can do with it (market-groups.ts), over the library's plugins, installed on Agents, and
 * the server modules a Project can ask for, installed on a server by an administrator. One tab per
 * category and the search narrow it; the tab and the open detail are in the URL, so both can be
 * linked and Back closes a detail opened here.
 *
 * What the rows are made of is use-market.ts; what each row shows and does, market-card-props.ts.
 * A visit is one stay in one Project: an answer to a write of an earlier visit is not taken.
 */
import { Activity, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { CircleAlertIcon } from "lucide-react";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { PluginGroupItem } from "@prismshadow/penguin-library-plugin/types";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  ConfirmDialog,
  InfoPopover,
  InsetGroupContent,
  PageFrame,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit";
import {
  S,
  notifyPluginsChanged,
  pickDefaultAgent,
  useAuth,
  useDocumentTitle,
  useLocale,
  usePluginModuleRequests,
  useProject,
  useUpdateBadges,
} from "@prismshadow/penguin-web/internal";
import { MachinePicker } from "@prismshadow/penguin-web/internal-hub";
import { rereadInstalls } from "./agent-installs";
import { useBatchDownload } from "./batch-download";
import { marketCardProps, type ModuleChange } from "./market-card-props";
import { marketGroups, useStableGroups } from "./market-groups";
import { MarketList, rowIdentity } from "./market-list";
import {
  CompatibilityFilter,
  MarketFilterBar,
  MarketRowSkeleton,
  MarketSearch,
  ModuleApplyBody,
  NoResults,
  PageNotice,
  PluginsHeaderActions,
} from "./market-parts";
import { marketRows, moduleTarget, offersPackageUpdate, rowTargets } from "./market-rows";
import { MarketViewPage, useMarketView, useOpenMarketView } from "./market-view";
import { PluginCard } from "./plugin-card";
import { groupRows, rowMatches, type PluginRow } from "./plugin-groups";
import { ImportPluginModal } from "./plugin-import-modal";
import { ALL_TAB, isSelected, sortRows, tabRows } from "./plugin-market";
import { rowElsewhere, rowTitle } from "./plugin-marks";
import { useOpenPluginOptions } from "./plugin-options";
import { PackageUpdateDialog, packageUpdate } from "./plugin-package-update";
import { INDEX_KEY, installedPlugins, installedPluginsKey, pluginIndex } from "./plugin-reads";
import { usePluginRepair } from "./plugin-repair";
import { usePluginSourceAssist } from "./plugin-source-assist";
import {
  agentInstallable,
  libraryUsage,
  pluginStatus,
  type LibraryUsage,
  type PluginStatus,
} from "./plugin-status";
import { useQuickStart } from "./quick-start";
import { useServerUninstall } from "./server-uninstall";
import { SourceFailureDetails, SourceFailuresNotice } from "./source-failures-notice";
import { useStableOrder } from "./stable-order";
import { useUpdateAll } from "./update-all";
import { useAgentWrites } from "./use-agent-writes";
import { ALL_MACHINES, SELF_PENDING, reloadLibrary, useMarket } from "./use-market";
import { useServerInstall, type ServerChange } from "./use-server-install";

/** The query: the tab (absent: All), the open detail's plugin, and the machine its row is of. */
const TAB_PARAM = "tab";
const PLUGIN_PARAM = "plugin";
const DETAIL_MACHINE_PARAM = "machine";

/** The URL's state of an open detail: opened here, and from which of several namesakes. */
interface DetailState {
  pluginDetail?: boolean;
  pluginDetailKey?: string;
}

/** Tells packages of one plugin name apart, and stays as a package goes from market to library. */
const rowStableKey = (row: PluginRow) =>
  `${row.origin?.machineId ?? ""}\0${row.name}\0${row.library?.package ?? row.module?.specifier ?? row.key}`;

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

function Market({
  shown,
  header,
}: {
  shown: boolean;
  /** Has the market's header while the market is on screen. */
  header: RefObject<HTMLElement | null>;
}) {
  // The header hangs in the window's top bar, which the `<Activity>` around the market does not
  // hide. A ref is let go as an Activity hides its content and set as it shows it, in that frame.
  const headerRef = useCallback(
    (el: HTMLElement | null) => {
      header.current = el;
      if (el === null) return;
      el.hidden = false;
      return () => {
        el.hidden = true;
        header.current = null;
      };
    },
    [header],
  );
  useDocumentTitle(S.nav.plugins);
  const openView = useOpenMarketView();
  const navigate = useNavigate();
  const { locale } = useLocale();
  const { user } = useAuth();
  const userId = user?.userId ?? null;
  const isAdmin = user?.isAdmin === true;
  const project = useProject();
  const { agents, reloadAgents } = project;
  const projectId = project.currentProject?.projectId ?? null;
  const configureSourcesWithAi = usePluginSourceAssist();
  /** The navigation's count of updates: the group's buttons act on it or clear it. */
  const todo = useUpdateBadges().todos.plugins;
  const waitingRequests = usePluginModuleRequests(null, isAdmin).value?.pending ?? 0;

  // A return to the same Project is a new visit, not permission for an old reply.
  const projectVisit = useRef({ projectId, userId });
  if (projectVisit.current.projectId !== projectId || projectVisit.current.userId !== userId)
    projectVisit.current = { projectId, userId };
  const visit = projectVisit.current;
  const isCurrentVisit = () => projectVisit.current === visit;

  const market = useMarket();
  const { allRows, rows, selfId, viewMachine, targets, marketOf, importMachine } = market;
  /** What each server holds and runs: as it changes, so do the plugins that have options. */
  const held = useMemo(() => {
    const packages = (of: PluginGroupItem[] | null) =>
      of?.flatMap((g) => g.plugins.map((p) => [p.package, p.version])) ?? null;
    const running = (of: InstalledPluginsResponse | null) =>
      of?.plugins.map((p) => [p.specifier, p.active]) ?? null;
    return JSON.stringify([
      packages(market.groups),
      running(market.deployment),
      ...market.machineMarkets.map((m) => [m.machineId, packages(m.library), running(m.running)]),
    ]);
  }, [market.groups, market.deployment, market.machineMarkets]);
  const openOptions = useOpenPluginOptions({ library: market.libraryPlugins, held });

  // ---- What the page writes
  const reloadAgentsQuietly = () => void reloadAgents().catch(() => undefined);
  /** What the server holds changed; each list stands on screen until its answer lands. */
  const reloadServerPlugins = () => {
    if (projectId !== null) notifyPluginsChanged(projectId);
    reloadLibrary();
    pluginIndex.invalidate(INDEX_KEY);
    if (market.deploymentKey !== null) installedPlugins.invalidate(market.deploymentKey);
  };
  /** A package landed here: its card's install goes on to the Agents without a reload. */
  const onLanded = () => {
    reloadLibrary();
    pluginIndex.invalidate(INDEX_KEY);
    reloadAgentsQuietly();
  };
  const titleOf = (name: string) => {
    const row = allRows.find((r) => r.origin === undefined && r.name === name);
    return row === undefined ? name : rowTitle(row, locale);
  };
  /** A server module change waiting for its confirmation. */
  const [pendingApply, setPendingApply] = useState<ModuleChange | null>(null);
  // A confirmation names the target that opened it, never a later picker or Project.
  const canApply = (change: ServerChange) =>
    change.projectId === projectId && (market.allMachines || change.machineId === viewMachine);
  const server = useServerInstall({
    selfId,
    isCurrentVisit,
    allowed: canApply,
    machineMarkets: market.machineMarkets,
    onLanded,
    onSettled: () => setPendingApply(null),
  });
  const uninstall = useServerUninstall({
    projectId,
    selfId,
    nameOf: market.nameOf,
    hold: server.hold,
    market: market.curation,
    onUninstalled: (machineId) => {
      reloadServerPlugins();
      if (projectId === null) return;
      if (machineId === null) void reloadAgents();
      else {
        installedPlugins.invalidate(installedPluginsKey(projectId, machineId));
        marketOf(machineId)?.refresh();
        market.reloadMachineAgents(machineId);
      }
      for (const t of market.installsTargets) rereadInstalls(projectId, t.machineId, t.agentId);
    },
  });
  const agentWrites = useAgentWrites({
    projectId,
    known: market.known,
    targets,
    titleOf,
    reloadAgents: (machineId) =>
      machineId === null ? void reloadAgents() : market.reloadMachineAgents(machineId),
  });
  const { installed } = agentWrites;
  const updateAll = useUpdateAll({
    projectId,
    agents,
    library: market.libraryPlugins ?? [],
    titleOf,
    reloadAgents,
  });
  const quickStart = useQuickStart({
    projectId,
    targets,
    installed,
    install: (key, plugin) => agentWrites.toggle(key, plugin, true),
    isCurrentVisit,
  });
  const { repair, modal: repairModal } = usePluginRepair();
  const [query, setQuery] = useState("");
  const [importOpen, setImportOpen] = useState(false);

  // ---- The open detail
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const detailState = location.state as DetailState | null;
  const setQueryParams = (
    changes: Record<string, string | null>,
    options: { replace?: boolean; state?: DetailState },
  ) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [name, value] of Object.entries(changes)) {
        if (value === null) next.delete(name);
        else next.set(name, value);
      }
      return next;
    }, options);
  const selectTab = (key: string) =>
    setQueryParams({ [TAB_PARAM]: key === ALL_TAB ? null : key }, { replace: true });
  const openDetail = (row: PluginRow) =>
    setQueryParams(
      { [PLUGIN_PARAM]: row.name, [DETAIL_MACHINE_PARAM]: row.origin?.machineId ?? null },
      { state: { pluginDetail: true, pluginDetailKey: rowStableKey(row) } },
    );
  // One a link opened has no entry of ours to go back to.
  const closeDetail = () => {
    if (detailState?.pluginDetail === true) void navigate(-1);
    else setQueryParams({ [PLUGIN_PARAM]: null, [DETAIL_MACHINE_PARAM]: null }, { replace: true });
  };

  const batch = useBatchDownload({
    projectId,
    visit,
    isCurrentVisit,
    selfId,
    rows,
    machineOf: (row) => moduleTarget(row, viewMachine),
    nameOf: (id) => market.machineChoices.find((c) => c.value === id)?.label ?? id,
    held: server.held !== null,
    onOpenPlugin: openDetail,
    onInstalled: (next, onThisServer) => {
      if (market.deploymentKey !== null) installedPlugins.accept(market.deploymentKey, next);
      if (onThisServer) onLanded();
    },
    onOpenSources: (machineId) => openView("sources", machineId),
    onConfigureWithAi: configureSourcesWithAi,
    onImportFile: () => setImportOpen(true),
  });
  // Runs too as the page comes back to the screen.
  useEffect(() => {
    market.pickMachine(null);
    setPendingApply(null);
    server.hold(null);
    agentWrites.forget();
    batch.reset();
  }, [visit]);

  // ---- What the list shows
  const usages = useMemo(() => {
    const map = new Map<string, LibraryUsage>();
    for (const row of [...allRows, ...market.compatibleRows]) {
      if (row.library === undefined || map.has(row.key)) continue;
      const on = rowTargets(row, targets).map((t) => ({
        agentId: t.key,
        pluginUpdates: t.agent.pluginUpdates,
        lastSeen: t.machine !== null && t.machine.live === false,
      }));
      map.set(row.key, libraryUsage(row.library, on, installed));
    }
    return map;
  }, [allRows, market.compatibleRows, targets, installed]);
  const usageOf = (row: PluginRow) => usages.get(row.key) ?? null;
  /** The server a row comes from says how its library's modules stand. */
  const statusOf = (row: PluginRow): PluginStatus => {
    const running =
      row.origin === undefined ? market.deployment : marketOf(row.origin.machineId)?.running;
    return pluginStatus(
      row,
      usageOf(row),
      row.library?.modules === true
        ? running?.modules?.find((m) => m.plugin === row.library!.name)
        : undefined,
    );
  };
  const hasPackageUpdate = (row: PluginRow) =>
    isAdmin && offersPackageUpdate(row) && packageUpdate(row.module?.entry) !== null;

  const searching = query.trim() !== "";
  const tabParam = params.get(TAB_PARAM);
  // The tabs come from the whole list, not the search's matches, so typing never moves them.
  const { sections, tab, sorted } = useMemo(() => {
    const sections = groupRows(rows, market.categories);
    const tab = tabRows(sections, tabParam, rows, query);
    const sorted = sortRows(
      tab.rows,
      (row) => rowTitle(row, locale),
      market.curation?.selected ?? [],
    );
    return { sections, tab, sorted };
  }, [rows, market.categories, tabParam, query, locale, market.curation]);
  /** Some row's state is still unread: nobody can say yet which group it belongs to. */
  const undecided = sorted.some(
    (row) =>
      row.origin === undefined &&
      ((row.module !== undefined && market.tablesPending) ||
        (row.library !== undefined && market.libraryPending)),
  );
  // Order and groups are decided when the list first shows and when the reader changes the tab, the
  // search or the filter; rows that arrive later join at the end, so nothing moves under the reader.
  const choices = `${undecided}\n${tab.active}\n${market.compatibleOnly}\n${market.allMachines ? "*" : viewMachine}\n${projectId}`;
  const visible = useStableOrder(sorted, rowIdentity, `${choices}\n${locale}`, query.trim());
  const groupsOf = useStableGroups(
    marketGroups(
      visible.map((row) => {
        const status = statusOf(row);
        const usage = usageOf(row);
        const used = (usage?.usedBy.length ?? 0) > 0;
        return {
          key: rowIdentity(row),
          // A plugin with something for Agents is there once one has it, as its action says.
          installed:
            row.library !== undefined && agentInstallable(row.library)
              ? used
              : row.module !== undefined && row.module.state !== "none",
          updatable: (usage?.behind.length ?? 0) > 0 || hasPackageUpdate(row),
          selected: isSelected(market.curation, row),
          troubled: status === "failed" || status === "incompatible",
          elsewhere: rowElsewhere(row) !== undefined,
        };
      }),
      { featured: tab.active === ALL_TAB && !searching },
    ),
    choices,
    query.trim(),
  );
  /** Matches of this tab and search that only the compatibility filter hides. */
  const hiddenMatchingHere =
    market.compatibleOnly && visible.length === 0 && tab.elsewhere === 0
      ? market.excludedRows.filter(
          (row) =>
            (tab.active === ALL_TAB || row.category === tab.active) && rowMatches(row, query),
        ).length
      : 0;

  /**
   * The row the address names; its detail opens even when its card is not in the list. By stable
   * key first, so a namesake never opens a second sheet beside it.
   */
  const openRow = (() => {
    const name = params.get(PLUGIN_PARAM);
    if (name === null) return undefined;
    const pool = [...visible, ...rows, ...allRows];
    const on = marketOf(params.get(DETAIL_MACHINE_PARAM))?.machineId;
    const key = detailState?.pluginDetailKey;
    const named = pool.filter((row) => row.name === name);
    return (
      (key !== undefined ? pool.find((row) => rowStableKey(row) === key) : undefined) ??
      (on !== undefined
        ? (named.find((row) => row.origin?.machineId === on) ??
          marketRows({ all: false, machineId: on }, market.here, market.machineMarkets, null).find(
            (row) => row.name === name,
          ))
        : undefined) ??
      named.find((row) => row.origin === undefined) ??
      named[0]
    );
  })();
  const openVisibleRow =
    openRow &&
    visible.find((row) => row === openRow || rowStableKey(row) === rowStableKey(openRow));

  const cardProps = (row: PluginRow) =>
    marketCardProps(row, {
      market,
      project,
      isAdmin,
      server,
      uninstall,
      agentWrites,
      quickStart,
      batch,
      repair,
      openOptions,
      configureSourcesWithAi,
      usageOf,
      statusOf,
      featured: (r) => groupsOf.get(rowIdentity(r)) === "featured",
      detailOpen: (r) => r === (openVisibleRow ?? openRow),
      openDetail,
      closeDetail,
      navigate: (to) => void navigate(to),
      openSources: () => openView("sources"),
      openImport: () => setImportOpen(true),
      askChange: setPendingApply,
      reloadServerPlugins,
    });

  const shows =
    market.error && rows.length === 0
      ? "error"
      : (market.groups === null && rows.length === 0) || (undecided && market.error === null)
        ? "loading"
        : visible.length > 0
          ? "cards"
          : "none";
  const resultsBox = useRef<HTMLDivElement>(null);
  useSwapFade(resultsBox, shows);

  const nothing =
    tab.elsewhere > 0 ? (
      <NoResults
        text={S.plugins.noMatchHere(tab.elsewhere)}
        action={{ label: S.plugins.showAllResults, onClick: () => selectTab(ALL_TAB) }}
      />
    ) : hiddenMatchingHere > 0 ? (
      <NoResults
        text={S.plugins.hiddenByCompatibility(hiddenMatchingHere)}
        action={{
          label: S.plugins.showIncompatible,
          onClick: () => market.setCompatibleOnly(false),
        }}
      />
    ) : (
      <NoResults
        text={
          searching &&
          (market.registry.pending > 0 || (market.registry.reading && !market.registry.read))
            ? S.pluginRegistry.searchWhileDownloading
            : market.registry.failures.length > 0
              ? S.plugins.noMatchUnread(market.registry.failures.length)
              : S.plugins.noMatch
        }
        {...(market.registry.failures.length > 0
          ? {
              action: { label: S.common.retry, onClick: market.registry.retry },
              more: <SourceFailureDetails centered failures={market.registry.failures} />,
            }
          : {})}
      />
    );

  return (
    <PageFrame contentClassName="max-w-3xl">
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
              isAdmin && projectId !== null && (batch.on || batch.available)
                ? { on: batch.on, onToggle: batch.toggle }
                : null
            }
            machinePicker={
              market.machineChoices.length > 2 ? (
                <MachinePicker
                  aria-label={S.plugins.viewMachine}
                  choices={market.machineChoices}
                  value={market.allMachines ? ALL_MACHINES : (viewMachine ?? SELF_PENDING)}
                  onChange={(id) => {
                    if (id !== SELF_PENDING) market.pickMachine(id === ALL_MACHINES ? null : id);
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
      {isAdmin && projectId !== null && (
        <ImportPluginModal
          open={importOpen}
          projectId={projectId}
          machine={
            importMachine === null
              ? null
              : { machineId: importMachine, label: market.nameOf(importMachine) }
          }
          agentId={
            pickDefaultAgent(
              importMachine === null
                ? agents
                : targets.filter((t) => t.machine?.machineId === importMachine).map((t) => t.agent),
            )?.agentId ?? null
          }
          onClose={() => setImportOpen(false)}
          onInstalled={() => {
            reloadServerPlugins();
            marketOf(importMachine)?.refresh();
          }}
        />
      )}

      <MarketFilterBar>
        <div className="flex flex-wrap items-center gap-2">
          <MarketSearch
            value={query}
            placeholder={S.plugins.searchPlaceholder}
            onCommit={setQuery}
          />
          <CompatibilityFilter
            on={market.compatibleOnly}
            hidden={market.excludedRows.length}
            onToggle={() => market.setCompatibleOnly((prev) => !prev)}
          />
        </div>
        {batch.on && isAdmin && projectId !== null && batch.bar(visible)}
        {sections.length > 0 && (
          <Tabs value={tab.active} onValueChange={(key) => selectTab(String(key))}>
            <TabsList variant="line" overflow="menu" className="w-full justify-start">
              {[{ id: ALL_TAB, title: S.plugins.tabAll }, ...sections].map((t) => (
                <TabsTrigger key={t.id} value={t.id} className="flex-none">
                  {t.title}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </MarketFilterBar>

      {/* The placeholders, the failure, the cards and the empty notes take turns in one box: each
          arrives with a fade instead of a cut. */}
      <div ref={resultsBox}>
        {shows === "error" ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle className="font-normal">{market.error}</AlertTitle>
            <AlertAction>
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                {S.common.retry}
              </Button>
            </AlertAction>
          </Alert>
        ) : shows === "loading" ? (
          <div role="status" aria-busy="true">
            <span className="sr-only">{S.common.loading}</span>
            <InsetGroupContent>
              {Array.from({ length: 6 }, (_, i) => (
                <MarketRowSkeleton key={i} />
              ))}
            </InsetGroupContent>
          </div>
        ) : shows === "cards" ? (
          <MarketList
            projectId={projectId}
            visible={visible}
            groupsOf={groupsOf}
            cardProps={cardProps}
            cannotRun={(row) => statusOf(row) === "incompatible"}
            updatesElsewhere={(row) =>
              hasPackageUpdate(row) ||
              (usageOf(row)?.behind ?? []).some((key) => market.machineOfTarget(key) !== null)
            }
            agents={agents}
            updateAll={updateAll}
            todo={todo}
          />
        ) : (
          nothing
        )}
      </div>

      {/* What the list may miss and what is degraded, after what it has: a line that comes or goes
          by itself moves nothing the reader looks at. */}
      <div className="flex flex-col gap-3 empty:hidden">
        {market.registry.pending > 0 && (
          <PageNotice>
            {searching
              ? S.pluginRegistry.searchWhileDownloading
              : S.pluginRegistry.sourcePending(market.registry.pending)}
          </PageNotice>
        )}
        {market.registry.failures.length > 0 && visible.length > 0 && (
          <SourceFailuresNotice
            failures={market.registry.failures}
            onRetry={market.registry.retry}
          />
        )}
        {market.offlineMarkets.length > 0 && (
          <PageNotice
            {...(market.offlineMarkets.some((m) => m.retryable)
              ? {
                  action: {
                    label: S.common.retry,
                    onClick: () =>
                      market.offlineMarkets.filter((m) => m.retryable).forEach((m) => m.refresh()),
                  },
                }
              : {})}
          >
            {S.appCenter.machinesOffline(market.offlineMarkets.map((m) => m.label).join(", "))}
          </PageNotice>
        )}
        {market.fallbackError !== null && viewMachine !== undefined && (
          <PageNotice>
            {S.plugins.machineUnreadable(market.nameOf(viewMachine), market.fallbackError)}
          </PageNotice>
        )}
        {market.deployment !== null && market.viewingHere && market.deployment.restartPending && (
          <PageNotice>{S.plugins.restartPending}</PageNotice>
        )}
      </div>
      {/* The plugin a link names, when its card is not in the list: its dialogs alone. */}
      {openRow !== undefined && openVisibleRow === undefined && (
        <PluginCard key={`open:${rowStableKey(openRow)}`} {...cardProps(openRow)} surface="none" />
      )}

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
            onUpdated={reloadAgentsQuietly}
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
        {(change, presence) => (
          <ConfirmDialog
            {...presence}
            title={
              change.install
                ? S.plugins.applyConfirmInstall(change.name)
                : S.plugins.applyConfirmRemove(change.name)
            }
            variant={change.install ? "default" : "destructive"}
            confirmLabel={change.install ? S.skills.install : S.plugins.uninstallRun.fromProject}
            busy={server.held !== null}
            onClose={() => setPendingApply(null)}
            onConfirm={() => void server.apply(change)}
          >
            <ModuleApplyBody
              mode={
                change.shipped
                  ? change.install
                    ? "enable"
                    : "disable"
                  : change.install
                    ? "install"
                    : "remove"
              }
              name={change.version ? `${change.name} v${change.version}` : change.name}
            />
          </ConfirmDialog>
        )}
      </DialogPresence>
      {uninstall.dialog}
      {repairModal}
      {batch.panel}
      {quickStart.dialog}
      {updateAll.dialog}
    </PageFrame>
  );
}
