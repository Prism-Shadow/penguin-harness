/**
 * Server-backed task machinery shared by `run`, `chat`, `input` and `logs -f`.
 *
 * A task is driven entirely by the server; the CLI subscribes to the Session's SSE
 * stream FIRST (so nothing is missed), POSTs the task, then consumes frames until the
 * `task_state` flip back to idle:
 *   - default-event frames are records, fed straight into StreamRenderer.handle —
 *     the same protocol core streams, so rendering is unchanged;
 *   - `server_event` frames carry `task_state` (end detection; the first event on a
 *     fresh subscription is an authoritative snapshot), `approval_request` (the [Y/n]
 *     prompt → POST /approvals/:toolCallId) and the goal progress events.
 *
 * Reconnects ride Last-Event-ID: the stream keeps the last seen frame id and reopens
 * with it on a dropped connection; `resync_required` (buffer evicted) prints a dim
 * notice and rehydrates from `GET /messages?live=run`.
 */
import type { ApprovalDecision, AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import {
  isEventMessage,
  isHookContinue,
  isHookInput,
  isModelMessage,
  parseUserSteeringText,
  partialText,
} from "@prismshadow/penguin-core";

import type { MessagesResponse } from "@prismshadow/penguin-server/api";
import type { GoalServerEvent, SseFrame, Messages } from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  denyActivePrompt,
  ServerClient,
  humanizeTokens,
} from "@prismshadow/penguin-server/cli";

import type { StreamRenderer } from "./render.js";
import { dim } from "./render.js";
import {
  advanceLifecycleState,
  approvalIdentityKey,
  buildStateFromRecords,
  capturePrePostAnchor,
  completedPostMessages,
  createTaskWatchState,
  evaluateTaskRecords,
  finalizeWatchState,
  hydrateLiveRunRecords,
  isAnyMainUserMessage,
  isMainDeliveredSteering,
  isPlainMainUserText,
  messagesAfterPreAnchor,
  observeTaskRecord,
  parseEventId,
  partialStartSlotKey,
  raceDeadline,
  recordEnvelopeDigest,
  recordEnvelopeKey,
  recoverGoalOutcome,
  requestBounded,
  sliceTargetRunRecords,
  unseenSuffixAfter,
  type GoalOutcome,
  type PrePostHistoryAnchor,
  type TaskFailure,
  type WatchTaskResult,
} from "./task-records.js";

export {
  approvalIdentityKey,
  capturePrePostAnchor,
  completedPostMessages,
  evaluateTaskRecords,
  hydrateLiveRunRecords,
  isMainDeliveredSteering,
  isPlainMainUserText,
  messagesAfterPreAnchor,
  raceDeadline,
  recordEnvelopeKey,
  recoverGoalOutcome,
  requestBounded,
  sliceTargetRunRecords,
  unseenSuffixAfter,
  type GoalOutcome,
  type PrePostHistoryAnchor,
  type TaskFailure,
  type WatchTaskResult,
};

/** Server events the watcher understands (structural subset of the server's ServerEvent union). */
export interface ServerEventFrame {
  type: string;
  state?: "idle" | "running" | "compacting";
  queued?: number;
  pendingFollowUps?: Array<{ id: string; text?: string }>;
  pendingSteering?: Array<{ id: string; text?: string }>;
  returnedSteering?: Array<{ id: string; text?: string }>;
  contextWindow?: number | string;
  toolCall?: AmspRecord<ToolCallPayload>;
  origin?: string[];
}

type GoalFinishedEvent = Extract<GoalServerEvent, { type: "goal_finished" }>;

/** Pre-POST state drained from a `SessionStream` right before submitting a Task or input. */
export interface PrePostSnapshot {
  state: "idle" | "running" | "compacting";
  followUpIds: ReadonlySet<string>;
  steeringIds: ReadonlySet<string>;
  pendingSteeringTexts: string[];
  pendingSteeringItems: Array<{ id: string; text: string }>;
  postCursorDeliveredSteerTexts: string[];
  inCompaction: boolean;
  taskLifecycle: "none" | "open" | "closed";
  pendingApprovals: ServerEventFrame[];
}

function approvalEventKey(ev: ServerEventFrame): string | null {
  if (ev.toolCall === undefined) return null;
  const origin = ev.origin ?? ev.toolCall.origin;
  return approvalIdentityKey(origin, ev.toolCall.payload.tool_call_id);
}

function matchingNewFollowUps(
  pendingFollowUps: ReadonlyArray<{ id: string; text?: string }>,
  knownBeforeIds: ReadonlySet<string>,
  queuedText?: string,
): Array<{ id: string; text?: string }> {
  const candidates = pendingFollowUps.filter((f) => !knownBeforeIds.has(f.id));
  if (candidates.length === 0) return [];
  if (queuedText !== undefined) {
    return candidates.filter((f) => f.text === queuedText);
  }
  return candidates;
}

