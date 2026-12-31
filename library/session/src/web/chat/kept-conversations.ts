/**
 * A conversation in memory: what the stream controller (lib/amsp/stream-controller.ts) has made of its
 * history and its live events. The page on screen listens to it (use-session-stream.ts). One that is
 * left stays here for the way back, with its stream open for as long as it runs or loads.
 */
import type {
  GoalServerEvent,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import {
  apiSocket,
  createStreamController,
  getGoal,
  keepEqual,
  machineForSession,
  openHistoryStream,
  openSessionStream,
  openTraceBodyStream,
  probeSession,
  subscribeUserEvents,
} from "@prismshadow/penguin-web/internal";
import type { HistoryTransfer, StreamController } from "@prismshadow/penguin-web/internal";
import type { GoalBannerState } from "./goal-use";
import { createHistoryTurns } from "./history-turns";
import {
  getSessionReleaseGen,
  onSessionCacheRelease,
  releaseSessionCache,
} from "../lib/session-cache-release";

/** What the page draws besides the messages; every change makes a new one. */
export interface ConversationState {
  sessionId: string | null;
  source: string;
  loading: boolean;
  taskState: SessionStatus;
  queuedFollowUps: number;
  returnedSteering: PendingSteeringInfo[];
  subagents: SubagentRuntimeInfo[];
  error: string | null;
  errorCause: unknown;
  goal: GoalBannerState | null;
  transfer: HistoryTransfer;
  /** The machine that answered for it. */
  machineId: string | null;
}

export const newState = (
  sessionId: string | null,
  source: string,
  taskState: SessionStatus,
): ConversationState => ({
  sessionId,
  source,
  loading: sessionId !== null,
  taskState,
  queuedFollowUps: 0,
  returnedSteering: [],
  subagents: [],
  error: null,
  errorCause: null,
  goal: null,
  transfer: { window: null, older: null, fill: null },
  machineId: null,
});

export interface ConversationListener {
  onState: (state: ConversationState) => void;
  /** The messages changed, in place. */
  onModel: () => void;
  onApprovals: () => void;
  onTitle: (sessionId: string, title: string) => void;
  /** Its stream is open, for the first time or again. */
  onOpen: () => void;
}

/** Conversations kept that have ended and loaded, and as many again of those with older pages read. */
export const MAX_PARKED_CONTROLLERS = 8;
export const MAX_RETAINED_OLDER_PAGES_CONTROLLERS = 8;
/** Conversations that go on loading behind the one in front, the last ones left. */
export const MAX_LOADING_BEHIND = 8;
/** How long one is good for that has no event id to ask the server for what it missed. */
const MAX_UNVERIFIED_MS = 30_000;
/** A history still loading after this is said in the console: nothing else shows what holds it. */
const SLOW_HISTORY_MS = 15_000;

export const conversationKey = (sessionId: string, source: string): string =>
  JSON.stringify([sessionId, source]);

/** By {@link conversationKey}, the one left last at the end. */
const kept = new Map<string, Conversation>();
let leavingApp = false;

function foldGoal(goal: GoalBannerState | null, ev: GoalServerEvent): GoalBannerState {
  if (ev.type === "goal_started")
    return { objective: ev.objective, status: "active", budget: ev.budget, used: 0, rounds: 0 };
  const objective = goal?.objective ?? "";
  if (ev.type === "goal_round")
    return { objective, status: "active", budget: ev.budget, used: ev.used, rounds: ev.round };
  const budget = goal?.budget ?? -1;
  return { objective, status: ev.outcome, budget, used: ev.used, rounds: ev.rounds };
}

export class Conversation {
  readonly key: string;
  readonly controller: StreamController;
  private readonly turns;
  private readonly releaseGen: number;
  private readonly slow: number;
  private listener: ConversationListener | null = null;
  private connection: ReturnType<typeof openSessionStream> | null = null;
  private lastEventId: string | null = null;
  /** The stream opened while no page was there for it. */
  private openedAway = false;
  private leftAt = 0;
  private leftActiveAt: string | number | null = null;
  /** It is not to be kept when its page goes: it is opened anew. */
  givenUp = false;

  constructor(
    private readonly sessionId: string,
    source: string,
    public state: ConversationState,
  ) {
    this.key = conversationKey(sessionId, source);
    this.releaseGen = getSessionReleaseGen(sessionId);
    this.turns = createHistoryTurns((query, handlers) =>
      openHistoryStream(sessionId, query, handlers),
    );
    this.controller = createStreamController({
      sessionId,
      openHistory: this.turns.open,
      openBody: (ref, handlers) => openTraceBodyStream(sessionId, ref, handlers),
      onTransfer: (transfer) => {
        const { window, fill, older } = transfer;
        const machineId = window?.machineId ?? fill?.machineId ?? older?.machineId;
        this.set({ transfer, machineId: machineId ?? this.state.machineId });
      },
      onTaskState: (taskState) => this.set({ taskState }),
      onQueuedFollowUps: (queuedFollowUps) => this.set({ queuedFollowUps }),
      // A new list asks the message box again for what did not get through, also an equal one.
      onReturnedSteering: (items) => {
        if (this.state.returnedSteering.length + items.length > 0)
          this.set({ returnedSteering: items });
      },
      onSubagents: (items) => this.set({ subagents: keepEqual(this.state.subagents, items) }),
      onLoading: (loading) => this.set({ loading }),
      onError: (error, cause) =>
        this.set({ error, errorCause: error === null ? null : (cause ?? null) }),
      onModelChange: () => (this.listener ? this.listener.onModel() : this.settle()),
      onPendingChange: () => this.listener?.onApprovals(),
      onSessionTitle: (id, title) => this.onTitle(id, title),
      onGoalEvent: (ev) => this.set({ goal: foldGoal(this.state.goal, ev) }),
    });
    this.slow = window.setTimeout(() => {
      if (!this.state.loading) return;
      const machine = machineForSession(sessionId);
      console.warn(
        `[chat] the history of ${sessionId} is still loading after ${SLOW_HISTORY_MS} ms ` +
          `(asked of ${machine === null ? "this server" : `machine ${machine}`}); socket: ${JSON.stringify(apiSocket.report())}`,
      );
    }, SLOW_HISTORY_MS);
  }

  private onTitle: ConversationListener["onTitle"] = () => {};

  private set(change: Partial<ConversationState>): void {
    const now = { ...this.state, ...change };
    const keys = Object.keys(change) as (keyof ConversationState)[];
    if (keys.every((key) => Object.is(now[key], this.state[key]))) return;
    this.state = now;
    if (this.listener) this.listener.onState(now);
    else this.settle();
  }

  private connect(): void {
    const { controller, lastEventId } = this;
    // With no id to go on from, a run that began meanwhile may have written what isn't here.
    let unsure = this.leftAt > 0 && lastEventId === null;
    this.connection = openSessionStream(
      this.sessionId,
      {
        onRecord: (msg, eventId) => {
          this.lastEventId = eventId ?? this.lastEventId;
          controller.handleRecord(msg, eventId);
        },
        onServerEvent: (ev, eventId) => {
          this.lastEventId = eventId ?? this.lastEventId;
          if (ev.type === "task_state") {
            if (unsure && ev.state !== "idle")
              controller.handleServer({ type: "resync_required" }, null);
            unsure = false;
          }
          controller.handleServer(ev, eventId);
        },
        onOpen: () => this.opened(),
        onError: (closed) => {
          // Refused for good: is this browser still signed in?
          if (closed && this.listener) void probeSession();
          else if (closed) drop(this);
        },
      },
      lastEventId === null ? undefined : { lastEventId },
    );
  }

  /**
   * Asks for a goal under way once events come in: one that ended before that is not told again, and
   * would stand there as running for good.
   */
  private opened(): void {
    this.openedAway = this.listener === null;
    if (this.listener === null) return;
    this.listener.onOpen();
    getGoal(this.sessionId)
      .then(({ goal }) => {
        if (goal?.status === "active") this.set({ goal: this.state.goal ?? goal });
      })
      .catch(() => undefined);
  }

  /** Its page is on screen: `listener` hears of every change from now on. */
  show(listener: ConversationListener): void {
    this.listener = listener;
    this.onTitle = listener.onTitle;
    this.turns.setFront(true);
    if (this.connection === null) this.connect();
    else if (this.openedAway) this.opened();
  }

  /** Its page is gone. `activeAt`: when anything last happened in it, as far as the list knows. */
  leave(activeAt: string | number | null): void {
    this.listener = null;
    const released = getSessionReleaseGen(this.sessionId) !== this.releaseGen;
    if (this.givenUp || leavingApp || released || this.state.error !== null) {
      this.close();
      return;
    }
    this.leftAt = Date.now();
    this.leftActiveAt = activeAt;
    this.turns.setFront(false);
    const other = kept.get(this.key);
    if (other !== undefined && other !== this) drop(other);
    kept.set(this.key, this);
    this.settle();
    keepFew();
  }

  /** It runs or loads: its stream is needed also while it is off screen. */
  get busy(): boolean {
    return this.state.taskState !== "idle" || this.state.loading || this.controller.older.loading;
  }

  /** Off screen: closes the stream once there is nothing more to come, or gives up a failed load. */
  private settle(): void {
    if (this.connection === null || kept.get(this.key) !== this) return;
    if (this.state.error !== null) return drop(this);
    if (this.busy) return;
    this.connection.close();
    this.connection = null;
    this.leftAt = Date.now();
    kept.delete(this.key);
    kept.set(this.key, this);
    keepFew();
  }

  /** Whether it still tells what the server would. */
  fresh(status: SessionStatus, activeAt: string | number | null): boolean {
    const away = Date.now() - this.leftAt;
    // A load that hangs is asked for again: coming back is how a person retries.
    if (this.state.loading && away > SLOW_HISTORY_MS) return false;
    if (this.connection !== null || this.lastEventId !== null) return true;
    const moved = activeAt !== null && this.leftActiveAt !== null && this.leftActiveAt !== activeAt;
    return status === "idle" && !moved && away <= MAX_UNVERIFIED_MS;
  }

  close(): void {
    window.clearTimeout(this.slow);
    this.connection?.close();
    this.connection = null;
    this.controller.dispose();
  }
}

function drop(conversation: Conversation): void {
  if (kept.get(conversation.key) === conversation) kept.delete(conversation.key);
  conversation.close();
}

function keepFew(): void {
  const all = [...kept.values()];
  const idle = all.filter((c) => !c.busy);
  const hasOlder = (c: Conversation) => c.controller.prefixItems.length > 0;
  for (const c of [
    ...all.filter((c) => c.state.loading).slice(0, -MAX_LOADING_BEHIND),
    ...idle.filter((c) => !hasOlder(c)).slice(0, -MAX_PARKED_CONTROLLERS),
    ...idle.filter(hasOlder).slice(0, -MAX_RETAINED_OLDER_PAGES_CONTROLLERS),
  ])
    drop(c);
}

/** The conversation kept under `key`, without taking it: a render may be thrown away. */
export const keptConversation = (key: string): Conversation | undefined => kept.get(key);

/** The conversation kept under `key`, for its page; none where it has to be read anew. */
export function takeKept(
  key: string,
  status: SessionStatus,
  activeAt: string | number | null,
): Conversation | null {
  const conversation = kept.get(key);
  if (conversation === undefined) return null;
  if (!conversation.fresh(status, activeAt)) {
    drop(conversation);
    return null;
  }
  kept.delete(key);
  return conversation;
}

export function dropKept(key: string): void {
  const conversation = kept.get(key);
  if (conversation !== undefined) drop(conversation);
}

/** Whether a visit of the Session would find it in memory rather than read its history again. */
export const isConversationKept = (sessionId: string): boolean =>
  [...kept.values()].some((c) => c.state.sessionId === sessionId);

/** Gives up what is kept of a Session that was deleted, archived or closed. */
export function evictParkedControllersForSession(sessionId: string): void {
  for (const c of [...kept.values()]) if (c.state.sessionId === sessionId) drop(c);
}

function dropAllKept(): void {
  for (const c of [...kept.values()]) drop(c);
}

/** The app's pages are there until the returned call, which gives up every conversation. */
export function registerAppViewport(): () => void {
  return () => {
    // The page on screen goes in the same commit, after this: it isn't kept either.
    leavingApp = true;
    queueMicrotask(() => {
      leavingApp = false;
    });
    dropAllKept();
  };
}

/** For the tests: what is kept, and how many of them hold a stream open. */
export function getParkedControllerStatsForTest() {
  const all = [...kept.values()];
  return {
    total: all.length,
    withOlderPages: all.filter((c) => c.controller.prefixItems.length > 0).length,
    liveConnections: all.filter((c) => c.busy).length,
  };
}

onSessionCacheRelease(evictParkedControllersForSession);
// No page, no streams: also for one the browser keeps to go back to.
globalThis.addEventListener?.("pagehide", dropAllKept);
subscribeUserEvents((ev) => {
  const said = ev.type === "machine_event" ? ev.event : ev;
  if (said.type === "session_deleted" || (said.type === "session_archived" && said.archived))
    releaseSessionCache(said.sessionId);
});
