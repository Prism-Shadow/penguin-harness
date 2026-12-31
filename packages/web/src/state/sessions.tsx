/**
 * The conversation list for the pages: keeps its store (sessions-store.ts) on the current Project,
 * its Agents and its machines, follows the servers' events, and hands the list out in pieces, so
 * that a page is drawn again only for what it shows.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { SessionInfo, SessionStatus } from "@prismshadow/penguin-server/api";
import { useStore } from "zustand/react";
import { useShallow } from "zustand/react/shallow";
import { probeSession } from "../api/session-probe";
import { openMachineEvents, openUserEvents } from "../api/sse";
import { publishUserEvent } from "../lib/amsp/user-events";
import { keepEqual } from "../lib/keep-equal";
import { keepMap } from "../lib/keep-rows";
import { noteLocalShown, useLocalShown } from "../lib/local-first";
import {
  machineAgentsOutOfReach,
  readMachineAgents,
  subscribeMachineAgentsChanged,
} from "../lib/machine-agent-lists";
import { cachedMachineAgents } from "../lib/machine-cache";
import { onceAFrame } from "../lib/once-a-frame";
import { isCurrentProject, scoped, scopedValue, type Scoped } from "../lib/project-scope";
import { onServerBack } from "../lib/ask-again";
import { isOrgSession, waitsForPerson, type ActivityKey } from "../lib/session-grouping";
import { forgetSessionMachines } from "../lib/session-machines";
import { mostRecentFirst } from "../lib/session-merge";
import { noteProjectSeen } from "../lib/session-seen";
import { asItWasLast, stillRows, type LaidOutSession } from "../lib/still-rows";
import { setTerminalMachines } from "../lib/terminal-machines";
import { useAskBeforeLeaving } from "../lib/use-ask-before-leaving";
import { machineIdOf } from "../lib/workspace-machines";
import { useAuth } from "./auth";
import { useMachines } from "./machines";
import { useProject, type ListFailure } from "./project";
import { applyUserEvent } from "./session-events";
import { hasMore, isLoaded, watermarkFor } from "./session-pages";
import { NOTHING_LISTED, createSessionsStore, type SessionsStore } from "./sessions-store";
import type { ListedRows, SessionActs, SessionsStoreState } from "./sessions-types";
import type { UserEventHandler } from "./user-events";

/** Why the conversations aren't known: `of` could not be read. It goes by itself once they are. */
export interface SessionListFailure extends ListFailure {
  of: "projects" | "agents" | "chats";
  /** Reads it again now; settles once that read has. */
  retry: () => Promise<void>;
}

/** What stands apart from the conversations: the same object while rows and totals change. */
interface SessionsBase extends SessionActs {
  /** Why there is no list, while `loading` stays raised: nothing may call it empty then. */
  listFailure: SessionListFailure | null;
  /**
   * Whether there is nothing to show yet, also while the Agents are still read. Not raised for a
   * list read again: the chat page shows its skeleton in place of the open conversation then.
   */
  loading: boolean;
  /** machineId → the ssh alias people know it by; empty for who may not read the machines. */
  machineLabels: ReadonlyMap<string, string>;
  /** The Project's machines that this server holds a connection to. */
  machineIds: string[];
  /** The ones out of reach: a Session missing from the list may be on one of them. */
  machinesUnreachable: boolean;
  offlineMachineIds: string[];
  /** Of those, the ones without a connection; the others are connected and don't answer. */
  disconnectedMachineIds: string[];
  /** Whether this window knows the Session was deleted, so that nobody looks it up. */
  isDeleted: (sessionId: string) => boolean;
}

interface SessionTotals extends Omit<ListedRows, "sessions" | "pageState"> {
  /** Whether every server gave a first page; about one Workspace group's own stream when given. */
  isLoadedFor: (agentId: string, workspaceGroup?: string) => boolean;
  hasMoreFor: (agentId: string, workspaceGroup?: string) => boolean;
  /** Where the sidebar cuts a list of these streams; null shows every loaded row. */
  activityWatermarkFor: (
    agentIds: readonly string[],
    workspaceGroup?: string,
  ) => ActivityKey | null;
}

interface SessionsContextValue
  extends SessionsBase, SessionTotals, Pick<SessionsStoreState, "liveStatuses" | "listRound"> {
  /** Loaded rows, most recently active first, with those only the chat page shows. */
  sessions: SessionInfo[];
  /** Machines the list has no answer from yet: a routed id may still turn out to be there. */
  askingMachineIds: string[];
}

