/**
 * Session stream controller (connect-first + dedup): a pure
 * logic module, no React dependency, driven by use-session-stream (so protocol behavior is unit-testable).
 *
 * - Phase machine: buffering (history not ready yet, events are held in a
 *   buffer) → live (fed straight to the reducer);
 * - Load epoch: incremented on every load/rebuild. The replay loop aborts the
 *   current round as soon as it detects an epoch mismatch, handing the
 *   remaining buffer off to the new round — this eliminates the
 *   out-of-order/duplication that "a rebuild re-entering mid-buffer-replay" would otherwise cause;
 * - Authoritative running state: the server sends the current task_state
 *   snapshot as the first initial event on every subscription; the
 *   in-stream task_state overrides the Session list's snapshot, and history
 *   finalization trusts only the in-stream state;
 * - resync rebuild: clears the pending-approvals table (the server then
 *   resends still-pending approval_request events on the same connection),
 *   swaps in a new model but injects the shared localDecisions set (an
 *   approval clicked on this end is still labeled "manual" after the rebuild);
 * - The pending-approvals table is the server's at every moment: a question counts, and one that
 *   was settled goes, when the event arrives, whatever the transcript waits for;
 * - A rebuild whose read fails (`unread`): what arrives goes on in the transcript on screen, and
 *   is kept for the one that is read later, which then has each record once;
 * - Pending-approvals table key = `origin + " " + toolCallId` (approvalKey);
 *   when a resent approval_request can't find its tool card (sub-session
 *   messages aren't written to the parent Trace, so the card can be missing
 *   after a reload), the toolCall carried by the event (with origin) is fed
 *   to the reducer to rebuild the nested card, making the sub-session's approval visible and decidable;
 * - Live-tail seeding: while a Task runs, a history window also carries `live`
 *   ({cursor, fragments} — see MessagesLiveTail): buffered partial events at
 *   or before the cursor are dropped (their content is already accumulated
 *   inside the fragments), the synthetic `partial_* start` fragments are fed
 *   through the normal reducer path at the cursor's position, and the rest of
 *   the buffer replays on top — so the in-progress message survives a refresh
 *   with its streamed prefix intact and keeps streaming.
 * - History over the stream: every window is a read of the `history` stream
 *   (lib/history/history-read.ts), which reports how far the bytes behind it have
 *   come. The first read asks for the newest Tasks that fit FIRST_PAINT_BYTES, so a
 *   conversation on a slow machine shows its latest messages within seconds; the
 *   older windows then follow until TAIL_UNITS Tasks are on screen, each prepended
 *   like a scroll-up backfill, and the first read stays open while the server brings
 *   the rest of the Session over behind them (the fill). Leaving the conversation
 *   (`dispose`) closes every read, which stops the transfer at once.
 * - Folded bodies: a history window carries a bulky value (a tool's output, a long
 *   argument, a thinking block) as a preview; `loadBodies` fetches the whole of an
 *   item's folded values when the reader unfolds it and puts them in place.
 */
import {
  isEventMessage,
  isPartialPayload,
  type AmspRecord,
  type ToolCallPayload,
} from "@prismshadow/amsp";
import { parseUserSteeringText } from "@prismshadow/amsp/markers";
import { isRecordUnsaved, type OutsidePath } from "@prismshadow/penguin-core/interfaces";

