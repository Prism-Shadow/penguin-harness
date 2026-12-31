/**
 * Which rows the market shows for the machine in view, and where their actions go. A machine is
 * read on that machine. But which server modules it runs is written in this server's Project
 * tables, which are synced to it: from there comes what is listed and may be removed, from the
 * machine only the state. An Agent's plugins are written on that Agent's server.
 * "All machines" shows this server's rows, then the ones of a machine that say something else.
 */
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { PluginGroupItem, PluginIndexEntry } from "@prismshadow/penguin-library-plugin/types";
import type { InstallTarget } from "./install-target";
import { isRowCompatible, moduleParts, pluginRows, type PluginRow } from "./plugin-groups";

/** What one machine answered the market, as last read. */
export interface MachineMarketData {
  machineId: string;
  /** Its alias: what its cards write. */
  label: string;
  /** Its library, its registry index and the modules it runs; null before each has answered. */
  library: PluginGroupItem[] | null;
  index: PluginIndexEntry[] | null;
  /** The remote machine's Penguin version, when reported by its library or registry endpoint. */
  penguinVersion?: string;
  running: InstalledPluginsResponse | null;
  /** Whether each of those is the machine's word right now (connected, answered in this load). */
  libraryLive: boolean;
  indexLive: boolean;
  runningLive: boolean;
}

/**
 * The header's choice: every machine, or one — this server's id, a machine's, or undefined for
 * this server while its id is not read yet.
 */
export type MarketView = { all: true } | { all: false; machineId: string | undefined };

/** A row's identity on the page: a machine's keys are its own, beside this server's. */
const machineKey = (machineId: string, key: string) => `${machineId}/${key}`;

/** Its library, the modules this server's tables list for it, and what else it offers. */
export function machineRows(
  machine: MachineMarketData,
  tables: InstalledPluginsResponse | null,
): PluginRow[] {
  const { machineId, label } = machine;
  const parts = moduleParts(tables, machine.index ?? [], { machineId, remote: machine.running });
  return pluginRows(machine.library ?? [], parts).map((row) => ({
    ...row,
    key: machineKey(machineId, row.key),
    origin: {
      machineId,
      label,
      live: row.library
        ? machine.libraryLive
        : machine.runningLive && (row.module?.entry ? machine.indexLive : true),
    },
  }));
}

/** The package a row stands for: its library plugin's package, or its module's. */
const packageOf = (row: PluginRow) => row.library?.package ?? row.module?.specifier ?? row.name;

/** This server's rows, then each machine's that differs: another package, version or state. */
export function combinedMarketRows(
  local: readonly PluginRow[],
  machines: readonly (readonly PluginRow[])[],
): PluginRow[] {
  const here = new Map(local.map((row) => [packageOf(row), row]));
  return [
    ...local,
    ...machines.flatMap((rows) =>
      rows.filter((row) => {
        const other = here.get(packageOf(row));
        if (other === undefined) return true;
        if (row.library && (!other.library || other.library.version !== row.library.version))
          return true;
        return (
          row.module !== undefined &&
          row.module.state !== "none" &&
          row.module.state !== other.module?.state
        );
      }),
    ),
  ];
}

/**
 * A machine that can't be read shows what this server's tables list for it, in its `fallback`
 * state.
 */
export function marketRows(
  view: MarketView,
  local: {
    groups: readonly PluginGroupItem[];
    /** This server's Project tables and what it runs; null before they have answered. */
    tables: InstalledPluginsResponse | null;
    index: readonly PluginIndexEntry[];
    /** This server's Penguin version, used only when `compatibleOnly` is true. */
    penguinVersion?: string;
  },
  machines: readonly MachineMarketData[],
  fallback: InstalledPluginsResponse | null,
  options?: { compatibleOnly?: boolean },
): PluginRow[] {
  const compatibleOnly = options?.compatibleOnly === true;
  const keepFor = (rows: PluginRow[], version: string | undefined): PluginRow[] =>
    compatibleOnly ? rows.filter((row) => isRowCompatible(row, version)) : rows;

  const here = keepFor(
    pluginRows(local.groups, moduleParts(local.tables, local.index)),
    local.penguinVersion,
  );
  if (view.all) {
    return combinedMarketRows(
      here,
      machines.map((machine) =>
        keepFor(machineRows(machine, local.tables), machine.penguinVersion),
      ),
    );
  }
  if (view.machineId === undefined || view.machineId === local.tables?.machineId) return here;
  const machine = machines.find((m) => m.machineId === view.machineId);
  if (machine !== undefined)
    return keepFor(machineRows(machine, local.tables), machine.penguinVersion);
  // An unenrolled deployment-only machine has no known host version: never filter against local.
  return pluginRows(
    [],
    moduleParts(local.tables, local.index, { machineId: view.machineId, remote: fallback }),
  );
}

/**
 * The Agents a row's library plugin can go on: every Agent for this server's row (a machine's
 * Agent included: the install runs there), that machine's Agents for a machine's row.
 */
export function rowTargets(row: PluginRow, targets: readonly InstallTarget[]): InstallTarget[] {
  const origin = row.origin;
  return origin === undefined
    ? [...targets]
    : targets.filter((t) => t.machine?.machineId === origin.machineId);
}

/** The Agent a machine's card falls back to when none of its Agents has the plugin yet. */
const DEFAULT_AGENT_ID = "default_agent";

/**
 * The current Agent for this server's card; for a machine's, one there that has the plugin whole,
 * else its default, else its first connected one.
 */
export function rowCurrentTarget(
  row: PluginRow,
  choices: readonly InstallTarget[],
  currentAgentId: string | undefined,
  complete: (target: InstallTarget) => boolean,
): InstallTarget | undefined {
  if (row.origin === undefined) {
    return choices.find((t) => t.machine === null && t.agent.agentId === currentAgentId);
  }
  const connected = choices.filter((t) => t.machine !== null && t.machine.live !== false);
  return (
    connected.find(complete) ??
    connected.find((t) => t.agent.agentId === DEFAULT_AGENT_ID) ??
    connected[0]
  );
}

/** Undefined until this server's id is known. */
export function moduleTarget(row: PluginRow, viewMachine: string | undefined): string | undefined {
  return row.origin?.machineId ?? viewMachine;
}

/**
 * Server modules are written one at a time. That doesn't wait for the machine, which takes the list
 * when it connects; an Agent's install does.
 */
export function rowBlocked(
  row: PluginRow,
  viewMachine: string | undefined,
  pendingSpecifier: string | null,
): boolean {
  if (row.library !== undefined && row.origin?.live === false) return true;
  return (
    row.module !== undefined &&
    (moduleTarget(row, viewMachine) === undefined ||
      (pendingSpecifier !== null && pendingSpecifier !== row.module.specifier))
  );
}

/** The card's package-update offer reads this server's own install: a machine's row has none. */
export const offersPackageUpdate = (row: PluginRow): boolean => row.origin === undefined;
