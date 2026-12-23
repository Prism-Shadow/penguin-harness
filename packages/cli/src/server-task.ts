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
 * notice — the messages endpoint still holds the full history for `penguin session log`.
 */
import type { ApprovalDecision, AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { isHookContinue, isHookInput, isModelMessage } from "@prismshadow/penguin-core";

import type { GoalServerEvent, SseFrame, Messages } from "@prismshadow/penguin-server/cli";
import { ApiError, ServerClient, humanizeTokens } from "@prismshadow/penguin-server/cli";

import type { StreamRenderer } from "./render.js";
import { dim } from "./render.js";
import { TaskOutcome, type TaskEnd } from "./task-outcome.js";

/** Server events the watcher understands (structural subset of the server's ServerEvent union). */
interface ServerEventFrame {
  type: string;
  state?: "idle" | "running" | "compacting";
  contextWindow?: number | string;
  toolCall?: AmspRecord<ToolCallPayload>;
  origin?: string[];
  /** The follow-ups queued behind the run, oldest first (`task_state`). */
  pendingFollowUps?: Array<{ id: string; text: string }>;
  /** On an idle `task_state`: whether the Session owes no background report (absent from a server before the field). */
  quiescent?: boolean;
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

/** Hears of an outage that outlasts the first tries: once when it does, once when it is over. */
export interface OutageListener {
  lost(detail: string): void;
  back(): void;
}

/**
 * A Session's SSE subscription with Last-Event-ID reconnects. `next()` yields frames
 * across reconnects; `close()` ends it. A subscription that drops MID-TASK reconnects
 * up to `MAX_RECONNECTS` times with a short backoff (the counter resets whenever a
 * frame actually arrives); a still-failing stream throws to the consumer, or, after
 * `persist()`, goes on trying with growing pauses.
 */
export class SessionStream {
  private lastEventId: string | undefined;
  private closed = false;
  private readonly abort = new AbortController();
  private iterator: AsyncGenerator<SseFrame> | null = null;
  private attempts = 0;
  private outage: OutageListener | null = null;
  /** The outage under way has been told. */
  private told = false;
  /** Ends the pause before the next try. */
  private wake: (() => void) | null = null;
  /** The subscription was opened anew, and nobody has read its snapshot yet: see SessionView. */
  reopened = false;
  /** Frames up to this event id, within its epoch, were read before the history was: see skipThrough. */
  private through: { epoch: string; seq: number } | null = null;
  /** The ids of the follow-ups queued when `waitReady` returned (its snapshot's). */
  queuedAtReady: ReadonlySet<string> = new Set();

  private static readonly MAX_RECONNECTS = 5;

  /** How long to wait before a try, in ms: five quick ones, then ever longer up to 10 s. */
  static pauseBefore(attempt: number): number {
    const late = attempt - SessionStream.MAX_RECONNECTS;
    return late <= 0 ? 300 * attempt : Math.min(2000 * 2 ** (late - 1), 10_000);
  }

  constructor(
    private readonly client: ServerClient,
    private readonly sessionId: string,
    private readonly t: Messages,
  ) {}

  close(): void {
    this.closed = true;
    this.abort.abort();
    this.wake?.();
  }

  /**
   * From here on an outage is no end: the stream asks for the server until it is back, however
   * long that takes. Only a server that answers and refuses (the Session is gone) ends it.
   */
  persist(outage: OutageListener): void {
    this.outage = outage;
  }

  /** False from the moment the stream drops until a frame arrives again. */
  get connected(): boolean {
    return this.attempts === 0;
  }

  /**
   * From here on, `next()` passes over the record frames and `task_state` events published up
   * to `cursor` (the history read's run-form live tail, `<epoch>-<seq>`): the history, the
   * run's records and its `status` already hold them. Other server events still come through
   * (the subscription's pending approvals among them), as does anything of another epoch — a
   * server that restarted holds no run from before. A frame passed over still moves the
   * reconnect position.
   */
  skipThrough(cursor: string): void {
    this.through = parseEventId(cursor);
  }

  private covered(frame: SseFrame): boolean {
    if (this.through === null || frame.id === undefined) return false;
    const id = parseEventId(frame.id);
    if (id === null || id.epoch !== this.through.epoch) return false;
    if (id.seq > this.through.seq) {
      this.through = null; // ids only grow: nothing later is covered
      return false;
    }
    if (frame.event === undefined) return true;
    if (frame.event !== "server_event") return false;
    return (JSON.parse(frame.data) as { type?: string }).type === "task_state";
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
          this.iterator = null;
          await this.backoff();
          continue;
        }
        if (this.attempts > 0) this.reopened = true;
        this.attempts = 0;
        if (this.told) {
          this.told = false;
          this.outage?.back();
        }
        if (value.id !== undefined) this.lastEventId = value.id;
        if (this.covered(value)) continue;
        return value;
      } catch (err) {
        if (this.closed) return null;
        this.iterator = null;
        await this.backoff(err);
      }
    }
  }

  private async backoff(err?: unknown): Promise<void> {
    this.attempts += 1;
    if (this.attempts > SessionStream.MAX_RECONNECTS) {
      const detail = err instanceof Error ? err.message : String(err ?? "connection lost");
      const refused = err instanceof ApiError && err.status < 500;
      if (this.outage === null || refused) throw new Error(this.t.client.streamLost(detail));
      if (!this.told) {
        this.told = true;
        this.outage.lost(detail);
      }
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, SessionStream.pauseBefore(this.attempts));
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    this.wake = null;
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
        this.queuedAtReady = new Set((ev.pendingFollowUps ?? []).map((f) => f.id));
        return ev.state;
      }
    }
  }
}

