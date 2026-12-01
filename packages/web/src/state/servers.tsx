/**
 * The Project's servers: this one, and the remote machines a Project's workspaces and
 * conversations can live on, as ONE live account every surface reads — the machines page, the
 * new-chat composer (the Agents of the machine its workspace is on), the workspace picker, the
 * session list and terminals (which machines to ask), the plugin and app markets.
 *
 * This file is the seam the Web App owns: the account's shape, the store it is read into, and
 * the pure views over one answer. The reading itself belongs to the feature that knows how to
 * ask a machine — a module registers that reading as a {@link ServerFleet} at boot
 * (`registerServerFleet`, an import side effect), and every consumer here falls back to an
 * account that holds nothing and a fleet that answers nothing when none is registered, so the
 * app runs, unchanged in shape, with that feature absent.
 *
 * Consumers see the account through `useServers` (a store hook, not a context: a registered
 * provider mounts inside the session tree, below the surfaces that read it) and the per-machine
 * readings through the `useServer*` / `*Server*` wrappers.
 */
import { useSyncExternalStore, type ReactNode } from "react";

import type {
  AgentSummary,
  MachinesResponse,
  ModelsResponse,
} from "@prismshadow/penguin-server/api";
import { machineLink } from "../lib/machine-link";
import type { MachineLink } from "../lib/machine-link";
import type { ReadStore } from "../lib/read-store";
import { useProject } from "./project";

// ------------------------------------------------------------------ The account

export interface ServersAccount {
  /** The list as last read; null before the first answer, and for a user with no machines to read. */
  state: MachinesResponse | null;
  /** The first read has answered — or there is none to make for this user. */
  settled: boolean;
  /** The last read's failure, in words and with its report for a failure; null when it answered. */
  error: ReactNode;
  /** Reads the list again now. */
  refresh: () => Promise<void>;
  /** Takes an answer a request already brought: every machines POST answers with the list. */
  accept: (next: MachinesResponse) => void;
}

const NONE: ServersAccount = {
  state: null,
  settled: false,
  error: null,
  refresh: async () => {},
  accept: () => {},
};

let account: ServersAccount = NONE;
const accountListeners = new Set<() => void>();

/** The account as it stands right now, for a reader outside React. */
export function serversAccountSnapshot(): ServersAccount {
  return account;
}

/** Hears every `publishServersAccount`; the returned function stops it. */
export function subscribeServersAccount(listener: () => void): () => void {
  accountListeners.add(listener);
  return () => {
    accountListeners.delete(listener);
  };
}

/** The registered reading published a new account: every reader sees it at once. */
export function publishServersAccount(next: ServersAccount): void {
  account = next;
  for (const listener of accountListeners) listener();
}

/** The Project's machines, live (see the module that registers the fleet). */
export function useServers(): ServersAccount {
  return useSyncExternalStore(subscribeServersAccount, serversAccountSnapshot, () => NONE);
}

// ------------------------------------------------------------------ Pure views over one answer

/** A machine whose Agents a page lists. */
export interface AgentMachineInfo {
  /** The machine's own id: what its proxy and every remembered list are keyed by. */
  machineId: string;
  /** Its ssh alias — the SSH address the page writes after an Agent's name. */
  label: string;
  /** Whether it can be asked anything right now, and if not, why. */
  link: MachineLink;
  /** The port its server listens on over there, when the last probe saw it running. */
  port: number | null;
}

/**
 * The Project's installed machines that have an id, this server left out, in name order (the
 * machines page's order). A machine with nothing installed, or none minted yet, has no Agents
 * to list.
 */
export function agentMachines(
  state: MachinesResponse | null,
  settled: boolean,
): AgentMachineInfo[] {
  if (state === null) return [];
  const out: AgentMachineInfo[] = [];
  for (const machine of state.machines) {
    if (machine.local || machine.installed === null || machine.machineId === null) continue;
    out.push({
      machineId: machine.machineId,
      label: machine.alias,
      link: machineLink(state, settled, machine.machineId),
      port: machine.status?.port ?? null,
    });
  }
  return out.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }),
  );
}

