/**
 * Session stream hook (connect-first + dedupe on use): React adapter layer — the protocol state machine lives in
 * lib/amsp/stream-controller.ts (pure logic, unit-testable).
 *
 * 1. On entering a Session, connect SSE first; events are handed to the controller (buffered if
 *    history isn't ready yet);
 * 2. The history stream renders history — the newest Tasks first, older windows and the fill
 *    behind them, with how far the bytes have come (`transfer`) — then replays the buffer
 *    (overlap deduped); on load failure, expose error and a retry entry point;
 * 3. Disconnects are auto-reconnected by the browser (Last-Event-ID built in; server replays from
 *    its buffer), and a connection that went silent is reopened by api/sse.ts from the last id
 *    seen; resync_required → controller rebuilds the model and keeps consuming the same
 *    connection;
 * 4. task_state in the stream is the authoritative run state (server pushes the current snapshot
 *    on subscribe); initialStatus only serves as the first-frame placeholder, driving the input
 *    area state and the Session list badge;
 * 5. The pending-approval table is keyed by `origin + toolCallId` (approvalKey); on reconnect the
 *    server re-sends still-pending requests.
 */
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type {
  GoalServerEvent,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import {
  apiSocket,
  createStreamController,
  createStreamModel,
  getGoal,
  keepEqual,
  machineForSession,
  openHistoryStream,
  openSessionStream,
  openTraceBodyStream,
  probeSession,
  subscribeUserEvents,
} from "@prismshadow/penguin-web/internal";
import type {
  ChatItem,
  HistoryTransfer,
  NamedFilesReading,
  OlderHistoryState,
  PendingApproval,
  StreamController,
  StreamModel,
  ThinkingItem,
  ToolCallItem,
  UnreadHistory,
  WaitingFollowUp,
} from "@prismshadow/penguin-web/internal";

import type { GoalBannerState } from "./goal-use";
import { createHistoryTurns } from "./history-turns";
import type { HistoryTurns } from "./history-turns";
import {
  getSessionReleaseGen,
  onSessionCacheRelease,
  releaseSessionCache,
} from "../lib/session-cache-release";
import { isPanelOpen } from "../dock";

export type {
  HistoryTransfer,
  OlderHistoryState,
  PendingApproval,
} from "@prismshadow/penguin-web/internal";

/** Fetches the whole of an item's folded values (see the stream controller's loadBodies). */
export interface ElidedBodies {
  load: (item: ToolCallItem | ThinkingItem) => void;
}

/** Minimum spacing between version commits: below one frame at 8fps, invisible as staleness, but ~8× fewer full re-parses of the growing message during a fast large-code stream. */
const BUMP_MIN_INTERVAL_MS = 120;

export interface SessionStreamState {
  /**
   * The Session everything below describes (null: none, a draft). It trails the `sessionId`
   * argument by one render after a switch: until the reset below has run, the state is still the
   * previous Session's, and nothing may act on it as the new one's.
   */
  sessionId: string | null;
  /** Owner confirmed by a history transfer, including a deep link ahead of the sidebar. */
  historyMachineId: string | null;
  /** View model (updated in place; version bump triggers re-render): the LIVE tail window. */
  model: StreamModel;
  /**
   * Backfilled older-window items, oldest first — the transcript renders
   * `[...prefixItems, ...model.items]`. Empty until the user scrolls up past the tail
   * window (see loadOlder); ids are negative and unique, so keys/anchors stay clean.
   */
  prefixItems: readonly ChatItem[];
  /** Nested subagent models owned by backfilled windows (the subagents panel merges them with model.subagents). */
  prefixSubagents: ReadonlyMap<string, StreamModel>;
  /** Outline entries existing before the oldest loaded window (global turn-numbering offset). */
  outlineOffset: number;
  /** Scroll-up backfill state (top affordance: spinner / retry / beginning-of-history). */
  older: OlderHistoryState;
  /** Which of the files the window read last names exist, as the server said beside it. */
  namedFiles: NamedFilesReading | null;
  /** Prepend the previous history window (triggered near the top of the loaded transcript). */
  loadOlder: () => void;
  version: number;
  /** First subscription and each subsequent reconnect. */
  subscriptionGeneration?: number;
  /** True until history finishes loading. */
  loading: boolean;
  taskState: SessionStatus;
  /** Queued follow-up count from the stream's task_state events (auto-sent once the session is idle). */
  queuedFollowUps: number;
  /**
   * Steering sent into the running Task and not yet delivered (the server's mirror, handed over
   * to each delivered record in one update): the transcript draws them at its end. Survives
   * reloads, since the mirror rides the subscription snapshot.
   */
  pendingSteering: readonly PendingSteeringInfo[];
  /** This page took a pending steering message back (recalled or interrupted): it leaves the transcript now. */
  forgetSteering: (steerId: string) => void;
  /** Steering a finished run never delivered (from task_state events): the composer takes each back into its draft, so an interrupt never eats the typed message. */
  returnedSteering: PendingSteeringInfo[];
  /**
   * Queued follow-up tasks (the server's queue, the one a run takes handed over to its record in
   * one update): per-entry content + recall handle; empty on old servers (the count above still
   * renders a plain hint).
   */
  pendingFollowUps: readonly WaitingFollowUp[];
  /**
   * Live subagent children of this session's runtime (from task_state events and the
   * subscribe snapshot): the only source of the panel's and call graph's running marks.
   * Empty for unloaded runtimes (after a restart, for one): then no child reads as running.
   */
  subagents: SubagentRuntimeInfo[];
  /** approvalKey(origin, toolCallId) → pending approval. */
  pendingApprovals: ReadonlyMap<string, PendingApproval>;
  /** Moves on with every change of `pendingApprovals`, which is changed in place. */
  approvalsVersion: number;
  /** Recorded when this client clicks an approval decision (marks it as "manual"). */
  markLocalDecision: (toolCallId: string) => void;
  /** The answer marked by `markLocalDecision` did not count: another came first, or it never arrived. */
  forgetLocalDecision: (origin: readonly string[], toolCallId: string) => void;
  /** Removed from the pending table immediately after this client submits a decision (optimistic update; keyed by approvalKey). */
  resolveApproval: (key: string, id: string | undefined) => void;
  /** History load failure message (paired with retry to show a retry entry point). */
  error: string | null;
  /** What the failed load threw, for judging whether it is a defect worth a report; null with no failure. */
  errorCause: unknown;
  /** The transcript stays on screen though the newest state could not be read (see UnreadHistory). */
  unread: UnreadHistory | null;
  /** Re-fetch history (only meaningful after a load failure). */
  retry: () => void;
  /** Start fresh subscriptions when a remote machine returns. */
  reconnect: () => void;
  /**
   * The hold (useSessionStream's `hold`) kept this Session's reads from opening: nothing has been
   * asked of its machine, and they open once the hold lifts.
   */
  held: boolean;
  /**
   * How far the reads behind the transcript have come: the window it waits on, an older window,
   * and the fill behind the first paint. All null for a Session on this server.
   */
  transfer: HistoryTransfer;
  /** Reads the window the transcript waits on again now (Retry now while the machine is waited for). */
  retryNow: () => void;
  /** Unfolds an item's folded values: their whole text is fetched and put in place. */
  bodies: ElidedBodies;
  /**
   * Goal-banner state: an in-flight goal restored from the Session's GOAL.json on load (only
   * when still active), then kept live by goal_* server events; terminal states reached during this
   * page's lifetime stay visible until the session changes. Null = no banner.
   */
  goal: GoalBannerState | null;
}

const EMPTY_PENDING: ReadonlyMap<string, PendingApproval> = new Map();
const EMPTY_PREFIX: readonly ChatItem[] = [];
const NO_STEERING: readonly PendingSteeringInfo[] = [];
const NO_FOLLOW_UPS: readonly WaitingFollowUp[] = [];
const EMPTY_SUBAGENTS: ReadonlyMap<string, StreamModel> = new Map();
const IDLE_OLDER: OlderHistoryState = {
  hasMore: false,
  loading: false,
  error: null,
  errorCause: null,
  beyondTail: false,
  rereads: 0,
  held: false,
};
const NO_TRANSFER: HistoryTransfer = { window: null, older: null, fill: null };

/** Maximum idle first-page-only parked controllers retained in LRU order. */
export const MAX_PARKED_CONTROLLERS = 8;
/**
 * Maximum idle parked controllers that hold backfilled older history pages (`prefixItems.length > 0`)
 * retained in LRU order. Once exceeded, the oldest idle older-pages entry is disposed (dropping
 * its extra pages and any stream) so resting heap remains bounded even if a user scrolls up in
 * dozens of sessions.
 */
export const MAX_RETAINED_OLDER_PAGES_CONTROLLERS = 8;
/**
 * Conversations left before their history was there go on loading behind the one in front, each in
 * its turn (history-turns.ts), the last ones left.
 */
export const MAX_LOADING_BEHIND = MAX_PARKED_CONTROLLERS;
/**
 * Maximum time a parked controller without a channel `lastEventId` cursor may be reused without
 * refetching history. Controllers that have seen a `lastEventId` resume with `Last-Event-ID`, so
 * the server replays missed events or emits `resync_required` regardless of park age.
 */
const MAX_UNVERIFIED_PARK_MS = 30_000;

/**
 * A history still loading after this is said out loud, with where the call went and what the
 * socket is doing: a conversation that never draws has otherwise nothing to show for itself —
 * no error, no failed request, an open socket — and "black until F5" was the whole report.
 */
const SLOW_HISTORY_MS = 15_000;

interface HistoryOwner {
  sessionId: string;
  source: string;
  machineId: string;
}

interface StreamSink {
  onTransfer: (reading: HistoryTransfer) => void;
  onTaskState: (state: SessionStatus) => void;
  onQueuedFollowUps: (count: number) => void;
  onReturnedSteering: (items: PendingSteeringInfo[]) => void;
  onSubagents: (items: SubagentRuntimeInfo[]) => void;
  onLoading: (loading: boolean) => void;
  onError: (message: string | null, cause?: unknown) => void;
  onModelChange: () => void;
  onPendingChange: () => void;
  onSessionTitle: (sid: string, title: string) => void;
  onGoalEvent: (ev: GoalServerEvent) => void;
}

const NOOP_SINK: StreamSink = {
  onTransfer: () => {},
  onTaskState: () => {},
  onQueuedFollowUps: () => {},
  onReturnedSteering: () => {},
  onSubagents: () => {},
  onLoading: () => {},
  onError: () => {},
  onModelChange: () => {},
  onPendingChange: () => {},
  onSessionTitle: () => {},
  onGoalEvent: () => {},
};

type SessionStreamConn = ReturnType<typeof openSessionStream>;
type SessionStreamHandlers = Parameters<typeof openSessionStream>[1];

interface ParkedSnapshot {
  taskState: SessionStatus;
  loading: boolean;
  error: string | null;
  errorCause: unknown;
  transfer: HistoryTransfer;
  subagents: SubagentRuntimeInfo[];
  queuedFollowUps: number;
  goal: GoalBannerState | null;
  returnedSteering: PendingSteeringInfo[];
}

interface ParkedEntry {
  sessionId: string;
  source: string;
  controller: StreamController;
  turns: HistoryTurns;
  sink: StreamSink;
  /** Kept open for running/loading sessions so live events keep updating `controller` & `snapshot` while evicted. */
  liveConn: SessionStreamConn | null;
  connHooks: SessionStreamHandlers | null;
  /** The live stream opened while away: what the page does then is still to be done on return. */
  openedAway: boolean;
  historyOwner: HistoryOwner | null;
  snapshot: ParkedSnapshot;
  lastEventId: string | null;
  lastActiveAt: string | number | null;
  parkedAt: number;
  owner: symbol;
}

const parkedControllers = new Map<string, ParkedEntry>();
let pageHideAttached = false;
let mountedAppViewports = 0;
let tearingDownApp = false;

function handleWindowPageHide(): void {
  evictAllParkedControllers();
}

function syncPageHideListener(): void {
  if (typeof window === "undefined") return;
  if (parkedControllers.size > 0 && !pageHideAttached) {
    window.addEventListener("pagehide", handleWindowPageHide);
    pageHideAttached = true;
  } else if (parkedControllers.size === 0 && pageHideAttached) {
    window.removeEventListener("pagehide", handleWindowPageHide);
    pageHideAttached = false;
  }
}

function foldGoalEvent(prev: GoalBannerState | null, ev: GoalServerEvent): GoalBannerState {
  if (ev.type === "goal_started") {
    return { objective: ev.objective, status: "active", budget: ev.budget, used: 0, rounds: 0 };
  }
  if (ev.type === "goal_round") {
    return {
      objective: prev?.objective ?? "",
      status: "active",
      budget: ev.budget,
      used: ev.used,
      rounds: ev.round,
    };
  }
  return {
    objective: prev?.objective ?? "",
    status: ev.outcome,
    budget: prev?.budget ?? -1,
    used: ev.used,
    rounds: ev.rounds,
  };
}

function isControllerParked(controller: StreamController): boolean {
  for (const entry of parkedControllers.values()) {
    if (entry.controller === controller) return true;
  }
  return false;
}

function disposeIfNotParked(controller: StreamController | null): void {
  if (controller !== null && !isControllerParked(controller)) {
    controller.dispose();
  }
}

function disposeParkedEntry(entry: ParkedEntry): void {
  entry.liveConn?.close();
  entry.liveConn = null;
  entry.connHooks = null;
  Object.assign(entry.sink, NOOP_SINK);
  disposeIfNotParked(entry.controller);
}

/**
 * True while a parked session still needs its live stream attached (a run is in flight or
 * history / older-page loading has not yet settled). Once false, its live connection is closed
 * and it is governed by the bounded idle LRU caps below.
 */
function isParkedEntryActive(entry: ParkedEntry): boolean {
  return (
    entry.snapshot.taskState !== "idle" || entry.snapshot.loading || entry.controller.older.loading
  );
}

function enforceParkedCaps(protectedKey?: string): void {
  const loading = [...parkedControllers].filter(([, entry]) => entry.snapshot.loading);
  for (const [key, entry] of loading.slice(0, -MAX_LOADING_BEHIND)) {
    parkedControllers.delete(key);
    disposeParkedEntry(entry);
  }
  let idleFirstPage = 0;
  let idleOlderPages = 0;
  for (const candidate of parkedControllers.values()) {
    if (isParkedEntryActive(candidate)) continue;
    if (candidate.controller.prefixItems.length > 0) idleOlderPages += 1;
    else idleFirstPage += 1;
  }
  if (
    idleFirstPage > MAX_PARKED_CONTROLLERS ||
    idleOlderPages > MAX_RETAINED_OLDER_PAGES_CONTROLLERS
  ) {
    for (const [candidateKey, candidate] of [...parkedControllers]) {
      if (
        idleFirstPage <= MAX_PARKED_CONTROLLERS &&
        idleOlderPages <= MAX_RETAINED_OLDER_PAGES_CONTROLLERS
      ) {
        break;
      }
      if (candidateKey === protectedKey || isParkedEntryActive(candidate)) continue;
      if (candidate.controller.prefixItems.length > 0) {
        if (idleOlderPages <= MAX_RETAINED_OLDER_PAGES_CONTROLLERS) continue;
        parkedControllers.delete(candidateKey);
        disposeParkedEntry(candidate);
        idleOlderPages -= 1;
      } else {
        if (idleFirstPage <= MAX_PARKED_CONTROLLERS) continue;
        parkedControllers.delete(candidateKey);
        disposeParkedEntry(candidate);
        idleFirstPage -= 1;
      }
    }
  }
  syncPageHideListener();
}

function maybeSettleParkedEntry(key: string, entry: ParkedEntry): void {
  if (parkedControllers.get(key) !== entry) return;
  if (entry.snapshot.error !== null) {
    evictParkedController(key);
    return;
  }
  if (isParkedEntryActive(entry)) return;
  if (entry.liveConn !== null) {
    entry.liveConn.close();
    entry.liveConn = null;
  }
  entry.connHooks = null;
  Object.assign(entry.sink, NOOP_SINK);
  entry.parkedAt = Date.now();
  // Touch LRU position as it transitions from active-live to idle-parked.
  parkedControllers.delete(key);
  parkedControllers.set(key, entry);
  enforceParkedCaps(key);
}

function parkController(key: string, entry: ParkedEntry): void {
  const existing = parkedControllers.get(key);
  if (existing && existing.controller !== entry.controller) {
    parkedControllers.delete(key);
    disposeParkedEntry(existing);
  }
  parkedControllers.delete(key);
  parkedControllers.set(key, entry);
  enforceParkedCaps(key);
}

function takeParkedController(key: string): ParkedEntry | null {
  const hit = parkedControllers.get(key);
  if (!hit) return null;
  parkedControllers.delete(key);
  syncPageHideListener();
  return hit;
}

function isParkedEntryFresh(
  hit: ParkedEntry,
  initialStatus: SessionStatus,
  lastActiveAt: string | number | null,
): boolean {
  // A load that should have ended by now is asked for anew: coming back is how a person retries.
  if (hit.snapshot.loading && Date.now() - hit.parkedAt > SLOW_HISTORY_MS) return false;
  // A live parked stream continuously received every server event and record while away.
  if (hit.liveConn !== null) return true;
  // Entries with a channel Last-Event-ID cursor verify against the server on reconnect
  // (replaying missed events or receiving epoch/buffer-miss resync_required).
  if (hit.lastEventId !== null) return true;
  if (initialStatus !== "idle") return false;
  const activityMoved =
    lastActiveAt !== null && hit.lastActiveAt !== null && hit.lastActiveAt !== lastActiveAt;
  const unverifiedTooOld = Date.now() - hit.parkedAt > MAX_UNVERIFIED_PARK_MS;
  return !activityMoved && !unverifiedTooOld;
}

/**
 * Pure read-only peek for Render 1 hydration when remounting an evicted session.
 * Never mutates `parkedControllers` so React StrictMode double-renders and aborted
 * renders remain completely idempotent; ownership is taken inside `useEffect`.
 */
function peekFreshParkedController(
  key: string | null,
  initialStatus: SessionStatus,
  lastActiveAt: string | number | null,
): ParkedEntry | null {
  if (!key) return null;
  const hit = parkedControllers.get(key);
  if (!hit || !isParkedEntryFresh(hit, initialStatus, lastActiveAt)) return null;
  return hit;
}

function evictParkedController(key: string): void {
  const hit = parkedControllers.get(key);
  if (!hit) return;
  parkedControllers.delete(key);
  disposeParkedEntry(hit);
  syncPageHideListener();
}

/** Closes and disposes all parked session streams and controllers (pagehide / app unmount). */
export function evictAllParkedControllers(): void {
  const entries = [...parkedControllers.values()];
  parkedControllers.clear();
  syncPageHideListener();
  for (const entry of entries) {
    disposeParkedEntry(entry);
  }
}

/** Disposes any parked controllers belonging to a deleted, archived, or closed session. */
export function evictParkedControllersForSession(sessionId: string | null): void {
  if (!sessionId) return;
  for (const [key, entry] of [...parkedControllers]) {
    if (entry.sessionId !== sessionId) continue;
    parkedControllers.delete(key);
    disposeParkedEntry(entry);
  }
  syncPageHideListener();
}

onSessionCacheRelease((sessionId) => {
  evictParkedControllersForSession(sessionId);
});

/**
 * Tracks the application viewport lifetime (`PageArea`) so unmounting the app releases every
 * parked stream immediately and prevents child `useSessionStream` cleanups in the same commit
 * from re-parking the active session.
 */
export function registerAppViewport(): () => void {
  mountedAppViewports += 1;
  tearingDownApp = false;
  return () => {
    mountedAppViewports = Math.max(0, mountedAppViewports - 1);
    if (mountedAppViewports === 0) {
      tearingDownApp = true;
      evictAllParkedControllers();
      queueMicrotask(() => {
        if (mountedAppViewports === 0) tearingDownApp = false;
      });
    }
  };
}

/** Whether a visit of the Session would find it in memory rather than read its history again. */
export function isConversationKept(sessionId: string): boolean {
  for (const entry of parkedControllers.values()) if (entry.sessionId === sessionId) return true;
  return false;
}

/** Inspection helper for unit tests verifying parked-controller caps and live stream closure. */
export function getParkedControllerStatsForTest(): {
  total: number;
  withOlderPages: number;
  liveConnections: number;
} {
  let withOlderPages = 0;
  let liveConnections = 0;
  for (const entry of parkedControllers.values()) {
    if (entry.controller.prefixItems.length > 0) withOlderPages += 1;
    if (entry.liveConn !== null) liveConnections += 1;
  }
  return { total: parkedControllers.size, withOlderPages, liveConnections };
}

if (typeof subscribeUserEvents === "function") {
  subscribeUserEvents((ev) => {
    const said = ev.type === "machine_event" ? ev.event : ev;
    if (said.type === "session_deleted" || (said.type === "session_archived" && said.archived)) {
      releaseSessionCache(said.sessionId);
    }
  });
}

function createParkedSink(
  key: string,
  entry: ParkedEntry,
  onTitleRef: { current: ((sessionId: string, title: string) => void) | undefined },
  isInServerEvent: () => boolean,
): StreamSink {
  return {
    onTransfer: (reading) => {
      entry.snapshot.transfer = reading;
      const machineId =
        reading.window?.machineId ?? reading.fill?.machineId ?? reading.older?.machineId;
      if (machineId) {
        entry.historyOwner = {
          sessionId: entry.sessionId,
          source: entry.source,
          machineId,
        };
      }
    },
    onTaskState: (state) => {
      entry.snapshot.taskState = state;
      if (!isInServerEvent()) maybeSettleParkedEntry(key, entry);
    },
    onQueuedFollowUps: (count) => {
      entry.snapshot.queuedFollowUps = count;
    },
    onReturnedSteering: (items) => {
      entry.snapshot.returnedSteering = items;
    },
    onSubagents: (items) => {
      entry.snapshot.subagents = items;
    },
    onLoading: (value) => {
      entry.snapshot.loading = value;
      if (!isInServerEvent()) maybeSettleParkedEntry(key, entry);
    },
    onError: (message, cause) => {
      entry.snapshot.error = message;
      entry.snapshot.errorCause = message === null ? null : (cause ?? null);
      if (message !== null && !isInServerEvent()) maybeSettleParkedEntry(key, entry);
    },
    onModelChange: () => {
      if (!isInServerEvent()) maybeSettleParkedEntry(key, entry);
    },
    onPendingChange: () => {},
    onSessionTitle: (sid, title) => onTitleRef.current?.(sid, title),
    onGoalEvent: (ev) => {
      entry.snapshot.goal = foldGoalEvent(entry.snapshot.goal, ev);
    },
  };
}

export function useSessionStream(
  sessionId: string | null,
  initialStatus: SessionStatus,
  /** Notification of a server auto-generated title (for updating the list in place); held in a ref, doesn't trigger a reconnect. */
  onSessionTitle: (sessionId: string, title: string) => void,
  source: string,
  /**
   * The Session's machine is known to be down (the machines account reads it as away): its
   * history and live subscription do not open until this lifts, so nothing retries against a
   * machine that cannot answer. Only an opening is held — reads already open for this Session
   * stay open when its machine goes away, so the transcript on screen is never torn down.
   */
  hold = false,
  /**
   * Session's latest known activity timestamp from the list store: if a parked session's
   * timestamp advanced while hidden, we refetch instead of serving stale cached history.
   */
  lastActiveAt: string | number | null = null,
): SessionStreamState {
  const [subscriptionGeneration, setSubscriptionGeneration] = useState(0);
  const [version, setVersion] = useState(0);
  const [connectionGeneration, setConnectionGeneration] = useState(0);
  const hookOwnerRef = useRef<symbol | null>(null);
  if (hookOwnerRef.current === null) hookOwnerRef.current = Symbol("useSessionStream");
  /** The Session, source and connection generation the reads were last opened for. */
  const openedRef = useRef<string | null>(null);
  const generationRef = useRef(connectionGeneration);
  generationRef.current = connectionGeneration;
  const openKey = JSON.stringify([sessionId, source, connectionGeneration]);
  const held = !!sessionId && hold && openedRef.current !== openKey;
  const parkKey = sessionId ? JSON.stringify([sessionId, source]) : null;
  // A conversation still in memory is drawn whole in its page's first frame, transcript and
  // message box together, from what it was when it was left; the effect below takes it over.
  const [kept] = useState(() => {
    const hit = !hold ? peekFreshParkedController(parkKey, initialStatus, lastActiveAt) : null;
    if (hit === null || hit.snapshot.loading) return null;
    return { snapshot: hit.snapshot, historyOwner: hit.historyOwner };
  });
  const was = kept?.snapshot;
  const [loading, setLoading] = useState(was === undefined);
  const [taskState, setTaskState] = useState<SessionStatus>(was?.taskState ?? initialStatus);
  const [queuedFollowUps, setQueuedFollowUps] = useState(was?.queuedFollowUps ?? 0);
  const [returnedSteering, setReturnedSteering] = useState<PendingSteeringInfo[]>(
    was?.returnedSteering ?? [],
  );
  const [subagents, setSubagents] = useState<SubagentRuntimeInfo[]>(was?.subagents ?? []);
  const [error, setErrorText] = useState<string | null>(null);
  const [errorCause, setErrorCause] = useState<unknown>(null);
  const setError = useCallback((message: string | null, cause?: unknown) => {
    setErrorText(message);
    setErrorCause(message === null ? null : (cause ?? null));
  }, []);
  const [pendingTick, setPendingTick] = useState(0);
  const [goal, setGoal] = useState<GoalBannerState | null>(was?.goal ?? null);
  const [describes, setDescribes] = useState({ sessionId, source });
  const describesRef = useRef(describes);
  describesRef.current = describes;
  const [transfer, setTransfer] = useState<HistoryTransfer>(was?.transfer ?? NO_TRANSFER);
  const [historyOwner, setHistoryOwner] = useState<HistoryOwner | null>(kept?.historyOwner ?? null);
  const historyOwnerRef = useRef(historyOwner);
  historyOwnerRef.current = historyOwner;

  // Refs for state fields snapshotted when parking so a reused controller restores all of them.
  const subagentsRef = useRef(subagents);
  subagentsRef.current = subagents;
  const queuedFollowUpsRef = useRef(queuedFollowUps);
  queuedFollowUpsRef.current = queuedFollowUps;
  const goalRef = useRef(goal);
  goalRef.current = goal;
  const returnedSteeringRef = useRef(returnedSteering);
  returnedSteeringRef.current = returnedSteering;
  const transferRef = useRef(transfer);
  transferRef.current = transfer;
  const errorCauseRef = useRef(errorCause);
  errorCauseRef.current = errorCause;
  const lastEventIdRef = useRef<string | null>(null);
  const lastActiveAtRef = useRef<string | number | null>(lastActiveAt);
  lastActiveAtRef.current = lastActiveAt;

  /** Fold one goal_* event into the banner state (a mid-goal join without goal_started keeps prior fields where known). */
  const onGoalEvent = useCallback((ev: GoalServerEvent) => {
    setGoal((prev) => foldGoalEvent(prev, ev));
  }, []);
  const onTitleRef = useRef(onSessionTitle);
  onTitleRef.current = onSessionTitle;

  const controllerRef = useRef<StreamController | null>(null);
  /** `loading` as the controller last reported it, readable from a timer and cleanup. */
  const loadingRef = useRef(true);
  const taskStateRef = useRef<SessionStatus>(initialStatus);
  taskStateRef.current = taskState;
  const errorRef = useRef<string | null>(null);
  errorRef.current = error;
  // Empty model placeholder before the controller is established (first frame).
  const placeholderRef = useRef<StreamModel | null>(null);
  if (placeholderRef.current === null) placeholderRef.current = createStreamModel();
  const rafRef = useRef<number | null>(null);
  const throttleRef = useRef<number | null>(null);
  const lastBumpAtRef = useRef(0);

  // Coalesce high-frequency deltas: multiple pushes within one frame trigger only a single
  // re-render, and commits are additionally spaced ≥BUMP_MIN_INTERVAL_MS apart. Every commit
  // re-renders (and re-parses) the currently streaming message at its full accumulated length,
  // so per-frame commits during a large streamed reply go O(n²) and freeze the main thread —
  // the interval caps that at a bounded, invisible staleness. Inside the interval a single
  // trailing timer is armed (the flush): the final deltas always land even if no further push
  // ever arrives.
  const bump = useCallback(() => {
    if (rafRef.current !== null || throttleRef.current !== null) return;
    const commit = () => {
      lastBumpAtRef.current = Date.now();
      setVersion((v) => v + 1);
    };
    const wait = lastBumpAtRef.current + BUMP_MIN_INTERVAL_MS - Date.now();
    if (wait > 0) {
      throttleRef.current = window.setTimeout(() => {
        throttleRef.current = null;
        commit();
      }, wait);
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      commit();
    });
  }, []);

  useEffect(() => {
    if (!sessionId) {
      // Draft state (no session to connect to): reset to idle. If the previous session's running
      // state lingers, the draft input area would misjudge "still running" and disable sending —
      // so "A is still running" would block sending in the new draft B after switching.
      disposeIfNotParked(controllerRef.current);
      controllerRef.current = null;
      lastEventIdRef.current = null;
      setDescribes({ sessionId: null, source });
      setTaskState("idle");
      setQueuedFollowUps(0);
      setReturnedSteering([]);
      setSubagents([]);
      setLoading(false);
      setError(null);
      setGoal(null);
      setTransfer(NO_TRANSFER);
      setPendingTick((t) => t + 1);
      setVersion((v) => v + 1);
      return;
    }
    if (held) {
      // Waiting for the machine: nothing is asked of it. The previous Session's controller went
      // with its cleanup; the empty placeholder stands in until the hold lifts.
      if (parkKey) evictParkedController(parkKey);
      disposeIfNotParked(controllerRef.current);
      controllerRef.current = null;
      lastEventIdRef.current = null;
      return;
    }

    tearingDownApp = false;
    const mountReleaseGen = getSessionReleaseGen(sessionId);

    const liveSink: StreamSink = {
      onTransfer: (reading) => {
        const machineId =
          reading.window?.machineId ?? reading.fill?.machineId ?? reading.older?.machineId;
        if (machineId) {
          setHistoryOwner((previous) => {
            const next =
              previous?.sessionId === sessionId &&
              previous.source === source &&
              previous.machineId === machineId
                ? previous
                : { sessionId, source, machineId };
            historyOwnerRef.current = next;
            return next;
          });
        }
        setTransfer(reading);
      },
      onTaskState: setTaskState,
      onQueuedFollowUps: setQueuedFollowUps,
      // Told whole with every state of the run, also when nothing in them changed.
      // A new list of these asks again for what did not get through (chat-input.tsx), an equal
      // one too: only an empty one stays.
      onReturnedSteering: (items) =>
        setReturnedSteering((held) => (held.length + items.length === 0 ? held : items)),
      onSubagents: (items) => setSubagents((held) => keepEqual(held, items)),
      onLoading: (value) => {
        loadingRef.current = value;
        setLoading(value);
      },
      onError: setError,
      onModelChange: bump,
      onPendingChange: () => setPendingTick((t) => t + 1),
      onSessionTitle: (sid, title) => onTitleRef.current?.(sid, title),
      onGoalEvent,
    };

    const snapshotState = (): ParkedSnapshot => ({
      taskState: taskStateRef.current,
      loading: loadingRef.current,
      error: errorRef.current,
      errorCause: errorCauseRef.current,
      transfer: transferRef.current,
      subagents: subagentsRef.current,
      queuedFollowUps: queuedFollowUpsRef.current,
      goal: goalRef.current,
      returnedSteering: returnedSteeringRef.current,
    });

    const parkOnCleanup = (
      ctrl: StreamController,
      turns: HistoryTurns,
      ctrlSink: StreamSink,
      conn: SessionStreamConn,
      connHooks: SessionStreamHandlers,
    ) => {
      // A reconnect opens the same conversation anew: what closes here is given up, not left.
      const released =
        tearingDownApp ||
        getSessionReleaseGen(sessionId) !== mountReleaseGen ||
        generationRef.current !== connectionGeneration;
      const canPark = !released && parkKey !== null && errorRef.current === null;
      // Keep the live SSE stream open ONLY while a run or a load is actually in flight; idle
      // sessions (even with older pages loaded) close their stream immediately and rely on
      // bounded LRU + Last-Event-ID replay on return.
      const keepLive =
        canPark && (loadingRef.current || taskStateRef.current !== "idle" || ctrl.older.loading);
      if (!canPark) {
        conn.close();
        Object.assign(ctrlSink, NOOP_SINK);
        disposeIfNotParked(ctrl);
        return;
      }
      const entry: ParkedEntry = {
        sessionId,
        source,
        controller: ctrl,
        turns,
        sink: ctrlSink,
        liveConn: keepLive ? conn : null,
        connHooks: keepLive ? connHooks : null,
        openedAway: false,
        historyOwner: historyOwnerRef.current,
        snapshot: snapshotState(),
        lastEventId: lastEventIdRef.current,
        lastActiveAt: lastActiveAtRef.current,
        parkedAt: Date.now(),
        owner: hookOwnerRef.current!,
      };
      if (keepLive) {
        // Keep the SSE stream attached so records, deltas, task_state, approvals, steering, and
        // goal updates arriving while this session is evicted are applied directly into the
        // controller and snapshot without any gap or reload on return. Once the run/load turns
        // idle, `maybeSettleParkedEntry` closes the live stream immediately.
        let inServerEvent = false;
        Object.assign(
          ctrlSink,
          createParkedSink(parkKey, entry, onTitleRef, () => inServerEvent),
        );
        connHooks.onRecord = (msg, eventId) => {
          if (eventId !== null) entry.lastEventId = eventId;
          ctrl.handleRecord(msg, eventId);
        };
        connHooks.onServerEvent = (ev, eventId) => {
          if (eventId !== null) entry.lastEventId = eventId;
          inServerEvent = true;
          try {
            ctrl.handleServer(ev, eventId);
          } finally {
            inServerEvent = false;
          }
          maybeSettleParkedEntry(parkKey, entry);
        };
        connHooks.onOpen = () => {
          entry.openedAway = true;
        };
        connHooks.onError = (closed) => {
          if (closed && parkedControllers.get(parkKey) === entry) {
            evictParkedController(parkKey);
          }
        };
      } else {
        conn.close();
        Object.assign(ctrlSink, NOOP_SINK);
      }
      turns.setFront(false);
      parkController(parkKey, entry);
    };

    // Fast path for revisited sessions (<Activity mode="hidden" -> "visible"> or remounts):
    // reuse a parked controller — immediately adopting its live connection when it was parked
    // running/loading, or verifying freshness via Last-Event-ID / TTL when parked idle.
    let parked = connectionGeneration === 0 && parkKey ? takeParkedController(parkKey) : null;
    if (parked && !isParkedEntryFresh(parked, initialStatus, lastActiveAtRef.current)) {
      disposeParkedEntry(parked);
      parked = null;
    }

    if (parked) {
      const sameOwner = parked.owner === hookOwnerRef.current;
      if (controllerRef.current && controllerRef.current !== parked.controller) {
        disposeIfNotParked(controllerRef.current);
      }
      Object.assign(parked.sink, liveSink);
      controllerRef.current = parked.controller;
      parked.turns.setFront(true);
      openedRef.current = openKey;
      const restored = parked.snapshot;
      loadingRef.current = restored.loading;
      taskStateRef.current = restored.taskState;
      errorRef.current = restored.error;
      errorCauseRef.current = restored.errorCause;
      transferRef.current = restored.transfer;
      historyOwnerRef.current = parked.historyOwner;
      lastEventIdRef.current = parked.lastEventId;
      const applyRestored = () => {
        if (
          describesRef.current.sessionId !== sessionId ||
          describesRef.current.source !== source
        ) {
          setDescribes({ sessionId, source });
        }
        setHistoryOwner(parked.historyOwner);
        setSubagents(restored.subagents);
        setQueuedFollowUps(restored.queuedFollowUps);
        setGoal(restored.goal);
        setReturnedSteering(restored.returnedSteering);
        setTransfer(restored.transfer);
        setLoading(restored.loading);
        setError(restored.error, restored.errorCause);
        setTaskState(restored.taskState);
        setPendingTick((t) => t + 1);
        setVersion((v) => v + 1);
      };
      if (!sameOwner && restored !== was) startTransition(applyRestored);
      // What it was drawn from, unless events have arrived since.
      else if (parked.liveConn !== null) applyRestored();
      let goalFetchStale = false;
      const hydrateGoal = () => {
        void getGoal(sessionId)
          .then((res) => {
            if (goalFetchStale || !res.goal || res.goal.status !== "active") return;
            setGoal((prev) => prev ?? res.goal);
          })
          .catch(() => undefined);
      };
      let conn: SessionStreamConn;
      let connHooks: SessionStreamHandlers;
      if (parked.liveConn !== null && parked.connHooks !== null) {
        // Adopt the already-open live SSE connection directly (zero reconnect gap).
        conn = parked.liveConn;
        connHooks = parked.connHooks;
        parked.liveConn = null;
        parked.connHooks = null;
        connHooks.onRecord = (msg, eventId) => {
          if (eventId !== null) lastEventIdRef.current = eventId;
          parked.controller.handleRecord(msg, eventId);
        };
        connHooks.onServerEvent = (ev, eventId) => {
          if (eventId !== null) lastEventIdRef.current = eventId;
          parked.controller.handleServer(ev, eventId);
        };
        connHooks.onOpen = () => {
          if (isPanelOpen("agents") || subagentsRef.current.length > 0) {
            setSubscriptionGeneration((n) => n + 1);
          }
          hydrateGoal();
        };
        if (parked.openedAway) connHooks.onOpen();
        connHooks.onError = (closed) => {
          if (closed) void probeSession();
        };
      } else {
        const resumeLastEventId = parked.lastEventId;
        let checkedInitialState = false;
        connHooks = {
          onRecord: (msg, eventId) => {
            if (eventId !== null) lastEventIdRef.current = eventId;
            parked.controller.handleRecord(msg, eventId);
          },
          onServerEvent: (ev, eventId) => {
            if (eventId !== null) lastEventIdRef.current = eventId;
            // Without a lastEventId cursor, discovering the session started running while parked
            // means records may have been missed — trigger the controller's resync rebuild.
            if (
              !checkedInitialState &&
              ev.type === "task_state" &&
              resumeLastEventId === null &&
              ev.state !== "idle"
            ) {
              checkedInitialState = true;
              parked.controller.handleServer({ type: "resync_required" }, null);
            }
            if (ev.type === "task_state") checkedInitialState = true;
            parked.controller.handleServer(ev, eventId);
          },
          onOpen: () => {
            if (isPanelOpen("agents") || subagentsRef.current.length > 0) {
              setSubscriptionGeneration((n) => n + 1);
            }
            hydrateGoal();
          },
          onError: (closed) => {
            if (closed) void probeSession();
          },
        };
        conn = openSessionStream(
          sessionId,
          {
            onRecord: (msg, eventId) => connHooks.onRecord(msg, eventId),
            onServerEvent: (ev, eventId) => connHooks.onServerEvent(ev, eventId),
            onOpen: () => connHooks.onOpen?.(),
            onError: (closed) => connHooks.onError?.(closed),
          },
          resumeLastEventId !== null ? { lastEventId: resumeLastEventId } : undefined,
        );
      }
      return () => {
        openedRef.current = null;
        goalFetchStale = true;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (throttleRef.current !== null) {
          window.clearTimeout(throttleRef.current);
          throttleRef.current = null;
        }
        const ctrl = parked.controller;
        controllerRef.current = null;
        parkOnCleanup(ctrl, parked.turns, parked.sink, conn, connHooks);
      };
    }

    disposeIfNotParked(controllerRef.current);
    controllerRef.current = null;
    lastEventIdRef.current = null;
    setVersion((v) => v + 1);
    setDescribes({ sessionId, source });
    setLoading(true);
    setError(null);
    setTransfer(NO_TRANSFER);
    // First-frame placeholder: the task_state snapshot from the stream (pushed on subscribe)
    // subsequently overrides it as the authoritative state.
    setTaskState(initialStatus);
    setGoal(null);
    setQueuedFollowUps(0);
    setReturnedSteering([]);
    setSubagents([]);
    setPendingTick((t) => t + 1);
    openedRef.current = openKey;

    // Restore an in-flight goal's banner (only when still active — a long-finished goal
    // shouldn't greet every visit); live goal_* events override this snapshot. Fetched from
    // the stream's onOpen (below), never before it: reading the DB before subscribing races a
    // goal that finishes in that window — its goal_finished isn't replayed to a fresh
    // subscription, so a stale `active` read would pin a "running" banner forever. Once
    // subscribed, the DB already reflects the terminal status for anything that finished before
    // we connected, and anything finishing after arrives live on the stream.
    let goalFetchStale = false;
    const hydrateGoal = () => {
      void getGoal(sessionId)
        .then((res) => {
          if (goalFetchStale || !res.goal || res.goal.status !== "active") return;
          setGoal((prev) => prev ?? res.goal);
        })
        .catch(() => undefined);
    };

    const sink: StreamSink = { ...liveSink };
    const turns = createHistoryTurns((query, handlers) =>
      openHistoryStream(sessionId, query, handlers),
    );
    const controller = createStreamController({
      sessionId,
      // The whole window rides through: `live` (in-progress stream tail) lets the controller
      // seed the currently streaming message after a reload, and `page` (the windowed-history
      // envelope) drives tail-first loading (see stream-controller).
      openHistory: turns.open,
      openBody: (ref, handlers) => openTraceBodyStream(sessionId, ref, handlers),
      onTransfer: (reading) => sink.onTransfer(reading),
      onTaskState: (state) => sink.onTaskState(state),
      onQueuedFollowUps: (count) => sink.onQueuedFollowUps(count),
      onReturnedSteering: (items) => sink.onReturnedSteering(items),
      onSubagents: (items) => sink.onSubagents(items),
      onLoading: (value) => sink.onLoading(value),
      onError: (message, cause) => sink.onError(message, cause),
      onModelChange: () => sink.onModelChange(),
      onPendingChange: () => sink.onPendingChange(),
      onSessionTitle: (sid, title) => sink.onSessionTitle(sid, title),
      onGoalEvent: (ev) => sink.onGoalEvent(ev),
    });
    controllerRef.current = controller;
    loadingRef.current = true;
    const slow = window.setTimeout(() => {
      if (!loadingRef.current) return;
      const target = machineForSession(sessionId);
      console.warn(
        `[chat] the history of ${sessionId} is still loading after ${SLOW_HISTORY_MS} ms ` +
          `(asked of ${target === null ? "this server" : `machine ${target}`}); socket: ${JSON.stringify(apiSocket.report())}`,
      );
    }, SLOW_HISTORY_MS);

    // Connect-first: subscribe to the stream before fetching history.
    const connHooks: SessionStreamHandlers = {
      onRecord: (msg, eventId) => {
        if (eventId !== null) lastEventIdRef.current = eventId;
        controller.handleRecord(msg, eventId);
      },
      onServerEvent: (ev, eventId) => {
        if (eventId !== null) lastEventIdRef.current = eventId;
        controller.handleServer(ev, eventId);
      },
      // Hydrate the goal banner only once the subscription is live (fires on first connect and
      // every reconnect); the prev/active guards keep it from clobbering a live banner.
      onOpen: () => {
        if (isPanelOpen("agents") || subagentsRef.current.length > 0) {
          setSubscriptionGeneration((n) => n + 1);
        }
        hydrateGoal();
      },
      // A stream refused for good (401/403/404) is reported as closed: ask whether this
      // browser is still signed in (api/session-probe.ts).
      onError: (closed) => {
        if (closed) void probeSession();
      },
    };
    const conn = openSessionStream(sessionId, {
      onRecord: (msg, eventId) => connHooks.onRecord(msg, eventId),
      onServerEvent: (ev, eventId) => connHooks.onServerEvent(ev, eventId),
      onOpen: () => connHooks.onOpen?.(),
      onError: (closed) => connHooks.onError?.(closed),
    });
    void controller.load();

    return () => {
      // Closed: whatever opens next for this Session is an opening the hold may keep.
      openedRef.current = null;
      goalFetchStale = true;
      window.clearTimeout(slow);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (throttleRef.current !== null) {
        window.clearTimeout(throttleRef.current);
        throttleRef.current = null;
      }
      controllerRef.current = null;
      parkOnCleanup(controller, turns, sink, conn, connHooks);
    };
    // initialStatus only serves as the first-frame placeholder; it doesn't rebuild the connection
    // on parent re-renders. `held` lifting is what opens a held Session's reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, source, connectionGeneration, held]);

  const reconnect = useCallback(() => {
    if (parkKey) evictParkedController(parkKey);
    setLoading(true);
    setError(null);
    setConnectionGeneration((current) => current + 1);
  }, [parkKey]);

  const markLocalDecision = useCallback((toolCallId: string) => {
    controllerRef.current?.markLocalDecision(toolCallId);
  }, []);

  const forgetLocalDecision = useCallback((origin: readonly string[], toolCallId: string) => {
    controllerRef.current?.forgetLocalDecision(origin, toolCallId);
  }, []);

  const resolveApproval = useCallback((key: string, id: string | undefined) => {
    controllerRef.current?.resolveApproval(key, id);
  }, []);

  const retry = useCallback(() => {
    void controllerRef.current?.retry();
  }, []);

  const loadOlder = useCallback(() => {
    void controllerRef.current?.loadOlder();
  }, []);

  const retryNow = useCallback(() => {
    controllerRef.current?.retryNow();
  }, []);

  const forgetSteering = useCallback((steerId: string) => {
    controllerRef.current?.forgetSteering(steerId);
  }, []);

  const bodiesRef = useRef<ElidedBodies>({
    load: (item) => controllerRef.current?.loadBodies(item),
  });

  // On a return, render runs once before useEffect reclaims the parked controller; peek it
  // read-only here so the transcript never flashes empty.
  const activeController =
    controllerRef.current ??
    (parkKey && !loading && describes.source === source && describes.sessionId === sessionId
      ? (parkedControllers.get(parkKey)?.controller ?? null)
      : null);

  return {
    subscriptionGeneration,
    sessionId: describes.source === source ? describes.sessionId : null,
    historyMachineId:
      historyOwner && historyOwner.sessionId === sessionId && historyOwner.source === source
        ? historyOwner.machineId
        : null,
    model: activeController?.model ?? placeholderRef.current,
    prefixItems: activeController?.prefixItems ?? EMPTY_PREFIX,
    prefixSubagents: activeController?.prefixSubagents ?? EMPTY_SUBAGENTS,
    outlineOffset: activeController?.outlineOffset ?? 0,
    older: activeController?.older ?? IDLE_OLDER,
    namedFiles: activeController?.namedFiles ?? null,
    loadOlder,
    version,
    loading:
      loading ||
      (!!sessionId && (describes.source !== source || describes.sessionId !== sessionId)),
    taskState,
    queuedFollowUps,
    pendingSteering: activeController?.pendingSteering ?? NO_STEERING,
    forgetSteering,
    returnedSteering,
    pendingFollowUps: activeController?.pendingFollowUps ?? NO_FOLLOW_UPS,
    subagents,
    pendingApprovals: activeController?.pendingApprovals ?? EMPTY_PENDING,
    approvalsVersion: pendingTick,
    markLocalDecision,
    forgetLocalDecision,
    resolveApproval,
    error,
    errorCause,
    unread: activeController?.unread ?? null,
    retry,
    reconnect,
    held,
    transfer,
    retryNow,
    bodies: bodiesRef.current,
    goal,
  };
}
