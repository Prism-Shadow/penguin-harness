/**
 * The chat's view of one Session: a single subscription, held for as long as the chat is on
 * that Session, through which every run is shown — whoever started it. The chat's own
 * messages, a run another surface (the Web App, another terminal, a schedule) starts, and a
 * run still under way when `--resume` comes to the Session are one path, not three.
 *
 * Joining follows the server's run form of the live tail (`GET /messages?live=run`, see
 * MessagesLiveTail): subscribe first, read the history second, then render the history, the
 * run under way as it was streamed, and the stream past the read's cursor. The server cut the
 * history before that run and holds the run's records itself, so nothing is compared or
 * deduplicated here.
 *
 * A run is followed with watchTask, from the moment the stream leaves idle to the moment it
 * returns to it. While idle, records are not shown (a background subagent's output, say):
 * the prompt owns the screen then.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  MessageOrigin,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import { isEventMessage, isPartialPayload } from "@prismshadow/penguin-core";

import type {
  ApprovalReason,
  MessagesResponse,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import type { ServerClient, Messages } from "@prismshadow/penguin-server/cli";

import {
  ApprovalResponder,
  SessionStream,
  effectiveApprovalOrigin,
  normalizeApprovalEvent,
  watchTask,
} from "./server-task.js";
import type { SessionRenderer, TaskStateEvent } from "./transcript/port.js";
import { normalizeOrigin } from "./transcript/shared.js";

function supportsIdleOriginForwarding(renderer: SessionRenderer): boolean {
  return renderer.acceptsIdleOriginFrames ?? typeof renderer.onApprovalRequest === "function";
}

export type { SessionRenderer } from "./transcript/port.js";

/** What a join found: the history to print, and how the run under way (if any) came back. */
export interface SessionJoin {
  /** The transcript before the run under way; all of it while idle. */
  messages: AmspRecord[];
  /** How many records the conversation holds so far: `messages` and the run's own. */
  count: number;
  /** The run was under way when joined. */
  running: boolean;
  /** Older records of that run the server no longer holds (not shown). */
  omitted: number;
  /** The server answered without the run form (an older server or machine). */
  legacy: boolean;
}

export interface SessionViewOptions {
  client: ServerClient;
  sessionId: string;
  t: Messages;
  /** The renderer runs are drawn with (plain `StreamRenderer`, `Transcript`, or a TUI adapter). */
  renderer: () => SessionRenderer;
  /**
   * Asks an approval a followed run waits on; returning `undefined` signals detached or
   * already-resolved external handling (no decision is noted or POSTed). Omit to observe
   * approvals passively through the renderer.
   */
  approvalPrompt?: (tc: AmspRecord<ToolCallPayload>) => Promise<ApprovalDecision | undefined>;
  /** Where plain-CLI goal round/summary lines go; optional for renderers consuming `onGoalEvent`. */
  out?: { write(text: string): unknown };
  /**
   * Called synchronously when the Session leaves idle, before anything of the run is drawn:
   * the prompt makes way for it.
   */
  onBusy?: () => void;
}

/**
 * Reconciles the initial `task_state` snapshot captured at `waitReady()` with the
 * authoritative `status` read later from `GET /messages?live=run`. Preserves full snapshot
 * metadata (`pendingFollowUps`, `pendingSteering`, `returnedSteering`, `subagents`, `queued`,
 * `contextWindow`) while preventing stale in-run steering/subagents from leaking onto an
 * already-idle Session.
 */
function reconcileJoinTaskState(
  snapshot: TaskStateEvent | null,
  status: SessionStatus,
): TaskStateEvent {
  if (snapshot === null) return { type: "task_state", state: status };
  if (snapshot.state === status) return { ...snapshot };
  if (status === "idle") {
    const { pendingSteering: _ps, subagents: _sub, ...rest } = snapshot;
    return { ...rest, state: "idle" };
  }
  return { ...snapshot, state: status };
}

export class SessionView {
  readonly sessionId: string;
  private state: SessionStatus = "idle";
  /** Runs followed to their end so far (see untilIdle). */
  private ended = 0;
  private closed = false;
  private started = false;
  private sawPostCursorTaskState = false;
  private failure: unknown = null;
  private goalNext = false;
  private waiters: Array<{ after: number; settle: (err: unknown) => void }> = [];
  /** The run under way at the join, as streamed; drawn by start(). */
  private joinedRun: AmspRecord[] = [];
  /** Reconciled `task_state` snapshot held for `start()` and refined by pre-cursor updates. */
  private initialTaskState: TaskStateEvent | null = null;
  /** Serialized approval responder shared across idle background-subagent frames and active runs. */
  private readonly approvals: ApprovalResponder;

