/**
 * The Project's machines, as ONE live account every surface reads: the Machines page, the
 * new-chat composer (the Agents of the machine its workspace is on), the workspace picker, and
 * the session list and terminals (which machines to ask).
 *
 * Each of those used to keep a reading of its own — the page polled, the session list fetched
 * once and looked again only while something was offline, the composer asked the machine once
 * when its workspace was picked — and the readings disagreed: a composer that asked while a
 * machine was still connecting kept saying "not connected" long after the page showed it
 * connected, because nothing ever told it otherwise.
 *
 * Now the server says when the list changed (`machines_changed` on the user event stream, which
 * this module's share of the stream, `machinesUserEvents`, answers by `publishMachinesChanged`),
 * and the provider reads it again: every surface sees the same machines at the same moment, and
 * a job's steps arrive as they happen rather than between polls. Reads are coalesced — one in
 * flight, at most one more after it, so a burst of changes costs two reads — and an answer about
 * a Project the user has since left is dropped.
 *
 * The raw answer lives here, in the machines domain; two readers take it from the provider:
 *
 * - The domain's own surfaces (the Machines page, the covers and standings a conversation's
 *   machine stands under) read the raw answer through the domain store (`useMachines`).
 * - Every other surface reads the servers seam (state/servers.tsx), which the provider hands a
 *   projection of this scope's answer (`publishServersAccount`): the machines with membership,
 *   ports and links already resolved, and nothing a reader could write back. The projection is
 *   published for the `(userId, projectId)` it was read for — a reader under any other scope
 *   sees an empty account at once, and the provider's unmount clears what it published.
 *
 * The provider also owns the machines aggregate (GET /api/projects/:projectId/machines/events,
 * opened once this window's own content is on screen): each machine's word is routed into the
 * session list as that machine's (routeSessionEvent) and re-published wrapped, so subscribers of
 * this channel (the archive page) keep seeing the shape they always did. The hub's own events
 * (resync_required after a replay the buffer could not honour) are this server's: the list facts
 * missed are this list's.
 *
 * The provider itself is a `sessionProviders` contribution: it mounts inside the session tree,
 * and the surfaces that read the account see it through the stores, not through a context.
 *
 * Machines are an admin's: anyone else has nothing to read, which is not a failure — `settled`
 * says the account is complete either way, and is what a surface waits for before it decides that
 * no machine is reachable.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import type { MachinesResponse } from "@prismshadow/penguin-server/api";
import {
  api,
  catalogAccessDenied,
  catalogKey,
  catalogScope,
  discardServersAccount,
  failureNode,
  forgetCatalogs,
  inCatalogScope,
  openMachineEvents,
  publishServersAccount,
  publishUserEvent,
  registerServerFleet,
  routeSessionEvent,
  sameFleetScope,
  useAuthIfAny,
  useLocalShown,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import type { FleetMachine, FleetScope, ServersAccount } from "@prismshadow/penguin-web/internal";
import type { UserEventHandler } from "@prismshadow/penguin-web-plugin";

import { machineLink } from "./machine-link";

const changeListeners = new Set<() => void>();

/** The server said the machines list changed: the provider reads it again. */
export function publishMachinesChanged(): void {
  for (const listener of changeListeners) listener();
}

/** Hears every `publishMachinesChanged`; the returned function stops it. */
export function subscribeMachinesChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

/**
 * The machines' raw answer, as the domain's own surfaces read it.
 */
export interface MachinesAccount {
  /** The list as last read; null before the first answer, and for a user with no machines to read. */
  state: MachinesResponse | null;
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
  /** Takes an answer a request already brought: every machines POST answers with the list. */
  accept: (next: MachinesResponse) => void;
}

const NO_ACCOUNT: MachinesAccount = {
  state: null,
  settled: false,
  listRead: false,
  error: null,
  refresh: async () => {},
  accept: () => {},
};

/** The account as published, with the user and Project it was read for: another scope's is not shown. */
let account: { scope: FleetScope; value: MachinesAccount } | null = null;
const accountListeners = new Set<() => void>();

/**
 * The machines' raw answer as it stands right now, for a reader outside React — the last
 * published account, whatever scope it was read for (its `accept` is still the provider's).
 * A render reads the account through {@link useMachines}, which masks it by its own scope.
 */
export function machinesAccountSnapshot(): MachinesAccount {
  return account === null ? NO_ACCOUNT : account.value;
}

/** The machines' raw answer for `scope` — nothing of it while the published one is about another. */
export function machinesAccountForScope(scope: FleetScope): MachinesAccount {
  return account !== null && sameFleetScope(account.scope, scope) ? account.value : NO_ACCOUNT;
}

/** Hears every `publishMachinesAccount`; the returned function stops it. */
export function subscribeMachinesAccount(listener: () => void): () => void {
  accountListeners.add(listener);
  return () => {
    accountListeners.delete(listener);
  };
}