import type {
  ApprovalReason,
  GoalServerEvent,
  HistoryNamedFiles,
  HistoryProgress,
  MessagesLiveTail,
  MessagesPageInfo,
  SubagentRuntimeInfo,
  PendingSteeringInfo,
  ServerEvent,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import type { HistoryStreamQuery } from "../../api/sse";
import { carryIds } from "./carry-ids";
import { createPendingFollowUps, type WaitingFollowUp } from "./pending-follow-ups";
import { createPendingSteering } from "./pending-steering";
import { BodyCache, foldedItems, takeHeldBodies } from "../history/folded-bodies";
import { readBody, readHistory } from "../history/history-read";
import type { HistoryRead, OpenBody, OpenHistory } from "../history/history-read";
import { ApiError } from "../../api/client";
import { ASK_AGAIN_MS } from "../ask-again";
import type { HistoryWindow } from "../history/window-assembler";
import {
  approvalKey,
  buildDedupIndex,
  createStreamModel,
  discardFragmentFor,
  elidedRecordsOf,
  finalizeHistory,
  findToolCard,
  isDuplicate,
  notifyTaskIdle,
  pushMessage,
  pushMessages,
  seedHistoryWindow,
  forgetLocalDecision,
  registerLocalDecision,
  type BodyLoad,
  type ChatItem,
  type StreamModel,
  type ThinkingItem,
  type ToolCallItem,
} from "./stream-model";

/** A single pending approval (keyed by approvalKey(origin, toolCallId)). */
export interface PendingApproval {
  /** The question's own id, which its answer names; absent from a server older than it. */
  id?: string;
  toolCall: AmspRecord<ToolCallPayload>;
  origin?: string[];
  /** Why it asks when the approval mode did not send it (a command-policy `ask` rule). */
  reason?: ApprovalReason;
  /** The path arguments that lead outside the Session's workspace. */
  outside?: OutsidePath[];
}

/** Buffered stream event; `id` is the SSE event id (`<epoch>-<seq>`, null when unknown); `seeded` marks a live-tail fragment injected at replay time (never carried over into a later round's buffer — the new round refetches fresh fragments); `into`: the model that took it before its replay, a subagent's own for a subagent's record; the queued rows and the page have heard of it then. */
type BufferedEvent =
  | { kind: "record"; msg: AmspRecord; id: string | null; seeded?: boolean; into?: StreamModel }
  | { kind: "server"; ev: ServerEvent; id: string | null; into?: StreamModel };

/** Parse a channel event id (`<epoch>-<seq>`); null when malformed (same split rule as the server's Channel.replayAfter). */
function parseEventId(id: string): { epoch: string; seq: number } | null {
  const sep = id.lastIndexOf("-");
  if (sep <= 0) return null;
  const seq = Number.parseInt(id.slice(sep + 1), 10);
  if (!Number.isInteger(seq) || seq < 0) return null;
  return { epoch: id.slice(0, sep), seq };
}

/** Whether the record is part of the main session's conversation: a message, not an event about the run. */
function isConversation(msg: AmspRecord): boolean {
  return (msg.origin === undefined || msg.origin.length === 0) && msg.type === "model_msg";
}

/** Whether the record is the main session's delivered steering message (a whole `[user_steering]` user text). */
function isDeliveredSteering(msg: AmspRecord): boolean {
  if (msg.origin !== undefined && msg.origin.length > 0) return false;
  if (msg.type !== "model_msg" || isPartialPayload(msg.payload)) return false;
  const p = msg.payload as { type?: string; role?: string; text?: unknown };
  return (
    p.type === "text" &&
    p.role === "user" &&
    typeof p.text === "string" &&
    parseUserSteeringText(p.text) !== null
  );
}

/**
 * Initial (tail) window size, in message-bearing units — one unit = one Task, opened by
 * a user prompt (the server's cut rule; see MessagesPageInfo). A conversation opens on its
 * newest 20 Q&A pairs, the user's call: the rest of a long Session streams in on scroll
 * (see loadOlder). The count bounds what the page renders, not what it weighs — one Task
 * can run hundreds of tool calls — so the server also cuts a page at its byte budget, and
 * a page may then hold fewer units than asked for while still carrying `before`.
 */
export const TAIL_UNITS = 20;

/**
 * The first read's byte budget, measured on the records as the history stream sends them
 * (images by reference, bulky bodies folded): the newest whole Tasks that fit it — always at
 * least one — are the first paint, and the rest of the TAIL_UNITS follow in older windows. At
 * 10 KB/s and the ~3x the link's compression reaches on text, 64 KiB is two to three seconds
 * on the wire, where a whole 20-Task window can be minutes.
 */
export const FIRST_PAINT_BYTES = 64 * 1024;

/**
 * The transcript on screen could not be read again (a resync's read failed): it stays as it is,
 * and the controller asks again behind it. `asking`: such a read is under way.
 */
export interface UnreadHistory {
  error: string;
  cause: unknown;
  asking: boolean;
}

/** Answers that stay as they are: what they refuse is not asked for again. */
const REFUSED: readonly number[] = [401, 403, 404];

/** How many of a window's last records are compared with what the stream brings after it. */
const OVERLAP_RECORDS = 100;

/** The newest Tasks that fit the first-paint budget. */
const FIRST_PAINT: HistoryStreamQuery = {
  kind: "tail",
  limit: TAIL_UNITS,
  budget: FIRST_PAINT_BYTES,
};

/** What a visit reads first: the first paint, and the fill behind it. */
export const FIRST_READ: HistoryStreamQuery = { ...FIRST_PAINT, fill: true };

/** Scroll-up backfill window size: each scroll to the top adds 20 more Q&A pairs. */
export const OLDER_UNITS = 20;

/**
 * How much history the page loads by itself. The backfill after the first paint, and a scroll
 * near the top, stop once the windows on screen (the tail and every older one) weigh this much;
 * past it each older window loads on request, from the row's Load earlier. The Task count alone
 * cannot bound it: a window from the middle of a Task too large for one page counts no Task.
 */
export const HISTORY_AUTO_LOAD_BYTES = 16 * 1024 * 1024;

/**
 * Item-id space reserved per prepended window. The live model numbers its items upward
 * from 1; each prepended window numbers upward from its own NEGATIVE base, so ids stay
 * unique across the concatenated view (React keys, outline anchors) without ever
 * renumbering already-mounted items. A window holds at most a few thousand items —
 * far under the span.
 */
const PREPEND_ID_SPAN = 1_000_000;

/** Which window an item came with, by its id: 0 for the live end, less for each one joined above. */
export const windowOfItem = (id: number): number => Math.floor(id / PREPEND_ID_SPAN);

/** A resync's bridge between a moved tail and the earlier windows gives up after this many reads. */
const MAX_BRIDGE_WINDOWS = 20;

export interface StreamControllerDeps {
  /** The Session whose stream this is: the owner of the model a history window starts on (see MessagesPageInfo.contextModel). */
  sessionId: string;
  /**
   * Opens one read of this Session's `history` stream (api/sse.ts `openHistoryStream`): a
   * window's records with its `page` envelope and, while a Task runs, its live tail, and the
   * server's clock at read time (`serverNowMs`; null just costs a running Task's header the time
   * its in-flight event has taken so far, which falls back to the Trace's own span, see
   * pushMessages).
   */
  openHistory: OpenHistory;
  /** Opens one read of a folded value (api/sse.ts `openTraceBodyStream`); absent, nothing unfolds to more. */
  openBody?: OpenBody;
  /** How far the reads behind the transcript have come (see HistoryTransfer). */
  onTransfer?: (transfer: HistoryTransfer) => void;
  /** Authoritative running state from the stream (covers both the subscription snapshot and transition events). */
  onTaskState: (state: SessionStatus) => void;
  /** Queued follow-up count carried on task_state events (absent on old servers -> 0). */
  onQueuedFollowUps?: (count: number) => void;
  /** Steering a finished run never delivered: the composer takes it back into its draft. */
  onReturnedSteering?: (items: PendingSteeringInfo[]) => void;
  /** Live subagent children carried on task_state events (absent = none): the panel's structural running marks — no tool-output text parsing for live sessions. */
  onSubagents?: (items: SubagentRuntimeInfo[]) => void;
  onLoading: (loading: boolean) => void;
  /** History load failure message (null = clear), and what was thrown, for judging how serious it is. */
  onError: (message: string | null, cause?: unknown) => void;
  /** View model content changed (triggers a re-render). */
  onModelChange: () => void;
  /** How much history loads by itself (HISTORY_AUTO_LOAD_BYTES when absent). */
  autoLoadBytes?: number;
  /** Pending-approvals table changed. */
  onPendingChange: () => void;
  /** Auto-generated title pushed by the server (for updating the Session list in place). */
  onSessionTitle?: (sessionId: string, title: string) => void;
  /** Goal-mode progress (goal_started / goal_round / goal_finished): drives the chat page's goal banner. */
  onGoalEvent?: (ev: GoalServerEvent) => void;
  /** Local clock (injectable for tests). */
  now?: () => number;
}

export interface NamedFilesReading extends HistoryNamedFiles {
  asOf: number;
}

/** Scroll-up backfill state (drives the stream's top affordance). */
export interface OlderHistoryState {
  /** Older windows exist beyond the loaded prefix. */
  hasMore: boolean;
  /** A backfill request is in flight. */
  loading: boolean;
  /** The last backfill failed (the affordance offers a retry); null = fine. */
  error: string | null;
  /** What the failed backfill threw, for judging whether it is a defect worth a report; null = fine. */
  errorCause: unknown;
  /**
   * A window was read because the reader scrolled up for it, past the TAIL_UNITS Tasks a
   * conversation opens on: only then does reaching the beginning say so (a conversation that
   * fits the first 20 Tasks looks as it always has, with no marker).
   */
  beyondTail: boolean;
  /** How often all of the transcript was read again while it stood on screen (see rebuild). */
  rereads: number;
  /**
   * Older history exists but does not load by itself: the windows on screen reached
   * HISTORY_AUTO_LOAD_BYTES, so the next one loads on request (loadOlder), one per request.
   */
  held: boolean;
}

/**
 * How far the bytes behind the transcript have come, per read: `window` while the window the
 * transcript waits on is read (the first paint, a rebuild), `older` while an older window is,
 * and `fill` while the server brings the rest of the Session over behind the first paint. Null
 * when no such read is under way, and for a Session on this server, whose reads report nothing.
 */
export interface HistoryTransfer {
  window: HistoryProgress | null;
  older: HistoryProgress | null;
  fill: HistoryProgress | null;
}

const NO_TRANSFER: HistoryTransfer = { window: null, older: null, fill: null };

export interface StreamController {
  /** The current view model (a resync rebuild swaps in a new object): the LIVE tail window. */
  readonly model: StreamModel;
  /**
   * Items of the backfilled older windows, oldest first — render them immediately BEFORE
   * `model.items`. Frozen once built (their Tasks are complete); item ids are negative
   * and unique across windows, so the concatenated list keys/anchors cleanly.
   */
  readonly prefixItems: readonly ChatItem[];
  /** Nested subagent models of the backfilled windows (merged view for the subagents panel; disjoint from model.subagents — a child session lives in exactly one window). */
  readonly prefixSubagents: ReadonlyMap<string, StreamModel>;
  /** Outline entries that exist before the OLDEST loaded window: the outline's global numbering offset. */
  readonly outlineOffset: number;
  readonly older: OlderHistoryState;
  /**
   * Which of the files the window read last names exist, and the server's clock before it looked;
   * null when that window did not say (an older server).
   */
  readonly namedFiles: NamedFilesReading | null;
  readonly transfer: HistoryTransfer;
  /** Why the transcript on screen is not the newest; null while it is. `retry` asks again now. */
  readonly unread: UnreadHistory | null;
  readonly pendingApprovals: ReadonlyMap<string, PendingApproval>;
  /**
   * Steering sent into the running Task and not yet delivered, oldest first: the composer's
   * queued tray lists them, each until its delivered bubble takes its place (pending-steering.ts).
   * Changes arrive with the model's (`onModelChange`), so the two are drawn in one update.
   */
  readonly pendingSteering: readonly PendingSteeringInfo[];
  /** The follow-ups that wait for the run to end, and the one a run has just taken (pending-follow-ups.ts). */
  readonly pendingFollowUps: readonly WaitingFollowUp[];
  /** This page took a queued steering message back (recalled or interrupted): its row leaves now. */
  forgetSteering: (steerId: string) => void;
  /** Load history for the first time (called once after connect-first): the first paint, then older windows up to TAIL_UNITS Tasks or HISTORY_AUTO_LOAD_BYTES. */
  load: () => Promise<void>;
  /** Retry entry point after a history load failure (keeps the buffer, refetches history). */
  retry: () => Promise<void>;
  /** The window the transcript waits on is read again now (Retry now while the server waits for the machine). */
  retryNow: () => void;
  /** Fetches the whole of an item's folded values and puts them in place; no-op while fetching, or with nothing folded. */
  loadBodies: (item: ToolCallItem | ThinkingItem) => void;
  /** Prepend the previous window (scroll-up backfill); no-op while loading, failed, at the beginning, or before the initial load settled. */
  loadOlder: () => Promise<void>;
  /** SSE AmspRecord entry point (`eventId`: the SSE event id, used for live-tail cursor alignment). */
  handleRecord: (msg: AmspRecord, eventId?: string | null) => void;
  /** SSE server-event entry point (`eventId`: same as handleRecord). */
  handleServer: (ev: ServerEvent, eventId?: string | null) => void;
  /** Register that this end clicked an approval ("manual" label, persists across resync rebuilds). */
  markLocalDecision: (toolCallId: string) => void;
  /** The answer marked by `markLocalDecision` did not count. */
  forgetLocalDecision: (origin: readonly string[], toolCallId: string) => void;
  /**
   * Remove the pending approval a person has answered (optimistic update; also removed as a fallback
   * when the event arrives). `id` is the question they saw: the same call may have been asked again
   * before the answer to this one returned, and that question stays.
   */
  resolveApproval: (key: string, id: string | undefined) => void;
  dispose: () => void;
}

export function createStreamController(deps: StreamControllerDeps): StreamController {
  const now = deps.now ?? (() => Date.now());
  /** Approvals decided on this end (persists at the hook level: injected into every generation of the model, never lost across a resync rebuild). */
  const localDecisions = new Set<string>();
  const pending = new Map<string, PendingApproval>();

  let model = createStreamModel(localDecisions);
  const steering = createPendingSteering();
  const followUps = createPendingFollowUps();
  let disposed = false;
  let phase: "buffering" | "live" = "buffering";
  let buffer: BufferedEvent[] = [];
  /** The most recent in-stream task_state (null = the snapshot hasn't arrived yet; history finalization trusts only this value). */
  let streamStatus: SessionStatus | null = null;
  /** The most recent SSE event id seen on this connection (null = none yet): identifies the channel epoch the live-tail cursor must match. */
  let lastEventId: string | null = null;
  /** Load epoch: incremented on rebuild/retry; any replay or finalization from an older epoch is discarded. */
  let epoch = 0;
  /** Whether the most recent load failed (retry only takes effect after a failure, to avoid mistakenly replaying history). */
  let failed = false;
  /** A history has been read: later failures leave it on screen (`unread`). */
  let loaded = false;
  let unread: UnreadHistory | null = null;
  /** The asks behind the transcript since it could not be read again, and the next one. */
  let asks = 0;
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  const stopAsking = (): void => {
    if (askTimer !== null) clearTimeout(askTimer);
    askTimer = null;
  };
  /**
   * The newest window's last records, which the stream may still bring: the server writes a record
   * before it publishes it, and the window can be read in between. They are kept until the next
   * window, since newer records can come first: a message held for its run is announced after the
   * run's own `task_begin`. A record newer than all of them (`until`) can't be one of them.
   */
  let overlap: { index: Set<string>; until: string } | null = null;
  const overlapOf = (msg: AmspRecord): Set<string> | null =>
    overlap !== null && msg.timestamp <= overlap.until ? overlap.index : null;

  // —— Windowed-history state (tail-first load + scroll-up backfill) ——
  /** Items of backfilled older windows, oldest first (frozen; rendered before model.items). */
  let prefixItems: ChatItem[] = [];
  /** Nested subagent models owned by backfilled windows. */
  let prefixSubagents = new Map<string, StreamModel>();
  /** How many windows have been frozen into the prefix (derives each one's negative item-id base). */
  let prependCount = 0;
  /** Cursor for the NEXT older window (= the oldest loaded window's start); null = beginning reached or full transcript loaded. */
  let nextBefore: string | null = null;
  /**
   * The LIVE tail window's start cursor, as returned by the last tail fetch — the resync
   * continuity anchor: a refetched tail whose start cursor equals this provably abuts the
   * retained prefix. Null = the tail reaches the beginning (or the transcript was loaded
   * whole).
   */
  let tailStartCursor: string | null = null;
  /** The record at that position (see `sameRecord`): what is spliced there must begin with it. */
  let tailStartRecord: AmspRecord | undefined;
  /**
   * A window on screen was read while the disk refused records of the Trace, or such records came
   * in since: a resync reads all of it again (see rebuild).
   */
  let lacksRecords = false;
  /** The live tail window's page as it was read: the seeds of a window cut at its start. */
  let tailPage: MessagesPageInfo | undefined;
  /**
   * The page of the oldest frozen window (undefined: none, the tail is the oldest). Whether the
   * window prepended next must leave its last Task open depends on it (see freeze).
   */
  let prefixHeadPage: MessagesPageInfo | undefined;
  const autoLoadBytes = deps.autoLoadBytes ?? HISTORY_AUTO_LOAD_BYTES;
  /** Bytes of the tail window as read, and of every frozen window before it. */
  let tailBytes = 0;
  let prefixBytes = 0;
  const older: OlderHistoryState = {
    hasMore: false,
    loading: false,
    error: null,
    errorCause: null,
    beyondTail: false,
    rereads: 0,
    get held() {
      return this.hasMore && tailBytes + prefixBytes >= autoLoadBytes;
    },
  };
  /** Outline entries before the OLDEST loaded window (the outline's numbering offset). */
  let outlineOffset = 0;
  let namedFiles: NamedFilesReading | null = null;
  /** Units (the server's Tasks) of the tail window as read, and of every frozen window. */
  let tailUnits = 0;
  let prefixUnits = 0;
  /** The first paint's older windows are being read, up to TAIL_UNITS: one row for all of them. */
  let backfilling = false;

  // —— Reads of the history stream ——
  let transfer: HistoryTransfer = NO_TRANSFER;
  /** The reads open now, closed on dispose; a read leaves the set when it ends. */
  const reads = new Set<{ close: () => void }>();
  /** The window read the transcript waits on, while its window has not arrived. */
  let waitingRead: HistoryRead | null = null;
  /** A window read whose fill runs on behind the transcript; null once filled or failed. */
  let fillRead: HistoryRead | null = null;
  /** The older window being read (a scroll-up, or the first paint's backfill); one at a time. */
  let olderRead: HistoryRead | null = null;

  const setTransfer = (key: keyof HistoryTransfer, value: HistoryProgress | null): void => {
    if (transfer[key] === value) return;
    transfer = { ...transfer, [key]: value };
    deps.onTransfer?.(transfer);
  };

  /**
   * One window over the history stream. `track` names where its progress shows until the window
   * arrives (`quiet`: nowhere, a read behind a transcript that stays as it is); a read that fills
   * on after it reports the fill under `fill`. An `older` read belongs to the epoch it was opened
   * in: once a rebuild moves on, nothing it says reaches the row. A `window` read takes the place
   * of one still waiting (a retry, a rebuild): the old one is closed, not left to run. A read
   * leaves the open set when it ends, and the window it assembled goes to the caller only.
   */
  const readWindow = (
    query: HistoryStreamQuery,
    track: "window" | "older" | "quiet",
    readEpoch: number,
  ): { done: Promise<HistoryWindow>; read: HistoryRead } => {
    let resolve!: (window: HistoryWindow) => void;
    let reject!: (error: Error) => void;
    const done = new Promise<HistoryWindow>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    const fills = query.kind === "tail" && query.fill === true;
    let delivered = false;
    let ended = false;
    const self: { read: HistoryRead | null } = { read: null };
    const end = (): void => {
      ended = true;
      if (self.read !== null) reads.delete(self.read);
    };
    const owned = (): boolean => !disposed && (track !== "older" || readEpoch === epoch);
    const read = readHistory(deps.openHistory, query, {
      onProgress: (progress, after) => {
        if (!owned()) return;
        if (after) setTransfer("fill", progress);
        else if (track !== "quiet") setTransfer(track, progress);
      },
      onWindow: (window) => {
        delivered = true;
        if (waitingRead === self.read) waitingRead = null;
        if (fills) fillRead = self.read;
        else end();
        if (window.namedFiles !== undefined && window.serverNowMs !== null)
          namedFiles = { ...window.namedFiles, asOf: window.serverNowMs };
        // The first paint's backfill keeps its row's last reading between its windows.
        if (track === "window" || (track === "older" && owned() && !backfilling)) {
          setTransfer(track, null);
        }
        resolve(window);
      },
      onFilled: () => {
        end();
        if (fillRead === self.read) fillRead = null;
        setTransfer("fill", null);
      },
      onError: (_message, cause) => {
        end();
        if (waitingRead === self.read) waitingRead = null;
        if (delivered) {
          // The fill failed behind a transcript already on screen: older windows are still
          // read on scroll, so all the reader loses is the head start.
          if (fillRead === self.read) fillRead = null;
          setTransfer("fill", null);
          return;
        }
        if (track === "window" || (track === "older" && owned())) setTransfer(track, null);
        // What failed, its words for the page and its kind for whether it is a defect.
        reject(cause);
      },
    });
    self.read = read;
    if (!ended) reads.add(read);
    if (track === "window") {
      if (waitingRead !== null && waitingRead !== read) {
        waitingRead.close();
        reads.delete(waitingRead);
      }
      waitingRead = delivered ? null : read;
    }
    return { done, read };
  };

  /** Reset all windowed-history bookkeeping to "everything loaded from the beginning". */
  const resetPaging = (): void => {
    prefixItems = [];
    prefixSubagents = new Map();
    prependCount = 0;
    prefixUnits = 0;
    prefixBytes = 0;
    nextBefore = null;
    tailStartCursor = null;
    tailPage = undefined;
    prefixHeadPage = undefined;
    older.hasMore = false;
    older.loading = false;
    older.error = null;
    older.errorCause = null;
    older.beyondTail = false;
    outlineOffset = 0;
    lacksRecords = false;
  };

  /** Adopt a TAIL page's pagination envelope as the fresh baseline (initial load / prefix-dropping rebuild). */
  const adoptTailPage = (page: MessagesPageInfo | undefined): void => {
    resetPaging();
    tailPage = page;
    if (page === undefined) return; // full transcript: nothing older exists by definition
    nextBefore = page.before ?? null;
    tailStartCursor = page.before ?? null;
    older.hasMore = page.before !== undefined;
    outlineOffset = page.earlierTurns;
  };

  /**
   * The older window being read stops: a rebuild owns the chain now, a retry starts it over.
   * Its read is closed — the bytes behind it stop — and the row lets it go.
   */
  const stopOlder = (): void => {
    if (olderRead !== null) {
      olderRead.close();
      reads.delete(olderRead);
      olderRead = null;
    }
    backfilling = false;
    older.loading = false;
    setTransfer("older", null);
  };

  /**
   * A subagent a backfilled window spawned can still speak (it runs on in the background past
   * its Task): the live model takes that window's child model over before anything reaches it,
   * so the child's live records, its pending approvals and its card land on the history the
   * window holds, not on a new, empty child.
   */
  const adoptEarlierChild = (origin: readonly string[] | undefined): void => {
    const head = origin?.[0];
    if (head === undefined || model.subagents.has(head)) return;
    const earlier = prefixSubagents.get(head);
    if (earlier !== undefined) model.subagents.set(head, earlier);
  };

  /**
   * Children the live model made from a record before any window had shown them — a background
   * subagent of an older Task speaking again, or its approval re-sent on subscribe, while the
   * window that holds its history is still to come — with every record routed to each since, in
   * order. When an older window brings that child, the window's copy takes its place and these
   * records are fed to it again (see takeOverLiveChildren). Bounded (see noteChildRecord), and
   * released once the window lands or the child turns out to be the newest Task's own.
   */
  const liveOnlyChildren = new Map<string, AmspRecord[]>();
  /** At most this many complete records are kept per child; past it, the oldest go first. */
  const LIVE_CHILD_LOG = 2_000;

  /** The fragment type each complete model message is streamed as. */
  const FRAGMENT_OF: Readonly<Record<string, string>> = {
    text: "partial_text",
    thinking: "partial_thinking",
    tool_call: "partial_tool_call",
    tool_call_output: "partial_tool_call_output",
  };

  /** Whether `complete` is the whole of the message the fragment `entry` streamed. */
  const completes = (complete: AmspRecord, entry: AmspRecord): boolean => {
    if (!isPartialPayload(entry.payload)) return false;
    const c = complete.payload as { type?: string; role?: string; tool_call_id?: string };
    const f = entry.payload as { type?: string; tool_call_id?: string };
    if (complete.type !== "model_msg" || FRAGMENT_OF[c.type ?? ""] !== f.type) return false;
    if (c.type === "text" && c.role !== "assistant") return false;
    if ((complete.origin ?? []).join("/") !== (entry.origin ?? []).join("/")) return false;
    return c.tool_call_id === undefined || c.tool_call_id === f.tool_call_id;
  };

  /** `msg` as its child sees it: the first origin hop stripped. */
  const forChild = (msg: AmspRecord): AmspRecord => {
    const rest = msg.origin!.slice(1);
    const forwarded: AmspRecord = { ...msg };
    if (rest.length > 0) forwarded.origin = rest;
    else delete forwarded.origin;
    return forwarded;
  };

  /**
   * Notes a record about to be routed to a child of the live model (see liveOnlyChildren). A
   * streamed fragment is kept only until the complete record of its own message arrives (the
   * record replays it whole) — fragments of another message still streaming stay — so one long
   * streamed reply costs one entry; the cap counts complete records and, reached, lets the oldest
   * go rather than the history.
   */
  const noteChildRecord = (msg: AmspRecord): void => {
    const head = msg.origin?.[0];
    if (head === undefined) return;
    if (!model.subagents.has(head)) {
      // Made from this record: only a child an older window can still bring is logged.
      if (prefixSubagents.has(head) || !older.hasMore) return;
      liveOnlyChildren.set(head, [msg]);
      return;
    }
    let log = liveOnlyChildren.get(head);
    if (log === undefined) return;
    if (!isPartialPayload(msg.payload)) {
      log = log.filter((entry) => !completes(msg, entry));
      const whole = log.filter((entry) => !isPartialPayload(entry.payload));
      if (whole.length >= LIVE_CHILD_LOG) {
        const oldest = whole[whole.length - LIVE_CHILD_LOG]!;
        log = log.slice(log.indexOf(oldest) + 1);
      }
      liveOnlyChildren.set(head, log);
    }
    log.push(msg);
  };

  /**
   * Whether `msg` can arrive at the start of a newly spawned child's stream before its opening
   * prompt settles which run_subagent card it belongs on: its own session_meta, task_begin, or
   * that opening user text. Anything else (a mid-run output, a tool call, a deeper descendant's
   * record) comes from a child that was already running before this window.
   */
  const canOpenSpawn = (msg: AmspRecord): boolean => {
    if (msg.origin?.length !== 1) return false;
    if (msg.type === "session_meta") return true;
    if (msg.type === "event_msg") {
      return (msg.payload as { type?: string }).type === "task_begin";
    }
    if (msg.type === "model_msg") {
      const p = msg.payload as { type?: string; role?: string; text?: unknown; sender?: string };
      return (
        p.type === "text" &&
        p.role === "user" &&
        typeof p.text === "string" &&
        (p.sender === undefined || p.sender === "parent_agent")
      );
    }
    return false;
  };

  /**
   * A child of the live model whose opening prompt is the prompt of the run_subagent card of the
   * newest Task it is bound to is that Task's own (the exact binding, not the positional one):
   * no older window holds it, and its log goes. While a child remains in `liveOnlyChildren`
   * (unconfirmed as this window's own), it never leaves a standalone SubagentItem in the newest
   * Task, and a mid-run or non-matching message releases any positional binding on a run_subagent
   * card so an older background child speaking past the backfilled tail cannot hijack the card
   * or surface a stray subagent row.
   */
  const releaseIfNew = (msg: AmspRecord): void => {
    const head = msg.origin?.[0];
    if (head === undefined || !liveOnlyChildren.has(head)) return;
    const live = model.subagents.get(head);
    if (live === undefined) return;
    if (msg.origin!.length === 1 && msg.type === "model_msg") {
      const p = msg.payload as { type?: string; role?: string; text?: unknown };
      if (p.type === "text" && p.role === "user" && typeof p.text === "string") {
        const card = model.items.find((i) => i.kind === "tool_call" && i.subagent === live);
        if (card !== undefined && card.kind === "tool_call") {
          try {
            const prompt = (JSON.parse(card.argumentsText) as { prompt?: unknown } | null)?.prompt;
            if (prompt === p.text) {
              liveOnlyChildren.delete(head);
              return;
            }
          } catch {
            // Malformed argumentsText cannot confirm the child; fall through.
          }
        }
      }
    }
    const stray = model.items.findIndex((i) => i.kind === "subagent" && i.model === live);
    if (stray >= 0) model.items.splice(stray, 1);
    if (!canOpenSpawn(msg) || msg.type === "model_msg") {
      for (const item of model.items) {
        if (item.kind === "tool_call" && item.subagent === live) {
          delete item.subagent;
          delete item.subagentSessionId;
        }
      }
      model.unconfirmedSubagents.delete(head);
    }
  };

  /**
   * An older window just built holds a child the live model made without its history: the
   * window's copy becomes the child — history first, then every record the live one took, fed
   * again in order through the same overlap gate as a replayed buffer (a record the window was
   * cut after carries is not taken twice) — and the card the first record left at the end of the
   * newest Task goes, the child's own run_subagent card in the window being where it belongs. A
   * card of the newest Task the live child was bound to by position only lets it go, so that
   * Task's own child binds there when it speaks. Merging a frozen window's child into the live
   * one instead would leave two models of one child in play.
   */
  const takeOverLiveChildren = (window: StreamModel, records: readonly AmspRecord[]): void => {
    for (const [sid, child] of window.subagents) {
      const strayById = model.items.findIndex((i) => i.kind === "subagent" && i.sessionId === sid);
      if (strayById >= 0) model.items.splice(strayById, 1);
      const log = liveOnlyChildren.get(sid);
      if (log === undefined) {
        if (strayById >= 0) model.subagents.set(sid, child);
        continue;
      }
      liveOnlyChildren.delete(sid);
      const live = model.subagents.get(sid);
      if (live === undefined || live === child) continue;
      const stray = model.items.findIndex((i) => i.kind === "subagent" && i.model === live);
      if (stray >= 0) model.items.splice(stray, 1);
      for (const item of model.items) {
        if (item.kind === "tool_call" && item.subagent === live) {
          delete item.subagent;
          delete item.subagentSessionId;
        }
      }
      model.unconfirmedSubagents.delete(sid);
      model.subagents.set(sid, child);
      const held = records.filter((m) => m.origin?.[0] === sid).map(forChild);
      const dedup = buildDedupIndex(held, held.length);
      // What the buffer holds comes with its replay.
      const waiting = new Set(buffer.map((e) => (e.kind === "record" ? e.msg : null)));
      for (const msg of log.filter((m) => !waiting.has(m)).map(forChild)) {
        if (!isPartialPayload(msg.payload) && isDuplicate(dedup, msg)) {
          discardFragmentFor(child, msg);
          continue;
        }
        pushMessage(child, msg, now());
      }
    }
  };

  /** Full clear (resync rebuilds): the server resends every still-pending approval_request on the same connection, child ones included. */
  const clearPending = (): void => {
    if (pending.size === 0) return;
    pending.clear();
    deps.onPendingChange();
  };

  // Main-session approvals only (the task-idle flip): an origin-tagged approval belongs to a
  // subagent child that outlives the parent's task — the server keeps it pending across idle
  // (see the registry's denyMain), so dropping its card here would hide a question that
  // still blocks the child. Child cards leave via their approval_decision, or via the
  // approval_closed of a child that was stopped.
  const clearMainPending = (): void => {
    let dropped = false;
    for (const [key, entry] of [...pending]) {
      if (entry.origin === undefined || entry.origin.length === 0) {
        pending.delete(key);
        dropped = true;
      }
    }
    if (dropped) deps.onPendingChange();
  };

  /** The SDK has produced an approval_decision: that question is closed, whoever answered it. */
  const noteDecision = (msg: AmspRecord): void => {
    if (!isEventMessage(msg) || msg.payload.type !== "approval_decision") return;
    if (pending.delete(approvalKey(msg.origin, msg.payload.tool_call_id))) deps.onPendingChange();
  };

  /** What a server event says about the open questions, noted as it arrives. */
  const noteQuestions = (ev: ServerEvent): void => {
    switch (ev.type) {
      case "approval_request": {
        const entry: PendingApproval = { toolCall: ev.toolCall };
        if (ev.id !== undefined) entry.id = ev.id;
        if (ev.origin) entry.origin = ev.origin;
        if (ev.reason) entry.reason = ev.reason;
        if (ev.outside) entry.outside = ev.outside;
        pending.set(approvalKey(ev.origin, ev.toolCall.payload.tool_call_id), entry);
        deps.onPendingChange();
        return;
      }
      case "approval_closed":
        // The run that asked was stopped: nothing is left to answer, and no decision follows.
        if (pending.delete(approvalKey(ev.origin, ev.toolCallId))) deps.onPendingChange();
        return;
      case "task_state":
        // The main session's approvals converged server-side with the run; a subagent
        // child's stay pending — and rendered — until the user decides.
        if (ev.state === "idle") clearMainPending();
        return;
      case "resync_required":
        // An approval decided while disconnected shouldn't leave a lingering button: the server
        // says the open ones again, right after this. When only the disk had refused records,
        // nothing was missed, and nothing is said again.
        if (ev.filled !== true) clearPending();
        return;
    }
  };

  /**
   * Feeds a record to the model on screen. `told`: an earlier transcript had it already, so the
   * queued rows have given way to it. `earlier`: it lies in an older window, which the page reads on
   * its own (see load).
   */
  const feedRecord = (
    msg: AmspRecord,
    dedup: Set<string> | null,
    { told = false, earlier = false } = {},
  ): void => {
    // Before the dedup below: a delivery already in the history window still settles the
    // queued row it replaces, it just draws nothing new.
    const replacing = !told && steering.record(isDeliveredSteering(msg));
    const started = !told && isConversation(msg) && followUps.record();
    adoptEarlierChild(msg.origin);
    if (earlier || (dedup && !isPartialPayload(msg.payload) && isDuplicate(dedup, msg))) {
      // Overlap dedup: when a complete message matches, also discard the corresponding in-flight fragment.
      discardFragmentFor(model, msg);
      return;
    }
    noteChildRecord(msg);
    pushMessage(model, msg, now());
    // The steering item the record just made (the reducer leaves it open for its images).
    if (replacing && model.openSteering !== null) model.openSteering.replacesPending = true;
    const newest = model.items.at(-1);
    if (started && newest?.kind === "user_text") newest.replacesPending = true;
    releaseIfNew(msg);
  };

  /** A server event's part in the model on screen, and in what the page is told (`told`: it was). */
  const handleServer = (ev: ServerEvent, told = false): void => {
    switch (ev.type) {
      case "approval_request": {
        const toolCallId = ev.toolCall.payload.tool_call_id;
        adoptEarlierChild(ev.origin);
        const card = findToolCard(model, ev.origin, toolCallId);
        if (ev.outside?.some((place) => place.moved)) {
          // Asked again after an answer that may have been given here: it let nothing run.
          forgetLocalDecision(model, ev.origin, toolCallId);
          if (card) delete card.localApprovalAtMs;
        }
        // Resend scenario (reload / mid-stream join): sub-session messages
        // aren't in the parent Trace, so the tool card can be missing —
        // feed the event's toolCall (with origin) to the reducer to rebuild the nested card, so the approval button is visible.
        if (!card) {
          const msg: AmspRecord = { ...ev.toolCall };
          if (ev.origin && ev.origin.length > 0) msg.origin = [...ev.origin];
          else delete msg.origin;
          noteChildRecord(msg);
          pushMessage(model, msg, now());
          releaseIfNew(msg);
          deps.onModelChange();
        } else if (card.elidedCall !== undefined) {
          // A history window folded this call's long arguments (a file to write, an edit); the
          // approval carries them whole, and what is approved must be what is shown.
          card.argumentsText = ev.toolCall.payload.arguments;
          delete card.elidedCall;
          deps.onModelChange();
        }
        return;
      }
      case "task_state": {
        if (!told) {
          // The in-stream task_state is the authoritative running state (the
          // server sends the current snapshot as soon as it subscribes; the list's snapshot is only a first-frame placeholder).
          streamStatus = ev.state;
          deps.onTaskState(ev.state);
          deps.onQueuedFollowUps?.(ev.queued ?? 0);
          deps.onReturnedSteering?.(ev.returnedSteering ?? []);
          deps.onSubagents?.(ev.subagents ?? []);
          // In stream order with the records, unlike the input-area fields above: a queued row
          // hands over to its record's bubble in the same update (pending-steering.ts,
          // pending-follow-ups.ts).
          const waiting = ev.pendingFollowUps ?? [];
          const steered = steering.mirror(ev.pendingSteering ?? [], ev.state !== "idle", waiting);
          if (followUps.mirror(waiting, ev.state) || steered) deps.onModelChange();
        }
        // Task ended (or the snapshot confirms idle): finalize the current Task's stats.
        // Said again to every conversation that comes back on screen: with no Task open there is
        // nothing new to draw.
        if (ev.state === "idle" && notifyTaskIdle(model)) deps.onModelChange();
        return;
      }
      case "resync_required": {
        // The buffer has been evicted, or records the disk had refused are in the Trace now:
        // refetch history to rebuild the model, then continue consuming the same connection.
        if (ev.filled === true) lacksRecords = true;
        void rebuild();
        return;
      }
      case "credentials_updated":
        // The Project's model credentials changed (Models page save): the server already
        // invalidated cached runtimes, so the next task simply runs with the new key —
        // nothing to update client-side.
        return;
      case "hello":
        return;
    }
  };

  /** Whether the transcript on screen has gone on with what the buffer holds. */
  const shownAhead = (): boolean => buffer.some((e) => e.into !== undefined);

  /**
   * The model on screen that takes a buffered event: a subagent's own for a subagent's record. A
   * fragment is left to the replay (see showBuffered), so it never counts as the subagent's.
   */
  const takerOf = (e: BufferedEvent): StreamModel => {
    if (e.kind === "server" || isPartialPayload(e.msg.payload)) return model;
    const head = e.msg.origin?.[0];
    if (head === undefined) return model;
    adoptEarlierChild([head]);
    return model.subagents.get(head) ?? model;
  };

  /**
   * Shows in the transcript on screen what is kept for the next one, in the order it came.
   * Fragments are left out: what they go on from can lie in the gap, and the whole message follows.
   */
  const showBuffered = (): void => {
    for (const e of buffer) {
      if (e.into === takerOf(e)) continue;
      const told = e.into !== undefined;
      if (e.kind === "server") {
        if (e.ev.type !== "resync_required") handleServer(e.ev, told);
      } else if (!isPartialPayload(e.msg.payload)) feedRecord(e.msg, overlapOf(e.msg), { told });
      e.into = takerOf(e);
    }
    deps.onModelChange();
  };

  /**
   * An open question keeps its card, also when the history read lacks its call: a full disk can
   * have left that record out, and the server says no question again for it.
   */
  const showQuestions = (): void => {
    for (const entry of pending.values())
      handleServer({ type: "approval_request", ...entry }, true);
  };

  /**
   * resync_required decision tree — which refetch rebuilds the model. Resync means the SSE
   * buffer was evicted and the transcript state is suspect, so every branch chooses what can
   * be proven; and none of them takes away what the reader is looking at — the old transcript
   * stays on screen until the new one is whole, and then holds every Task the old one held:
   *
   *   1. The refetched tail starts where the current one started (cursors are (shard, ordinal)
   *      positions on append-only storage, so equality, of the record there too, proves the new
   *      tail abuts what lies before it — no gap, no overlap): splice, the earlier windows kept
   *      as they are. The common mid-Task resync.
   *   2. It starts later (new units arrived): the windows between the two starts are read
   *      while the old transcript stays on screen, the oldest cut exactly at the old start by
   *      the records' Trace positions, and they join the earlier windows; nothing the reader
   *      had is dropped and nothing is read twice.
   *   3. It reaches the very beginning, or carries no page envelope (the whole transcript):
   *      it alone covers everything, and the earlier windows give way to it.
   *   4. Neither can be proven, or what is on screen was read while the disk refused records
   *      (`lacksRecords`), which may be in the Trace by now, in any window: all of it is read
   *      again behind the old transcript, down to where that one starts, and takes its place in
   *      one step. What both hold keeps its ids (carry-ids.ts), and the count of such readings
   *      (`older.rereads`) tells the view to stay at what is being read. Only a transcript that
   *      cannot be read in windows, or in too many, leaves the refetched tail alone as the new
   *      baseline.
   *
   * The tail is read exactly as the first paint read it (same unit count, same byte budget),
   * so with no new unit the same cut comes back. An older window in flight is closed first: it
   * belongs to the chain being rebuilt.
   */
  const rebuild = async (): Promise<void> => {
    phase = "buffering";
    buffer = [];
    await reread();
  };

  /**
   * Reads the history again behind the transcript on screen. What came since the resync stays in
   * the buffer: the server says it once.
   */
  const reread = async (): Promise<void> => {
    epoch += 1;
    stopAsking();
    stopOlder();
    if (unread !== null) {
      unread = { ...unread, asking: true };
      deps.onModelChange();
    }
    // Atomic swap — deliberately NOT `onLoading(true)`. The fresh model (shared localDecisions
    // injected, so approvals decided on this end stay labeled "manual") is handed to load(), which
    // makes it the visible model only once history is back in hand. Until then the OLD transcript
    // stays mounted and on screen: a mid-stream resync never blanks the conversation nor unmounts
    // the composer. (Flipping loading=true here drove the consumer to swap both the message list and
    // the input for a skeleton, losing scroll position, expanded tool cards, and composer
    // focus/draft.) Deltas arriving during the refetch are buffered and replayed on swap; the brief
    // no-new-text pause is invisible next to a full teardown.
    await load(epoch, createStreamModel(localDecisions), {
      // The fill rides along unless one already runs behind the transcript.
      query: firstPaint(fillRead === null),
      covers: true,
    });
  };

  /**
   * Whether two reads of one position found the same record. They do not where a record came into
   * the Trace ahead of it, one the disk had refused and had no room to keep the place of.
   */
  const sameRecord = (a: AmspRecord | undefined, b: AmspRecord | undefined): boolean =>
    a?.timestamp === b?.timestamp && a?.type === b?.type;

  /** Cursors (`<shard>:<ordinal>`) in Trace order. */
  const compareCursor = (a: string, b: string): number => {
    const [af = 0, ao = 0] = a.split(":").map(Number);
    const [bf = 0, bo = 0] = b.split(":").map(Number);
    return af !== bf ? af - bf : ao - bo;
  };

  /**
   * The windows between a refetched tail's start (`from`) and a place in the old transcript (`to`;
   * null: the beginning), read newest first behind that transcript. With `toPage`, the page of
   * the old tail that starts there, the oldest window is cut at `to` by its records' Trace
   * positions and seeded as that tail was; null when the cut cannot be proven. Without, it stays
   * whole: a missing record moves what follows it further on, never back, so the windows hold at
   * least what stood after `to`.
   */
  const bridgeGap = async (
    from: string,
    to: string | null,
    toPage: MessagesPageInfo | null,
    currentEpoch: number,
  ): Promise<HistoryWindow[] | null> => {
    const windows: HistoryWindow[] = [];
    if (toPage === null && to !== null && compareCursor(from, to) <= 0) return windows;
    let cursor = from;
    for (let n = 0; n < MAX_BRIDGE_WINDOWS + prependCount; n += 1) {
      const w = await readWindow(
        { kind: "before", cursor, limit: OLDER_UNITS },
        "quiet",
        currentEpoch,
      ).done;
      if (disposed || currentEpoch !== epoch || w.page === undefined) return null;
      const start = w.page.before ?? null;
      const pastOldStart =
        to === null ? start === null : start === null || compareCursor(start, to) <= 0;
      if (!pastOldStart) {
        windows.unshift(w);
        cursor = start!;
        continue;
      }
      if (to === null || toPage === null) {
        windows.unshift(w);
        return windows;
      }
      const cut = w.messages.findIndex(
        (m) =>
          m.tracePosition !== undefined &&
          `${m.tracePosition.fileIndex}:${m.tracePosition.ordinal}` === to,
      );
      if (cut < 0 || !sameRecord(w.messages[cut], tailStartRecord)) return null;
      // Seeded as the old tail was; its unit count stays the window's own (see load).
      windows.unshift({
        ...w,
        messages: w.messages.slice(cut),
        page: { ...toPage, units: w.page.units },
      });
      return windows;
    }
    return null;
  };

  /**
   * Weave the live tail into the buffered replay (see MessagesLiveTail in the server API):
   * entries at/or before the cursor come first with their partials dropped (the fragment
   * snapshot already accumulates them; completes still replay — the dedup gate decides),
   * then the synthetic fragment starts at the cursor's position, then everything after the
   * cursor. Skipped entirely when the cursor's epoch doesn't match the epoch of the events
   * seen on this connection (channel recycled/server restarted between the two requests —
   * seq comparison would be meaningless; the resync flow covers that path).
   */
  const weaveLiveTail = (replay: BufferedEvent[], live: MessagesLiveTail): BufferedEvent[] => {
    const cursor = parseEventId(live.cursor);
    if (!cursor) return replay;
    const seen = lastEventId === null ? null : parseEventId(lastEventId);
    if (seen !== null && seen.epoch !== cursor.epoch) return replay;
    const pre: BufferedEvent[] = [];
    const post: BufferedEvent[] = [];
    for (const e of replay) {
      const eid = e.id === null ? null : parseEventId(e.id);
      if (eid !== null && eid.epoch === cursor.epoch && eid.seq <= cursor.seq) {
        if (e.kind !== "record" || !isPartialPayload(e.msg.payload)) pre.push(e);
      } else {
        post.push(e);
      }
    }
    const seeds: BufferedEvent[] = live.fragments.map((msg) => ({
      kind: "record",
      msg,
      id: null,
      seeded: true,
    }));
    return [...pre, ...seeds, ...post];
  };

  /** Puts windows that end where the live tail starts (`tail`) after the earlier ones. */
  const joinWindows = (
    windows: readonly HistoryWindow[],
    tail: MessagesPageInfo | undefined,
  ): void => {
    prefixHeadPage ??= windows[0]?.page;
    for (const [i, w] of windows.entries()) {
      const m = freeze(w, w.page!, windows[i + 1]?.page ?? tail);
      takeOverLiveChildren(m, w.messages);
      prefixItems = [...prefixItems, ...m.items];
      // The server's count of the whole window, the part before a cut included: that part
      // is the earlier windows' already, so the sum can only exceed what is on screen — and
      // a bridge keeps everything that was, so no backfill is owed after it either way.
      prefixUnits += w.page!.units;
      prefixBytes += w.bytes;
      prefixSubagents = new Map([...prefixSubagents, ...m.subagents]);
    }
  };

  /**
   * The history of a load. `covers`: it takes the place of a transcript on screen, and is to hold
   * all of it (the resync decision tree, see rebuild).
   */
  const load = async (
    currentEpoch: number,
    freshModel: StreamModel | undefined,
    opts: { query: HistoryStreamQuery; covers?: boolean },
  ): Promise<void> => {
    try {
      const res = await readWindow(opts.query, "window", currentEpoch).done;
      if (disposed || currentEpoch !== epoch) return;
      const start = res.page?.before ?? null;
      const covers = opts.covers === true && tailPage !== undefined && start !== null;
      const continuous =
        covers &&
        !lacksRecords &&
        start === tailStartCursor &&
        sameRecord(res.messages[0], tailStartRecord);
      let bridged: HistoryWindow[] | null = null;
      if (covers && !lacksRecords && start !== tailStartCursor) {
        bridged = await bridgeGap(start, tailStartCursor, tailPage!, currentEpoch);
        if (disposed || currentEpoch !== epoch) return;
      }
      let again: HistoryWindow[] | null = null;
      if (covers && !continuous && bridged === null) {
        again = await bridgeGap(start, nextBefore, null, currentEpoch);
        if (disposed || currentEpoch !== epoch) return;
      }
      /** The transcript on screen, where another takes its place as a whole or it has gone on since. */
      const shown =
        opts.covers === true &&
        ((!continuous && bridged === null) || unread !== null || shownAhead())
          ? {
              items: [...prefixItems, ...model.items],
              subagents: new Map([...prefixSubagents, ...model.subagents]),
            }
          : null;
      if (continuous) {
        // The resync decision tree's continuity branch (see rebuild): keep the prefix and the
        // paging state exactly as they are.
        tailPage = res.page;
      } else if (bridged !== null) {
        // The tail moved on: the windows between join the earlier ones, after them.
        joinWindows(bridged, res.page);
        tailStartCursor = start;
        tailPage = res.page;
      } else {
        // A fresh tail baseline: the initial load, a retry, a tail reaching the beginning, or all
        // of it read again. Any previously-loaded prefix is superseded, and the values held by
        // position where a missing record may have moved the positions.
        if (lacksRecords) bodyCache.clear();
        const { beyondTail } = older;
        adoptTailPage(res.page);
        const oldest = again?.[0]?.page;
        if (again !== null && oldest !== undefined) {
          joinWindows(again, res.page);
          nextBefore = oldest.before ?? null;
          older.hasMore = oldest.before !== undefined;
          older.beyondTail = beyondTail;
          outlineOffset = oldest.earlierTurns;
        }
      }
      // A window without a page is the whole transcript: nothing older to backfill.
      tailUnits = res.page?.units ?? 0;
      tailBytes = res.bytes;
      const { messages, live, serverNowMs } = res;
      tailStartRecord = messages[0];
      lacksRecords ||= messages.some(isRecordUnsaved);
      // Rebuild path: make the freshly-built model visible only now, atomically — the old model
      // stayed on screen throughout the refetch above (see rebuild). Initial load / retry pass no
      // freshModel and keep operating on the current model.
      if (freshModel) model = freshModel;
      const target = model;
      // The children a replay is about to make are this model's to log, from scratch.
      liveOnlyChildren.clear();
      if (res.page !== undefined) seedHistoryWindow(target, res.page, deps.sessionId);
      pushMessages(target, messages, now(), serverNowMs ?? null);
      if (shown !== null) {
        const items = [...prefixItems, ...target.items];
        const subagents = new Map([...prefixSubagents, ...target.subagents]);
        carryIds(shown, { items, subagents }, target);
        // The next older window numbers from below all of them.
        const lowest = items.reduce((min, item) => Math.min(min, item.id), 0);
        prependCount = Math.max(prependCount, Math.ceil(-lowest / PREPEND_ID_SPAN));
        older.rereads += 1;
      }
      // With as many more as wait in the buffer, which are hundreds when no read worked for a while:
      // they can lie in any window that was read just now, not in the newest alone.
      const dedup = buildDedupIndex(
        [...(again ?? bridged ?? []).flatMap((w) => w.messages), ...messages],
        OVERLAP_RECORDS + buffer.length,
      );
      overlap = {
        index: dedup,
        until: messages
          .slice(-OVERLAP_RECORDS)
          .reduce((newest, { timestamp }) => (timestamp > newest ? timestamp : newest), ""),
      };
      // Replay the buffer (events that arrived while fetching history), with dedup; while a
      // Task runs, the live tail is woven in so the in-progress message is seeded too.
      const replay = live !== undefined ? weaveLiveTail(buffer, live) : buffer;
      buffer = [];
      // What waited since before the oldest window read here begins lies in the ones before it: they
      // are on screen, or the page reads them next.
      const oldestRead = (again ?? bridged)?.[0] ?? res;
      const head = oldestRead.page?.before === undefined ? undefined : oldestRead.messages[0];
      const headIndex = head === undefined ? null : buildDedupIndex([head]);
      const begins = replay.findIndex(
        (e) =>
          e.kind === "record" &&
          e.msg.timestamp === head?.timestamp &&
          headIndex !== null &&
          isDuplicate(headIndex, e.msg),
      );
      for (let i = 0; i < replay.length; i += 1) {
        const e = replay[i]!;
        // A subagent of an earlier window that stayed has taken it already.
        if (e.into !== undefined && e.into === takerOf(e)) continue;
        const told = e.into !== undefined;
        // Another subagent's records are sorted out with the window that holds it (takeOverLiveChildren).
        const earlier = i < begins && e.kind === "record" && !e.msg.origin?.length;
        if (e.kind === "record") feedRecord(e.msg, dedup, { told, earlier });
        else handleServer(e.ev, told);
        if (disposed) return;
        if (currentEpoch !== epoch) {
          // A rebuild was triggered mid-replay (e.g. resync_required): this
          // round is discarded, and the remaining events are handed off to
          // the new round's buffer — phase is left unchanged and the old buffer is never
          // fed to the new model. Seeded fragments are snapshot-bound to THIS round and
          // are dropped instead of carried over (the new round refetches fresh ones).
          buffer.push(...replay.slice(i + 1).filter((r) => r.kind !== "record" || !r.seeded));
          // This round's transcript is on screen until the next one is read: it goes on as the one
          // before it did.
          if (loaded) {
            if (unread !== null || shownAhead()) showBuffered();
            showQuestions();
          }
          return;
        }
      }
      showQuestions();
      phase = "live";
      overlap = {
        index: dedup,
        until: messages
          .slice(-OVERLAP_RECORDS)
          .reduce((newest, { timestamp }) => (timestamp > newest ? timestamp : newest), ""),
      };
      // Values fetched before a rebuild go back into the items it built folded again.
      putHeldBodies();
      // History finalization trusts only the in-stream authoritative state:
      // finalize the last Task at the end of history only when idle; if the
      // snapshot hasn't arrived yet (rare), don't finalize — the
      // task_state:idle branch will complete the equivalent finalization once it arrives.
      if (streamStatus === "idle") finalizeHistory(target);
      failed = false;
      loaded = true;
      unread = null;
      asks = 0;
      stopAsking();
      deps.onError(null);
      deps.onLoading(false);
      deps.onModelChange();
      void backfill(currentEpoch);
    } catch (e) {
      if (disposed || currentEpoch !== epoch) return;
      const error = e instanceof Error ? e.message : String(e);
      // Behind a transcript that is still on screen. Two keep the page's word on the failure: one
      // it has already given, and a machine that is out of reach, whose conversation stays
      // readable there, read-only (offline-session-history.tsx).
      const given = failed && unread === null;
      const status = e instanceof ApiError ? e.status : 0;
      const away = e instanceof ApiError && e.code === "machine_unreachable";
      if (opts.covers === true && loaded && !given && !away) {
        failed = true;
        unread = { error, cause: e, asking: false };
        showBuffered();
        if (REFUSED.includes(status)) return;
        askTimer = setTimeout(
          () => void reread(),
          ASK_AGAIN_MS[Math.min(asks, ASK_AGAIN_MS.length - 1)],
        );
        asks += 1;
        return;
      }
      failed = true;
      unread = null;
      // The error first: whoever takes "loaded" at its word must not find an empty conversation.
      deps.onError(error, e);
      deps.onLoading(false);
    }
  };

  /**
   * A window as a frozen model of its own: a fresh negative id base, priors seeded, its last
   * Task closed — unless the window after it (`next`) starts partway into that Task (the server
   * split a Task too large for one page): that window carries the Task on and closes it, so this
   * one draws no stats row of its own for half of it.
   */
  const freeze = (
    w: HistoryWindow,
    page: MessagesPageInfo,
    next: MessagesPageInfo | undefined,
  ): StreamModel => {
    prependCount += 1;
    lacksRecords ||= w.messages.some(isRecordUnsaved);
    const m = createStreamModel(localDecisions);
    m.nextItemId = -prependCount * PREPEND_ID_SPAN;
    seedHistoryWindow(m, page, deps.sessionId);
    pushMessages(m, w.messages, now(), null);
    if (next?.taskStartedAt === undefined) finalizeHistory(m);
    return m;
  };

  /**
   * Scroll-up backfill: fetch the window of `limit` Tasks before the oldest loaded one and
   * prepend it. The window's messages build a FRESH model (its own negative id base, priors
   * seeded, finalizeHistory closing its last Task — complete by construction, since a newer
   * window follows), whose items freeze into the prefix: the live model's items are never
   * touched, so the transcript below stays exactly where it was. Guarded to the live phase: a
   * rebuild in flight owns the loading pipeline, and its epoch bump discards any backfill that
   * raced it. `auto`: the first paint's backfill, which a scroll-up waits for. True when a
   * window was prepended.
   */
  const loadOlderWindow = async (limit: number, auto: boolean): Promise<boolean> => {
    if (disposed || phase !== "live" || failed) return false;
    if (olderRead !== null || !older.hasMore || nextBefore === null) return false;
    if (!auto && backfilling) return false;
    const currentEpoch = epoch;
    older.loading = true;
    older.error = null;
    older.errorCause = null;
    deps.onModelChange();
    const { done, read } = readWindow(
      { kind: "before", cursor: nextBefore, limit },
      "older",
      currentEpoch,
    );
    olderRead = read;
    try {
      const res = await done;
      if (disposed || currentEpoch !== epoch) return false;
      // A before-request against a server without windowing support would return the
      // full transcript with no envelope; prepending that would duplicate history.
      if (res.page === undefined) throw new Error("windowed history not supported");
      const m = freeze(res, res.page, prefixHeadPage ?? tailPage);
      prefixHeadPage = res.page;
      takeOverLiveChildren(m, res.messages);
      prefixItems = [...m.items, ...prefixItems];
      prefixUnits += res.page.units;
      prefixBytes += res.bytes;
      // Child sessions live in exactly one window (a spawn is contained in its Task),
      // so the merge is disjoint; newer windows' entries win defensively on a clash.
      const mergedSubagents = new Map(m.subagents);
      for (const [sid, sub] of prefixSubagents) mergedSubagents.set(sid, sub);
      prefixSubagents = mergedSubagents;
      nextBefore = res.page.before ?? null;
      older.hasMore = res.page.before !== undefined;
      outlineOffset = res.page.earlierTurns;
      if (!auto) older.beyondTail = true;
      return true;
    } catch (e) {
      if (disposed || currentEpoch !== epoch) return false;
      older.error = e instanceof Error ? e.message : String(e);
      older.errorCause = e;
      return false;
    } finally {
      if (olderRead === read) olderRead = null;
      if (!disposed && currentEpoch === epoch) {
        older.loading = backfilling;
        deps.onModelChange();
      }
    }
  };

  /** Units on screen: the tail window's and every frozen window's, counted as the server counts. */
  const unitsOnScreen = (): number => tailUnits + prefixUnits;

  /**
   * After a first paint (or a rebuild that took a new baseline): older windows, each asking for
   * the units still missing, until TAIL_UNITS are on screen, the windows on screen weigh
   * HISTORY_AUTO_LOAD_BYTES (older.held), or the beginning is reached. The
   * whole run is one loading state — the older row says one thing from its start to its end,
   * never flipping between windows. Stops at the first window that does not land (a failure
   * shows on the older row and is retried from there; a newer epoch supersedes it).
   */
  const backfill = async (currentEpoch: number): Promise<void> => {
    if (disposed || currentEpoch !== epoch || !older.hasMore || older.held) return;
    if (unitsOnScreen() >= TAIL_UNITS) return;
    backfilling = true;
    older.loading = true;
    deps.onModelChange();
    try {
      while (
        !disposed &&
        currentEpoch === epoch &&
        older.hasMore &&
        !older.held &&
        unitsOnScreen() < TAIL_UNITS
      ) {
        if (!(await loadOlderWindow(TAIL_UNITS - unitsOnScreen(), true))) break;
      }
    } finally {
      if (!disposed && currentEpoch === epoch) {
        backfilling = false;
        older.loading = olderRead !== null;
        setTransfer("older", null);
        deps.onModelChange();
      }
    }
  };

  /** The first read again (a rebuild, a retry), without the fill while one runs already. */
  const firstPaint = (fill: boolean): HistoryStreamQuery => (fill ? FIRST_READ : FIRST_PAINT);

  /** Whole values fetched so far, by ref: a rebuilt item takes them back (folded-bodies.ts). */
  const bodyCache = new BodyCache();
  /**
   * The fetches running, by the refs they fetch, with the items waiting on each: an item rebuilt
   * by a resync while its values come over joins the fetch already running instead of starting
   * another.
   */
  const bodyFetches = new Map<
    string,
    { progress: BodyLoad; items: Set<ToolCallItem | ThinkingItem> }
  >();
  /** The model's folded items whose values are all held take them back. */
  const putHeldBodies = (): void => {
    for (const folded of foldedItems(model)) takeHeldBodies(folded, bodyCache);
  };

  /**
   * Fetches the whole of an item's folded values, one after another, and puts each record back
   * whole once all of its values have arrived — on the item asked for, on any item that joined
   * the fetch, and on the copy a resync rebuilt meanwhile. The item carries the fetch's progress
   * (`bodyLoad`), which never goes back: a body stream the socket re-issued starts its count over,
   * and the reader is shown the furthest point reached. A failure stays on the item until the
   * next call, which starts over; values already fetched are not asked again.
   */
  const loadBodies = (item: ToolCallItem | ThinkingItem): void => {
    const openBody = deps.openBody;
    if (disposed || openBody === undefined) return;
    if (item.bodyLoad !== undefined && item.bodyLoad.error === null) return;
    if (elidedRecordsOf(item).length === 0) return;
    // Fetched before (a resync put the item back folded): whole again, at once.
    if (takeHeldBodies(item, bodyCache)) {
      delete item.bodyLoad;
      deps.onModelChange();
      return;
    }
    const entries = elidedRecordsOf(item)
      .flatMap(({ elided }) => elided.entries)
      .filter((entry) => !bodyCache.has(entry.ref));
    const key = entries.map((entry) => entry.ref).join("\n");
    const running = bodyFetches.get(key);
    if (running !== undefined) {
      running.items.add(item);
      item.bodyLoad = running.progress;
      deps.onModelChange();
      return;
    }
    const fetch = {
      progress: {
        doneBytes: 0,
        totalBytes: entries.reduce((n, entry) => n + entry.bytes, 0),
        error: null,
      } as BodyLoad,
      items: new Set([item]),
    };
    bodyFetches.set(key, fetch);
    item.bodyLoad = fetch.progress;
    deps.onModelChange();
    let base = 0;
    const next = (at: number): void => {
      if (disposed || bodyFetches.get(key) !== fetch) return;
      const entry = entries[at];
      if (entry === undefined) {
        bodyFetches.delete(key);
        for (const waiting of fetch.items) {
          takeHeldBodies(waiting, bodyCache);
          delete waiting.bodyLoad;
        }
        putHeldBodies();
        deps.onModelChange();
        return;
      }
      let ended = false;
      const self: { read: { close: () => void } | null } = { read: null };
      const end = (): void => {
        ended = true;
        if (self.read !== null) reads.delete(self.read);
      };
      self.read = readBody(openBody, entry.ref, {
        onProgress: (doneBytes) => {
          if (bodyFetches.get(key) !== fetch) return;
          const reached = base + Math.min(doneBytes, entry.bytes);
          if (reached <= fetch.progress.doneBytes) return;
          fetch.progress.doneBytes = reached;
          deps.onModelChange();
        },
        onValue: (value) => {
          end();
          if (bodyFetches.get(key) !== fetch) return;
          bodyCache.set(entry.ref, value);
          base += entry.bytes;
          fetch.progress.doneBytes = Math.max(fetch.progress.doneBytes, base);
          next(at + 1);
        },
        onError: (message, cause) => {
          end();
          if (bodyFetches.get(key) !== fetch) return;
          bodyFetches.delete(key);
          const failed: BodyLoad = { ...fetch.progress, error: message, cause };
          for (const waiting of fetch.items) waiting.bodyLoad = failed;
          deps.onModelChange();
        },
      });
      if (!ended) reads.add(self.read);
    };
    next(0);
  };

  return {
    get model() {
      return model;
    },
    get prefixItems(): readonly ChatItem[] {
      return prefixItems;
    },
    get prefixSubagents(): ReadonlyMap<string, StreamModel> {
      return prefixSubagents;
    },
    get outlineOffset() {
      return outlineOffset;
    },
    get older(): OlderHistoryState {
      return older;
    },
    get namedFiles() {
      return namedFiles;
    },
    get transfer(): HistoryTransfer {
      return transfer;
    },
    get unread(): UnreadHistory | null {
      return unread;
    },
    get pendingApprovals(): ReadonlyMap<string, PendingApproval> {
      return pending;
    },
    get pendingSteering(): readonly PendingSteeringInfo[] {
      return steering.shown;
    },
    get pendingFollowUps(): readonly WaitingFollowUp[] {
      return followUps.shown;
    },
    forgetSteering: (steerId) => {
      if (!disposed && steering.forget(steerId)) deps.onModelChange();
    },
    load: () => {
      epoch += 1;
      return load(epoch, undefined, { query: FIRST_READ });
    },
    retry: async () => {
      if (disposed || !failed) return;
      if (unread !== null) {
        if (!unread.asking) await reread();
        return;
      }
      // Retry always rebuilds into a FRESH model. After an initial-load failure the model was
      // never written, but after a failed *resync* rebuild the OLD populated model is deliberately
      // left in place (so the transcript didn't blank during the refetch) — pushing the refetched
      // history straight onto it would duplicate the entire conversation (pushMessages appends with
      // no id-dedup). load() swaps the fresh model in only once the refetch succeeds, then replays
      // the still-accumulating buffer into it; localDecisions carry over via the shared set.
      // The refetch is a fresh TAIL baseline: any retained prefix is superseded on success.
      deps.onError(null);
      deps.onLoading(true);
      epoch += 1;
      stopOlder();
      // A fill still running behind the old transcript carries on; only a read that never got
      // that far asks for one again.
      await load(epoch, createStreamModel(localDecisions), {
        query: firstPaint(fillRead === null),
      });
    },
    retryNow: () => {
      waitingRead?.reissue();
    },
    loadBodies,
    loadOlder: async () => {
      await loadOlderWindow(OLDER_UNITS, false);
    },
    handleRecord: (msg, eventId = null) => {
      if (disposed) return;
      if (eventId !== null) lastEventId = eventId;
      noteDecision(msg);
      if (phase === "buffering") {
        buffer.push({ kind: "record", msg, id: eventId });
        if (unread !== null) showBuffered();
        return;
      }
      feedRecord(msg, overlapOf(msg));
      deps.onModelChange();
    },
    handleServer: (ev, eventId = null) => {
      if (disposed) return;
      if (eventId !== null) lastEventId = eventId;
      // session_title only affects list display (unrelated to the view model/history):
      // forwarded immediately at any phase, never buffered.
      if (ev.type === "session_title") {
        deps.onSessionTitle?.(ev.sessionId, ev.title);
        return;
      }
      // A subagent registered under this Session: no list shows a subagent Session (its
      // parent's Agent panel opens it), and the transcript learns of it from its own records.
      if (ev.type === "session_created") return;
      // Goal progress only affects the banner (UI state, not the transcript model): forwarded
      // immediately at any phase, never buffered — same treatment as session_title.
      if (ev.type === "goal_started" || ev.type === "goal_round" || ev.type === "goal_finished") {
        deps.onGoalEvent?.(ev);
        return;
      }
      noteQuestions(ev);
      if (phase === "buffering") {
        // task_state is reflected immediately in the input area (authoritative
        // state, doesn't wait for history replay); model side effects like
        // finalization are still processed in replay order (idempotent on the same value, eventually consistent).
        if (ev.type === "task_state") {
          streamStatus = ev.state;
          deps.onTaskState(ev.state);
          deps.onQueuedFollowUps?.(ev.queued ?? 0);
          deps.onReturnedSteering?.(ev.returnedSteering ?? []);
          if (followUps.mirror(ev.pendingFollowUps ?? [], ev.state)) deps.onModelChange();
        }
        buffer.push({ kind: "server", ev, id: eventId });
        // A question can be answered while the transcript is read again: it shows at once, after
        // what came before it.
        if (unread !== null || (loaded && ev.type === "approval_request")) showBuffered();
        return;
      }
      handleServer(ev);
    },
    markLocalDecision: (toolCallId) => {
      registerLocalDecision(model, toolCallId);
    },
    forgetLocalDecision: (origin, toolCallId) => {
      forgetLocalDecision(model, origin, toolCallId);
      deps.onModelChange();
    },
    resolveApproval: (key, id) => {
      const entry = pending.get(key);
      if (entry === undefined || entry.id !== id) return;
      pending.delete(key);
      // The local answer time, stamped as the pending entry goes: the approval_decision event
      // that sets approvalAtMs lands a broadcast later, and in that window an elapsed-time gate
      // reading the card would fall back to the call's start and count the human wait as
      // execution — then jump forward when the event finally arrives.
      adoptEarlierChild(entry.origin);
      const card = findToolCard(model, entry.origin, entry.toolCall.payload.tool_call_id);
      if (card) card.localApprovalAtMs = now();
      deps.onPendingChange();
    },
    dispose: () => {
      disposed = true;
      stopAsking();
      // Leaving the conversation stops every transfer it started, at once.
      for (const read of [...reads]) read.close();
      reads.clear();
      bodyFetches.clear();
      liveOnlyChildren.clear();
      waitingRead = null;
      fillRead = null;
    },
  };
}