  private constructor(
    private readonly opts: SessionViewOptions,
    private readonly stream: SessionStream,
  ) {
    this.sessionId = opts.sessionId;
    this.approvals = new ApprovalResponder({
      client: opts.client,
      sessionId: opts.sessionId,
      ...(opts.approvalPrompt !== undefined ? { approvalPrompt: opts.approvalPrompt } : {}),
      getRenderer: () => this.opts.renderer(),
    });
  }

  /**
   * Subscribes to the Session and reads its history (subscribe first, read second). The
   * caller prints `messages`, then calls start() to draw the run under way and follow on.
   */
  static async join(opts: SessionViewOptions): Promise<{ view: SessionView; joined: SessionJoin }> {
    const stream = new SessionStream(opts.client, opts.sessionId, opts.t);
    try {
      await stream.waitReady();
      const res = await opts.client.request<MessagesResponse>(
        "GET",
        `/api/sessions/${encodeURIComponent(opts.sessionId)}/messages?live=run`,
      );
      const view = new SessionView(opts, stream);
      const live = res.live;
      // An older server attaches no live tail while idle, and one without `records` while a
      // run is under way; its history then holds the run so far, and the open fragments are
      // all there is to draw of it.
      const legacy = live === undefined || live.records === undefined;
      // The read is later than the snapshot, so its word on the state wins.
      view.state = live?.status ?? (live !== undefined ? "running" : "idle");
      view.initialTaskState = reconcileJoinTaskState(stream.readyTaskState, view.state);
      view.approvals.syncTaskState(view.initialTaskState);
      if (live !== undefined) {
        const coveredOriginMode =
          view.state !== "idle"
            ? "none"
            : stream.readyTaskState?.state === "idle"
              ? "all"
              : "decisions";
        stream.skipThrough(live.cursor, (covered) => view.applyCoveredTaskState(covered), {
          coveredOriginMode,
        });
      }
      view.joinedRun = (legacy ? live?.fragments : live?.records) ?? [];
      // MessagesResponse messages are records plus an optional tracePosition tag the renderer
      // ignores.
      const messages = res.messages as unknown as AmspRecord[];
      const runRecords = legacy ? [] : view.joinedRun;
      return {
        view,
        joined: {
          messages,
          count: messages.length + runRecords.filter((r) => !isPartialPayload(r.payload)).length,
          running: view.state !== "idle",
          omitted: live?.omitted ?? 0,
          legacy,
        },
      };
    } catch (err) {
      stream.close();
      throw err;
    }
  }

  /** Draws the run under way at the join and follows the Session from there. */
  start(): void {
    this.started = true;
    const renderer = this.opts.renderer();
    renderer.followSession?.(this.sessionId);
    const initial = this.initialTaskState ?? { type: "task_state", state: this.state };
    this.approvals.syncTaskState(initial);
    if (initial.contextWindow !== undefined) {
      renderer.setContextWindow?.(initial.contextWindow);
    }
    renderer.onTaskState?.(initial);
    if (this.joinedRun.length > 0) {
      if (renderer.handleReplay) renderer.handleReplay(this.joinedRun);
      else for (const record of this.joinedRun) renderer.handle(record);
    }
    this.joinedRun = [];
    void this.follow();
  }

  /** The Session is running a Task or compacting, as far as this view has followed it. */
  get busy(): boolean {
    return this.state !== "idle";
  }

  /** Only running Tasks receive steering; a compaction queues the message for later. */
  get acceptsSteering(): boolean {
    return this.state === "running";
  }

  /** How many runs this view has followed to their end: pass it to untilIdle. */
  get runsEnded(): number {
    return this.ended;
  }

  /** The next run is a goal this chat started: its rounds are announced. */
  expectGoal(goal: boolean): void {
    this.goalNext = goal;
  }