/** The domain store takes the provider's latest reading and the scope it was read for (the provider's call). */
export function publishMachinesAccount(next: MachinesAccount, scope: FleetScope): void {
  account = { scope, value: next };
  for (const listener of accountListeners) listener();
}

/** Clears the account — the owning provider's unmount (its reader's call). */
export function clearMachinesAccount(): void {
  account = null;
  for (const listener of accountListeners) listener();
}

/**
 * The machines' raw answer, for a render — scoped to the user and Project it was read for. An
 * account about another scope reads as nothing, at once: between a Project switch and the
 * provider's next reading, no surface sees the fleet the user left, and nothing queues a read
 * that pairs the new Project with an old machine.
 */
export function useMachines(): MachinesAccount {
  const auth = useAuthIfAny();
  const project = useProjectIfAny();
  const scope = useMemo<FleetScope>(
    () => ({
      userId: auth?.user?.userId ?? null,
      projectId: project?.currentProject?.projectId ?? null,
    }),
    [auth?.user?.userId, project?.currentProject?.projectId],
  );
  const read = useCallback(() => machinesAccountForScope(scope), [scope]);
  return useSyncExternalStore(subscribeMachinesAccount, read, read);
}

/**
 * One machine of the Project's fleet, as the projection resolves it: membership decided (every
 * machine the list names, this server included), its link judged, its port probed. `machineId`
 * null is this server — and an installed machine with no identity minted yet, which no list of
 * Agents or Sessions can be keyed by either.
 */
export type { FleetMachine };

/**
 * The fleet as the raw answer names it, links resolved: this server first, the machines after,
 * in the list's own order. A null `state` (before the first answer, or withheld) is an empty
 * fleet — never a Project with no machines, which `settled` says.
 */
export function fleetMachines(state: MachinesResponse | null, settled: boolean): FleetMachine[] {
  if (state === null) return [];
  return state.machines.map((machine) => ({
    machineId: machine.local ? null : (machine.machineId ?? null),
    label: machine.alias,
    local: machine.local,
    installed: machine.installed !== null,
    link:
      machine.local || machine.machineId === null
        ? null
        : machineLink(state, settled, machine.machineId),
    port: machine.status?.port ?? null,
  }));
}