function eventReachedCursor(
  frameId: string | undefined,
  cursor: { epoch: string; seq: number } | null,
): boolean {
  if (cursor === null) return true;
  if (frameId === undefined) return false;
  const parsed = parseEventId(frameId);
  if (parsed === null || parsed.epoch !== cursor.epoch) return true;
  return parsed.seq >= cursor.seq;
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
  private readonly queue: SseFrame[] = [];
  private pumping = false;
  private pumpError: unknown = null;
  private waiter: (() => void) | null = null;
  private latestState: "idle" | "running" | "compacting" = "idle";
  private latestFollowUpIds = new Set<string>();
  private latestSteeringIds = new Set<string>();
  private latestSteeringTexts: string[] = [];
  private latestPendingSteering: Array<{ id: string; text: string }> = [];
  private preLifecycle: { inCompaction: boolean; taskLifecycle: "none" | "open" | "closed" } = {
    inCompaction: false,
    taskLifecycle: "none",
  };
  private preApprovals: ServerEventFrame[] = [];

  private static readonly MAX_RECONNECTS = 5;

  constructor(
    private readonly client: ServerClient,
    private readonly sessionId: string,
    private readonly t: Messages,
  ) {}

  get isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    this.closed = true;
    this.abort.abort();
    this.queue.length = 0;
    this.wake();
  }

  private wake(): void {
    const w = this.waiter;
    if (w !== null) {
      this.waiter = null;
      w();
    }
  }

  private ensurePump(): void {
    if (this.pumping || this.closed) return;
    this.pumping = true;
    void this.pump();
  }

  private async pump(): Promise<void> {
    try {
      while (!this.closed) {
        if (this.iterator === null) {
          this.iterator = this.client.sse(
            `/api/sessions/${encodeURIComponent(this.sessionId)}/stream`,
            {
              ...(this.lastEventId !== undefined ? { lastEventId: this.lastEventId } : {}),
              signal: this.abort.signal,
            },
          );
        }
        try {
          const { done, value } = await this.iterator.next();
          if (done) {
            this.iterator = null;
            await this.backoff();
            continue;
          }
          this.attempts = 0;
          if (value.id !== undefined) this.lastEventId = value.id;
          this.queue.push(value);
          this.wake();
        } catch (err) {
          if (this.closed) return;
          this.iterator = null;
          await this.backoff(err);
        }
      }
    } catch (fatal) {
      if (!this.closed) {
        this.pumpError = fatal;
        this.wake();
      }
    } finally {
      this.pumping = false;
      this.wake();
    }
  }

  skipThrough(cursor: string): void {
    this.through = parseEventId(cursor);
  }

  private isCoveredPayload(frame: SseFrame): boolean {
    if (frame.event === undefined) return true;
    if (frame.event !== "server_event") return false;
    return (JSON.parse(frame.data) as { type?: string }).type === "task_state";
  }

  /** Consumes coverage state for a frame shifted/spliced out of `this.queue`. */
  private covered(frame: SseFrame): boolean {
    if (this.through === null || frame.id === undefined) return false;
    const id = parseEventId(frame.id);
    if (id === null || id.epoch !== this.through.epoch) return false;
    if (id.seq > this.through.seq) {
      this.through = null;
      return false;
    }
    return this.isCoveredPayload(frame);
  }

  private trackTaskState(ev: ServerEventFrame): void {
    if (ev.type === "task_state" && ev.state !== undefined) {
      this.latestState = ev.state;
      this.latestFollowUpIds = new Set((ev.pendingFollowUps ?? []).map((f) => f.id));
      for (const s of ev.pendingSteering ?? []) this.latestSteeringIds.add(s.id);
      for (const s of ev.returnedSteering ?? []) this.latestSteeringIds.add(s.id);
      this.latestPendingSteering = (ev.pendingSteering ?? [])
        .filter(
          (s): s is { id: string; text: string } =>
            typeof s.id === "string" && typeof s.text === "string",
        )
        .map((s) => ({ id: s.id, text: s.text }));
      this.latestSteeringTexts = this.latestPendingSteering.map((s) => s.text);
      if (ev.state === "idle") {
        this.preLifecycle.inCompaction = false;
        this.preLifecycle.taskLifecycle = "none";
        // Parent task idle denies only main-session approvals; child approvals stay pending.
        this.preApprovals = this.preApprovals.filter((a) => {
          const origin = a.origin ?? a.toolCall?.origin;
          return (origin?.length ?? 0) > 0;
        });
      }
    } else if (ev.type === "approval_request") {
      const key = approvalEventKey(ev);
      if (key !== null && !this.preApprovals.some((a) => approvalEventKey(a) === key)) {
        this.preApprovals.push(ev);
      }
    }
  }

  /** The next frame, reconnecting through connection drops; null once closed. */
  async next(): Promise<SseFrame | null> {
    this.ensurePump();
    for (;;) {
      while (this.queue.length > 0) {
        const frame = this.queue.shift()!;
        if (this.covered(frame)) continue;
        if (frame.event === "server_event") {
          this.trackTaskState(JSON.parse(frame.data) as ServerEventFrame);
        } else if (frame.event === undefined) {
          const msg = JSON.parse(frame.data) as AmspRecord;
          advanceLifecycleState(this.preLifecycle, msg);
          if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
            const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
            if (decidedId !== undefined) {
              const key = approvalIdentityKey(msg.origin, decidedId);
              this.preApprovals = this.preApprovals.filter((a) => approvalEventKey(a) !== key);
            }
          }
        }
        return frame;
      }
      if (this.closed) return null;
      if (this.pumpError !== null) {
        const err = this.pumpError;
        this.pumpError = null;
        throw err;
      }
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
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

  async waitReady(): Promise<"idle" | "running" | "compacting"> {
    for (;;) {
      const frame = await this.next();
      if (frame === null) throw new Error(this.t.client.streamLost("closed before ready"));
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state" && ev.state !== undefined) return ev.state;
    }
  }

  private async flushReadable(): Promise<void> {
    for (let spin = 0; spin < 64; spin++) {
      const before = this.queue.length;
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      if (this.queue.length === before) break;
    }
  }

  async drainBeforePost(afterLiveCursor?: string): Promise<PrePostSnapshot> {
    await this.flushReadable();
    const cursorParsed = afterLiveCursor !== undefined ? parseEventId(afterLiveCursor) : null;
    const postCursorDeliveredSteerTexts: string[] = [];
    for (const frame of this.queue.splice(0)) {
      if (this.covered(frame)) continue;
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        if (ev.type === "task_state" && ev.state === "idle") {
          postCursorDeliveredSteerTexts.length = 0;
        }
        this.trackTaskState(ev);
      } else if (frame.event === undefined) {
        const msg = JSON.parse(frame.data) as AmspRecord;
        advanceLifecycleState(this.preLifecycle, msg);
        if (cursorParsed !== null && frame.id !== undefined && isMainDeliveredSteering(msg)) {
          const parsedId = parseEventId(frame.id);
          if (
            parsedId !== null &&
            parsedId.epoch === cursorParsed.epoch &&
            parsedId.seq > cursorParsed.seq
          ) {
            const steered = parseUserSteeringText((msg.payload as { text: string }).text);
            if (steered !== null) postCursorDeliveredSteerTexts.push(steered);
          }
        }
        if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
          const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
          if (decidedId !== undefined) {
            const key = approvalIdentityKey(msg.origin, decidedId);
            this.preApprovals = this.preApprovals.filter((a) => approvalEventKey(a) !== key);
          }
        }
      }
    }
    const pendingApprovals =
      this.latestState === "idle"
        ? this.preApprovals.filter((a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0)
        : [...this.preApprovals];
    this.preApprovals = [];
    return {
      state: this.latestState,
      followUpIds: new Set(this.latestFollowUpIds),
      steeringIds: new Set(this.latestSteeringIds),
      pendingSteeringTexts: [...this.latestSteeringTexts],
      pendingSteeringItems: this.latestPendingSteering.map((s) => ({ ...s })),
      postCursorDeliveredSteerTexts,
      inCompaction: this.preLifecycle.inCompaction,
      taskLifecycle: this.preLifecycle.taskLifecycle,
      pendingApprovals,
    };
  }

  /** Pure non-mutating check whether a buffered frame in `this.queue` would be skipped by `this.through`. */
  private isBufferedFrameCovered(frame: SseFrame, pastThrough: { value: boolean }): boolean {
    if (pastThrough.value || this.through === null || frame.id === undefined) return false;
    const id = parseEventId(frame.id);
    if (id === null || id.epoch !== this.through.epoch) return false;
    if (id.seq > this.through.seq) {
      pastThrough.value = true;
      return false;
    }
    return this.isCoveredPayload(frame);
  }

  /** Whether buffered SSE frames already contain a concluding `task_state: idle` (side-effect free). */
  hasBufferedIdle(): boolean {
    const pastThrough = { value: false };
    for (const frame of this.queue) {
      if (this.isBufferedFrameCovered(frame, pastThrough)) continue;
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state" && ev.state === "idle") return true;
    }
    return false;
  }

  /** Whether buffered SSE frames contain any `task_state` frame (side-effect free). */
  hasBufferedTaskState(): boolean {
    const pastThrough = { value: false };
    for (const frame of this.queue) {
      if (this.isBufferedFrameCovered(frame, pastThrough)) continue;
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state") return true;
    }
    return false;
  }

  /** Whether buffered frames before the next `running` flip echo `expectedText` as plain user input (side-effect free). */
  peekCurrentRunMatchesInput(expectedText: string | undefined): boolean {
    if (expectedText === undefined) return false;
    const pastThrough = { value: false };
    for (const frame of this.queue) {
      if (this.isBufferedFrameCovered(frame, pastThrough)) continue;
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        if (ev.type === "task_state" && ev.state === "running") break;
        continue;
      }
      if (frame.event !== undefined) continue;
      const msg = JSON.parse(frame.data) as AmspRecord;
      if (isPlainMainUserText(msg, expectedText)) return true;
    }
    return false;
  }

  async advanceAfterDirectStart(
    expectedInputText?: string,
    existingSession = false,
    initialApprovals: readonly ServerEventFrame[] = [],
  ): Promise<{
    consumedRunning: boolean;
    alreadyEnded: boolean;
    state: "idle" | "running" | "compacting";
    pendingApprovals: ServerEventFrame[];
  }> {
    await this.flushReadable();
    let approvals = [...initialApprovals];
    for (const frame of this.queue) {
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "resync_required") {
        return {
          consumedRunning: false,
          alreadyEnded: false,
          state: this.latestState,
          pendingApprovals: approvals,
        };
      }
    }

    const consumePrefix = (count: number): void => {
      for (const frame of this.queue.splice(0, count)) {
        if (frame.event === "server_event") {
          const ev = JSON.parse(frame.data) as ServerEventFrame;
          this.trackTaskState(ev);
          if (ev.type === "task_state" && ev.state === "idle") {
            approvals = approvals.filter(
              (a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0,
            );
          } else if (ev.type === "approval_request") {
            const key = approvalEventKey(ev);
            if (key !== null && !approvals.some((a) => approvalEventKey(a) === key)) {
              approvals.push(ev);
            }
          }
        } else if (frame.event === undefined) {
          const msg = JSON.parse(frame.data) as AmspRecord;
          advanceLifecycleState(this.preLifecycle, msg);
          if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
            const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
            if (decidedId !== undefined) {
              const key = approvalIdentityKey(msg.origin, decidedId);
              approvals = approvals.filter((a) => approvalEventKey(a) !== key);
            }
          }
        }
      }
    };

    // Only `idle -> running` transitions start a new direct Task; mid-run `running` rebroadcasts
    // belong to the already-active run and must never be mistaken for a new candidate start.
    const runningIndices: number[] = [];
    let scanState: "idle" | "running" | "compacting" = this.latestState;
    let lastPredecessorIdleIdx = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const frame = this.queue[i]!;
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type !== "task_state" || ev.state === undefined) continue;
      if (ev.state === "running" && scanState === "idle") {
        runningIndices.push(i);
      } else if (ev.state === "idle" && runningIndices.length === 0) {
        lastPredecessorIdleIdx = i;
      }
      scanState = ev.state;
    }
    if (runningIndices.length === 0) {
      if (lastPredecessorIdleIdx >= 0) {
        consumePrefix(lastPredecessorIdleIdx + 1);
      }
      return {
        consumedRunning: false,
        alreadyEnded: false,
        state: this.latestState,
        pendingApprovals: approvals,
      };
    }

    if (expectedInputText !== undefined) {
      let firstExactIdx = -1;
      let fallbackIdx = -1;
      let mismatchCount = 0;
      for (let k = 0; k < runningIndices.length; k++) {
        const start = runningIndices[k]!;
        const end = runningIndices[k + 1] ?? this.queue.length;
        const userTexts: string[] = [];
        let sawAnyUser = false;
        let sawTaskBegin = false;
        let sawPostInputBoundary = false;
        let sawIdleInSpan = false;

        for (let j = start + 1; j < end; j++) {
          const f = this.queue[j]!;
          if (f.event === "server_event") {
            const ev = JSON.parse(f.data) as ServerEventFrame;
            if (ev.type === "task_state" && ev.state === "idle") sawIdleInSpan = true;
            continue;
          }
          if (f.event !== undefined) continue;
          const m = JSON.parse(f.data) as AmspRecord;
          if (isPlainMainUserText(m)) {
            userTexts.push((m.payload as { text: string }).text);
          }
          if (isAnyMainUserMessage(m)) {
            sawAnyUser = true;
          }
          if ((m.origin?.length ?? 0) === 0 && isEventMessage(m)) {
            const t = m.payload.type;
            if (t === "task_begin") sawTaskBegin = true;
            else if (t === "request_begin" || t === "compaction_begin" || t === "task_end") {
              if (!sawAnyUser) sawPostInputBoundary = true;
            }
          } else if ((m.origin?.length ?? 0) === 0 && isModelMessage(m) && !sawAnyUser) {
            const p = m.payload as { type?: string; role?: string };
            if (p.type === "text" && p.role !== "user") sawPostInputBoundary = true;
          }
        }

        const isEmptyInputTask =
          existingSession &&
          sawTaskBegin &&
          !sawAnyUser &&
          (sawPostInputBoundary || sawIdleInSpan || end < this.queue.length);

        if (userTexts.includes(expectedInputText)) {
          if (firstExactIdx === -1) firstExactIdx = start;
        } else if (userTexts.length > 0 || isEmptyInputTask) {
          mismatchCount += 1;
        } else if (fallbackIdx === -1) {
          fallbackIdx = start;
        }
      }
      const chosenIdx = firstExactIdx >= 0 ? firstExactIdx : fallbackIdx;
      if (chosenIdx === -1 && mismatchCount > 0) {
        consumePrefix(this.queue.length);
        return {
          consumedRunning: false,
          alreadyEnded: false,
          state: this.latestState,
          pendingApprovals: approvals,
        };
      }
      if (chosenIdx >= 0) {
        consumePrefix(chosenIdx + 1);
        return {
          consumedRunning: true,
          alreadyEnded: this.hasBufferedIdle(),
          state: "running",
          pendingApprovals: approvals,
        };
      }
    }

    const firstIdx = runningIndices[0]!;
    consumePrefix(firstIdx + 1);
    return {
      consumedRunning: true,
      alreadyEnded: this.hasBufferedIdle(),
      state: "running",
      pendingApprovals: approvals,
    };
  }

  async advanceAfterSteer(
    pre: PrePostSnapshot,
    steeredText: string,
  ): Promise<{
    sawRunning: boolean;
    alreadyEnded: boolean;
    crossedIdleBoundary: boolean;
    sawSteeringProtocol: boolean;
    sawReturnedSteering: boolean;
    consumedSteerDeliveries: number;
    remainingPrePendingSteerIds: Set<string>;
    inCompaction: boolean;
    taskLifecycle: "none" | "open" | "closed";
    pendingApprovals: ServerEventFrame[];
  }> {
    await this.flushReadable();
    const trimmed = steeredText.trim();
    let steerAckIdx = -1;
    let deliveredIdx = -1;
    let returnedIdleIdx = -1;

    for (let i = 0; i < this.queue.length; i++) {
      const frame = this.queue[i]!;
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        if (ev.type === "task_state") {
          const hasPending = Boolean(
            ev.pendingSteering?.some(
              (s) => !pre.steeringIds.has(s.id) && (s.text === steeredText || s.text === trimmed),
            ),
          );
          if (steerAckIdx === -1 && hasPending) {
            steerAckIdx = i;
          }
          if (
            returnedIdleIdx === -1 &&
            ev.state === "idle" &&
            ev.returnedSteering?.some(
              (s) => !pre.steeringIds.has(s.id) && (s.text === steeredText || s.text === trimmed),
            )
          ) {
            returnedIdleIdx = i;
          }
        }
      } else if (frame.event === undefined && deliveredIdx === -1) {
        const m = JSON.parse(frame.data) as AmspRecord;
        if (isMainDeliveredSteering(m, steeredText)) {
          deliveredIdx = i;
        }
      }
    }

    let cutCount = 0;
    let sawRunning = pre.state === "running";
    const sawSteeringProtocol = steerAckIdx >= 0 || deliveredIdx >= 0 || returnedIdleIdx >= 0;
    const sawReturnedSteering = returnedIdleIdx >= 0;

    if (steerAckIdx >= 0) {
      cutCount = steerAckIdx + 1;
      sawRunning = true;
    } else if (deliveredIdx >= 0) {
      cutCount = deliveredIdx;
      sawRunning = true;
    } else if (returnedIdleIdx >= 0) {
      cutCount = returnedIdleIdx;
      sawRunning = true;
    } else {
      let firstIdleIdx = -1;
      let lastIdleIdx = -1;
      let lastRunningIdx = -1;
      let firstRunningIdx = -1;
      for (let i = 0; i < this.queue.length; i++) {
        const frame = this.queue[i]!;
        if (frame.event !== "server_event") continue;
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        if (ev.type !== "task_state" || ev.state === undefined) continue;
        if (ev.state === "idle") {
          if (firstIdleIdx === -1) firstIdleIdx = i;
          lastIdleIdx = i;
        }
        if (ev.state === "running") {
          if (firstRunningIdx === -1) firstRunningIdx = i;
          lastRunningIdx = i;
        }
      }
      if (pre.state === "idle" && firstRunningIdx >= 0) {
        cutCount = firstRunningIdx + 1;
        sawRunning = true;
      } else if (
        lastRunningIdx >= 0 &&
        (lastRunningIdx > lastIdleIdx || (firstIdleIdx >= 0 && firstIdleIdx < lastRunningIdx))
      ) {
        cutCount = lastRunningIdx + 1;
        sawRunning = true;
      }
    }

    const lifecycle = {
      inCompaction: pre.inCompaction,
      taskLifecycle: pre.taskLifecycle,
    };
    let crossedIdleBoundary = pre.state === "idle";
    let approvals = [...pre.pendingApprovals];
    let consumedSteerDeliveries = 0;
    let remainingPrePendingSteerIds = new Set(
      pre.pendingSteeringItems
        .filter((s) => s.text === steeredText || s.text.trim() === trimmed)
        .map((s) => s.id),
    );
    let deliveriesSinceLastState = 0;
    for (const frame of this.queue.splice(0, cutCount)) {
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        this.trackTaskState(ev);
        if (ev.type === "task_state") {
          if (ev.state === "idle") {
            crossedIdleBoundary = true;
            lifecycle.inCompaction = false;
            lifecycle.taskLifecycle = "none";
            consumedSteerDeliveries = 0;
            remainingPrePendingSteerIds.clear();
            deliveriesSinceLastState = 0;
            approvals = approvals.filter(
              (a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0,
            );
          } else if (remainingPrePendingSteerIds.size > 0) {
            const presentIds = new Set((ev.pendingSteering ?? []).map((s) => s.id));
            const nextRemaining = new Set<string>();
            for (const id of remainingPrePendingSteerIds) {
              if (presentIds.has(id)) nextRemaining.add(id);
            }
            remainingPrePendingSteerIds = nextRemaining;
            deliveriesSinceLastState = 0;
          }
        } else if (ev.type === "approval_request") {
          const key = approvalEventKey(ev);
          if (key !== null && !approvals.some((a) => approvalEventKey(a) === key)) {
            approvals.push(ev);
          }
        }
      } else if (frame.event === undefined) {
        const msg = JSON.parse(frame.data) as AmspRecord;
        advanceLifecycleState(lifecycle, msg);
        if (isMainDeliveredSteering(msg, steeredText)) {
          consumedSteerDeliveries += 1;
          deliveriesSinceLastState += 1;
          void deliveriesSinceLastState;
        }
        if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
          const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
          if (decidedId !== undefined) {
            const key = approvalIdentityKey(msg.origin, decidedId);
            approvals = approvals.filter((a) => approvalEventKey(a) !== key);
          }
        }
      }
    }
    return {
      sawRunning,
      alreadyEnded: returnedIdleIdx >= 0 || this.hasBufferedIdle(),
      crossedIdleBoundary,
      sawSteeringProtocol,
      sawReturnedSteering,
      consumedSteerDeliveries,
      remainingPrePendingSteerIds,
      inCompaction: lifecycle.inCompaction,
      taskLifecycle: lifecycle.taskLifecycle,
      pendingApprovals: approvals,
    };
  }

  /** Collects newly observed follow-up IDs matching `queuedText` across buffered frames up to `cursor`. */
  collectBufferedNewFollowUpIdsUpTo(
    knownBeforeIds: ReadonlySet<string>,
    queuedText: string | undefined,
    cursor: { epoch: string; seq: number } | null,
  ): { ids: Set<string>; reachedCursor: boolean } {
    const ids = new Set<string>();
    let reachedCursor = cursor === null;
    for (const frame of this.queue) {
      if (cursor !== null && frame.id !== undefined) {
        const parsed = parseEventId(frame.id);
        if (parsed !== null && parsed.epoch === cursor.epoch && parsed.seq > cursor.seq) {
          reachedCursor = true;
          break;
        }
        if (eventReachedCursor(frame.id, cursor)) {
          reachedCursor = true;
        }
      }
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type !== "task_state" || !ev.pendingFollowUps?.length) continue;
      for (const m of matchingNewFollowUps(ev.pendingFollowUps, knownBeforeIds, queuedText)) {
        ids.add(m.id);
      }
    }
    return { ids, reachedCursor };
  }

  /** Whether buffered SSE frames contain a later `task_state` with queued work or `running`. */
  hasBufferedQueuedOrRunningWork(): boolean {
    for (const frame of this.queue) {
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type !== "task_state") continue;
      if (
        ev.state === "running" ||
        (ev.queued ?? 0) > 0 ||
        (ev.pendingFollowUps?.length ?? 0) > 0
      ) {
        return true;
      }
    }
    return false;
  }
}

