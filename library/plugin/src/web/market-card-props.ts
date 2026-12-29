/** What one row of the market shows, and where each of its presses goes. */
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, appWindowPath, toastApiError, useProject } from "@prismshadow/penguin-web/internal";
import { readNewAgentInstalls, rereadInstalls } from "./agent-installs";
import type { useBatchDownload } from "./batch-download";
import {
  moduleTarget,
  offersPackageUpdate,
  rowBlocked,
  rowCurrentTarget,
  rowTargets,
} from "./market-rows";
import { libraryQuickStart, type PluginCardProps } from "./plugin-card";
import type { PluginRow } from "./plugin-groups";
import { rowBuiltin, rowLinked } from "./plugin-marks";
import { artOf, rowPackage } from "./plugin-market";
import type { useOpenPluginOptions } from "./plugin-options";
import { packageUpdate, type PackageUpdate } from "./plugin-package-update";
import { LIBRARY_KEY, pluginLibrary } from "./plugin-reads";
import type { usePluginRepair } from "./plugin-repair";
import type { usePluginSourceAssist } from "./plugin-source-assist";
import { pluginComplete, type LibraryUsage, type PluginStatus } from "./plugin-status";
import type { useQuickStart } from "./quick-start";
import type { useServerUninstall } from "./server-uninstall";
import type { useAgentWrites } from "./use-agent-writes";
import { readLibrary, type Market } from "./use-market";
import type { ServerChange, useServerInstall } from "./use-server-install";

/** A server module change that asks before it runs. */
export interface ModuleChange extends ServerChange {
  name: string;
  /** The build ships it: the change enables or disables its module for this Project. */
  shipped: boolean;
  release?: PackageUpdate | null;
}

/** The page a row stands on: what it knows and what it can do. */
export interface MarketPage {
  market: Market;
  project: ReturnType<typeof useProject>;
  isAdmin: boolean;
  server: ReturnType<typeof useServerInstall>;
  uninstall: ReturnType<typeof useServerUninstall>;
  agentWrites: ReturnType<typeof useAgentWrites>;
  quickStart: ReturnType<typeof useQuickStart>;
  batch: ReturnType<typeof useBatchDownload>;
  repair: ReturnType<typeof usePluginRepair>["repair"];
  openOptions: ReturnType<typeof useOpenPluginOptions>;
  configureSourcesWithAi: ReturnType<typeof usePluginSourceAssist>;
  usageOf: (row: PluginRow) => LibraryUsage | null;
  statusOf: (row: PluginRow) => PluginStatus;
  featured: (row: PluginRow) => boolean;
  detailOpen: (row: PluginRow) => boolean;
  openDetail: (row: PluginRow) => void;
  closeDetail: () => void;
  navigate: (to: string) => void;
  openSources: () => void;
  openImport: () => void;
  askChange: (change: ModuleChange) => void;
  /** What the server holds changed. */
  reloadServerPlugins: () => void;
}

