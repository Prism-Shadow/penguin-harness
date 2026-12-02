/**
 * The Project's servers: this one, and the remote machines a Project's workspaces and
 * conversations can live on, as ONE live account every surface reads — the machines page, the
 * new-chat composer (the Agents of the machine its workspace is on), the workspace picker, the
 * session list and terminals (which machines to ask), the plugin and app markets.
 *
 * This file is the seam the Web App owns: the account's shape, the store it is read into, and
 * the pure views over one answer. The reading itself belongs to the feature that knows how to
 * ask a machine — a module registers that reading as a {@link ServerFleet} at its own setup
 * (`registerServerFleet`), and every consumer here falls back to an account that holds nothing
 * and a fleet that answers nothing when none is registered, so the app runs, unchanged in shape,
 * with that feature absent.
 *
 * The account is a projection the machines feature publishes (`publishServersAccount`): the
 * Project's fleet with membership, ports and links already resolved, nothing of the wire shape
 * left in, and nothing a reader could write back. It is published for a scope — the user and
 * Project it was read for — and `useServers` hands out exactly that scope's account: a reader
 * under any other sees an empty one at once, never the previous Project's or user's fleet, and
 * the publishing provider's unmount clears what it published.
 *
 * Consumers see the account through `useServers` (a store hook, not a context: a registered
 * provider mounts inside the session tree, below the surfaces that read it) and the per-machine
 * readings through the `useServer*` / `*Server*` wrappers.
 */
import { useSyncExternalStore, type ReactNode } from "react";

import type { AgentSummary, ModelsResponse } from "@prismshadow/penguin-server/api";
import type { MachineLink } from "@prismshadow/penguin-library-machine/web";
import type { ReadStore } from "../lib/read-store";
import { useAuthIfAny } from "./auth";
import { useProject, useProjectIfAny } from "./project";

/** One machine of the Project's fleet, as the machines feature resolves it. */
export type { MachineLink };

/**
 * One machine of the fleet, as the projection resolves it: membership decided (every machine the
 * list names, this server included), its link judged, its port probed. `machineId` null is this
 * server — and an installed machine with no identity minted yet, which nothing can be keyed by.
 */
export interface FleetMachine {
  /** The machine's own id; null for this server, and for an installed machine with no identity minted yet. */
  machineId: string | null;
  /** Its ssh alias — or this host's name for the local entry. */
  label: string;
  /** True for the machine serving this page. */
  local: boolean;
  /** Whether anything is installed on it. */
  installed: boolean;
  /** Whether it can be asked anything right now, and if not, why; null for this server and for a machine with no id. */
  link: MachineLink | null;
  /** The port its server listens on over there, when the last probe saw it running. */
  port: number | null;
}

/** The user and Project an account was read for. */
export interface FleetScope {
  userId: string | null;
  projectId: string | null;
}

/** Whether two scopes name the same user and Project. */
export function sameFleetScope(a: FleetScope, b: FleetScope): boolean {
  return a.userId === b.userId && a.projectId === b.projectId;
}

// ------------------------------------------------------------------ The account

export interface ServersAccount {
  /**
   * The Project's fleet as last read, resolved (see {@link FleetMachine}); empty before the
   * first answer, and for a user with no machines to read.
   */
  machines: readonly FleetMachine[];
  /** The first read has answered — or there is none to make for this user. */
  settled: boolean;
  /**
   * A fleet read answered with the list itself for this scope: the machines it names are the
   * authoritative inventory, and a reader that prunes or evicts against the list may act on it.
   * False before the first answer and while the latest read failed — a list the server could not
   * read says nothing about which machines are gone.
   */
  listRead: boolean;
  /** The last read's failure, in words and with its report for a failure; null when it answered. */
  error: ReactNode;
  /** Reads the list again now. */
  refresh: () => Promise<void>;
}

const NONE: ServersAccount = {
  machines: [],
  settled: false,
  listRead: false,
  error: null,
  refresh: async () => {},
};

let published: { scope: FleetScope; account: ServersAccount } | null = null;
const accountListeners = new Set<() => void>();

/**
 * The account published for `scope` — or an empty one, when nothing is published for it: an
 * account is never shown under a user or Project it was not read for.
 */
export function serversAccountSnapshot(scope: FleetScope): ServersAccount {
  return published !== null && sameFleetScope(published.scope, scope) ? published.account : NONE;
}

/** Hears every `publishServersAccount`; the returned function stops it. */
export function subscribeServersAccount(listener: () => void): () => void {
  accountListeners.add(listener);
  return () => {
    accountListeners.delete(listener);
  };
}

/** The registered reading published a new account: every reader of its scope sees it at once. */
export function publishServersAccount(account: ServersAccount, scope: FleetScope): void {
  published = { scope, account };
  for (const listener of accountListeners) listener();
}

/** Clears what was published for `scope` — the owning provider's unmount (its reader's call). */
export function discardServersAccount(scope: FleetScope): void {
  if (published !== null && sameFleetScope(published.scope, scope)) {
    published = null;
    for (const listener of accountListeners) listener();
  }
}

/** The Project's machines, live (see the module that publishes the account). */
export function useServers(): ServersAccount {
  const auth = useAuthIfAny();
  const project = useProjectIfAny();
  const scope: FleetScope = {
    userId: auth?.user?.userId ?? null,
    projectId: project?.currentProject?.projectId ?? null,
  };
  const read = () => serversAccountSnapshot(scope);
  return useSyncExternalStore(subscribeServersAccount, read, read);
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
 * One machine's resolved link, for a page that judges a machine by its id: the projection's own
 * answer for a machine the fleet names, `missing` once the account has answered without it, and
 * `unknown` while it has not. Null for this server — which is always reachable as itself.
 */
export function useServerLink(machineId: string | null): MachineLink | null {
  const { machines, settled } = useServers();
  if (machineId === null) return null;
  const known = machines.find((machine) => machine.machineId === machineId);
  if (known !== undefined) return known.link;
  return settled ? "missing" : "unknown";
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

/**
 * Registers the reading of the machines, from the owning module's setup. The returned function
 * unregisters it — the owning module hands it to its teardown (`ctx.effect`), so a disposed
 * module leaves no fleet behind and every wrapper falls back to answering nothing.
 */
export function registerServerFleet(reading: ServerFleet): () => void {
  fleet = reading;
  return () => {
    if (fleet === reading) fleet = null;
  };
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