/**
 * Asks about one call. `gone` is aborted when the call went with a server that restarted: the
 * prompt then answers null, and nothing is decided.
 */
export type ApprovalPrompt = (
  tc: AmspRecord<ToolCallPayload>,
  gone: AbortSignal,
) => Promise<ApprovalDecision | null>;

/** A tool call id is unique within one Session only: whose call it is belongs to the key. */
const callKey = (toolCallId: string, origin?: readonly string[]): string =>
  [...(origin ?? []), toolCallId].join(" ");

export interface WatchTaskOptions {
  client: ServerClient;
  sessionId: string;
  t: Messages;
  /** Renders the stream; omit for `--json` runs (messages are still parsed for text collection). */
  renderer?: StreamRenderer;
  /**
   * Answers an `approval_request` (the [Y/n] prompt); the decision is POSTed back.
   * Absent = the request is left pending untouched — a passive watcher (the poll form,
   * `--json` collectors) must never decide another surface's approvals.
   */
  approvalPrompt?: ApprovalPrompt;
  /** Goal mode: receives the dim round/summary lines (same rhythm as the core-direct loop had); a minimal sink so --json can swallow them. */
  goal?: { out: { write(text: string): unknown } };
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
  renderer?.followSession(opts.sessionId);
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
  // Approval prompts serialize on a promise chain: concurrent requests (parent +
  // subagent) must not interleave their Q&A on one stdin.
  let promptChain: Promise<unknown> = Promise.resolve();
  /** The calls asked about here that have no answer yet. */
  const questions = new Map<string, AbortController>();

  const answerApproval = (ev: ServerEventFrame): void => {
    const tc = ev.toolCall;
    if (tc === undefined || opts.approvalPrompt === undefined) return;
    const prompt = opts.approvalPrompt;
    const key = callKey(tc.payload.tool_call_id, ev.origin);
    if (questions.has(key)) return; // told again after a reconnect
    const gone = new AbortController();
    questions.set(key, gone);
    const run = async (): Promise<void> => {
      if (gone.signal.aborted) return;
      let decision: ApprovalDecision | null = "deny";
      renderer?.beginUserPrompt(tc);
      try {
        decision = await prompt(tc, gone.signal);
      } finally {
        questions.delete(key);
        // The decision line renders before the screen unlocks, keeping
        // call → prompt → result adjacent (same contract as the core-direct loop).
        if (decision !== null) renderer?.noteApprovalDecision(tc, decision);
        renderer?.endUserPrompt();
      }
      if (decision === null) return;
      try {
        await opts.client.request(
          "POST",
          `/api/sessions/${opts.sessionId}/approvals/${encodeURIComponent(tc.payload.tool_call_id)}`,
          { decision },
        );
      } catch {
        // Already decided (abort converged it) or the run ended: nothing to do.
      }
    };
    promptChain = promptChain.then(run, run);
  };

  /** Takes back the questions that the server, back after it was away, does not ask any more. */
  const takeBackLost = async (): Promise<void> => {
    const asked = await opts.client
      .request<{ approvals: Array<{ tool_call: ToolCallPayload; origin?: string[] }> }>(
        "GET",
        `/api/sessions/${opts.sessionId}/approvals`,
      )
      .then((res) => res.approvals.map((a) => callKey(a.tool_call.tool_call_id, a.origin)))
      .catch((): string[] => []);
    for (const [key, gone] of questions) if (!asked.includes(key)) gone.abort();
  };

  for (;;) {
    const frame = await nextFrameOrDeadline(stream, opts.deadlineMs);
    if (frame === "timeout") {
      timedOut = true;
      break;
    }
    if (frame === null) break;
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
        continue;
      }
      if (ev.type === "task_state") {
        if (ev.contextWindow !== undefined) renderer?.setContextWindow(ev.contextWindow);
        if (ev.state === "idle") {
          const owed =
            opts.untilQuiescent !== undefined &&
            ev.quiescent === false &&
            tally.end().status === "completed";
          if (!owed) {
            // A server that restarted has no question of the run that went with it.
            if (stream.reopened && questions.size > 0) await takeBackLost();
            break;
          }
          if (!awaitingReports) {
            awaitingReports = true;
            opts.untilQuiescent?.onWaiting?.(true);
          }
          continue;
        }
        if (awaitingReports) {
          // An owed report started the Session's next Task: the watch carries it.
          awaitingReports = false;
          opts.untilQuiescent?.onWaiting?.(false);
          opts.untilQuiescent?.onFollowUpTask?.();
        }
      }
      if (waiting) continue;
      if (ev.type === "approval_request") answerApproval(ev);
      if (ev.type === "goal_finished") {
        const finished = ev as unknown as GoalFinishedEvent;
        outcome = { outcome: finished.outcome, rounds: finished.rounds, tokensUsed: finished.used };
      }
      if (ev.type === "resync_required") {
        renderer?.printLine(dim(t.client.streamResynced()));
      }
      continue;
    }
    if (frame.event !== undefined) continue; // unknown named events: skip
    if (waiting) continue;
    const msg = JSON.parse(frame.data) as AmspRecord;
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
        if (renderer) renderer.printGoalRound(label, elapsed);
        else opts.goal.out.write(`${label}\n`);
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
  // Settle any prompt still in flight (the run ended while a question was open).
  await promptChain.catch(() => undefined);
  renderer?.endTask(Date.now() - segmentStartedAt);
  if (opts.goal && outcome) {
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