export function marketCardProps(row: PluginRow, page: MarketPage): PluginCardProps {
  const { market, isAdmin, server, uninstall, agentWrites, quickStart } = page;
  const { currentProject, currentAgent, agentsFailure, reloadAgents } = page.project;
  const projectId = currentProject?.projectId ?? null;

  const { module: mod, library: plugin } = row;
  const choices = rowTargets(row, market.targets);
  const current = rowCurrentTarget(row, choices, currentAgent?.agentId, (t) =>
    plugin === undefined ? false : pluginComplete(plugin, agentWrites.installed.get(t.key)),
  );
  /** The machine a module change of this row is listed for, in this server's tables. */
  const rowMachine = moduleTarget(row, market.viewMachine);
  const live = row.origin?.live !== false;
  const run = server.runOf(mod?.specifier);
  const failure = mod === undefined ? null : (server.failures.get(mod.specifier) ?? null);
  const serverTarget = {
    specifier: mod?.specifier ?? plugin?.package ?? row.name,
    name: row.name,
    machineId: rowMachine ?? "",
  };
  return {
    layout: page.featured(row) ? "featured" : "row",
    currentAgentId: current?.key,
    detailOpen: page.detailOpen(row),
    onDetailOpenChange: (open) => (open ? page.openDetail(row) : page.closeDetail()),
    art: artOf(market.curation, row),
    onOpenApp: (appId) => page.navigate(appWindowPath(appId)),
    row,
    status: page.statusOf(row),
    usage: page.usageOf(row),
    categoryTitle: market.categories.find((c) => c.id === row.category)?.title ?? row.category,
    targets: live
      ? choices
      : choices.map((t) => (t.machine ? { ...t, machine: { ...t.machine, live: false } } : t)),
    blankAgent: {
      library: market.libraryPlugins,
      // Its installs first, so its row joins the list already reading Installed.
      onCreated: async (agent) => {
        if (projectId === null) return;
        await readNewAgentInstalls(projectId, null, agent.agentId);
        await reloadAgents().catch(toastApiError);
      },
      onDeleted: () => reloadAgents().catch(() => undefined),
    },
    installed: agentWrites.installed,
    unknown: market.unknown,
    failed: market.unreadable,
    pending:
      (mod !== undefined && market.modulesPendingFor(row)) ||
      (plugin !== undefined && market.libraryPending),
    locating: market.libraryPending || agentsFailure !== null,
    ...(agentsFailure !== null ? { agentsUnread: S.listFailed.agents } : {}),
    canQuickStart: live && !!current,
    isAdmin,
    isOwner: currentProject?.role === "owner",
    projectId,
    busy: mod !== undefined && server.held === mod.specifier && !uninstall.uninstalling,
    progress: run?.progress ?? null,
    stage: run?.stage ?? null,
    failure,
    remoteInstall:
      rowMachine !== undefined && market.selfId !== undefined && rowMachine !== market.selfId,
    serverLog: run?.log ?? [],
    serverRun: run === null || run.cancellable === null ? null : { cancellable: run.cancellable },
    ...(mod !== undefined
      ? {
          onCancelServer: () => server.cancel(mod.specifier),
          onDismissFailure: () => server.setFailure(mod.specifier, null),
        }
      : {}),
    // A cancelled install's undo of its server step: the package out of this server's library.
    ...(isAdmin && mod !== undefined && rowMachine !== undefined && rowMachine === market.selfId
      ? {
          onRemoveFromLibrary: async () => {
            try {
              await api.uninstallPluginFromServer(mod.specifier, null, false);
            } catch (e) {
              return api.apiErrorText(e);
            }
            page.reloadServerPlugins();
            return null;
          },
        }
      : {}),
    onRefreshLibrary: () => {
      // The library the row's plugin lands in: its machine's, else this server's.
      const machine = rowMachine === market.selfId ? undefined : market.marketOf(rowMachine);
      if (machine !== undefined) machine.refresh();
      else void pluginLibrary.read(LIBRARY_KEY, readLibrary);
    },
    ...page.openOptions(rowPackage(row), row.origin?.machineId ?? null),
    onOpenSources: page.openSources,
    onConfigureWithAi: () =>
      void page.configureSourcesWithAi([
        { specifier: mod?.specifier ?? row.name, error: failure?.failure.text ?? "" },
      ]),
    onImportFile: page.openImport,
    // The guide has said what it does, so it runs without a second confirm.
    onInstallServer: () => {
      if (mod === undefined || projectId === null || rowMachine === undefined) return;
      const version = mod.shipped ? undefined : mod.entry?.version;
      const change = { specifier: mod.specifier, install: true, projectId, version };
      return server.apply({ ...change, machineId: rowMachine }, true);
    },
    // Recorded with the current Agent, so the administrator sees for which one.
    onAskAdmin: async () => {
      if (projectId === null || mod === undefined) return;
      try {
        await api.askPluginPackage(projectId, mod.specifier, currentAgent?.agentId ?? null);
        toast.success(S.plugins.installModel.requestedToast(row.name));
      } catch (e) {
        toastApiError(e);
        throw e;
      }
    },
    ...(isAdmin && rowMachine !== undefined && live
      ? { onServerUninstall: () => uninstall.ask(serverTarget, row) }
      : {}),
    // An administrator's uninstall from an Agent may take a downloaded plugin out of the library
    // too, once no other Agent holds it.
    ...(isAdmin &&
    rowMachine !== undefined &&
    live &&
    plugin?.source === "installed" &&
    !rowBuiltin(row) &&
    rowLinked(row) === null
      ? {
          libraryRemoval: {
            holders: () =>
              api.getPluginHolders(
                plugin.package,
                rowMachine === market.selfId ? null : rowMachine,
              ),
            steps: (deleteData: boolean, reloadLater: (reload: () => void) => void) =>
              uninstall.steps({
                ...serverTarget,
                deleteData,
                stepName: S.plugins.uninstallRun.library,
                reloadLater,
              }),
          },
        }
      : {}),
    blocked: rowBlocked(row, market.viewMachine, server.held),
    onQuickStart: (plugin) => quickStart.start(plugin, current),
    onOpenChat: (plugin, target) => quickStart.open(libraryQuickStart(plugin), plugin, target),
    onToggleInstall: agentWrites.toggle,
    onUpdateOutdated: agentWrites.update,
    // The update offer reads this server's own install, so only this server's cards make it.
    showPackageUpdates: offersPackageUpdate(row) && (market.allMachines || market.viewingHere),
    onModuleApply: (install, version) => {
      if (mod === undefined || projectId === null || rowMachine === undefined) return;
      page.askChange({
        specifier: mod.specifier,
        name: row.name,
        install,
        shipped: mod.shipped,
        version,
        ...(offersPackageUpdate(row) && version ? { release: packageUpdate(mod.entry) } : {}),
        projectId,
        machineId: rowMachine,
      });
    },
    // A machine's plugin is repaired there, by one of its Agents.
    onRepair:
      isAdmin && !row.origin && mod?.unsatisfied !== undefined
        ? () =>
            page.repair({
              specifier: mod.specifier,
              disabled: mod.state === "disabled",
              reason: mod.unsatisfied!,
              machineId:
                rowMachine !== undefined && rowMachine !== market.selfId ? rowMachine : null,
            })
        : null,
    ...(isAdmin ? page.batch.choiceOf(row) : {}),
    onMcpChanged: (key) => {
      if (projectId === null) return;
      rereadInstalls(
        projectId,
        market.machineOfTarget(key),
        market.targets.find((t) => t.key === key)?.agent.agentId ?? key,
      );
    },
  };
}