/**
 * What a list of the conversations is laid out from: without what goes on in a row, which reads
 * its conversation itself (`useSessionRow`).
 */
export interface SessionListValue extends SessionsBase, SessionTotals {
  sessions: LaidOutSession[];
  byAgent: ReadonlyMap<string, LaidOutSession[]>;
}

const SessionsContext = createContext<SessionsContextValue | null>(null);
const SessionListContext = createContext<SessionListValue | null>(null);
const SessionsBaseContext = createContext<SessionsBase | null>(null);
const SessionsStoreContext = createContext<{ store: SessionsStore; shown: SessionsStore } | null>(
  null,
);

/**
 * The store's list, if it is this Project's. The store hears of a switch one commit late, and in
 * that commit the last Project's rows would stand under the new one.
 */
const listedFor = (state: SessionsStoreState, projectId: string | null) =>
  isCurrentProject(projectId, state.projectId) ? state : NOTHING_LISTED;

const split = (ids: string) => (ids === "" ? [] : ids.split(","));

/** The value of the render before while this one says the same. */
function useKept<T>(value: T, keep: (held: T, next: T) => T = keepEqual): T {
  const kept = useRef(value);
  return (kept.current = keep(kept.current, value));
}

/**
 * The Project's machines, as strings, so that effects keyed on them rest while nothing changed. One
 * that is being brought back counts as out of reach: its server may not be up yet.
 */
function useProjectMachines() {
  const { state, settled } = useMachines();
  const facts = useMemo(() => {
    const installed = (state?.machines ?? []).filter(
      (machine) => !machine.local && machine.installed !== null && machine.machineId !== null,
    );
    const ids = (held: boolean) =>
      installed
        .filter((m) => (m.connection !== null && m.reconnect === undefined) === held)
        .map(machineIdOf)
        .filter((id) => id !== null)
        .join(",");
    const labels = installed.map((machine) => [machine.machineId, machine.alias] as const);
    return { held: ids(true), offline: ids(false), labels: JSON.stringify(labels) };
  }, [state]);
  // The terminals ask the same machines, from outside React. "None" is said aloud: until then it
  // keeps every tab whose terminal is gone.
  useEffect(() => {
    if (settled) setTerminalMachines(split(facts.held));
  }, [settled, facts.held]);
  const labels = useMemo(
    () => new Map(JSON.parse(facts.labels) as [string, string][]),
    [facts.labels],
  );
  return { held: facts.held, offline: facts.offline, labels };
}

/**
 * machineId → that machine's own Agents, as JSON. A Session on one of them is listed only if the
 * machine is asked about it. One out of reach counts as last seen.
 */
function useMachineAgents(
  projectId: string | null,
  { held, offline }: { held: string; offline: string },
  shown: boolean,
): string {
  const [agents, setAgents] = useState<Scoped<string> | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => subscribeMachineAgentsChanged(() => setChanges((n) => n + 1)), []);
  useEffect(() => {
    if (projectId === null) {
      setAgents(null);
      return;
    }
    let isOver = false;
    const read = async (machineId: string, isHeld: boolean) => {
      const agents = isHeld
        ? await readMachineAgents(projectId, machineId).catch(() => null)
        : null;
      const known = agents ?? cachedMachineAgents(projectId, machineId);
      return [machineId, known.map((agent) => agent.agentId)] as const;
    };
    // It is asked again once it is back.
    for (const machineId of split(offline)) machineAgentsOutOfReach(projectId, machineId);
    void Promise.all([
      ...split(offline).map((id) => read(id, false)),
      ...split(held).map((id) => read(id, shown)),
    ]).then((answers) => {
      if (!isOver) setAgents(scoped(projectId, JSON.stringify(Object.fromEntries(answers))));
    });
    return () => {
      isOver = true;
    };
  }, [projectId, held, offline, changes, shown]);
  return scopedValue(agents, projectId) ?? "{}";
}