export interface RecoveredRunSlice {
  records: AmspRecord[];
  tailCount: number;
}

export interface WatchTaskOptions {
  client: ServerClient;
  sessionId: string;
  t: Messages;
  renderer?: StreamRenderer;
  approvalPrompt?: (tc: AmspRecord<ToolCallPayload>) => Promise<ApprovalDecision>;
  /** Keeps open child (`origin` non-empty) approval prompts alive when parent `watchTask` reaches `idle` (`chat`). */
  keepChildApprovalsOnIdle?: boolean;
  goal?: { out: { write(text: string): unknown } };
  onAssistantText?: (text: string) => void;
  onResetAssistantText?: (texts: string[]) => void;
  onRecoveredRecords?: (recovered: RecoveredRunSlice) => void;
  initialInCompaction?: boolean;
  initialTaskLifecycle?: "none" | "open" | "closed";
  existingSession?: boolean;
  preAnchor?: PrePostHistoryAnchor;
  anchorFailed?: boolean;
  wasQueued?: boolean;
  expectedInputText?: string;
  afterSteeringText?: string;
  /** Minimum total occurrences of `[user_steering]` matching `afterSteeringText` required to count as OUR delivered steer. */
  minSteeringCount?: number;
  /** Floor count (`alreadyDeliveredBeforePost + 1`) used when a pre-existing pending steer is withdrawn before delivery. */
  minDeliveredSteeringCount?: number;
  initialDeliveredSteeringCount?: number;
  prePendingSteeringIds?: ReadonlySet<string>;
  initialSteeringIds?: ReadonlySet<string>;
  initialSawSteeringProtocol?: boolean;
  initialSawReturnedSteering?: boolean;
  seedRecords?: readonly AmspRecord[];
  seedOmitted?: number;
  seedRenderedToStream?: boolean;
  seedCollectText?: boolean;
  initialApprovals?: readonly ServerEventFrame[];
  initialResyncError?: TaskFailure;
  interruptSignal?: AbortSignal;
  onAbortConfirmed?: () => void;
  deadlineMs?: number;
}

function createApprovalRunner(opts: {
  client?: ServerClient;
  sessionId?: string;
  t?: Messages;
  renderer?: StreamRenderer;
  approvalPrompt?: (tc: AmspRecord<ToolCallPayload>) => Promise<ApprovalDecision>;
  getDeadlineMs?: () => number | undefined;
  isStreamClosed?: () => boolean;
}) {
  let promptChain: Promise<unknown> = Promise.resolve();
  let detachedAll = false;
  let detachedMainOnly = false;
  let activeKey: string | null = null;
  let activeIsChild = false;
  const activeOrDecidedKeys = new Set<string>();
  const decidedKeys = new Set<string>();
  const cancelledKeys = new Set<string>();
  const inFlightPostAbort = new AbortController();

  const isDetachedFor = (isChild: boolean): boolean =>
    detachedAll || opts.isStreamClosed?.() === true || (detachedMainOnly && !isChild);

  return {
    enqueue(ev: ServerEventFrame): void {
      const tc = ev.toolCall;
      if (
        tc === undefined ||
        opts.approvalPrompt === undefined ||
        opts.client === undefined ||
        opts.sessionId === undefined
      ) {
        return;
      }
      const origin = ev.origin ?? tc.origin;
      const isChild = (origin?.length ?? 0) > 0;
      const callId = tc.payload.tool_call_id;
      const key = approvalIdentityKey(origin, callId);
      if (activeOrDecidedKeys.has(key) || cancelledKeys.has(key)) return;
      activeOrDecidedKeys.add(key);
      const prompt = opts.approvalPrompt;
      const client = opts.client;
      const encSessionId = encodeURIComponent(opts.sessionId);
      const run = async (): Promise<void> => {
        if (isDetachedFor(isChild) || cancelledKeys.has(key)) {
          activeOrDecidedKeys.delete(key);
          return;
        }
        let decision: ApprovalDecision = "deny";
        activeKey = key;
        activeIsChild = isChild;
        opts.renderer?.beginUserPrompt(tc);
        try {
          decision = await prompt(tc);
        } finally {
          activeKey = null;
          activeIsChild = false;
          if (!isDetachedFor(isChild) && !cancelledKeys.has(key)) {
            opts.renderer?.noteApprovalDecision(tc, decision);
          }
          opts.renderer?.endUserPrompt();
        }
        if (isDetachedFor(isChild) || cancelledKeys.has(key)) {
          activeOrDecidedKeys.delete(key);
          return;
        }
        const apiPath = `/api/sessions/${encSessionId}/approvals/${encodeURIComponent(callId)}`;
        decidedKeys.add(key);
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const raced = await requestBounded(
              client,
              "POST",
              apiPath,
              { decision },
              {
                ...(opts.getDeadlineMs?.() !== undefined
                  ? { deadlineMs: opts.getDeadlineMs()! }
                  : {}),
                interruptSignal: inFlightPostAbort.signal,
              },
            );
            if (raced.timedOut || raced.interrupted) {
              activeOrDecidedKeys.delete(key);
              return;
            }
            return;
          } catch (err) {
            if (
              err instanceof ApiError &&
              (err.status === 400 || err.status === 404 || err.status === 409)
            ) {
              return;
            }
            if (attempt === 0 && !isDetachedFor(isChild) && !cancelledKeys.has(key)) {
              const waitRaced = await raceDeadline(
                new Promise<void>((r) => setTimeout(r, 150)),
                opts.getDeadlineMs?.(),
                { interruptSignal: inFlightPostAbort.signal },
              );
              if (waitRaced.timedOut || waitRaced.interrupted) {
                activeOrDecidedKeys.delete(key);
                return;
              }
              continue;
            }
            activeOrDecidedKeys.delete(key);
            const msg = err instanceof Error ? err.message : String(err);
            const formatted = opts.t ? opts.t.error(msg) : `Error: ${msg}`;
            if (opts.renderer) opts.renderer.printLine(formatted);
            else process.stderr.write(`${formatted}\n`);
            return;
          }
        }
      };
      promptChain = promptChain.then(run, run);
    },
    hasDecided(key: string): boolean {
      return decidedKeys.has(key) || cancelledKeys.has(key);
    },
    cancelApproval(origin: readonly string[] | undefined, callId: string): void {
      const key = approvalIdentityKey(origin, callId);
      cancelledKeys.add(key);
      if (activeKey === key) denyActivePrompt();
    },
    detach(onlyMain = false, cancelInFlight = false): void {
      if (onlyMain) {
        detachedMainOnly = true;
        if (activeKey !== null && !activeIsChild) denyActivePrompt();
      } else {
        detachedAll = true;
        if (activeKey !== null) denyActivePrompt();
      }
      if (cancelInFlight) {
        inFlightPostAbort.abort();
      }
    },
    async settle(deadlineMs?: number, skipWait = false): Promise<void> {
      if (skipWait) {
        await Promise.resolve();
        return;
      }
      await raceDeadline(
        promptChain.catch(() => undefined),
        deadlineMs,
      );
    },
  };
}

