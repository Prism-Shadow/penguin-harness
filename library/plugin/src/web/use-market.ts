/**
 * What the market is about: what this server, the Project's machines and their Agents hold, and
 * the rows it makes for the machine in view.
 *
 * - The header's picker opens on "All machines": this server's rows, then each machine's row that
 *   says something else (market-rows.ts). A machine's Agent is read and written on that machine; a
 *   server module only through this server's Project tables, which the fleet sync hands on.
 * - Reads keep their last answer (lib/read-store.ts): a status or a count changes only when an
 *   answer says something different, never because a read is in flight, failed, or out of reach.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  agentKey,
  isConversationAgent,
  mixAgents,
  readKey,
  toastApiError,
  useLocale,
  useMachineAgents,
  useMachines,
  useOnPluginModulesChanged,
  useProject,
  useRead,
  useSessions,
} from "@prismshadow/penguin-web/internal";
import type { MachineChoice } from "@prismshadow/penguin-web/internal-hub";
import { agentInstalls, useAgentInstalls, type InstallsTarget } from "./agent-installs";
import { useMachineMarkets } from "./machine-markets";
import { marketRows } from "./market-rows";
import type { InstallTarget } from "./install-target";
import { pluginCategories, type PluginRow } from "./plugin-groups";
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
import { viewedMachine } from "./viewed-machine";

/** This server's reads are read again on every visit, however recent the last answer. */
const EVERY_VISIT = { minAgeMs: 0 };

export const readLibrary = () => api.getPluginLibrary(null);

/** A read that starts after this write, in place of one that was under way. */
export function reloadLibrary() {
  pluginLibrary.invalidate(LIBRARY_KEY);
  void pluginLibrary.read(LIBRARY_KEY, readLibrary);
}

/** The picker's value for this server until its id is read: no machine id is empty. */
export const SELF_PENDING = "";
/** The picker's value for every machine at once; no machine id is `*`. */
export const ALL_MACHINES = "*";