  /**
   * Resolves once a run ends after `after` runs had ended (runsEnded read before a message
   * was sent): the run the message started, steered or queued behind. Also resolves when the
   * view closes; rejects when the stream is lost.
   */
  untilIdle(after: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const settle = (err: unknown): void => (err === null ? resolve() : reject(err));
      this.waiters.push({ after, settle });
      this.settleWaiters();
    });
  }

  /** Ends the subscription; a run under way goes on on the server. */
  close(): void {
    this.closed = true;
    this.approvals.close();
    this.stream.close();
    this.settleWaiters();
  }

  private settleWaiters(): void {
    this.waiters = this.waiters.filter((w) => {
      if (this.failure !== null) w.settle(this.failure);
      else if (this.closed || this.ended > w.after) w.settle(null);
      else return true;
      return false;
    });
  }

  /**
   * Receives a `task_state` frame published between `waitReady()` and `live.cursor` as
   * `SessionStream.skipThrough` passes over it. Keeps queue/steering/subagent/contextWindow
   * metadata fresh across the cursor cut without letting an older intermediate `state`
   * overwrite the authoritative join state or any post-cursor update.
   */
  private applyCoveredTaskState(covered: TaskStateEvent): void {
    if (this.closed || this.sawPostCursorTaskState) return;
    if (covered.state !== this.state) {
      if (covered.contextWindow !== undefined) {
        this.initialTaskState = {
          ...(this.initialTaskState ?? { type: "task_state", state: this.state }),
          contextWindow: covered.contextWindow,
        };
        if (this.started) this.opts.renderer().setContextWindow?.(covered.contextWindow);
      }
      return;
    }
    this.initialTaskState = covered;
    this.approvals.syncTaskState(covered);
    if (!this.started) return;
    const renderer = this.opts.renderer();
    if (covered.contextWindow !== undefined) renderer.setContextWindow?.(covered.contextWindow);
    renderer.onTaskState?.(covered);
  }

  private async follow(): Promise<void> {
    const { client, sessionId, t, approvalPrompt, out } = this.opts;
    try {
      for (;;) {
        let startEvent: TaskStateEvent | null = null;
        if (this.state === "idle") {
          startEvent = await this.nextRun();
          if (startEvent === null) return;
          this.sawPostCursorTaskState = true;
          this.state = startEvent.state;
          this.approvals.syncTaskState(startEvent);
          this.opts.onBusy?.();
        }
        const renderer = this.opts.renderer();
        if (startEvent !== null) {
          if (startEvent.contextWindow !== undefined) {
            renderer.setContextWindow?.(startEvent.contextWindow);
          }
          renderer.onTaskState?.(startEvent);
        }
        const goal = this.goalNext;
        this.goalNext = false;
        const structuredIdle = supportsIdleOriginForwarding(renderer);
        await watchTask(this.stream, {
          client,
          sessionId,
          t,
          renderer,
          ...(approvalPrompt !== undefined ? { approvalPrompt } : {}),
          approvals: this.approvals,
          drainApprovalsOnEnd: !structuredIdle,
          ...(goal ? { goal: { ...(out !== undefined ? { out } : {}) } } : {}),
        });
        this.sawPostCursorTaskState = true;
        this.state = "idle";
        this.ended += 1;
        this.settleWaiters();
        if (this.closed) return;
      }
    } catch (err) {
      if (this.closed) return;
      this.failure = err;
      this.settleWaiters();
    }
  }

  /** Waits, while idle, for the Session to leave idle; null once closed. */
  private async nextRun(): Promise<TaskStateEvent | null> {
    for (;;) {
      const frame = await this.stream.next();
      if (frame === null) return null;
      if (this.stream.consumeReconnected()) {
        this.opts.renderer().onReconnect?.();
      }
      if (frame.event === "server_event") {
        const ev = JSON.parse(frame.data) as {
          type?: string;
          state?: SessionStatus;
          contextWindow?: number | string;
          toolCall?: AmspRecord<ToolCallPayload>;
          origin?: MessageOrigin[];
          reason?: ApprovalReason;
        };
        if (ev.type === "resync_required") {
          this.opts.renderer().onResync?.();
          continue;
        }
        if (ev.type === "task_state" && ev.state !== undefined) {
          this.sawPostCursorTaskState = true;
          const taskState = ev as TaskStateEvent;
          if (taskState.state === "idle") {
            this.approvals.syncTaskState(taskState);
            const renderer = this.opts.renderer();
            if (taskState.contextWindow !== undefined) {
              renderer.setContextWindow?.(taskState.contextWindow);
            }
            renderer.onTaskState?.(taskState);
            continue;
          }
          return taskState;
        }
        if (ev.type === "approval_request" && ev.toolCall !== undefined) {
          const renderer = this.opts.renderer();
          if (!supportsIdleOriginForwarding(renderer)) continue;
          const normalized = normalizeApprovalEvent({
            toolCall: ev.toolCall,
            ...(ev.origin !== undefined ? { origin: ev.origin } : {}),
            ...(ev.reason !== undefined ? { reason: ev.reason } : {}),
          });
          const origin = effectiveApprovalOrigin(normalized);
          if (origin === undefined || !this.approvals.isOriginLive(origin)) continue;
          renderer.onApprovalRequest?.(normalized);
          this.approvals.enqueue(normalized);
        }
        continue;
      }
      if (frame.event !== undefined) continue;
      const renderer = this.opts.renderer();
      if (!supportsIdleOriginForwarding(renderer)) continue;
      const msg = JSON.parse(frame.data) as AmspRecord;
      const origin = normalizeOrigin(msg.origin);
      if (origin === undefined) continue;
      if (isEventMessage(msg)) {
        if (msg.payload.type === "approval_decision") {
          this.approvals.noteDecision(msg.payload.tool_call_id, origin);
        } else if (msg.payload.type === "abort") {
          this.approvals.noteAbort(origin);
        }
      }
      renderer.handle(msg);
    }
  }
}