/**
 * One frame, racing the soft-yield deadline (and optional `interruptSignal`). Shared by
 * `watchTask`, `waitForTaskStart`, and `logs -f`.
 */
export function nextFrameOrDeadline(
  stream: SessionStream,
  deadlineMs: number | undefined,
): Promise<SseFrame | null | "timeout">;
export function nextFrameOrDeadline(
  stream: SessionStream,
  deadlineMs: number | undefined,
  interruptSignal: AbortSignal | undefined,
): Promise<SseFrame | null | "timeout" | "interrupted">;
export async function nextFrameOrDeadline(
  stream: SessionStream,
  deadlineMs: number | undefined,
  interruptSignal?: AbortSignal,
): Promise<SseFrame | null | "timeout" | "interrupted"> {
  const raced = await raceDeadline(stream.next(), deadlineMs, {
    ...(interruptSignal !== undefined ? { interruptSignal } : {}),
  });
  if (raced.interrupted) return "interrupted";
  return raced.timedOut ? "timeout" : raced.value;
}

export type WaitForTaskStartResult =
  | {
      status: "started";
      alreadyEnded?: boolean;
      seedRecords?: AmspRecord[];
      seedOmitted?: number;
      pendingApprovals?: ServerEventFrame[];
      resyncError?: TaskFailure;
      finished?: { result: WatchTaskResult; texts: string[]; records: AmspRecord[] };
    }
  | { status: "ambiguous" }
  | { status: "cancelled" }
  | { status: "timeout"; dueToInterruptRecallTimeout?: boolean };

async function fetchMessagesWithRetry(
  client: ServerClient,
  sessionId: string,
  deadlineMs: number | undefined,
): Promise<
  | { kind: "ok"; res: MessagesResponse }
  | { kind: "timeout" }
  | { kind: "error"; failure: TaskFailure }
> {
  const encId = encodeURIComponent(sessionId);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raced = await requestBounded<MessagesResponse>(
        client,
        "GET",
        `/api/sessions/${encId}/messages?live=run`,
        undefined,
        { ...(deadlineMs !== undefined ? { deadlineMs } : {}) },
      );
      if (raced.timedOut || raced.interrupted) return { kind: "timeout" };
      return { kind: "ok", res: raced.value };
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        const waitRaced = await raceDeadline(
          new Promise<void>((r) => setTimeout(r, 150)),
          deadlineMs,
        );
        if (waitRaced.timedOut || waitRaced.interrupted) return { kind: "timeout" };
      }
    }
  }
  return {
    kind: "error",
    failure: {
      code: lastErr instanceof ApiError ? lastErr.code : "resync_failed",
      message:
        lastErr instanceof Error ? lastErr.message : String(lastErr ?? "Stream resync failed."),
    },
  };
}

async function probeFreshTaskStateSnapshot(
  client: ServerClient,
  sessionId: string,
  deadlineMs: number | undefined,
): Promise<{ frame: SseFrame; ev: ServerEventFrame } | null> {
  const abort = new AbortController();
  const iter = client.sse(`/api/sessions/${encodeURIComponent(sessionId)}/stream`, {
    signal: abort.signal,
  });
  try {
    const capMs =
      deadlineMs !== undefined ? Math.min(deadlineMs, Date.now() + 500) : Date.now() + 500;
    for (let i = 0; i < 4; i++) {
      const raced = await raceDeadline(iter.next(), capMs, {
        onCancel: () => abort.abort(),
      });
      if (raced.timedOut || raced.interrupted || raced.value.done) return null;
      const frame = raced.value.value;
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "task_state") return { frame, ev };
    }
    return null;
  } catch {
    return null;
  } finally {
    abort.abort();
    void iter.return(undefined).catch(() => undefined);
  }
}