export function useMarket() {
  const { locale } = useLocale();
  const { currentProject, agents, agentsLoading } = useProject();
  const projectId = currentProject?.projectId ?? null;

  // ---- What this server and the machines hold
  const library = useRead(pluginLibrary, LIBRARY_KEY, readLibrary, EVERY_VISIT);
  const groups = library.value?.groups ?? null;
  const error = groups === null ? library.failure : null;
  const libraryPlugins = useMemo(
    () => (groups === null ? null : groups.flatMap((g) => g.plugins)),
    [groups],
  );
  /** What this Project asks for of the server modules, and which of those this server runs. */
  const deploymentKey = projectId === null ? null : installedPluginsKey(projectId, null);
  const deploymentRead = useRead(
    installedPlugins,
    deploymentKey,
    () => api.getInstalledPlugins(projectId!, null),
    EVERY_VISIT,
  );
  const deployment = deploymentRead.value;
  /** The registry; sources that failed or are still being read are said under the list. */
  const registry = useLocalPluginIndex(true);
  const index = registry.value?.plugins ?? (registry.error !== null ? [] : null);
  const indexFailures = registry.value?.failures ?? [];
  const indexPending = registry.error === null ? (registry.value?.pending?.length ?? 0) : 0;
  const retrySources = () => {
    api
      .getPluginIndex(null, true)
      .then(() => pluginIndex.invalidate(INDEX_KEY))
      .catch(toastApiError);
  };
  /** The curation; null until it answers, and on a server older than it. */
  const market = useRead(pluginMarket, MARKET_KEY, () => api.getPluginMarket(), EVERY_VISIT).value;
  const machineMarkets = useMachineMarkets(projectId);
  const marketOf = (machineId: string | null | undefined) =>
    machineMarkets.find((m) => m.machineId === machineId);
  // ---- The machine in view
  const { machineIds, machineLabels } = useSessions();
  const { lists: machineLists, reload: reloadMachineAgents } = useMachineAgents(projectId);
  /** Null shows every machine's rows. */
  const [pickedMachine, setPickedMachine] = useState<string | null>(null);
  const allMachines = pickedMachine === null;
  const selfId = deployment?.machineId;
  const listedMachine = (machineId: string) =>
    machineLists.find((list) => list.machine.machineId === machineId)?.machine;
  const nameOf = (machineId: string) =>
    machineId === selfId
      ? S.plugins.thisServer
      : (listedMachine(machineId)?.label ?? machineLabels.get(machineId) ?? machineId);
  // Every machine of the Project, reachable or not, and any a table names. One out of reach keeps
  // its place, so the picker never leaves the header.
  const otherMachines = [
    ...new Set([
      ...machineLists.map((list) => list.machine.machineId),
      ...machineIds,
      ...(deployment?.plugins ?? []).flatMap((p) => p.machines ?? []),
    ]),
  ].filter((id) => id !== selfId);
  /** The machine the page shows and edits; undefined only until this server's id is read. */
  const viewMachine = viewedMachine(
    pickedMachine,
    [selfId ?? SELF_PENDING, ...otherMachines],
    selfId,
  );
  const viewingHere = viewMachine === selfId;
  // One out of reach says so in its entry; the one in view keeps its plain name, so the picker's
  // own width never moves with a machine's link.
  const machineChoices: MachineChoice[] = [
    { value: ALL_MACHINES, label: S.plugins.allMachines },
    { value: selfId ?? SELF_PENDING, label: S.plugins.thisServer },
    ...otherMachines.map((id) => {
      const link = listedMachine(id)?.link;
      const away = id !== viewMachine && link !== undefined && link !== "connected";
      return { value: id, label: away ? S.plugins.machineOutOfReach(nameOf(id)) : nameOf(id) };
    }),
  ];
  const offlineMarkets = machineMarkets.filter(
    (m) => m.unavailable && (allMachines || pickedMachine === m.machineId),
  );
  /** A machine only a table names has no market: what it runs is read through the proxy. */
  const fallbackKey =
    projectId !== null &&
    !allMachines &&
    viewMachine !== undefined &&
    !viewingHere &&
    marketOf(viewMachine) === undefined
      ? installedPluginsKey(projectId, viewMachine)
      : null;
  const fallback = useRead(installedPlugins, fallbackKey, () =>
    api.getInstalledPlugins(projectId!, viewMachine!),
  );
  useOnPluginModulesChanged((server) => {
    if (projectId !== null) installedPlugins.invalidate(installedPluginsKey(projectId, server));
    if (server !== null) void marketOf(server)?.rereadRunning();
  });
  /** The machine an import installs into; null for this server. */
  const importMachine =
    !allMachines && viewMachine !== undefined && !viewingHere ? viewMachine : null;

  // ---- The Agents: this server's and each machine's own, in the Agents page's order
  const placed = mixAgents(agents, machineLists).filter((row) => isConversationAgent(row.agent));
  const targets: InstallTarget[] = placed.map(({ agent, on }) => ({
    key: on === null ? agent.agentId : agentKey(on.machine.machineId, agent.agentId),
    agent,
    machine:
      on === null
        ? null
        : {
            machineId: on.machine.machineId,
            label: on.machine.label,
            live: on.live,
            reason: on.reason,
          },
  }));
  const installsTargets: InstallsTarget[] = placed.map(({ agent, on }, i) => ({
    key: targets[i]!.key,
    agentId: agent.agentId,
    machineId: on?.machine.machineId ?? null,
    readable: on === null || on.machine.link === "connected",
  }));
  // A machine that leaves the Project's list takes what was read from it along. Only a list that
  // has answered counts: the empty one a Project switch passes through is not every machine leaving.
  const machinesState = useMachines().state;
  const listedMachines =
    machinesState === null
      ? null
      : JSON.stringify(machineLists.map((list) => list.machine.machineId));
  const lastListed = useRef<{ projectId: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (projectId === null || listedMachines === null) return;
    const ids = JSON.parse(listedMachines) as string[];
    const before = lastListed.current;
    lastListed.current = { projectId, ids };
    if (before?.projectId !== projectId) return;
    for (const gone of before.ids.filter((id) => !ids.includes(id))) {
      const prefix = readKey(projectId, gone);
      for (const store of [agentInstalls, installedPlugins])
        for (const key of store.keys(prefix)) store.forget(key);
    }
  }, [projectId, listedMachines]);
  // An Agent not answered yet, or whose read failed, is unknown, never "nothing installed".
  const {
    installed: known,
    unknown,
    failed: unreadable,
  } = useAgentInstalls(projectId, installsTargets);
  const libraryUnread =
    agentsLoading ||
    targets.some((t) => t.machine === null && unknown.has(t.key) && !unreadable.has(t.key));
  // Said once, it holds in this Project: an Agent that joins later is read behind the list, which
  // neither goes back to placeholders nor closes what is open.
  const [libraryReadIn, setLibraryReadIn] = useState<string | null>(null);
  if (!libraryUnread && groups !== null && libraryReadIn !== projectId) setLibraryReadIn(projectId);
  const libraryPending = libraryUnread && (projectId === null || libraryReadIn !== projectId);

  // ---- The rows
  /** Display only: turning it off allows installing what this build cannot run. */
  const [compatibleOnly, setCompatibleOnly] = useState(true);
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
  const { allRows, compatibleRows, excludedRows } = useMemo(() => {
    const all = marketRows(view, here, machineMarkets, fallback.value);
    const kept = marketRows(view, here, machineMarkets, fallback.value, { compatibleOnly: true });
    const keys = new Set(kept.map((r) => r.key));
    return {
      allRows: all,
      compatibleRows: kept,
      excludedRows: all.filter((r) => !keys.has(r.key)),
    };
  }, [view, here, machineMarkets, fallback.value]);
  const rows = compatibleOnly ? compatibleRows : allRows;
  const categories = useMemo(
    () =>
      pluginCategories(
        [...(groups ?? []), ...machineMarkets.flatMap((m) => m.library ?? [])],
        locale,
      ),
    [groups, machineMarkets, locale],
  );

  /** The tables have not answered, or the machine a row is about has not said what it runs. */
  const tablesPending = deployment === null && deploymentRead.error === null;
  const modulesPendingFor = (row: PluginRow) =>
    tablesPending ||
    (row.origin !== undefined
      ? marketOf(row.origin.machineId)?.runningPending === true
      : fallbackKey !== null && fallback.value === null && fallback.error === null);

  return {
    groups,
    error,
    libraryPlugins,
    deploymentKey,
    deployment,
    registry: {
      reading: registry.reading,
      read: index !== null,
      failures: indexFailures,
      pending: indexPending,
      retry: retrySources,
    },
    curation: market,
    machineMarkets,
    marketOf,
    reloadMachineAgents,
    selfId,
    nameOf,
    machineChoices,
    /** Undefined only until this server's id is read. */
    viewMachine,
    viewingHere,
    allMachines,
    pickMachine: setPickedMachine,
    importMachine,
    offlineMarkets,
    /** Why the modules of the machine in view, one without a market, can't be read. */
    fallbackError: fallbackKey !== null && fallback.value === null ? fallback.error : null,
    targets,
    installsTargets,
    machineOfTarget: (key: string) =>
      targets.find((t) => t.key === key)?.machine?.machineId ?? null,
    known,
    unknown,
    unreadable,
    libraryPending,
    tablesPending,
    modulesPendingFor,
    here,
    allRows,
    compatibleRows,
    excludedRows,
    rows,
    categories,
    compatibleOnly,
    setCompatibleOnly,
  };
}

export type Market = ReturnType<typeof useMarket>;