export function SessionsProvider({
  userEvents,
  children,
}: {
  /** The features' handlers of the user's events, in order (applyUserEvent). */
  userEvents: readonly UserEventHandler[];
  children: ReactNode;
}) {
  const {
    currentProject,
    agents,
    projectsLoading,
    projectsFailure,
    reloadProjects,
    agentsLoading,
    agentsFailure,
    reloadAgents,
  } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** Whether this window's own content is on screen: what is far away is asked only then. */
  const shown = useLocalShown();
  const isAdmin = useAuth().user?.isAdmin === true;
  const agentIdsKey = agents.map((a) => a.agentId).join(",");

  const [store] = useState(createSessionsStore);
  const [{ shown: shownStore, gather }] = useState(() => onceAFrame(store));
  const state = useStore(shownStore);
  const stores = useMemo(() => ({ store, shown: shownStore }), [store, shownStore]);

  const machines = useProjectMachines();
  const machineAgents = useMachineAgents(projectId, machines, shown);

  /** What the list is of. The machines are not part of it: one more changes who is asked. */
  const context = `${projectId ?? ""}\u0000${agentIdsKey}`;
  const appliedContext = useRef<string | null>(null);
  useEffect(() => {
    const isNew = appliedContext.current !== context;
    appliedContext.current = context;
    // Of a new context nothing on screen is true any more; ids and statuses are, for good.
    store.setState({
      projectId,
      agentIds: split(agentIdsKey),
      machineIds: split(machines.held),
      offlineMachineIds: split(machines.offline),
      agentIdsByMachine: JSON.parse(machineAgents) as Record<string, string[]>,
      ...(isNew ? { ...NOTHING_LISTED, silentMachineIds: [], askingMachineIds: [] } : {}),
    });
    // Which machine has which Session goes with the rows only: without it, every row still shown
    // would lead to this server.
    if (isNew) forgetSessionMachines();
    noteProjectSeen(projectId);
    void store.getState().reload();
  }, [store, projectId, agentIdsKey, machines.held, machines.offline, machineAgents, context]);

  useEffect(
    () =>
      onServerBack(() => {
        if (store.getState().loading) void store.getState().reload();
      }),
    [store],
  );

  useEffect(() => {
    const conn = openUserEvents({
      onRecord: () => undefined,
      onServerEvent: (ev) => {
        gather(() => applyUserEvent(store, userEvents, ev, () => window.location.reload()));
        publishUserEvent(ev);
      },
      // The one thing an idle window has open. The server ends it when the sign-in is revoked,
      // which looks like a dead network from here: asking takes the window to the sign-in page.
      onError: (closed) => {
        if (closed) void probeSession();
      },
    });
    return () => conn.close();
  }, [store, gather, userEvents]);

  // The machines' events, in one stream; opening it is what connects them. The server refuses it to
  // anybody but an administrator, and each refusal would count among that person's errors.
  useEffect(() => {
    if (projectId === null || !shown || !isAdmin) return;
    const conn = openMachineEvents(projectId, {
      onMachineEvent: (machineId, event) => {
        gather(() =>
          applyUserEvent(store, userEvents, event, () => window.location.reload(), machineId),
        );
        publishUserEvent({ type: "machine_event", machineId, event });
      },
      onHubEvent: (ev) => {
        gather(() => applyUserEvent(store, userEvents, ev, () => window.location.reload()));
      },
    });
    return () => conn.close();
  }, [store, gather, projectId, shown, isAdmin, userEvents]);

  // What the disk refused is on this page and in the server's memory alone.
  useAskBeforeLeaving(state.sessions.some((s) => s.unsaved !== undefined));

  const listed = listedFor(state, projectId);
  const pageState = useKept(listed.pageState, keepMap);
  const countsByAgent = useKept(listed.countsByAgent, keepMap);
  const workspaceCountsByAgent = useKept(listed.workspaceCountsByAgent, keepMap);
  const workspaceLatestByAgent = useKept(listed.workspaceLatestByAgent, keepMap);
  const workspaceLatestActiveByAgent = useKept(listed.workspaceLatestActiveByAgent, keepMap);
  const machineIds = useKept(state.machineIds);
  const offlineMachineIds = useKept([
    ...new Set([...state.offlineMachineIds, ...state.silentMachineIds]),
  ]);
  const disconnectedMachineIds = useKept(state.offlineMachineIds);

  const { failure } = listed;
  const listFailure = useMemo<SessionListFailure | null>(() => {
    const failed = [
      ["projects", projectsFailure, reloadProjects],
      ["agents", agentsFailure, reloadAgents],
      ["chats", failure, store.getState().reload],
    ] as const;
    for (const [of, why, read] of failed)
      if (why !== null) return { of, cause: why.cause, retry: () => read().catch(() => undefined) };
    return null;
  }, [projectsFailure, reloadProjects, agentsFailure, reloadAgents, failure, store]);
  const hasNoAgents = !agentsLoading && agents.length === 0;
  // Read and found empty: no read is made then, and the store's flag would stay up for good.
  const isEmpty = hasNoAgents && projectsFailure === null && agentsFailure === null;
  const loading = listed.loading && !isEmpty;
  const nothingToList =
    listFailure !== null || (!projectsLoading && projectId === null) || hasNoAgents;
  useEffect(() => {
    if (!listed.loading || nothingToList) noteLocalShown();
  }, [listed.loading, nothingToList]);

  // The rows as a list lays them out: the same while only a mark in one of them changes.
  const still = useKept(listed.sessions, stillRows);
  const byAgent = useMemo(() => {
    const map = new Map<string, SessionInfo[]>();
    for (const s of [...still].sort(mostRecentFirst)) {
      const rows = map.get(s.agentId);
      if (rows) rows.push(s);
      else map.set(s.agentId, [s]);
    }
    return map;
  }, [still]);

  const machineLabels = machines.labels;
  const base = useMemo<SessionsBase>(() => {
    // The store's own functions, the same for as long as it lives.
    const acts = store.getState();
    return {
      reload: acts.reload,
      loadMoreFor: acts.loadMoreFor,
      loadGroups: acts.loadGroups,
      loadRestFor: acts.loadRestFor,
      releaseRest: acts.releaseRest,
      searchFor: acts.searchFor,
      endSearch: acts.endSearch,
      add: acts.add,
      remove: acts.remove,
      archiveGroup: acts.archiveGroup,
      replace: acts.replace,
      setStatus: acts.setStatus,
      setTitle: acts.setTitle,
      isDeleted: (sessionId) => store.getState().deletedSessionIds.has(sessionId),
      loading,
      listFailure,
      machineLabels,
      machineIds,
      machinesUnreachable: offlineMachineIds.length > 0,
      offlineMachineIds,
      disconnectedMachineIds,
    };
  }, [
    store,
    loading,
    listFailure,
    machineLabels,
    machineIds,
    offlineMachineIds,
    disconnectedMachineIds,
  ]);

  const list = useMemo<SessionListValue>(() => {
    const paged = { pageState, machineIds, countsByAgent };
    return {
      ...base,
      sessions: still,
      byAgent,
      countsByAgent,
      workspaceCountsByAgent,
      workspaceLatestByAgent,
      workspaceLatestActiveByAgent,
      isLoadedFor: (agentId, group) => isLoaded(paged, agentId, group),
      hasMoreFor: (agentId, group) => hasMore(paged, agentId, group),
      activityWatermarkFor: (agentIds, group) => watermarkFor(paged, agentIds, group),
    };
  }, [
    base,
    still,
    byAgent,
    pageState,
    machineIds,
    countsByAgent,
    workspaceCountsByAgent,
    workspaceLatestByAgent,
    workspaceLatestActiveByAgent,
  ]);
  const { sessions } = listed;
  const { liveStatuses, askingMachineIds, listRound } = state;
  const value = useMemo<SessionsContextValue>(() => {
    const { byAgent: _laidOut, ...shared } = list;
    return { ...shared, sessions, liveStatuses, askingMachineIds, listRound };
  }, [list, sessions, liveStatuses, askingMachineIds, listRound]);

  return (
    <SessionsStoreContext.Provider value={stores}>
      <SessionsBaseContext.Provider value={base}>
        <SessionListContext.Provider value={list}>
          <SessionsContext.Provider value={value}>{children}</SessionsContext.Provider>
        </SessionListContext.Provider>
      </SessionsBaseContext.Provider>
    </SessionsStoreContext.Provider>
  );
}