export async function waitForTaskStart(
  stream: SessionStream,
  opts: {
    initialState: "idle" | "running" | "compacting";
    queued: boolean;
    existingSession?: boolean;
    preAnchor?: PrePostHistoryAnchor;
    anchorFailed?: boolean;
    postCursor?: string;
    postCursorUnconfirmed?: boolean;
    interruptSignal?: AbortSignal;
    initialFollowUpIds?: ReadonlySet<string>;
    queuedText?: string;
    expectedInputText?: string;
    onQueuedId?: (id: string) => void;
    onAmbiguousQueue?: () => void;
    onUnconfirmedQueue?: () => void;
    onLegacyQueueWithoutIds?: () => void;
    initialApprovals?: readonly ServerEventFrame[];
    client?: ServerClient;
    sessionId?: string;
    t?: Messages;
    renderer?: StreamRenderer;
    approvalPrompt?: (tc: AmspRecord<ToolCallPayload>) => Promise<ApprovalDecision>;
    deadlineMs?: number;
  },
): Promise<WaitForTaskStartResult> {
  if (!opts.queued) {
    const direct = await stream.advanceAfterDirectStart(
      opts.expectedInputText,
      opts.existingSession === true,
      opts.initialApprovals ?? [],
    );
    if (direct.consumedRunning) {
      return {
        status: "started",
        alreadyEnded: direct.alreadyEnded,
        pendingApprovals: direct.pendingApprovals,
      };
    }
    let carriedApprovals = [...direct.pendingApprovals];
    let pendingResyncError: TaskFailure | undefined;
    let phase: "wait_idle" | "wait_running" =
      direct.state === "idle" ? "wait_running" : "wait_idle";

    const tryDirectResync = async (): Promise<WaitForTaskStartResult | "continue"> => {
      if (!opts.client || !opts.sessionId) return "continue";
      const fetched = await fetchMessagesWithRetry(opts.client, opts.sessionId, opts.deadlineMs);
      if (fetched.kind === "timeout") return { status: "timeout" };
      if (fetched.kind === "error") {
        pendingResyncError = fetched.failure;
        return "continue";
      }
      pendingResyncError = undefined;
      const res = fetched.res;
      if (res.live?.records !== undefined) {
        const allMessages = res.messages as unknown as AmspRecord[];
        const completedPost = completedPostMessages(allMessages, opts.preAnchor, false);
        const completedHasOurs =
          opts.anchorFailed !== true &&
          opts.expectedInputText !== undefined &&
          completedPost.some((m) => isPlainMainUserText(m, opts.expectedInputText));
        const liveHasOurs =
          opts.expectedInputText !== undefined &&
          res.live.records.some((m) => isPlainMainUserText(m, opts.expectedInputText));
        const liveHasOtherInput =
          opts.expectedInputText !== undefined &&
          ((res.live.records.some((m) => isPlainMainUserText(m)) && !liveHasOurs) ||
            (opts.existingSession === true &&
              res.live.records.some(
                (m) =>
                  (m.origin?.length ?? 0) === 0 &&
                  isEventMessage(m) &&
                  m.payload.type === "task_begin",
              ) &&
              !res.live.records.some(isAnyMainUserMessage) &&
              res.live.records.some(
                (m) =>
                  (m.origin?.length ?? 0) === 0 &&
                  isEventMessage(m) &&
                  (m.payload.type === "request_begin" || m.payload.type === "task_end"),
              )));

        if (
          res.live.status === "running" &&
          !completedHasOurs &&
          (liveHasOurs || !liveHasOtherInput)
        ) {
          const hydrated = await hydrateLiveRunRecords(opts.client, opts.sessionId, res.live, {
            ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
            ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
            ...(opts.expectedInputText !== undefined
              ? { expectedInputText: opts.expectedInputText }
              : {}),
            ...(opts.deadlineMs !== undefined ? { deadlineMs: opts.deadlineMs } : {}),
          });
          if (hydrated.timedOut) return { status: "timeout" };
          stream.skipThrough(res.live.cursor);
          return {
            status: "started",
            alreadyEnded: stream.hasBufferedIdle(),
            seedRecords: hydrated.records,
            seedOmitted: hydrated.omitted,
            pendingApprovals: carriedApprovals,
          };
        }
        if (res.live.status === "idle" || completedHasOurs) {
          const target = sliceTargetRunRecords(allMessages, {
            ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
            ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
            preferEarliestAfterAnchor: true,
            ...(opts.expectedInputText !== undefined
              ? {
                  expectedInputText: opts.expectedInputText,
                  allowInputlessFallback: !opts.existingSession,
                }
              : {}),
          });
          const evaluated = evaluateTaskRecords(target, { requireNonEmptyTranscript: true });
          return {
            status: "started",
            alreadyEnded: true,
            finished: {
              result: evaluated.result,
              texts: evaluated.texts,
              records: target,
            },
          };
        }
      }
      return "continue";
    };

    for (;;) {
      const frame = await nextFrameOrDeadline(stream, opts.deadlineMs);
      if (frame === "timeout") return { status: "timeout" };
      if (frame === null) return { status: "cancelled" };
      if (frame.event === undefined) {
        const msg = JSON.parse(frame.data) as AmspRecord;
        if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
          const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
          if (decidedId !== undefined) {
            const key = approvalIdentityKey(msg.origin, decidedId);
            carriedApprovals = carriedApprovals.filter((a) => approvalEventKey(a) !== key);
          }
        }
        continue;
      }
      if (frame.event !== "server_event") continue;
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "approval_request") {
        const key = approvalEventKey(ev);
        if (key !== null && !carriedApprovals.some((a) => approvalEventKey(a) === key)) {
          carriedApprovals.push(ev);
        }
        continue;
      }
      if (ev.type === "resync_required" && opts.client && opts.sessionId) {
        opts.renderer?.printLine(dim(opts.t?.client.streamResynced() ?? ""));
        const recovered = await tryDirectResync();
        if (recovered !== "continue") return recovered;
        continue;
      }
      if (ev.type !== "task_state" || ev.state === undefined) continue;
      if (ev.state === "idle") {
        carriedApprovals = carriedApprovals.filter(
          (a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0,
        );
        if (pendingResyncError !== undefined && !stream.hasBufferedQueuedOrRunningWork()) {
          const retryIdle = await tryDirectResync();
          if (retryIdle !== "continue") return retryIdle;
          if (pendingResyncError !== undefined) {
            return {
              status: "started",
              alreadyEnded: true,
              finished: {
                result: {
                  aborted: false,
                  failed: true,
                  error: pendingResyncError,
                  errorNeedsPrint: true,
                  timedOut: false,
                },
                texts: [],
                records: [],
              },
            };
          }
        }
      }
      if (phase === "wait_idle") {
        if (ev.state === "idle") phase = "wait_running";
        continue;
      }
      if (ev.state === "running") {
        return {
          status: "started",
          alreadyEnded: stream.hasBufferedIdle(),
          pendingApprovals: carriedApprovals,
          ...(pendingResyncError !== undefined ? { resyncError: pendingResyncError } : {}),
        };
      }
      if (ev.state === "compacting") phase = "wait_idle";
    }
  }

  const knownBeforeIds = opts.initialFollowUpIds ?? new Set<string>();
  const postCursorParsed = opts.postCursor !== undefined ? parseEventId(opts.postCursor) : null;
  const seenMatchingIds = new Set<string>();
  let reachedPost = postCursorParsed === null && opts.postCursorUnconfirmed !== true;
  let correlationSettled = opts.postCursorUnconfirmed === true;
  let followUpId: string | undefined;
  let watchCandidateId: string | undefined;
  let ambiguous = false;
  let headAtIdle = false;
  let currentState = opts.initialState;
  let fallbackPhase: "wait_idle" | "wait_running" =
    opts.initialState === "idle" ? "wait_running" : "wait_idle";
  let sawResync = false;
  let resyncBrokeCorrelation = opts.postCursorUnconfirmed === true;
  let queuedResyncError: TaskFailure | undefined;
  let timedOut = false;
  let carriedApprovals = [...(opts.initialApprovals ?? [])];
  if (currentState === "idle") {
    carriedApprovals = carriedApprovals.filter(
      (a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0,
    );
  }
  let interruptRecallDeadlineMs: number | undefined = opts.interruptSignal?.aborted
    ? Date.now() + 2000
    : undefined;

  const effectiveDeadlineMs = (): number | undefined => {
    if (opts.deadlineMs === undefined) return interruptRecallDeadlineMs;
    if (interruptRecallDeadlineMs === undefined) return opts.deadlineMs;
    return Math.min(opts.deadlineMs, interruptRecallDeadlineMs);
  };

  const tryFinalizeCorrelation = (peekBuffered: boolean): void => {
    if (correlationSettled) return;
    if (peekBuffered) {
      const buffered = stream.collectBufferedNewFollowUpIdsUpTo(
        knownBeforeIds,
        opts.queuedText,
        postCursorParsed,
      );
      for (const id of buffered.ids) seenMatchingIds.add(id);
      if (buffered.reachedCursor) reachedPost = true;
    }

    if (seenMatchingIds.size > 1) {
      correlationSettled = true;
      ambiguous = true;
      followUpId = undefined;
      watchCandidateId = undefined;
      opts.onAmbiguousQueue?.();
      return;
    }
    if (seenMatchingIds.size === 1) {
      watchCandidateId = [...seenMatchingIds][0]!;
      if (reachedPost) {
        correlationSettled = true;
        followUpId = watchCandidateId;
        opts.onQueuedId?.(followUpId);
      }
    }
  };

  const probeCorrelationOnInterrupt = async (): Promise<void> => {
    tryFinalizeCorrelation(true);
    if (
      correlationSettled ||
      resyncBrokeCorrelation ||
      sawResync ||
      postCursorParsed === null ||
      reachedPost ||
      seenMatchingIds.size === 0
    ) {
      return;
    }
    if (!opts.client || !opts.sessionId) return;
    const probed = await probeFreshTaskStateSnapshot(
      opts.client,
      opts.sessionId,
      effectiveDeadlineMs(),
    );
    if (probed === null || correlationSettled || resyncBrokeCorrelation || sawResync) return;
    if (seenMatchingIds.size > 0 || !stream.hasBufferedTaskState()) {
      for (const m of matchingNewFollowUps(
        probed.ev.pendingFollowUps ?? [],
        knownBeforeIds,
        opts.queuedText,
      )) {
        seenMatchingIds.add(m.id);
      }
      if (eventReachedCursor(probed.frame.id, postCursorParsed)) {
        reachedPost = true;
      }
      tryFinalizeCorrelation(true);
    }
  };

  const approvals = createApprovalRunner({
    ...(opts.client !== undefined ? { client: opts.client } : {}),
    ...(opts.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
    ...(opts.t !== undefined ? { t: opts.t } : {}),
    ...(opts.renderer !== undefined ? { renderer: opts.renderer } : {}),
    ...(opts.approvalPrompt !== undefined ? { approvalPrompt: opts.approvalPrompt } : {}),
    getDeadlineMs: effectiveDeadlineMs,
    isStreamClosed: () => stream.isClosed,
  });
  if (currentState === "compacting" && opts.initialApprovals) {
    for (const req of opts.initialApprovals) approvals.enqueue(req);
  }
  const remainingQueuedApprovals = (): ServerEventFrame[] =>
    carriedApprovals.filter((a) => {
      const k = approvalEventKey(a);
      return k === null || !approvals.hasDecided(k);
    });
  if (opts.interruptSignal?.aborted) {
    if (resyncBrokeCorrelation) {
      opts.onUnconfirmedQueue?.();
    } else {
      await probeCorrelationOnInterrupt();
    }
  }

  try {
    for (;;) {
      const listenInterrupt =
        interruptRecallDeadlineMs === undefined ? opts.interruptSignal : undefined;
      const frame = await nextFrameOrDeadline(stream, effectiveDeadlineMs(), listenInterrupt);
      if (frame === "interrupted") {
        interruptRecallDeadlineMs = Date.now() + 2000;
        if (resyncBrokeCorrelation) {
          opts.onUnconfirmedQueue?.();
        } else {
          await probeCorrelationOnInterrupt();
        }
        continue;
      }
      if (frame === "timeout") {
        timedOut = true;
        approvals.detach(false, true);
        const dueToRecall =
          interruptRecallDeadlineMs !== undefined &&
          (opts.deadlineMs === undefined || Date.now() < opts.deadlineMs);
        return { status: "timeout", dueToInterruptRecallTimeout: dueToRecall };
      }
      if (frame === null) {
        approvals.detach(false, true);
        return { status: "cancelled" };
      }
      const frameReachedPost = eventReachedCursor(frame.id, postCursorParsed);
      if (frame.event === undefined) {
        if (frameReachedPost) {
          reachedPost = true;
          tryFinalizeCorrelation(false);
        }
        const msg = JSON.parse(frame.data) as AmspRecord;
        if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
          const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
          if (decidedId !== undefined) {
            approvals.cancelApproval(msg.origin, decidedId);
            const key = approvalIdentityKey(msg.origin, decidedId);
            carriedApprovals = carriedApprovals.filter((a) => approvalEventKey(a) !== key);
          }
        }
        continue;
      }
      if (frame.event !== "server_event") {
        if (frameReachedPost) {
          reachedPost = true;
          tryFinalizeCorrelation(false);
        }
        continue;
      }
      const ev = JSON.parse(frame.data) as ServerEventFrame;
      if (ev.type === "approval_request") {
        if (frameReachedPost) {
          reachedPost = true;
          tryFinalizeCorrelation(false);
        }
        const key = approvalEventKey(ev);
        if (currentState === "compacting") {
          approvals.enqueue(ev);
        } else if (key !== null && !carriedApprovals.some((a) => approvalEventKey(a) === key)) {
          carriedApprovals.push(ev);
        }
        continue;
      }
      if (ev.type === "resync_required") {
        // An enqueue missed across `resync_required` cannot be tied to our original POST window:
        // freeze correlation so a post-reconnect snapshot never deletes another caller's item.
        if (!correlationSettled) {
          correlationSettled = true;
          resyncBrokeCorrelation = true;
          followUpId = undefined;
          if (interruptRecallDeadlineMs !== undefined) {
            opts.onUnconfirmedQueue?.();
          }
        }
        sawResync = true;
        if (opts.renderer && opts.t) opts.renderer.printLine(dim(opts.t.client.streamResynced()));
        continue;
      }
      if (ev.type !== "task_state" || ev.state === undefined) {
        if (frameReachedPost) {
          reachedPost = true;
          tryFinalizeCorrelation(false);
        }
        continue;
      }
      currentState = ev.state;
      if (ev.state === "idle") {
        carriedApprovals = carriedApprovals.filter(
          (a) => ((a.origin ?? a.toolCall?.origin)?.length ?? 0) > 0,
        );
      } else if (ev.state === "compacting") {
        for (const req of carriedApprovals) approvals.enqueue(req);
      }

      if (
        !correlationSettled &&
        ev.pendingFollowUps !== undefined &&
        ev.pendingFollowUps.length > 0
      ) {
        for (const m of matchingNewFollowUps(
          ev.pendingFollowUps,
          knownBeforeIds,
          opts.queuedText,
        )) {
          seenMatchingIds.add(m.id);
        }
      }
      if (frameReachedPost) reachedPost = true;
      tryFinalizeCorrelation(false);

      if (sawResync) {
        sawResync = false;
        const list = ev.pendingFollowUps ?? [];
        const trackedId = followUpId ?? watchCandidateId;
        if (trackedId !== undefined && list.some((f) => f.id === trackedId)) {
          headAtIdle = ev.state === "idle" && list[0]?.id === trackedId;
          continue;
        }
        if (opts.client && opts.sessionId) {
          const fetched = await fetchMessagesWithRetry(
            opts.client,
            opts.sessionId,
            effectiveDeadlineMs(),
          );
          if (fetched.kind === "timeout") {
            timedOut = true;
            approvals.detach();
            return {
              status: "timeout",
              dueToInterruptRecallTimeout:
                interruptRecallDeadlineMs !== undefined &&
                (opts.deadlineMs === undefined || Date.now() < opts.deadlineMs),
            };
          }
          if (fetched.kind === "error") {
            queuedResyncError = fetched.failure;
          } else {
            queuedResyncError = undefined;
            const res = fetched.res;
            if (res.live?.records !== undefined) {
              const allMessages = res.messages as unknown as AmspRecord[];
              const completedPost = completedPostMessages(allMessages, opts.preAnchor, false);
              const completedHasOurs =
                opts.anchorFailed !== true &&
                opts.queuedText !== undefined &&
                completedPost.some((m) => isPlainMainUserText(m, opts.queuedText));
              const liveMatches =
                opts.queuedText === undefined ||
                res.live.records.some((m) => isPlainMainUserText(m, opts.queuedText));
              if (res.live.status === "running" && liveMatches) {
                const hydrated = await hydrateLiveRunRecords(
                  opts.client,
                  opts.sessionId,
                  res.live,
                  {
                    ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
                    ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
                    ...(opts.queuedText !== undefined
                      ? { expectedInputText: opts.queuedText }
                      : {}),
                    ...(effectiveDeadlineMs() !== undefined
                      ? { deadlineMs: effectiveDeadlineMs()! }
                      : {}),
                  },
                );
                if (hydrated.timedOut) {
                  timedOut = true;
                  approvals.detach(false, true);
                  return { status: "timeout" };
                }
                stream.skipThrough(res.live.cursor);
                return {
                  status: "started",
                  alreadyEnded: stream.hasBufferedIdle(),
                  seedRecords: hydrated.records,
                  seedOmitted: hydrated.omitted,
                  pendingApprovals: remainingQueuedApprovals(),
                };
              }
              if (res.live.status === "idle" || completedHasOurs) {
                const target = sliceTargetRunRecords(allMessages, {
                  ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
                  ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
                  preferEarliestAfterAnchor: true,
                  ...(opts.queuedText !== undefined ? { expectedInputText: opts.queuedText } : {}),
                });
                if (target.length > 0) {
                  const evaluated = evaluateTaskRecords(target);
                  return {
                    status: "started",
                    alreadyEnded: true,
                    finished: {
                      result: evaluated.result,
                      texts: evaluated.texts,
                      records: target,
                    },
                  };
                }
              }
            }
          }
        }
        if (ev.state === "running" && (ev.queued ?? 0) === 0 && followUpId === undefined) {
          return {
            status: "started",
            alreadyEnded: stream.hasBufferedIdle(),
            pendingApprovals: remainingQueuedApprovals(),
            ...(queuedResyncError !== undefined ? { resyncError: queuedResyncError } : {}),
          };
        }
        if (
          ev.state === "idle" &&
          ev.queued === 0 &&
          reachedPost &&
          !stream.hasBufferedQueuedOrRunningWork()
        ) {
          if (queuedResyncError !== undefined) {
            return {
              status: "started",
              alreadyEnded: true,
              finished: {
                result: {
                  aborted: false,
                  failed: true,
                  error: queuedResyncError,
                  errorNeedsPrint: true,
                  timedOut: false,
                },
                texts: [],
                records: [],
              },
            };
          }
          return { status: "cancelled" };
        }
        continue;
      }

      if (ambiguous) {
        const list = ev.pendingFollowUps ?? [];
        const presentCount = list.filter((f) => seenMatchingIds.has(f.id)).length;
        if (presentCount === seenMatchingIds.size) {
          continue;
        }
        return { status: "ambiguous" };
      }

      const trackedId = followUpId ?? watchCandidateId;
      if (trackedId !== undefined) {
        const list = ev.pendingFollowUps ?? [];
        if (list.some((f) => f.id === trackedId)) {
          headAtIdle = ev.state === "idle" && list[0]?.id === trackedId;
          continue;
        }
        if (
          ev.state === "running" &&
          (headAtIdle || stream.peekCurrentRunMatchesInput(opts.queuedText))
        ) {
          return {
            status: "started",
            alreadyEnded: stream.hasBufferedIdle(),
            pendingApprovals: remainingQueuedApprovals(),
          };
        }
        if (followUpId !== undefined || reachedPost) {
          return { status: "cancelled" };
        }
        continue;
      }

      if (ev.pendingFollowUps !== undefined && ev.pendingFollowUps.length > 0) {
        continue;
      }

      if ((ev.queued ?? 0) > 0 && ev.pendingFollowUps === undefined && reachedPost) {
        opts.onLegacyQueueWithoutIds?.();
      }

      if (ev.state === "running" && stream.peekCurrentRunMatchesInput(opts.queuedText)) {
        return {
          status: "started",
          alreadyEnded: stream.hasBufferedIdle(),
          pendingApprovals: remainingQueuedApprovals(),
        };
      }

      if (ev.state === "idle") {
        if (ev.queued === 0 && reachedPost && !stream.hasBufferedQueuedOrRunningWork()) {
          return { status: "cancelled" };
        }
        fallbackPhase = "wait_running";
        continue;
      }
      if (ev.state === "compacting") {
        fallbackPhase = "wait_idle";
        continue;
      }
      if (ev.state === "running" && fallbackPhase === "wait_running") {
        return {
          status: "started",
          alreadyEnded: stream.hasBufferedIdle(),
          pendingApprovals: remainingQueuedApprovals(),
        };
      }
    }
  } finally {
    const cancelInFlight = timedOut || stream.isClosed || Boolean(opts.interruptSignal?.aborted);
    approvals.detach(false, cancelInFlight);
    await approvals.settle(opts.deadlineMs, cancelInFlight);
  }
}

