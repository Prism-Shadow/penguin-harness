/**
 * Server-backed task machinery shared by `run`, `chat`, `input` and `logs -f`.
 *
 * A task is driven entirely by the server; the CLI subscribes to the Session's SSE
 * stream FIRST (so nothing is missed), POSTs the task, then consumes frames until the
 * `task_state` flip back to idle:
 *   - default-event frames are records, fed straight into the `SessionRenderer` port —
 *     the same protocol core streams, so plain CLI and structured TUI renderers share one path;
 *   - `server_event` frames carry `task_state` (end detection; the first event on a
 *     fresh subscription is an authoritative snapshot), `approval_request` (the [Y/n]
 *     prompt → POST /approvals/:toolCallId) and the goal progress events.
 *
 * Reconnects ride Last-Event-ID: the stream keeps the last seen frame id and reopens
 * with it on a dropped connection; `resync_required` (buffer evicted) notifies the renderer —
 * the messages endpoint still holds the full history for `penguin session log`.
 */
import type {
  ApprovalDecision,
  AmspRecord,
  MessageOrigin,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import {
  isEventMessage,
  isHookContinue,
  isHookInput,
  isModelMessage,
} from "@prismshadow/penguin-core";

import type {
  ApprovalReason,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import type { GoalServerEvent, SseFrame, Messages } from "@prismshadow/penguin-server/cli";
import { ApiError, ServerClient, humanizeTokens } from "@prismshadow/penguin-server/cli";

import { isApprovalOriginLive } from "./approval-liveness.js";

import { dim } from "./render.js";
import { TaskOutcome, type TaskEnd } from "./task-outcome.js";
import type { ApprovalRequestEvent, SessionRenderer, TaskStateEvent } from "./transcript/port.js";
import { normalizeOrigin } from "./transcript/shared.js";

export type { ApprovalRequestEvent, SessionRenderer, TaskStateEvent } from "./transcript/port.js";

/** Controls which covered nested origin records `SessionStream.skipThrough` lets through. */
export type CoveredOriginMode = "none" | "decisions" | "all";

function sameOrigin(
  a: readonly MessageOrigin[] | undefined,
  b: readonly MessageOrigin[] | undefined,
): boolean {
  const na = normalizeOrigin(a);
  const nb = normalizeOrigin(b);
  if (na === undefined || nb === undefined) return na === nb;
  return na.length === nb.length && na.every((hop, i) => hop === nb[i]);
}

function hasOriginPrefix(
  origin: readonly MessageOrigin[],
  prefix: readonly MessageOrigin[],
): boolean {
  return origin.length >= prefix.length && prefix.every((hop, i) => origin[i] === hop);
}

/** Resolves the full origin chain from an `approval_request` event (`ev.origin ?? ev.toolCall.origin`). */
export function effectiveApprovalOrigin(ev: {
  readonly origin?: readonly MessageOrigin[];
  readonly toolCall: AmspRecord<ToolCallPayload>;
}): readonly MessageOrigin[] | undefined {
  return normalizeOrigin(ev.origin) ?? normalizeOrigin(ev.toolCall.origin);
}

/** Ensures both `event.origin` and `event.toolCall.origin` carry the full effective origin chain. */
export function normalizeApprovalEvent(ev: {
  readonly toolCall: AmspRecord<ToolCallPayload>;
  readonly origin?: readonly MessageOrigin[];
  readonly reason?: ApprovalReason;
}): ApprovalRequestEvent {
  const origin = effectiveApprovalOrigin(ev);
  const toolCall =
    origin !== undefined && !sameOrigin(ev.toolCall.origin, origin)
      ? { ...ev.toolCall, origin: [...origin] }
      : ev.toolCall;
  return {
    type: "approval_request",
    toolCall,
    ...(origin !== undefined ? { origin: [...origin] } : {}),
    ...(ev.reason !== undefined ? { reason: ev.reason } : {}),
  };
}

interface QueuedApproval {
  readonly toolCallId: string;
  readonly origin: readonly MessageOrigin[] | undefined;
  readonly tc: AmspRecord<ToolCallPayload>;
  readonly event: ApprovalRequestEvent;
  readonly recovered: boolean;
  state: "queued" | "active" | "submitting" | "decided" | "cancelled";
  /** Aborted when the approval is cancelled, so that an open prompt can say so. */
  readonly cancelled: AbortController;
  replayedEvent?: ApprovalRequestEvent;
}

function cancelApproval(item: QueuedApproval): void {
  item.state = "cancelled";
  item.cancelled.abort();
}

function isNotFoundError(err: unknown): boolean {
  return err instanceof ApiError
    ? err.status === 404
    : typeof err === "object" && err !== null && (err as { status?: unknown }).status === 404;
}

function isStructuredRenderer(renderer: SessionRenderer | undefined): boolean {
  if (renderer === undefined) return false;
  return renderer.acceptsIdleOriginFrames ?? typeof renderer.onApprovalRequest === "function";
}

/**
 * Serialized approval responder shared across idle background-subagent frames and active runs.
 * Keys in-flight entries by the server's approval key (`tool_call_id`) so replays deduplicate
 * and external decisions, stopped children, or detach never emit stale or duplicate POSTs.
 */
export class ApprovalResponder {
  private chain: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<string, QueuedApproval>();
  private closed = false;
  private status: SessionStatus = "running";
  private subagents: readonly SubagentRuntimeInfo[] = [];

  constructor(
    private readonly opts: {
      readonly client: ServerClient;
      readonly sessionId: string;
      readonly approvalPrompt?: (
        tc: AmspRecord<ToolCallPayload>,
        cancelled: AbortSignal,
      ) => Promise<ApprovalDecision | undefined>;
      readonly getRenderer: () => SessionRenderer | undefined;
    },
  ) {}

  /** Whether an approval for `origin` (undefined = main session) is currently live. */
  isOriginLive(origin: readonly MessageOrigin[] | undefined): boolean {
    return isApprovalOriginLive(this.status, this.subagents, origin);
  }

  /** Updates session/subagent liveness from `task_state` and cancels invalidated prompts. */
  syncTaskState(event: TaskStateEvent): void {
    this.status = event.state;
    this.subagents = event.subagents ?? [];
    for (const [id, item] of this.pending) {
      if (item.state === "decided") continue;
      if (!this.isOriginLive(item.origin)) {
        cancelApproval(item);
        this.pending.delete(id);
      }
    }
  }

  /** Cancels a queued or active approval once an external `approval_decision` arrives. */
  noteDecision(toolCallId: string, origin?: readonly MessageOrigin[]): void {
    const item = this.pending.get(toolCallId);
    if (item !== undefined && sameOrigin(item.origin, origin)) {
      if (item.state !== "decided") cancelApproval(item);
      this.pending.delete(toolCallId);
    }
  }

  /** Cancels pending approvals affected by a main (`denyMain`) or nested-subagent `abort`. */
  noteAbort(origin?: readonly MessageOrigin[]): void {
    const chain = normalizeOrigin(origin);
    for (const [id, item] of this.pending) {
      if (item.state === "decided") continue;
      if (chain === undefined) {
        if (item.origin === undefined) {
          cancelApproval(item);
          this.pending.delete(id);
        }
      } else if (item.origin !== undefined && hasOriginPrefix(item.origin, chain)) {
        cancelApproval(item);
        this.pending.delete(id);
      }
    }
  }

  /** Stops accepting prompts and suppresses any in-flight POST on detach/close. */
  close(): void {
    this.closed = true;
    for (const item of this.pending.values()) {
      cancelApproval(item);
    }
    this.pending.clear();
  }

  /** Enqueues one serialized approval prompt without blocking stream consumption. */
  enqueue(event: ApprovalRequestEvent): void {
    this.enqueueInternal(event, false);
  }

  private enqueueInternal(event: ApprovalRequestEvent, recovered: boolean): void {
    const prompt = this.opts.approvalPrompt;
    if (prompt === undefined || this.closed) return;
    const normalized = normalizeApprovalEvent(event);
    const tc = normalized.toolCall;
    const origin = normalized.origin;
    if (!this.isOriginLive(origin)) return;
    const toolCallId = tc.payload.tool_call_id;
    const existing = this.pending.get(toolCallId);
    if (existing !== undefined && existing.state !== "cancelled") {
      if (sameOrigin(existing.origin, origin)) {
        if (existing.state === "submitting") existing.replayedEvent = normalized;
        return;
      }
      cancelApproval(existing);
    }
    const item: QueuedApproval = {
      toolCallId,
      origin,
      tc,
      event: normalized,
      recovered,
      state: "queued",
      cancelled: new AbortController(),
    };
    this.pending.set(toolCallId, item);
    const run = async (): Promise<void> => {
      if (item.state !== "queued" || this.closed || !this.isOriginLive(item.origin)) {
        if (this.pending.get(toolCallId) === item) this.pending.delete(toolCallId);
        return;
      }
      item.state = "active";
      const renderer = this.opts.getRenderer();
      let decision: ApprovalDecision | undefined;
      let replay: ApprovalRequestEvent | undefined;
      renderer?.beginUserPrompt?.(tc);
      try {
        try {
          decision = await prompt(tc, item.cancelled.signal);
        } catch {
          return;
        }
        if (
          decision === undefined ||
          item.state !== "active" ||
          this.closed ||
          !this.isOriginLive(item.origin) ||
          this.opts.getRenderer() !== renderer
        ) {
          return;
        }
        item.state = "submitting";
        try {
          await this.opts.client.request(
            "POST",
            `/api/sessions/${encodeURIComponent(this.opts.sessionId)}/approvals/${encodeURIComponent(toolCallId)}`,
            { decision },
          );
        } catch (err) {
          const currentRenderer = this.opts.getRenderer();
          if (isNotFoundError(err)) {
            if (!this.closed && item.state === "submitting" && currentRenderer === renderer) {
              currentRenderer?.clearPendingApproval?.(toolCallId, item.origin);
            }
            return;
          }
          if (
            !this.closed &&
            item.state === "submitting" &&
            this.isOriginLive(item.origin) &&
            currentRenderer === renderer
          ) {
            const detail = err instanceof Error && err.message ? err.message : String(err);
            currentRenderer?.printLine?.(`Failed to send approval decision: ${detail}`);
            if (
              !this.closed &&
              item.state === "submitting" &&
              this.isOriginLive(item.origin) &&
              this.opts.getRenderer() === renderer
            ) {
              replay =
                item.replayedEvent ??
                (!item.recovered && isStructuredRenderer(currentRenderer) ? item.event : undefined);
            }
          }
          return;
        }
        item.state = "decided";
        if (!this.closed && this.opts.getRenderer() === renderer) {
          renderer?.noteApprovalDecision?.(tc, decision);
        }
      } finally {
        renderer?.endUserPrompt?.();
        if (this.pending.get(toolCallId) === item) this.pending.delete(toolCallId);
        if (replay !== undefined) this.enqueueInternal(replay, true);
      }
    };
    this.chain = this.chain.then(run, run);
  }

  /** Waits for currently queued prompts to settle. */
  async drain(): Promise<void> {
    await this.chain.catch(() => undefined);
  }
}

/** Server events the watcher understands (structural subset of the server's ServerEvent union). */
interface ServerEventFrame {
  type: string;
  state?: SessionStatus;
  contextWindow?: number | string;
  queued?: number;
  toolCall?: AmspRecord<ToolCallPayload>;
  origin?: string[];
  reason?: ApprovalReason;
  pendingSteering?: PendingSteeringInfo[];
  returnedSteering?: PendingSteeringInfo[];
  /** The follow-ups queued behind the run, oldest first (`task_state`). */
  pendingFollowUps?: PendingFollowUpInfo[];
  /** On an idle `task_state`: whether the Session owes no background report (absent from a server before the field). */
  quiescent?: boolean;
  subagents?: SubagentRuntimeInfo[];
}

/** The server's goal_finished event: how the goal ended and its counters (the server maps the goal hook's stop event to it). */
type GoalFinishedEvent = Extract<GoalServerEvent, { type: "goal_finished" }>;

/** How a goal ended plus its counters, as the server's goal_finished event reports them. */
export interface GoalOutcome {
  outcome: GoalFinishedEvent["outcome"];
  /** Rounds actually run (the wrap-up round counts). */
  rounds: number;
  tokensUsed: number;
}

/** A channel event id, `<epoch>-<seq>`; null for anything else. */
function parseEventId(id: string): { epoch: string; seq: number } | null {
  const sep = id.lastIndexOf("-");
  if (sep <= 0) return null;
  const seq = Number.parseInt(id.slice(sep + 1), 10);
  return Number.isInteger(seq) ? { epoch: id.slice(0, sep), seq } : null;
}

/**
 * A Session's SSE subscription with Last-Event-ID reconnects. `next()` yields frames
 * across reconnects; `close()` ends it. A subscription that drops MID-TASK reconnects
 * up to `MAX_RECONNECTS` times with a short backoff (the counter resets whenever a
 * frame actually arrives); a still-failing stream throws to the consumer.
 */
export class SessionStream {
  private lastEventId: string | undefined;
  private closed = false;
  private readonly abort = new AbortController();
  private iterator: AsyncGenerator<SseFrame> | null = null;
  private attempts = 0;
  /** Frames up to this event id, within its epoch, were read before the history was: see skipThrough. */
  private through: { epoch: string; seq: number } | null = null;
  /** Optional observer for covered `task_state` frames skipped up to `through`. */
  private onCoveredTaskState: ((event: TaskStateEvent) => void) | null = null;
  /** Whether covered nested origin records (or their decisions/aborts) pass through while idle. */
  private coveredOriginMode: CoveredOriginMode = "none";
  /** The ids of the follow-ups queued when `waitReady` returned (its snapshot's). */
  queuedAtReady: ReadonlySet<string> = new Set();
  /** Full initial `task_state` snapshot received by `waitReady`, when available. */
  readyTaskState: TaskStateEvent | null = null;
  /** True once at least one SSE frame has arrived (distinguishes initial connect from reconnect). */
  private connectedOnce = false;
  /** Set when the SSE connection drops after connecting; consumed once on the first post-reconnect frame. */
  private pendingReconnect = false;

  /** Context window reported by the initial `task_state` snapshot on `waitReady`, when present. */
  get readyContextWindow(): number | string | undefined {
    return this.readyTaskState?.contextWindow;
  }

  private static readonly MAX_RECONNECTS = 5;

  constructor(
    private readonly client: ServerClient,
    private readonly sessionId: string,
    private readonly t: Messages,
  ) {}

  close(): void {
    this.closed = true;
    this.abort.abort();
  }

  /** Consumes and clears the reconnect flag raised when a dropped SSE stream re-established. */
  consumeReconnected(): boolean {
    if (!this.pendingReconnect) return false;
    this.pendingReconnect = false;
    return true;
  }

  /**
   * From here on, `next()` passes over the record frames and `task_state` events published up
   * to `cursor` (the history read's run-form live tail, `<epoch>-<seq>`): the history, the
   * run's records and its `status` already hold them. Other server events still come through
   * (the subscription's pending approvals among them), as does anything of another epoch — a
   * server that restarted holds no run from before. A frame passed over still moves the
   * reconnect position.
   */
  skipThrough(
    cursor: string,
    onCoveredTaskState?: (event: TaskStateEvent) => void,
    opts?: { coveredOriginMode?: CoveredOriginMode },
  ): void {
    this.through = parseEventId(cursor);
    this.onCoveredTaskState = this.through !== null ? (onCoveredTaskState ?? null) : null;
    this.coveredOriginMode = this.through !== null ? (opts?.coveredOriginMode ?? "none") : "none";
  }

  private covered(frame: SseFrame): boolean {
    if (this.through === null || frame.id === undefined) return false;
    const id = parseEventId(frame.id);
    if (id === null || id.epoch !== this.through.epoch) return false;
    if (id.seq > this.through.seq) {
      this.through = null; // ids only grow: nothing later is covered
      this.onCoveredTaskState = null;
      this.coveredOriginMode = "none";
      return false;
    }
    if (frame.event === undefined) {
      if (this.coveredOriginMode !== "none") {
        const msg = JSON.parse(frame.data) as AmspRecord;
        if (normalizeOrigin(msg.origin) !== undefined) {
          if (this.coveredOriginMode === "all") return false;
          if (
            isEventMessage(msg) &&
            (msg.payload.type === "approval_decision" || msg.payload.type === "abort")
          ) {
            return false;
          }
        }
      }
      return true;
    }
    if (frame.event !== "server_event") return false;
    const ev = JSON.parse(frame.data) as ServerEventFrame;
    if (ev.type !== "task_state") return false;
    if (ev.state !== undefined) {
      this.onCoveredTaskState?.(ev as TaskStateEvent);
    }
    return true;
  }

  /** The next frame, reconnecting through connection drops; null once closed. */
  async next(): Promise<SseFrame | null> {
    for (;;) {
      if (this.closed) return null;
      if (this.iterator === null) {
        this.iterator = this.client.sse(`/api/sessions/${this.sessionId}/stream`, {
          ...(this.lastEventId !== undefined ? { lastEventId: this.lastEventId } : {}),
          signal: this.abort.signal,
        });
      }
      try {
        const { done, value } = await this.iterator.next();
        if (done) {
          // Server closed the stream (restart/shutdown): treat like a drop and retry.
          if (this.connectedOnce) this.pendingReconnect = true;
          this.iterator = null;
          await this.backoff();
          continue;
        }
        this.connectedOnce = true;
        this.attempts = 0;
        if (value.id !== undefined) this.lastEventId = value.id;
        if (this.covered(value)) continue;
        return value;
      } catch (err) {
        if (this.closed) return null;
        if (this.connectedOnce) this.pendingReconnect = true;
        this.iterator = null;
        await this.backoff(err);
      }
    }
  }

  private async backoff(err?: unknown): Promise<void> {
    this.attempts += 1;
    if (this.attempts > SessionStream.MAX_RECONNECTS) {
      const detail = err instanceof Error ? err.message : String(err ?? "connection lost");
      throw new Error(this.t.client.streamLost(detail));
    }
    await new Promise((resolve) => setTimeout(resolve, 300 * this.attempts));
  }

  /**
   * Consumes frames until the initial `task_state` snapshot arrives (the first event of
   * every subscription) and returns its state — the authoritative "is it running"
   * answer callers branch on before POSTing.
   */
  async waitReady(): Promise<"idle" | "running" | "compacting"> {
    for (;;) {
      const frame = await this.next();
      if (frame === null) throw new Error(this.t.client.streamLost("closed before ready"));
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state" && ev.state !== undefined) {
        const taskState = ev as TaskStateEvent;
        this.readyTaskState = taskState;
        this.queuedAtReady = new Set((taskState.pendingFollowUps ?? []).map((f) => f.id));
        return taskState.state;
      }
    }
  }
}

export interface WatchTaskOptions {
  client: ServerClient;
  sessionId: string;
  t: Messages;
  /** Renders the stream; omit for `--json` runs (messages are still parsed for text collection). */
  renderer?: SessionRenderer;
  /**
   * Answers an `approval_request` (the [Y/n] prompt); the decision is POSTed back.
   * Returning `undefined` means detached or already resolved externally — neither
   * `noteApprovalDecision` nor POST `/approvals/:toolCallId` runs (the prompt lock still
   * unlocks). Absent = passive watcher that never decides another surface's approvals.
   * `cancelled` aborts when the approval is decided elsewhere or its run ends.
   */
  approvalPrompt?: (
    tc: AmspRecord<ToolCallPayload>,
    cancelled: AbortSignal,
  ) => Promise<ApprovalDecision | undefined>;
  /** Shared serialized approval responder owned by `SessionView` across idle/run transitions. */
  approvals?: ApprovalResponder;
  /** Whether to wait for in-flight approval prompts before returning on `idle` (default: `true`). */
  drainApprovalsOnEnd?: boolean;
  /** Goal mode: receives the dim round/summary lines (same rhythm as the core-direct loop had); `out` is optional for renderers consuming `onGoalEvent`. */
  goal?: { out?: { write(text: string): unknown } };
  /** Collects main-session assistant text (complete messages) for `--json` output. */
  onAssistantText?: (text: string) => void;
  /**
   * `--timeout` soft-yield deadline (epoch ms): once it passes, the watch detaches
   * cleanly and reports `timedOut` — the exec_command yield-window semantics, applied to
   * the wait rather than the task. The task keeps running server-side; nothing is
   * aborted. Absent = wait indefinitely.
   */
  deadlineMs?: number;
  /**
   * The message was queued behind the run under way (`queued: true` from POST /tasks): that run,
   * and any queued ahead of it, are not the watched Task. The watch passes over them until the
   * follow-up carrying `text` — one not among `knownIds`, the queue at `waitReady` — has left
   * the queue, then watches the run it started. `onQueued` hears its id once it is known, and
   * null once it has left the queue. The server starts a queued message only from `idle`, so one
   * that leaves the queue while the run ahead goes on was withdrawn, by this command or anyone.
   */
  queued?: {
    text: string;
    knownIds: ReadonlySet<string>;
    onQueued?: (followUpId: string | null) => void;
  };
  /**
   * A one-shot caller's watch (`penguin run`, `penguin session input`), which ends only once
   * the Session is quiescent (05 「一次性调用方等到静默」): an idle `task_state` with
   * `quiescent: false` after a completed Task means a background report is still owed, so the
   * watch goes on — through the Task the report starts — until an idle with `quiescent: true`.
   * An idle without the field (a server before it, a subagent child's state) ends it as before,
   * and so does an idle after a Task that did not complete. `onWaiting` hears a wait begin
   * (true) and end (false); `onFollowUpTask` hears each Task a wait led to, before its records.
   * Closing the stream during a wait ends the watch with the last Task's outcome.
   */
  untilQuiescent?: {
    onWaiting?: (waiting: boolean) => void;
    onFollowUpTask?: () => void;
  };
}

/** Result of one watched task. */
export interface WatchTaskResult {
  /** How the Task ended (see task-outcome.ts); `completed` when the watch detached or the stream closed first. */
  end: TaskEnd;
  /** The `deadlineMs` budget expired before the task ended: the watch detached, the task runs on. */
  timedOut: boolean;
  /** The queued message (`WatchTaskOptions.queued`) left the queue without starting a run. */
  withdrawn?: true;
  /** Goal-mode outcome (absent when the stream ended before the terminal event). */
  goal?: GoalOutcome;
}

/**
 * One frame, racing the soft-yield deadline: "timeout" once `deadlineMs` passes. The
 * losing `stream.next()` stays pending against the stream's internal iterator — the
 * caller detaches by closing the stream, which settles it. Shared by watchTask and
 * `logs -f`.
 */
export async function nextFrameOrDeadline(
  stream: SessionStream,
  deadlineMs: number | undefined,
): Promise<SseFrame | null | "timeout"> {
  if (deadlineMs === undefined) return stream.next();
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) return "timeout";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), remaining);
  });
  try {
    return await Promise.race([stream.next(), expiry]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consumes the stream until the task ends (`task_state` returns to idle). Call it AFTER
 * `waitReady()` and after POSTing the task/steer — every `task_state` seen here is a
 * flip, so the first `idle` is the end (for a queued message, the first one after its run
 * started; see `WatchTaskOptions.queued`), or, for a one-shot caller, the first quiescent
 * one (see `WatchTaskOptions.untilQuiescent`).
 */
export async function watchTask(
  stream: SessionStream,
  opts: WatchTaskOptions,
): Promise<WatchTaskResult> {
  const { t, renderer } = opts;
  // The Session this run is of: a switch's handoff names it before any session_meta does.
  renderer?.followSession?.(opts.sessionId);
  let tally = new TaskOutcome();
  const queued = opts.queued;
  // A queued message waits behind other runs: until its own starts, nothing seen is its.
  let waiting = queued !== undefined;
  let queuedId: string | undefined;
  /** The state of the last `task_state` that still listed the queued message. */
  let queuedIn: string | undefined;
  let withdrawn = false;
  let timedOut = false;
  /** Idle after a completed Task while background reports are owed (see `untilQuiescent`). */
  let awaitingReports = false;
  let outcome: GoalOutcome | undefined;
  let round = 0;
  // Set by a stop hook's `continue` event, spent by the input that follows it.
  let continued = false;
  let segmentStartedAt = Date.now();
  // Approval prompts serialize on a shared chain: concurrent requests (parent +
  // subagent) must not interleave their Q&A on one stdin or across idle/run transitions.
  const approvals =
    opts.approvals ??
    new ApprovalResponder({
      client: opts.client,
      sessionId: opts.sessionId,
      ...(opts.approvalPrompt !== undefined ? { approvalPrompt: opts.approvalPrompt } : {}),
      getRenderer: () => renderer,
    });
  const drainApprovalsOnEnd = opts.drainApprovalsOnEnd ?? true;

  for (;;) {
    const frame = await nextFrameOrDeadline(stream, opts.deadlineMs);
    if (frame === "timeout") {
      timedOut = true;
      break;
    }
    if (frame === null) break;
    if (stream.consumeReconnected()) {
      renderer?.onReconnect?.();
    }
    if (frame.event === "server_event") {
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state" && waiting && queued !== undefined) {
        const pending = ev.pendingFollowUps ?? [];
        const mine = pending.find((f) =>
          queuedId !== undefined
            ? f.id === queuedId
            : !queued.knownIds.has(f.id) && f.text === queued.text,
        );
        if (mine !== undefined) {
          if (queuedId === undefined) queued.onQueued?.(mine.id);
          queuedId = mine.id;
          queuedIn = ev.state;
          continue;
        }
        // Not in the queue. Until it has been seen there, a state may predate the POST: only an
        // idle with nothing queued at all says it is past. Once seen, it starts only out of an
        // idle that still listed it, into its own run; leaving the queue otherwise, it was
        // withdrawn.
        if (queuedId === undefined && (pending.length > 0 || ev.state !== "idle")) continue;
        queued.onQueued?.(null);
        if (queuedIn !== "idle" || ev.state === "idle") {
          withdrawn = true;
          break;
        }
        waiting = false;
        tally = new TaskOutcome();
        if (ev.state !== undefined) approvals.syncTaskState(ev as TaskStateEvent);
        if (ev.contextWindow !== undefined) renderer?.setContextWindow?.(ev.contextWindow);
        if (ev.state !== undefined) renderer?.onTaskState?.(ev as TaskStateEvent);
        continue;
      }
      if (ev.type === "task_state") {
        const taskState = ev as TaskStateEvent;
        if (ev.state !== undefined) approvals.syncTaskState(taskState);
        if (ev.contextWindow !== undefined) renderer?.setContextWindow?.(ev.contextWindow);
        if (ev.state !== undefined) renderer?.onTaskState?.(taskState);
        if (ev.state === "idle") {
          const owed =
            opts.untilQuiescent !== undefined &&
            ev.quiescent === false &&
            tally.end().status === "completed";
          if (!owed) break;
          if (!awaitingReports) {
            awaitingReports = true;
            opts.untilQuiescent?.onWaiting?.(true);
          }
          continue;
        }
        if (awaitingReports && ev.state !== undefined) {
          // An owed report started the Session's next Task: the watch carries it.
          awaitingReports = false;
          opts.untilQuiescent?.onWaiting?.(false);
          opts.untilQuiescent?.onFollowUpTask?.();
        }
      }
      if (waiting) continue;
      if (ev.type === "approval_request" && ev.toolCall !== undefined) {
        const normalized = normalizeApprovalEvent(
          ev as ServerEventFrame & { toolCall: AmspRecord<ToolCallPayload> },
        );
        if (!approvals.isOriginLive(normalized.origin)) continue;
        renderer?.onApprovalRequest?.(normalized);
        approvals.enqueue(normalized);
      }
      if (ev.type === "goal_started" || ev.type === "goal_round" || ev.type === "goal_finished") {
        renderer?.onGoalEvent?.(ev as unknown as GoalServerEvent);
      }
      if (ev.type === "goal_finished") {
        const finished = ev as unknown as GoalFinishedEvent;
        outcome = { outcome: finished.outcome, rounds: finished.rounds, tokensUsed: finished.used };
      }
      if (ev.type === "resync_required") {
        if (renderer?.onResync) renderer.onResync();
        else renderer?.printLine?.(dim(t.client.streamResynced()));
      }
      continue;
    }
    if (frame.event !== undefined) continue; // unknown named events: skip
    if (waiting) continue;
    const msg = JSON.parse(frame.data) as AmspRecord;
    if (isEventMessage(msg)) {
      const origin = normalizeOrigin(msg.origin);
      if (msg.payload.type === "approval_decision") {
        approvals.noteDecision(msg.payload.tool_call_id, origin);
      } else if (msg.payload.type === "abort") {
        approvals.noteAbort(origin);
      }
    }
    tally.add(msg);
    if (opts.goal) {
      // A hook's input is a round boundary: round 1's protocol message (sent right behind
      // the objective), then every stop-hook continue, each announced by the hook's
      // `continue` event — the same rule as the server's goal_round events. Any other
      // harness-stamped input is another package's user_prompt context, not a round.
      if (isHookContinue(msg)) continued = true;
      if (isHookInput(msg) && (round === 0 || continued)) {
        continued = false;
        const now = Date.now();
        const elapsed = round > 0 ? now - segmentStartedAt : undefined;
        const label = dim(t.goalRound(++round));
        segmentStartedAt = now;
        if (renderer?.printGoalRound) renderer.printGoalRound(label, elapsed);
        else if (!renderer?.onGoalEvent) opts.goal.out?.write(`${label}\n`);
      }
    }
    // A compaction's summary is no reply of the run's.
    if (
      opts.onAssistantText &&
      !tally.compacting &&
      (msg.origin?.length ?? 0) === 0 &&
      isModelMessage(msg)
    ) {
      const p = msg.payload as { type?: string; role?: string; text?: string };
      if (p.type === "text" && p.role !== "user" && typeof p.text === "string") {
        opts.onAssistantText(p.text);
      }
    }
    renderer?.handle(msg);
  }
  // Settle any prompt still in flight when ending a plain/standalone watch; structured TUI
  // sessions keep consuming the stream across parent->idle while running child approvals stay open.
  if (drainApprovalsOnEnd) {
    await approvals.drain();
  }
  renderer?.endTask?.(Date.now() - segmentStartedAt);
  if (opts.goal?.out && outcome && !renderer?.onGoalEvent) {
    opts.goal.out.write(
      `${dim(t.goalFinished(outcome.outcome, outcome.rounds, humanizeTokens(outcome.tokensUsed)))}\n`,
    );
  }
  const end: TaskEnd = timedOut || waiting ? { status: "completed" } : tally.end();
  return {
    end,
    timedOut,
    ...(withdrawn ? { withdrawn: true as const } : {}),
    ...(outcome !== undefined ? { goal: outcome } : {}),
  };
}