export function MachinesProvider({ children }: { children: ReactNode }) {
  // The per-machine readings the rest of the app reaches through the seam's wrappers, registered
  // with the provider that owns the account — so a world that mounts the provider by hand (a
  // test's frame) reads the app's own fleet, and a boot without this module registers nothing.
  // The registry is a plain slot: re-registration is the same readings, so once is enough.
  useState(registerMachineFleet);
  const auth = useAuthIfAny();
  const user = auth?.user ?? null;
  const admin = user?.isAdmin === true;
  const { currentProject } = useProjectIfAny() ?? { currentProject: null };
  const projectId = currentProject?.projectId ?? null;
  /** The Project and the account the list is read for: another account's answer is not shown. */
  const scope = admin && projectId !== null ? catalogScope(projectId, user.userId) : null;
  /** The store scope the provider publishes under: the reader-side mask of the same identity. */
  const fleetScope = useMemo<FleetScope>(
    () => ({ userId: user?.userId ?? null, projectId }),
    [user?.userId, projectId],
  );
  const [state, setState] = useState<MachinesResponse | null>(null);
  const [settled, setSettled] = useState(false);
  /** The latest fleet read answered with the list itself (see {@link MachinesAccount.listRead}). */
  const [listRead, setListRead] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  /** The scope the current answers are about: a late one about another is dropped. */
  const current = useRef<string | null>(null);
  /** The read in flight and the scope it asks about, and whether another is owed after it. */
  const reading = useRef<{ scope: string; done: Promise<void> } | null>(null);
  const owed = useRef(false);

  const adopt = useCallback(
    (next: MachinesResponse | null) => {
      if (!scope || current.current !== scope) return;
      // A machine the Project no longer lists takes what it answered with it.
      const allowed = new Set(
        next?.machines
          .filter((m) => !m.local && m.installed && m.machineId)
          .map((m) => catalogKey(scope, m.machineId!)),
      );
      forgetCatalogs((key) => inCatalogScope(key, scope) && !allowed.has(key));
      setState(next);
    },
    [scope],
  );

  const refresh = useCallback((): Promise<void> => {
    if (projectId === null || scope === null) return Promise.resolve();
    const inFlight = reading.current;
    if (inFlight !== null && inFlight.scope === scope) {
      owed.current = true;
      return inFlight.done;
    }
    const run = async () => {
      do {
        owed.current = false;
        try {
          const next = await api.getMachines(projectId);
          if (current.current !== scope) return;
          adopt(next);
          setError(null);
          setListRead(true);
        } catch (err) {
          if (current.current !== scope) return;
          if (catalogAccessDenied(err)) adopt(null);
          setListRead(false);
          setError(
            failureNode(err, { what: "the machines could not be read", mask: { hosts: true } }),
          );
        } finally {
          if (current.current === scope) setSettled(true);
        }
      } while (owed.current && current.current === scope);
    };
    const done = run().finally(() => {
      if (reading.current?.done === done) reading.current = null;
    });
    reading.current = { scope, done };
    return done;
  }, [projectId, scope, adopt]);

  useEffect(() => {
    current.current = scope;
    setState(null);
    setError(null);
    // No Project yet is still waiting; a user who reads no machines has an account already.
    setSettled(projectId !== null && !admin);
    // Nothing has answered for this scope yet: the inventory says nothing until a read does.
    setListRead(false);
    if (projectId === null || !admin) return;
    void refresh();
    return subscribeMachinesChanged(() => void refresh());
  }, [projectId, admin, scope, refresh]);

  const accept = useCallback(
    (next: MachinesResponse) => {
      if (!scope || current.current !== scope) return;
      adopt(next);
      setError(null);
      setSettled(true);
      setListRead(true);
    },
    [scope, adopt],
  );

  const visible = scope !== null && current.current === scope;
  const raw = useMemo<MachinesAccount>(
    () => ({
      state: visible ? state : null,
      settled: visible ? settled : projectId !== null && !admin,
      listRead: visible ? listRead : false,
      error: visible ? error : null,
      refresh,
      accept,
    }),
    [visible, projectId, admin, state, settled, listRead, error, refresh, accept],
  );

  // The domain's own surfaces (the Machines page, the machine covers and standings) read the raw
  // answer from the domain store, published for the user and Project it was read for — a reader
  // under another scope sees nothing of it (useMachines). The provider's unmount clears it, so a
  // late re-mount starts from nothing rather than from a reading whose scope is gone.
  useEffect(() => {
    publishMachinesAccount(raw, fleetScope);
  }, [raw, fleetScope]);
  useEffect(() => () => clearMachinesAccount(), []);

  // The projection into the app's servers store: every other surface sees this reading from now
  // on, scoped to the user and Project it was read for; the unmount clears what was published.
  const projection = useMemo<ServersAccount>(
    () => ({
      machines: fleetMachines(raw.state, raw.settled),
      settled: raw.settled,
      listRead: raw.listRead,
      error: raw.error,
      refresh: raw.refresh,
    }),
    [raw],
  );
  useEffect(() => {
    publishServersAccount(projection, fleetScope);
    return () => discardServersAccount(fleetScope);
  }, [projection, fleetScope]);

  // The machines aggregate (one stream for every connected machine, per Project): each machine's
  // word routed as that machine's into the session list, and re-published wrapped for the
  // channel's other subscribers (the archive page). Opened once this window's own content is on
  // screen; reconnects on Project switches, with the stream itself.
  const shown = useLocalShown();
  useEffect(() => {
    if (projectId === null || !shown) return;
    const conn = openMachineEvents(projectId, {
      onMachineEvent: (machineId, event) => {
        routeSessionEvent(event, machineId);
        publishUserEvent({ type: "machine_event", machineId, event });
      },
      onHubEvent: (ev) => routeSessionEvent(ev, null),
    });
    return () => conn.close();
  }, [projectId, shown]);

  return <>{children}</>;
}

/** The machines' share of the user event stream: the list changed on this server, read it again. */
export const machinesUserEvents: UserEventHandler<{ type?: string }> = {
  event(ev, source) {
    if (ev.type === "machines_changed" && source === null) publishMachinesChanged();
  },
};

import {
  useAgentsOn,
  cachedListedMachineAgents,
  machineAgentsOutOfReach,
  publishMachineAgentsChanged,
  readMachineAgents,
  subscribeMachineAgentsChanged,
  useHeldMachineAgents,
  useMachineAgents,
  useMachineInfo,
} from "./machine-agents";
import { useMachineCatalogs } from "./machine-catalogs";
import { useMachineModels } from "./machine-models";

/**
 * Registers the per-machine Agent, model and catalog readings the rest of the app reaches
 * through the seam's wrappers — with the provider that owns the account, so a boot without the
 * machines module registers nothing. The returned function unregisters them: the owning module
 * hands it to its teardown (`ctx.effect`), so a disposed module leaves no fleet behind.
 */
export function registerMachineFleet(): () => void {
  return registerServerFleet({
    useAgents: useMachineAgents,
    useHeldAgents: useHeldMachineAgents,
    useInfo: useMachineInfo,
    useAgentsOn,
    useCatalogs: useMachineCatalogs,
    useModels: useMachineModels,
    readAgents: readMachineAgents,
    publishAgentsChanged: publishMachineAgentsChanged,
    subscribeAgentsChanged: subscribeMachineAgentsChanged,
    agentsOutOfReach: machineAgentsOutOfReach,
    cachedAgents: cachedListedMachineAgents,
  });
}