function given<T>(value: T | null, hook: string): T {
  if (value === null) throw new Error(`${hook} must be used within SessionsProvider`);
  return value;
}

export const useSessions = (): SessionsContextValue =>
  given(useContext(SessionsContext), "useSessions");
/** Null outside a SessionsProvider, for a page that works without the list. */
export const useSessionsIfAny = (): SessionsContextValue | null => useContext(SessionsContext);
/** The context without its conversations, for a page that does not list them. */
export const useSessionsBase = (): SessionsBase =>
  given(useContext(SessionsBaseContext), "useSessionsBase");
/** The conversations as a list lays them out, for a surface that lists them all. */
export const useSessionList = (): SessionListValue =>
  given(useContext(SessionListContext), "useSessionList");
/** The store itself: for an event handler, or to follow also what no frame shows. */
export const useSessionsStore = (): SessionsStore | null =>
  useContext(SessionsStoreContext)?.store ?? null;

const EMPTY_STORE = createSessionsStore();
/** Takes one thing out of the store; the caller is drawn again when that changes. */
const useFromStore = <T,>(pick: (state: SessionsStoreState) => T): T =>
  useStore(useContext(SessionsStoreContext)?.shown ?? EMPTY_STORE, pick);
const useProjectId = () => useProject().currentProject?.projectId ?? null;

