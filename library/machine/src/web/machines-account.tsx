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
 * The account lives in the Web App's servers seam (state/servers.tsx): this module reads it and
 * publishes each answer there (`publishServersAccount`), and registers the reading of the
 * machines as the app's fleet (`registerServerFleet`, below, at import time) — the per-machine
 * Agent, model and catalog readings the rest of the app reaches through the seam's wrappers.
 * The provider itself is a `sessionProviders` contribution: it mounts inside the session tree,
 * and the surfaces that read the account see it through the store, not through a context.
 *
 * Machines are an admin's: anyone else has nothing to read, which is not a failure — `settled`
 * says the account is complete either way, and is what a surface waits for before it decides that
 * no machine is reachable.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { MachinesResponse } from "@prismshadow/penguin-server/api";
import {
  api,
  catalogAccessDenied,
  catalogKey,
  catalogScope,
  failureNode,
  forgetCatalogs,
  inCatalogScope,
  publishServersAccount,
  registerServerFleet,
  useAuth,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { ServersAccount } from "@prismshadow/penguin-web/internal";
import type { UserEventHandler } from "@prismshadow/penguin-web-plugin";

import {
  cachedListedMachineAgents,
  machineAgentsOutOfReach,
  publishMachineAgentsChanged,
  readMachineAgents,
  subscribeMachineAgentsChanged,
  useMachineAgents,
  useMachineInfo,
  useHeldMachineAgents,
  useAgentsOn,
} from "./machine-agents";
import { useMachineCatalogs } from "./machine-catalogs";
import { useMachineModels } from "./machine-models";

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

export function MachinesProvider({ children }: { children: ReactNode }) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const { user } = useAuth();
  const admin = user?.isAdmin === true;
  /** The Project and the account the list is read for: another account's answer is not shown. */
  const scope = admin && projectId !== null ? catalogScope(projectId, user.userId) : null;
  const [state, setState] = useState<MachinesResponse | null>(null);
  const [settled, setSettled] = useState(false);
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
        } catch (err) {
          if (current.current !== scope) return;
          if (catalogAccessDenied(err)) adopt(null);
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
    },
    [scope, adopt],
  );

  const visible = scope !== null && current.current === scope;
  const value = useMemo<ServersAccount>(
    () => ({
      state: visible ? state : null,
      settled: visible ? settled : projectId !== null && !admin,
      error: visible ? error : null,
      refresh,
      accept,
    }),
    [visible, projectId, admin, state, settled, error, refresh, accept],
  );

  // The account into the app's servers store: every reader sees this reading from now on.
  useEffect(() => {
    publishServersAccount(value);
  }, [value]);

  return <>{children}</>;
}

/** The machines' share of the user event stream: the list changed on this server, read it again. */
export const machinesUserEvents: UserEventHandler<{ type?: string }> = {
  event(ev, source) {
    if (ev.type === "machines_changed" && source === null) publishMachinesChanged();
  },
};

// The reading of the machines, into the app's seam — this module's import is what registers it,
// so a test that mounts a helper by hand (no module tree booted) sees the machines all the same.
registerServerFleet({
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