export async function watchTask(
  stream: SessionStream,
  opts: WatchTaskOptions,
): Promise<WatchTaskResult> {
  const { t, renderer } = opts;
  renderer?.followSession(opts.sessionId);

  const seenStreamEnvelopeDigests = new Set<string>();
  const seenPartialStartSlots = new Set<string>();
  let openPartialSlot: string | null = null;
  let openPartialText = "";

  const recordStreamedForRenderer = (rec: AmspRecord): void => {
    seenStreamEnvelopeDigests.add(recordEnvelopeDigest(rec));
    const slot = partialStartSlotKey(rec);
    const isMainRec = (rec.origin?.length ?? 0) === 0;
    if (slot !== null) {
      seenPartialStartSlots.add(slot);
      if (isMainRec && isModelMessage(rec) && rec.payload.type === "partial_text") {
        openPartialSlot = slot;
        openPartialText = String((rec.payload as { text?: string }).text ?? "");
      }
    } else if (isMainRec && isModelMessage(rec) && rec.payload.type === "partial_text") {
      const p = rec.payload as { event_type?: string; text?: string };
      if (p.event_type === "delta" && openPartialSlot !== null) {
        openPartialText += String(p.text ?? "");
      } else if (p.event_type === "stop") {
        openPartialSlot = null;
        openPartialText = "";
      }
    }
  };

  const state = createTaskWatchState({
    inCompaction: opts.initialInCompaction,
    taskLifecycle: opts.initialTaskLifecycle,
  });

  let effectiveRequiredSteeringCount = Math.max(1, opts.minSteeringCount ?? 1);
  const minDeliveredRequired = Math.max(
    1,
    opts.minDeliveredSteeringCount ?? effectiveRequiredSteeringCount,
  );
  const remainingPrePendingSteerIds = new Set(opts.prePendingSteeringIds);
  let deliveriesSinceLastSteerState = 0;
  let deliveredSteeringCount = opts.initialDeliveredSteeringCount ?? 0;
  let sawSteeringProtocol =
    opts.initialSawSteeringProtocol === true || effectiveRequiredSteeringCount > 1;
  let sawDeliveredSteering = false;
  let sawReturnedSteering = opts.initialSawReturnedSteering === true;
  const preSteerTexts: string[] = [];
  const latestSteerCandidateTexts: string[] = [];
  let observedRunAnchorKey: string | undefined;

  const syncObservedFlagsFromRecords = (records: readonly AmspRecord[]): void => {
    const firstMain = records.find(
      (m) =>
        (m.origin?.length ?? 0) === 0 &&
        ((isEventMessage(m) && m.payload.type === "task_begin") || isPlainMainUserText(m)),
    );
    if (observedRunAnchorKey === undefined && firstMain !== undefined) {
      observedRunAnchorKey = recordEnvelopeDigest(firstMain);
    }
    let inComp = false;
    for (const m of records) {
      const isMain = (m.origin?.length ?? 0) === 0;
      if (isMain && m.type === "session_meta") {
        inComp = false;
      } else if (isMain && isEventMessage(m)) {
        if (m.payload.type === "task_begin") seenAnyUserInTask = false;
        else if (m.payload.type === "compaction_begin") inComp = true;
        else if (m.payload.type === "compaction_end") {
          inComp = false;
        } else if (!inComp && m.payload.type === "request_begin") {
          seenTurnRequest = true;
        }
      }
      if (isPlainMainUserText(m, opts.expectedInputText)) seenTurnInput = true;
      if (isAnyMainUserMessage(m)) seenAnyUserInTask = true;
    }
  };

  let timedOut = false;
  let outcome: GoalOutcome | undefined;
  let unrecoveredResyncError: TaskFailure | undefined = opts.initialResyncError;
  let round = 0;
  let continued = false;
  let segmentStartedAt = Date.now();
  let seenTurnInput = false;
  let seenAnyUserInTask = false;
  let seenTurnRequest = false;
  let skippingPhase: "none" | "wait_idle" | "wait_running" = "none";
  let mainTaskEnded = false;
  let inResyncRecovery = false;
  let abortConfirmed = false;
  let resyncGraceAbort: AbortController | null = null;
  let resyncGraceTimer: ReturnType<typeof setTimeout> | undefined;

  const clearResyncGraceTimer = (): void => {
    if (resyncGraceTimer !== undefined) {
      clearTimeout(resyncGraceTimer);
      resyncGraceTimer = undefined;
    }
  };

  const confirmAbortIfStillRunning = (): void => {
    if (abortConfirmed || mainTaskEnded || stream.hasBufferedIdle()) return;
    abortConfirmed = true;
    opts.onAbortConfirmed?.();
  };

  const armResyncGraceAbort = (): void => {
    if (
      resyncGraceAbort === null ||
      resyncGraceTimer !== undefined ||
      mainTaskEnded ||
      stream.hasBufferedIdle()
    ) {
      return;
    }
    const ctrl = resyncGraceAbort;
    resyncGraceTimer = setTimeout(() => {
      resyncGraceTimer = undefined;
      confirmAbortIfStillRunning();
      ctrl.abort();
    }, 500);
    resyncGraceTimer.unref?.();
  };

  const onInterruptSignal = (): void => {
    if (mainTaskEnded || stream.hasBufferedIdle()) return;
    if (!inResyncRecovery) {
      confirmAbortIfStillRunning();
      return;
    }
    armResyncGraceAbort();
  };

  if (opts.seedRecords !== undefined && opts.seedRecords.length > 0) {
    if (opts.seedRenderedToStream) {
      for (const r of opts.seedRecords) recordStreamedForRenderer(r);
    }
    let minSteeringCollectIndex: number | undefined;
    if (opts.afterSteeringText !== undefined) {
      const matchIndices: number[] = [];
      for (let i = 0; i < opts.seedRecords.length; i++) {
        if (isMainDeliveredSteering(opts.seedRecords[i]!, opts.afterSteeringText)) {
          matchIndices.push(i);
        }
      }
      deliveredSteeringCount = matchIndices.length;
      if (deliveredSteeringCount >= effectiveRequiredSteeringCount) {
        sawSteeringProtocol = true;
        sawDeliveredSteering = true;
        minSteeringCollectIndex = matchIndices[effectiveRequiredSteeringCount - 1]! + 1;
      } else {
        if (deliveredSteeringCount >= minDeliveredRequired) {
          const cand = buildStateFromRecords(
            opts.seedRecords,
            opts.afterSteeringText,
            true,
            opts.seedRenderedToStream === true,
            matchIndices[deliveredSteeringCount - 1]! + 1,
          );
          latestSteerCandidateTexts.push(...cand.texts);
        }
        minSteeringCollectIndex = opts.seedRecords.length;
      }
    }
    syncObservedFlagsFromRecords(opts.seedRecords);

    const seeded = buildStateFromRecords(
      opts.seedRecords,
      opts.afterSteeringText,
      opts.seedCollectText !== false,
      opts.seedRenderedToStream === true,
      minSteeringCollectIndex,
    );
    if ((opts.seedOmitted ?? 0) > 0 && seeded.taskLifecycle === "none") {
      seeded.taskLifecycle =
        opts.initialTaskLifecycle !== "none" && opts.initialTaskLifecycle !== undefined
          ? opts.initialTaskLifecycle
          : "open";
    }
    Object.assign(state, seeded);
    if (seeded.texts.length > 0 && opts.onAssistantText !== undefined) {
      for (const chunk of seeded.texts) opts.onAssistantText(chunk);
    }
  }
  if (opts.initialInCompaction !== undefined || opts.seedRecords !== undefined) {
    renderer?.syncCompactionState(state.inCompaction);
  }

  if (opts.interruptSignal !== undefined) {
    if (opts.interruptSignal.aborted) {
      confirmAbortIfStillRunning();
    } else {
      opts.interruptSignal.addEventListener("abort", onInterruptSignal, { once: true });
    }
  }

  const approvals = createApprovalRunner({
    client: opts.client,
    sessionId: opts.sessionId,
    t,
    ...(renderer !== undefined ? { renderer } : {}),
    ...(opts.approvalPrompt !== undefined ? { approvalPrompt: opts.approvalPrompt } : {}),
    getDeadlineMs: () => opts.deadlineMs,
    isStreamClosed: () => stream.isClosed,
  });
  if (opts.initialApprovals !== undefined) {
    for (const req of opts.initialApprovals) approvals.enqueue(req);
  }

  const performResyncRecovery = async (): Promise<
    "continuing" | "finished" | "timed_out" | "interrupted_abort" | "failed_request"
  > => {
    inResyncRecovery = true;
    const graceCtrl = new AbortController();
    resyncGraceAbort = graceCtrl;
    if (opts.interruptSignal?.aborted) {
      armResyncGraceAbort();
    }
    try {
      const encId = encodeURIComponent(opts.sessionId);
      let lastErr: unknown;
      let res: MessagesResponse | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raced = await requestBounded<MessagesResponse>(
            opts.client,
            "GET",
            `/api/sessions/${encId}/messages?live=run`,
            undefined,
            {
              ...(opts.deadlineMs !== undefined ? { deadlineMs: opts.deadlineMs } : {}),
              interruptSignal: graceCtrl.signal,
            },
          );
          if (raced.interrupted) return "interrupted_abort";
          if (raced.timedOut) return "timed_out";
          res = raced.value;
          break;
        } catch (err) {
          if (graceCtrl.signal.aborted) return "interrupted_abort";
          lastErr = err;
          if (attempt === 0) {
            const waitRaced = await raceDeadline(
              new Promise<void>((r) => setTimeout(r, 150)),
              opts.deadlineMs,
              { interruptSignal: graceCtrl.signal },
            );
            if (waitRaced.interrupted) return "interrupted_abort";
            if (waitRaced.timedOut) return "timed_out";
          }
        }
      }
      clearResyncGraceTimer();
      resyncGraceAbort = null;
      if (res === undefined) {
        if (opts.interruptSignal?.aborted) confirmAbortIfStillRunning();
        unrecoveredResyncError = {
          code: lastErr instanceof ApiError ? lastErr.code : "resync_failed",
          message:
            lastErr instanceof Error ? lastErr.message : String(lastErr ?? "Stream resync failed."),
        };
        state.inCompaction = false;
        renderer?.syncCompactionState(false, { releaseOpenSegment: true });
        return "failed_request";
      }

      unrecoveredResyncError = undefined;
      if (res.live?.records === undefined) {
        if (opts.interruptSignal?.aborted) confirmAbortIfStillRunning();
        state.inCompaction = false;
        renderer?.syncCompactionState(false, { releaseOpenSegment: true });
        return "continuing";
      }

      const allMessages = res.messages as unknown as AmspRecord[];
      const completedWindow = messagesAfterPreAnchor(allMessages, opts.preAnchor);
      const completedPost = completedPostMessages(
        allMessages,
        opts.preAnchor,
        opts.afterSteeringText !== undefined,
      );
      const completedHasObservedAnchor =
        observedRunAnchorKey !== undefined &&
        completedWindow.some((m) => recordEnvelopeDigest(m) === observedRunAnchorKey);
      const completedHasSteer =
        opts.afterSteeringText !== undefined &&
        opts.anchorFailed !== true &&
        completedWindow.some((m) => isMainDeliveredSteering(m, opts.afterSteeringText));
      const completedHasInput =
        opts.anchorFailed !== true &&
        opts.expectedInputText !== undefined &&
        opts.afterSteeringText === undefined &&
        completedPost.some((m) => isPlainMainUserText(m, opts.expectedInputText));
      const liveHasInput =
        opts.expectedInputText !== undefined &&
        res.live.records.some((m) => isPlainMainUserText(m, opts.expectedInputText));
      const completedOursAndLiveMovedOn =
        completedHasObservedAnchor ||
        completedHasSteer ||
        (completedHasInput && (!opts.wasQueued || !liveHasInput));

      if (res.live.status !== "idle" && !completedOursAndLiveMovedOn) {
        if (opts.interruptSignal?.aborted) confirmAbortIfStillRunning();
        const hydrated = await hydrateLiveRunRecords(opts.client, opts.sessionId, res.live, {
          ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
          ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
          ...(observedRunAnchorKey !== undefined ? { observedRunAnchorKey } : {}),
          ...(opts.expectedInputText !== undefined
            ? { expectedInputText: opts.expectedInputText }
            : {}),
          ...(opts.afterSteeringText !== undefined
            ? { afterSteeringText: opts.afterSteeringText }
            : {}),
          ...(opts.deadlineMs !== undefined ? { deadlineMs: opts.deadlineMs } : {}),
        });
        if (hydrated.timedOut) return "timed_out";
        const fullRecords = hydrated.records;
        syncObservedFlagsFromRecords(fullRecords);
        let minSteeringCollectIndex: number | undefined;
        let minRenderIdx = 0;
        if (opts.afterSteeringText !== undefined) {
          const matchIndices: number[] = [];
          for (let i = 0; i < fullRecords.length; i++) {
            if (isMainDeliveredSteering(fullRecords[i]!, opts.afterSteeringText)) {
              matchIndices.push(i);
            }
          }
          deliveredSteeringCount = matchIndices.length;
          deliveriesSinceLastSteerState = 0;
          if (deliveredSteeringCount >= effectiveRequiredSteeringCount) {
            sawSteeringProtocol = true;
            sawDeliveredSteering = true;
            latestSteerCandidateTexts.length = 0;
            const ourIdx = matchIndices[effectiveRequiredSteeringCount - 1]!;
            minSteeringCollectIndex = ourIdx + 1;
            minRenderIdx = ourIdx;
          } else {
            latestSteerCandidateTexts.length = 0;
            if (deliveredSteeringCount >= minDeliveredRequired) {
              const ourIdx = matchIndices[deliveredSteeringCount - 1]!;
              const cand = buildStateFromRecords(
                fullRecords,
                opts.afterSteeringText,
                true,
                renderer !== undefined,
                ourIdx + 1,
              );
              latestSteerCandidateTexts.push(...cand.texts);
            }
            minSteeringCollectIndex = fullRecords.length;
            minRenderIdx = fullRecords.length;
          }
        }
        if (renderer !== undefined && fullRecords.length > 0) {
          const unseen = unseenSuffixAfter(
            fullRecords,
            seenStreamEnvelopeDigests,
            seenPartialStartSlots,
            minRenderIdx,
          );
          // Emit only the missing suffix when the last matched record is an open main-session folded `partial_text`.
          let continuedOpenPartial = false;
          if (
            unseen.matchedPartialSlotAt >= minRenderIdx &&
            openPartialSlot !== null &&
            !unseen.inCompactionAtStart
          ) {
            const folded = fullRecords[unseen.matchedPartialSlotAt]!;
            if (
              (folded.origin?.length ?? 0) === 0 &&
              partialStartSlotKey(folded) === openPartialSlot &&
              isModelMessage(folded) &&
              folded.payload.type === "partial_text"
            ) {
              const fullText = String((folded.payload as { text?: string }).text ?? "");
              if (fullText.startsWith(openPartialText)) {
                continuedOpenPartial = true;
                const missingDelta = fullText.slice(openPartialText.length);
                if (missingDelta.length > 0) {
                  renderer.handle(partialText("delta", missingDelta));
                  openPartialText = fullText;
                }
              }
            }
          }
          if (!continuedOpenPartial) {
            renderer.syncCompactionState(unseen.inCompactionAtStart, {
              releaseOpenSegment: true,
            });
            openPartialSlot = null;
            openPartialText = "";
          }
          for (let i = unseen.startIndex; i < fullRecords.length; i++) {
            const rec = fullRecords[i]!;
            recordStreamedForRenderer(rec);
            renderer.handle(rec);
          }
        }
        const priorLifecycle = state.taskLifecycle;
        const priorTexts = [...state.texts];
        const rebuilt = buildStateFromRecords(
          fullRecords,
          opts.afterSteeringText,
          true,
          renderer !== undefined,
          minSteeringCollectIndex,
        );
        if (hydrated.omitted > 0 && rebuilt.taskLifecycle === "none") {
          rebuilt.taskLifecycle = priorLifecycle !== "none" ? priorLifecycle : "open";
          if (rebuilt.texts.length === 0 && priorTexts.length > 0) {
            rebuilt.texts = priorTexts;
          }
        }
        Object.assign(state, rebuilt);
        preSteerTexts.length = 0;
        opts.onResetAssistantText?.([...state.texts]);
        if (openPartialSlot === null) {
          renderer?.syncCompactionState(state.inCompaction);
        }
        stream.skipThrough(res.live.cursor);
        return "continuing";
      }

      mainTaskEnded = true;
      const target = sliceTargetRunRecords(allMessages, {
        ...(opts.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
        ...(opts.anchorFailed === true ? { anchorFailed: true } : {}),
        ...(observedRunAnchorKey !== undefined ? { observedRunAnchorKey } : {}),
        preferEarliestAfterAnchor: true,
        ...(opts.expectedInputText !== undefined
          ? {
              expectedInputText: opts.expectedInputText,
              allowInputlessFallback: !opts.existingSession,
            }
          : {}),
        ...(opts.afterSteeringText !== undefined
          ? { afterSteeringText: opts.afterSteeringText }
          : {}),
      });
      let minSteeringCollectIndex: number | undefined;
      let minRenderIdx = 0;
      if (opts.afterSteeringText !== undefined) {
        const matchIndices: number[] = [];
        for (let i = 0; i < target.length; i++) {
          if (isMainDeliveredSteering(target[i]!, opts.afterSteeringText)) {
            matchIndices.push(i);
          }
        }
        deliveredSteeringCount = matchIndices.length;
        if (deliveredSteeringCount >= effectiveRequiredSteeringCount) {
          sawSteeringProtocol = true;
          sawDeliveredSteering = true;
          const ourIdx = matchIndices[effectiveRequiredSteeringCount - 1]!;
          minSteeringCollectIndex = ourIdx + 1;
          minRenderIdx = ourIdx;
        } else if (!sawReturnedSteering && deliveredSteeringCount >= minDeliveredRequired) {
          sawSteeringProtocol = true;
          sawDeliveredSteering = true;
          const ourIdx = matchIndices[deliveredSteeringCount - 1]!;
          minSteeringCollectIndex = ourIdx + 1;
          minRenderIdx = ourIdx;
        } else {
          minSteeringCollectIndex = target.length;
          minRenderIdx = target.length;
        }
      }
      const rebuilt = buildStateFromRecords(
        target,
        opts.afterSteeringText,
        true,
        false,
        minSteeringCollectIndex,
      );
      if (target.length === 0 && rebuilt.failure === undefined) {
        rebuilt.failure = { code: "internal", message: "The run began no Task." };
        rebuilt.failureRenderedByStream = false;
      }
      Object.assign(state, rebuilt);
      preSteerTexts.length = 0;
      latestSteerCandidateTexts.length = 0;
      opts.onResetAssistantText?.([...state.texts]);
      renderer?.syncCompactionState(false, { releaseOpenSegment: true });
      openPartialSlot = null;
      openPartialText = "";
      const unseen = unseenSuffixAfter(
        target,
        seenStreamEnvelopeDigests,
        seenPartialStartSlots,
        minRenderIdx,
      );
      opts.onRecoveredRecords?.({
        records: target,
        tailCount: Math.max(0, target.length - unseen.startIndex),
      });
      if (
        opts.goal !== undefined &&
        outcome === undefined &&
        state.hookGoalOutcome === undefined &&
        state.failure === undefined &&
        opts.expectedInputText !== undefined
      ) {
        const goalRecovered = await recoverGoalOutcome(
          opts.client,
          opts.sessionId,
          opts.expectedInputText,
          opts.deadlineMs,
        );
        if (goalRecovered.timedOut) return "timed_out";
        if (goalRecovered.goal !== undefined) outcome = goalRecovered.goal;
      }
      return "finished";
    } finally {
      clearResyncGraceTimer();
      resyncGraceAbort = null;
      inResyncRecovery = false;
    }
  };

  try {
    for (;;) {
      const frame = await nextFrameOrDeadline(stream, opts.deadlineMs);
      if (frame === "timeout") {
        timedOut = true;
        break;
      }
      if (frame === null) break;
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as ServerEventFrame;
        if (skippingPhase !== "none" && ev.type !== "resync_required") {
          if (ev.type === "task_state" && ev.state !== undefined) {
            if (skippingPhase === "wait_idle" && ev.state === "idle") {
              skippingPhase = "wait_running";
            } else if (skippingPhase === "wait_running" && ev.state === "running") {
              skippingPhase = "none";
              seenTurnInput = false;
              seenAnyUserInTask = false;
              seenTurnRequest = false;
            }
          }
          continue;
        }
        if (ev.type === "resync_required") {
          skippingPhase = "none";
          renderer?.printLine(dim(t.client.streamResynced()));
          const resyncOutcome = await performResyncRecovery();
          if (resyncOutcome === "interrupted_abort") {
            mainTaskEnded = true;
            state.sawAbortEvent = true;
            break;
          }
          if (resyncOutcome === "timed_out") {
            timedOut = true;
            break;
          }
          if (resyncOutcome === "finished") {
            mainTaskEnded = true;
            break;
          }
          continue;
        }
        if (ev.type === "task_state") {
          if (ev.contextWindow !== undefined) renderer?.setContextWindow(ev.contextWindow);
          if (opts.afterSteeringText !== undefined) {
            const trimmed = opts.afterSteeringText.trim();
            if (remainingPrePendingSteerIds.size > 0) {
              const presentIds = new Set((ev.pendingSteering ?? []).map((s) => s.id));
              let disappeared = 0;
              for (const id of [...remainingPrePendingSteerIds]) {
                if (!presentIds.has(id)) {
                  remainingPrePendingSteerIds.delete(id);
                  disappeared += 1;
                }
              }
              const withdrawn = Math.max(0, disappeared - deliveriesSinceLastSteerState);
              if (withdrawn > 0) {
                effectiveRequiredSteeringCount = Math.max(
                  minDeliveredRequired,
                  effectiveRequiredSteeringCount - withdrawn,
                );
                if (
                  !sawDeliveredSteering &&
                  deliveredSteeringCount >= effectiveRequiredSteeringCount
                ) {
                  sawDeliveredSteering = true;
                  preSteerTexts.length = 0;
                  state.texts = [...latestSteerCandidateTexts];
                  latestSteerCandidateTexts.length = 0;
                  opts.onResetAssistantText?.([...state.texts]);
                }
              }
            }
            deliveriesSinceLastSteerState = 0;
            if (ev.pendingSteering?.length || ev.returnedSteering?.length) {
              if (!sawSteeringProtocol && !sawDeliveredSteering && preSteerTexts.length > 0) {
                state.texts = [];
                opts.onResetAssistantText?.([]);
              }
              sawSteeringProtocol = true;
            }
            if (
              ev.returnedSteering?.some(
                (s) =>
                  !(opts.initialSteeringIds?.has(s.id) ?? false) &&
                  (s.text === opts.afterSteeringText || s.text === trimmed),
              )
            ) {
              sawReturnedSteering = true;
            }
          }
          if (ev.state === "idle") {
            mainTaskEnded = true;
            break;
          }
        }
        if (ev.type === "approval_request") approvals.enqueue(ev);
        if (ev.type === "goal_finished") {
          const finished = ev as unknown as GoalFinishedEvent;
          outcome = {
            outcome: finished.outcome,
            rounds: finished.rounds,
            tokensUsed: finished.used,
          };
        }
        continue;
      }
      if (frame.event !== undefined) continue;
      const msg = JSON.parse(frame.data) as AmspRecord;
      if (skippingPhase !== "none") continue;

      if (isEventMessage(msg) && msg.payload.type === "approval_decision") {
        const decidedId = (msg.payload as { tool_call_id?: string }).tool_call_id;
        if (decidedId !== undefined) approvals.cancelApproval(msg.origin, decidedId);
      }

      const isMain = (msg.origin?.length ?? 0) === 0;
      if (isMain && isEventMessage(msg) && msg.payload.type === "task_begin") {
        seenAnyUserInTask = false;
      }
      if (isAnyMainUserMessage(msg)) {
        seenAnyUserInTask = true;
      }

      if (
        !seenTurnInput &&
        opts.afterSteeringText === undefined &&
        opts.expectedInputText !== undefined
      ) {
        if (!seenTurnRequest && isPlainMainUserText(msg)) {
          const echoed = (msg.payload as { text: string }).text;
          if (echoed === opts.expectedInputText) {
            seenTurnInput = true;
            if (observedRunAnchorKey === undefined) {
              observedRunAnchorKey = recordEnvelopeDigest(msg);
            }
          } else {
            Object.assign(state, createTaskWatchState());
            observedRunAnchorKey = undefined;
            opts.onResetAssistantText?.([]);
            renderer?.syncCompactionState(false);
            outcome = undefined;
            round = 0;
            continued = false;
            skippingPhase = "wait_idle";
            continue;
          }
        } else if (
          opts.existingSession === true &&
          state.taskLifecycle === "open" &&
          !seenAnyUserInTask &&
          isMain &&
          ((isEventMessage(msg) &&
            (msg.payload.type === "request_begin" ||
              msg.payload.type === "compaction_begin" ||
              msg.payload.type === "task_end")) ||
            (isModelMessage(msg) &&
              (msg.payload as { type?: string; role?: string }).type === "text" &&
              (msg.payload as { role?: string }).role !== "user"))
        ) {
          Object.assign(state, createTaskWatchState());
          observedRunAnchorKey = undefined;
          opts.onResetAssistantText?.([]);
          renderer?.syncCompactionState(false);
          outcome = undefined;
          round = 0;
          continued = false;
          skippingPhase = "wait_idle";
          continue;
        }
      }

      if (
        observedRunAnchorKey === undefined &&
        isMain &&
        isEventMessage(msg) &&
        msg.payload.type === "task_begin"
      ) {
        observedRunAnchorKey = recordEnvelopeDigest(msg);
      }

      if (
        isMain &&
        isEventMessage(msg) &&
        !state.inCompaction &&
        msg.payload.type === "request_begin"
      ) {
        seenTurnRequest = true;
      }

      if (
        opts.afterSteeringText !== undefined &&
        isMainDeliveredSteering(msg, opts.afterSteeringText)
      ) {
        deliveredSteeringCount += 1;
        deliveriesSinceLastSteerState += 1;
        sawSteeringProtocol = true;
        if (!sawDeliveredSteering && deliveredSteeringCount >= effectiveRequiredSteeringCount) {
          sawDeliveredSteering = true;
          preSteerTexts.length = 0;
          latestSteerCandidateTexts.length = 0;
          state.texts = [];
          opts.onResetAssistantText?.([]);
        } else if (!sawDeliveredSteering && deliveredSteeringCount >= minDeliveredRequired) {
          latestSteerCandidateTexts.length = 0;
        }
      }

      if (opts.afterSteeringText !== undefined && !sawDeliveredSteering) {
        observeTaskRecord(state, msg, {
          collectText: false,
          renderedToStream: renderer !== undefined,
        });
        if (isMain && !state.inCompaction && isModelMessage(msg)) {
          const p = msg.payload as { type?: string; role?: string; text?: string };
          if (p.type === "text" && p.role !== "user" && typeof p.text === "string") {
            preSteerTexts.push(p.text);
            if (deliveredSteeringCount >= minDeliveredRequired) {
              latestSteerCandidateTexts.push(p.text);
            }
            if (!sawSteeringProtocol) {
              state.texts.push(p.text);
              opts.onAssistantText?.(p.text);
            }
          }
        }
      } else {
        observeTaskRecord(state, msg, {
          collectText: true,
          renderedToStream: renderer !== undefined,
          ...(opts.onAssistantText !== undefined ? { onAssistantText: opts.onAssistantText } : {}),
        });
      }

      if (opts.goal) {
        if (isHookContinue(msg)) continued = true;
        if (isHookInput(msg) && (round === 0 || continued)) {
          continued = false;
          const now = Date.now();
          const elapsed = round > 0 ? now - segmentStartedAt : undefined;
          const label = dim(t.goalRound(++round));
          segmentStartedAt = now;
          if (renderer) renderer.printGoalRound(label, elapsed);
          else opts.goal.out.write(`${label}\n`);
        }
      }
      if (renderer !== undefined) {
        recordStreamedForRenderer(msg);
        renderer.handle(msg);
      }
    }
  } finally {
    mainTaskEnded = true;
    clearResyncGraceTimer();
    opts.interruptSignal?.removeEventListener("abort", onInterruptSignal);
  }

  if (!timedOut && !state.sawAbortEvent && unrecoveredResyncError !== undefined) {
    const finalTry = await performResyncRecovery();
    if (finalTry === "timed_out") timedOut = true;
    else if (finalTry === "interrupted_abort") state.sawAbortEvent = true;
  }

  const keepChildOnIdle = !timedOut && opts.keepChildApprovalsOnIdle === true;
  const cancelInFlightApprovals = timedOut || stream.isClosed;
  approvals.detach(keepChildOnIdle, cancelInFlightApprovals);
  await approvals.settle(opts.deadlineMs, cancelInFlightApprovals);
  renderer?.endTask(Date.now() - segmentStartedAt);

  const effectiveGoal = outcome ?? state.hookGoalOutcome;
  if (opts.goal && effectiveGoal) {
    opts.goal.out.write(
      `${dim(
        t.goalFinished(
          effectiveGoal.outcome,
          effectiveGoal.rounds,
          humanizeTokens(effectiveGoal.tokensUsed),
        ),
      )}\n`,
    );
  }

  if (
    !timedOut &&
    !sawDeliveredSteering &&
    opts.afterSteeringText !== undefined &&
    !sawReturnedSteering &&
    deliveredSteeringCount >= minDeliveredRequired
  ) {
    sawDeliveredSteering = true;
    state.texts = [...latestSteerCandidateTexts];
    opts.onResetAssistantText?.([...state.texts]);
  }

  const undeliveredSteering =
    opts.afterSteeringText !== undefined &&
    !sawDeliveredSteering &&
    (sawReturnedSteering || sawSteeringProtocol);
  if (undeliveredSteering) {
    state.texts = [];
    opts.onResetAssistantText?.([]);
  }
  return finalizeWatchState(state, timedOut, outcome, {
    undeliveredSteering,
    ...(unrecoveredResyncError !== undefined ? { fallbackFailure: unrecoveredResyncError } : {}),
  });
}