/** One machine's Agents, as a page shows them. */
export interface MachineAgents {
  machine: AgentMachineInfo;
  /** What the machine last answered, in this page load or before it; empty when nothing is known. */
  agents: AgentSummary[];
  /**
   * The machine is connected and answered in this page load, and its last read did not fail: its
   * Agents can be acted on. Survives navigation — a page left and re-entered is live at once.
   */
  live: boolean;
  /**
   * Not live: the link's reason, or the machine's own failure once connected; null while a
   * connected machine's first answer is awaited.
   */
  reason: string | null;
  /** The list is from storage only: the machine has not answered in this page load. */
  lastKnown: boolean;
}

/** One Agent of a mixed list: where it lives (null: this server), and its summary. */
export interface PlacedAgent {
  agent: AgentSummary;
  /** The machine's list it came from; null for this server's Agents. */
  on: MachineAgents | null;
}

/**
 * This server's Agents and every machine's in ONE list, the way the sidebar mixes machine
 * Workspaces with this server's: no machine goes first, everything is ordered by the list's own
 * key — here the Agents list's, oldest created first (the server's order) — and a machine's Agent
 * simply falls where its creation puts it. Ties go by id, then this server's first, then by
 * machine name, so the order is stable. An Agent whose creation time is unknown goes last.
 * `liveOnly` leaves out the machines that cannot be acted on right now.
 */
export function mixAgents(
  here: readonly AgentSummary[],
  lists: readonly MachineAgents[],
  { liveOnly = false }: { liveOnly?: boolean } = {},
): PlacedAgent[] {
  const placed: PlacedAgent[] = [
    ...here.map((agent) => ({ agent, on: null })),
    ...lists
      .filter((list) => !liveOnly || list.live)
      .flatMap((list) => list.agents.map((agent) => ({ agent, on: list }))),
  ];
  const created = (p: PlacedAgent) => p.agent.createdAt ?? "\uffff";
  // Code-point order: an ISO time sorts by its digits, never by a locale's idea of punctuation.
  const byCode = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return placed.sort(
    (a, b) =>
      byCode(created(a), created(b)) ||
      a.agent.agentId.localeCompare(b.agent.agentId) ||
      (a.on === null ? -1 : 0) - (b.on === null ? -1 : 0) ||
      (a.on?.machine.label ?? "").localeCompare(b.on?.machine.label ?? ""),
  );
}

/** A machine's answer once asked, in a page that lists every machine's entries beside this one's. */
export interface MachineCatalog<T> {
  machine: AgentMachineInfo;
  /** The last answer, from this tab or from its storage; null when nothing is known. */
  value: T | null;
  /** The machine is connected and answered in this page load, and its last read did not fail. */
  live: boolean;
  /** The last read's failure in words; null when it answered. */
  error: string | null;
  /** Asks the machine again (readers on screen read at once). */
  refresh: () => void;
  /** Asks the machine again and settles once it has answered or failed (a write waits on it). */
  reread: () => Promise<void>;
}

// ------------------------------------------------------------------ The registered fleet

/** The per-machine Agent lists a page reads, and the way to read them again. */
export interface ServerAgentLists {
  lists: MachineAgents[];
  /**
   * Asks the machine again, or every connected machine when none is named — and tells every
   * other reader of it to.
   */
  reload: (machineId?: string) => void;
}

/**
 * The reading a machines feature registers: how to list a machine's Agents, models and
 * catalogs, and how to hear that one changed. Hooks, so a consumer renders from them like from
 * any other source; the seam's wrappers fall back when none is registered.
 */
export interface ServerFleet {
  /** Every installed machine's Agents for `projectId` (empty for a user with none to read). */
  useAgents(projectId: string | null): ServerAgentLists;
  /** The machines' Agents as they are held right now, by machine id, without asking any machine. */
  useHeldAgents(projectId: string | null): ReadonlyMap<string, readonly AgentSummary[]>;
  /** One machine's facts; null for this server, and for an id the list does not name. */
  useInfo(machineId: string | null): AgentMachineInfo | null;
  /**
   * The Agents of the machine `machineId` names — or this server's own when it is null — as they
   * stand without asking anything.
   */
  useAgentsOn(machineId: string | null): readonly AgentSummary[];
  /** One read per machine of `projectId`, each asked through this server's proxy. */
  useCatalogs<T>(
    store: ReadStore<T>,
    projectId: string | null,
    load: (projectId: string, machineId: string) => Promise<T>,
  ): MachineCatalog<T>[];
  /** A machine's model configuration, for a page acting on it; null while it has never answered. */
  useModels(projectId: string | null, machineId: string | null): ModelsResponse | null;
  /** Asks a machine for its Agents, joining the read a page already has in flight. */
  readAgents(projectId: string, machineId: string): Promise<AgentSummary[]>;
  /** A machine's Agents changed under a page: its list is stale everywhere. */
  publishAgentsChanged(machineId: string): void;
  /** Hears every `publishAgentsChanged`; the returned function stops it. */
  subscribeAgentsChanged(listener: (machineId: string) => void): () => void;
  /** The machine cannot be asked right now: its list stands, and is read again once it is back. */
  agentsOutOfReach(projectId: string, machineId: string): void;
  /** What the machine was last seen holding, as a page would list it. */
  cachedAgents(projectId: string, machineId: string): readonly AgentSummary[];
}