/** The conversations `pick` takes out of the list. */
export function useSessionRows(
  pick: (rows: readonly SessionInfo[]) => readonly SessionInfo[],
): readonly SessionInfo[] {
  const projectId = useProjectId();
  return useFromStore(useShallow((state) => pick(listedFor(state, projectId).sessions)));
}

/** Each list's rows by id: every row of a list looks itself up in it. */
const rowsById = new WeakMap<readonly SessionInfo[], ReadonlyMap<string, SessionInfo>>();
function rowNow(rows: readonly SessionInfo[], row: LaidOutSession): SessionInfo {
  let byId = rowsById.get(rows);
  if (byId === undefined) {
    byId = new Map(rows.map((one) => [one.sessionId, one]));
    rowsById.set(rows, byId);
  }
  return byId.get(row.sessionId) ?? asItWasLast(row);
}

/** A row of `useSessionList` with its marks; as it was last, once the list no longer holds it. */
export const useSessionRow = (row: LaidOutSession): SessionInfo =>
  useFromStore((state) => rowNow(state.sessions, row));

/** Looks a row up at that moment, for what a press says of its marks. */
export function useSessionRowNow(): (row: LaidOutSession) => SessionInfo {
  const store = useSessionsStore() ?? EMPTY_STORE;
  return useCallback((row) => rowNow(store.getState().sessions, row), [store]);
}

/** `isDeleted`, followed: it is often set when no row changes any more. */
export const useSessionDeleted = (sessionId: string | null): boolean =>
  useFromStore((state) => sessionId !== null && state.deletedSessionIds.has(sessionId));

/** One title; undefined while the list is still read, null where there is none to come. */
export function useSessionTitle(
  sessionId: string | undefined,
  projectId: string | null,
): string | null | undefined {
  const hasStore = useContext(SessionsStoreContext) !== null;
  return useFromStore((state) => {
    if (!sessionId || !hasStore) return null;
    const { sessions, loading } = listedFor(state, projectId);
    const row = sessions.find((one) => one.sessionId === sessionId);
    return row === undefined && loading ? undefined : (row?.title ?? null);
  });
}

/** How many of the Project's conversations wait for the person, without the `open` one. */
function useWaitingCount(archived: boolean, open?: string): number {
  const projectId = useProjectId();
  return useFromStore(
    (state) =>
      listedFor(state, projectId).sessions.filter(
        (s) => s.archived === archived && s.sessionId !== open && waitsForPerson(s),
      ).length,
  );
}
export const useArchivedWaiting = (): number => useWaitingCount(true);
export const useListedWaiting = (open: string | undefined): number => useWaitingCount(false, open);

/**
 * Run status by Session id: a loaded row's own, else the last one heard. A company's row is held
 * for the page that shows it and no fetch renews it, so what was heard speaks for it.
 */
export function liveSessionStatuses(
  sessions: readonly SessionInfo[],
  live: ReadonlyMap<string, SessionStatus>,
): ReadonlyMap<string, SessionStatus> {
  const out = new Map(live);
  for (const s of sessions) if (!isOrgSession(s)) out.set(s.sessionId, s.status);
  return out;
}

/** For pages built on a snapshot, which no event tells that a run has ended. */
export function useLiveSessionStatuses(): ReadonlyMap<string, SessionStatus> {
  const { sessions, liveStatuses } = useSessions();
  return useMemo(() => liveSessionStatuses(sessions, liveStatuses), [sessions, liveStatuses]);
}