let fleet: ServerFleet | null = null;

/** Registers the reading of the machines, once at boot (an import side effect of its module). */
export function registerServerFleet(reading: ServerFleet): void {
  fleet = reading;
}

// ------------------------------------------------------------------ Consumers' wrappers

const NO_AGENTS: readonly AgentSummary[] = [];
const NO_LISTS: MachineAgents[] = [];
const NO_MAP: ReadonlyMap<string, readonly AgentSummary[]> = new Map();
const NO_RELOAD = () => {};

/** Every installed machine's Agents for `projectId`; nothing when no reading is registered. */
export function useServerAgents(projectId: string | null): ServerAgentLists {
  return fleet !== null ? fleet.useAgents(projectId) : { lists: NO_LISTS, reload: NO_RELOAD };
}

/** The machines' Agents as they are held right now, by machine id; nothing held when none registered. */
export function useHeldServerAgents(
  projectId: string | null,
): ReadonlyMap<string, readonly AgentSummary[]> {
  return fleet !== null ? fleet.useHeldAgents(projectId) : NO_MAP;
}

/** One machine's facts; null when no reading is registered or the list does not name it. */
export function useServerInfo(machineId: string | null): AgentMachineInfo | null {
  return fleet !== null ? fleet.useInfo(machineId) : null;
}

/**
 * The Agents of the machine `machineId` names — or this server's own when it is null — as they
 * stand without asking anything. This server's own are the Project's list, held even when no
 * reading is registered; a named machine has none to show then, for there is nothing registered
 * that could have read one.
 */
export function useServerAgentsOn(machineId: string | null): readonly AgentSummary[] {
  const { agents } = useProject();
  return fleet !== null ? fleet.useAgentsOn(machineId) : machineId === null ? agents : NO_AGENTS;
}

/** One read per machine of `projectId`; no reads when no reading is registered. */
export function useServerCatalogs<T>(
  store: ReadStore<T>,
  projectId: string | null,
  load: (projectId: string, machineId: string) => Promise<T>,
): MachineCatalog<T>[] {
  return fleet !== null ? fleet.useCatalogs<T>(store, projectId, load) : [];
}

/** A machine's model configuration; null when no reading is registered or it has never answered. */
export function useServerModels(
  projectId: string | null,
  machineId: string | null,
): ModelsResponse | null {
  return fleet !== null ? fleet.useModels(projectId, machineId) : null;
}

/** Asks a machine for its Agents; answers nothing (an empty list) when no reading is registered. */
export async function readServerAgents(
  projectId: string,
  machineId: string,
): Promise<AgentSummary[]> {
  return fleet !== null ? fleet.readAgents(projectId, machineId) : [...NO_AGENTS];
}

/** A machine's Agents changed under a page; heard by nothing when no reading is registered. */
export function publishServerAgentsChanged(machineId: string): void {
  fleet?.publishAgentsChanged(machineId);
}

/** Hears every `publishServerAgentsChanged`; nothing to hear when no reading is registered. */
export function subscribeServerAgentsChanged(listener: (machineId: string) => void): () => void {
  return fleet !== null ? fleet.subscribeAgentsChanged(listener) : () => {};
}

/** The machine cannot be asked right now; nothing to mark when no reading is registered. */
export function serverAgentsOutOfReach(projectId: string, machineId: string): void {
  fleet?.agentsOutOfReach(projectId, machineId);
}

/** What the machine was last seen holding; nothing when no reading is registered. */
export function cachedServerAgents(projectId: string, machineId: string): readonly AgentSummary[] {
  return fleet !== null ? fleet.cachedAgents(projectId, machineId) : NO_AGENTS;
}
