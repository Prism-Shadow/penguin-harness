/**
 * ManagedSubagentSession — a subagent session capable of running in the background.
 *
 * Holds a `SubagentHandle` and drives its `run` (pump): the same child Session may run across
 * multiple rounds (the first round is initiated by `run_subagent`, later rounds append a Prompt
 * via `input_subagent`). Structurally mirrors a command session (ManagedSession): the parent tool
 * call collects output live within the yield window; output produced outside the window (while
 * running in the background) goes into a buffer, delivered all at once on the next access.
 *
 * Three kinds of output, each with its own destination:
 * - **Message buffer**: all of the child session's AmspRecord (already tagged with origin), for
 *   the parent tool call to forward to the frontend for rendering; capped in count, overflow
 *   drops the oldest (only affects frontend replay — the child Session's own Trace loses no
 *   data);
 * - **Text buffer**: assistant text deltas from the direct child layer (origin one hop), fed back
 *   as the parent tool's own output to the LLM; capped in capacity (prevents memory bloat),
 *   overflow drops the oldest with a marker;
 * - **Approval queue**: the child session's tool approval requests. While running in the
 *   background, the parent session may have no active tool call to forward approval through, so
 *   the request is queued and the child session blocks waiting; the parent tool call
 *   (run_subagent / input_subagent) attaches an approval sink (`attachApprovalSink`) within its
 *   window to consult Human one request at a time — if detached mid-consultation (window ends),
 *   the request stays queued, and a late-arriving decision still takes effect (settled guard,
 *   first to arrive wins).
 *
 * Mid-run control: `steer` queues a message on the child Session's own steering queue (the
 * mechanism a user steers the main session with), and `abortRun` aborts only the current
 * round via a per-run AbortController — the session survives both for follow-up prompts.
 * The model (input_subagent) and the host (subagents panel) converge on these same methods.
 *
 * Cleanup: `kill()` aborts the current run via AbortSignal, denies all pending approvals, and
 * releases child Session resources; idempotent. The child Session runs in-process, so there's no
 * need for a separate synchronous hard-kill path (its command sessions are reaped by their own
 * exit fallback); `killHard` is equivalent to `kill`.
 */
import type { AmspRecord, ApprovalDecision, ToolCallPayload } from "@prismshadow/amsp/records";
import type {
  ApprovalContext,
  ApproveFn,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  RunCutoff,
  SubagentHandle,
  ThinkingLevelName,
  ToolCallListing,
  ToolDetachResult,
} from "../../../interfaces/index.js";
import type { ToolResult } from "../types.js";
import { CappedTextBuffer, reportLabel, WakeSignal } from "../background/index.js";

/** Message buffer count cap: overflow drops the oldest (only frontend replay is affected — the child Session has its own Trace). */
const MESSAGE_BUFFER_CAP = 4096;
/** Text buffer capacity cap (characters): prevents a chatty child Agent from blowing up memory. */
const OUTPUT_BUFFER_CAP = 1024 * 1024; // 1 MiB

/** Terminal state of one run. `stopped`: somebody other than the parent's model ended it on purpose (see abortRun). */
export interface SubagentExit {
  status: "completed" | "failed" | "stopped";
  note?: string;
  /** Who stopped it, of a `stopped` run. */
  stoppedBy?: string;
}

/**
 * A pending approval request: the settled guard makes the decision first-to-arrive-wins
 * (late/duplicate decisions are ignored). `context` is what the child's policy wrapper said
 * about the call (a command-policy `ask` reason), handed on to whichever sink answers it.
 */
interface PendingApproval {
  toolCall: AmspRecord<ToolCallPayload>;
  context?: ApprovalContext;
  settled: boolean;
  resolve: (decision: ApprovalDecision) => void;
}

export class ManagedSubagentSession {
  /** When a round last started or ended here, or the model last reached the child: what eviction goes by. */
  lastUsed: number = Date.now();

  private readonly handle: SubagentHandle;
  private readonly abortCtrl = new AbortController();
  /**
   * Abort scope of the CURRENT run only: `abortRun` (input_subagent's `abort`, the panel's
   * stop button) fires this one, ending the round the way a user's stop ends a main-session
   * Task — the session itself survives for steering and follow-up runs, unlike `kill`.
   */
  private runCtrl: AbortController | null = null;

  private messages: AmspRecord[] = [];
  private readonly textBuffer = new CappedTextBuffer(OUTPUT_BUFFER_CAP, "earlier subagent output");

  private isRunning = false;
  /** The current round, then the handle's release after a kill: what whenSettled resolves on. */
  private settled: Promise<void> = Promise.resolve();
  private exitInfo: SubagentExit | null = null;
  private killed = false;

  private readonly approvals: PendingApproval[] = [];
  private sink: { approve: ApproveFn; detached: Promise<void> } | null = null;
  private sinkEpoch = 0;
  private pumpingApprovals = false;
  /**
   * Standing approval sink for background-launched sessions (`run_in_background`): the
   * launching call's own `ctx.approve`, consulted whenever no window sink is attached. A
   * background child has no parent tool call waiting on it, so without this its first
   * read-write tool parks at the approval queue forever — the "background subagent's
   * commands never run" failure. Window sinks (an active run_subagent/input_subagent
   * call) still take precedence while attached.
   */
  private persistentApprove: ApproveFn | null = null;
  /**
   * Live forwarding tap for background-launched sessions: child messages go here the moment
   * the pump produces them instead of waiting in the message buffer for the next poll. Set
   * once at launch; anything already buffered flushes through it first (order preserved).
   */
  private forwardTap: ((msg: AmspRecord) => void) | null = null;

  // Single wake point: new message / run finished / new approval request all wake a waiting waitWake through it.
  private readonly wakeSignal = new WakeSignal();

  constructor(handle: SubagentHandle, opts?: { resumeAgentId?: string }) {
    this.handle = handle;
    this.resumeAgentId = opts?.resumeAgentId;
    this.handle.onSubagentState?.(() => this.notifyState());
  }

  /**
   * The owning Agent recorded at spawn/resume for the revival path (undefined = the parent
   * Agent's own, i.e. a self-spawn): a released session's registry tombstone carries it so a
   * later input_subagent on the same id can resume the child (see SubagentSessionManager).
   */
  readonly resumeAgentId: string | undefined;

  /** Child Session id (one hop of a message's origin); `subagent_id` is derived from its tail so the frontend can correlate it. */
  get sessionId(): string {
    return this.handle.sessionId;
  }

  /** One-shot take of the child's origin-tagged session_meta (see SubagentHandle.takeMeta); null when the handle predates the seam or the meta already went out. */
  takeMeta(): AmspRecord | null {
    return this.handle.takeMeta?.() ?? null;
  }

  /** Whether a round of the task is currently running. */
  get running(): boolean {
    return this.isRunning;
  }

  /** Terminal state of the most recent run; null if no round has ever completed. */
  get exit(): SubagentExit | null {
    return this.exitInfo;
  }

  /** Number of pending approval requests (the parent tool uses this to hint the model to poll again). */
  get pendingApprovals(): number {
    return this.approvals.length;
  }

  /** Whether there's unread output (buffered messages or text); used to re-check the predicate before waiting (see collect.ts). */
  get hasPending(): boolean {
    return this.messages.length > 0 || !this.textBuffer.isEmpty;
  }

  /** Whether the session has been killed/disposed (used by the manager's live index to drop dead entries lazily). */
  get disposed(): boolean {
    return this.killed;
  }

  /**
   * Starts a new round of the task on the child Session (async pump, doesn't block the caller).
   * `messages` is the round's input in the same AmspRecord shape `steer` takes — the caller
   * owns their `sender`, so a model dispatch and a human's panel message stay distinguishable
   * in the child's Trace. `opts.suppressDoneReport` keeps the settle watcher quiet for this round — a HOST-initiated
   * round is the user's own conversation with the child, not work the model dispatched, so the
   * parent must not receive a completion notice for it. Throws if already disposed or still
   * running (converted to an explanatory output by the caller).
   */
  startRun(messages: AmspRecord[], opts?: { suppressDoneReport?: boolean }): void {
    if (this.killed) throw new Error("subagent session disposed");
    if (this.isRunning) throw new Error("subagent is still running");
    this.isRunning = true;
    this.lastUsed = Date.now();
    this.exitInfo = null;
    this.stopper = null;
    this.heldStop = false;
    this.reportCurrentRun = opts?.suppressDoneReport !== true;
    this.roundText = roundInputText(messages);
    this.runCtrl = new AbortController();
    this.notifyState();
    this.settled = this.pump(messages, this.runCtrl);
  }

  /** The text the current (or last) round was started with; empty before any round or for a round started without text. */
  private roundText = "";

  /**
   * What the current (or last) round was asked to do: the text it was started with. A
   * completion report armed by a call that did not start the round (a poll moved to the
   * background) labels the report with it, so the notice names the work, not the poll.
   */
  get roundPrompt(): string {
    return this.roundText;
  }

  /**
   * Makes the round in flight report its completion even though the host started it (see
   * startRun's suppressDoneReport): the model has just put its own stake in it — steered it,
   * or was waiting on it when the user moved the wait to the background — and was told the
   * result will arrive on its own. No-op when idle; the model's own abort later still silences it.
   */
  claimRoundReport(): void {
    if (this.isRunning) this.reportCurrentRun = true;
  }

  /** Resolves once the current round has finished writing, its release after a kill included. */
  whenSettled(): Promise<void> {
    return this.settled;
  }

  /**
   * Messages for the round in flight that its Session does not take yet: its context still
   * opens (MCP servers connect), or its Task ended an instant ago. The pump hands them on.
   */
  private undelivered: AmspRecord[][] = [];
  /** Held messages the child has taken since, and has not sent its model yet. */
  private handedOn: AmspRecord[][] = [];

  /**
   * Queues a steering message for the current run (the same channel a user steers the main
   * session with — see SubagentHandle.steer), at any moment of it: what the child cannot take
   * yet is held for it (see `undelivered`). False when idle, killed, or the handle predates
   * steering: the caller then falls back to a follow-up run or reports "not running".
   */
  steer(messages: AmspRecord[]): boolean {
    if (this.killed || !this.isRunning || !this.handle.steer) return false;
    this.deliverSteering();
    if (this.undelivered.length > 0 || !this.handle.steer(messages)) {
      this.undelivered.push(messages);
    }
    return true;
  }

  /** Hands the held messages to the child in the order they were sent, as far as it takes them. */
  private deliverSteering(): void {
    while (this.undelivered.length > 0 && this.handle.steer?.(this.undelivered[0]!)) {
      this.handedOn.push(this.undelivered.shift()!);
    }
  }

  /** Who stopped the round in flight, when that was not the parent's model (see abortRun). */
  private stopper: string | null = null;

  /**
   * Aborts the CURRENT run only (see runCtrl); the session stays alive for steering and
   * follow-up prompts. False when no run is in flight. The exit lands asynchronously through
   * the pump, so callers observe settlement via waitWake/running like any other run end.
   *
   * `stoppedBy` names who stopped it when that was not the parent's model ("the user"): the
   * round ends as `stopped`, and a parent that waits for its result is told like of any other
   * end. Without it nothing is reported, whoever else stops the round too: the model's own
   * abort returns the outcome (input_subagent), and a teardown has nobody to tell.
   */
  abortRun(stoppedBy?: string): boolean {
    if (this.killed || !this.isRunning) return false;
    if (stoppedBy === undefined) this.reportCurrentRun = false;
    else if (this.runCtrl?.signal.aborted !== true) this.stopper = stoppedBy;
    for (const req of [...this.approvals]) this.settle(req, "deny");
    this.runCtrl?.abort();
    return true;
  }

  /** Pins the child's thinking level (see SubagentHandle.setThinkingLevel); false when the session is dead or the handle predates the pin. */
  setThinkingLevel(level: ThinkingLevelName): boolean {
    if (this.killed || !this.handle.setThinkingLevel) return false;
    this.handle.setThinkingLevel(level);
    return true;
  }

  /** Executing tool calls of this child Session (or a nested child when `targetSessionId` is given). */
  listToolCalls(targetSessionId?: string): ToolCallListing[] {
    if (this.killed) return [];
    return this.handle.listToolCalls?.(targetSessionId) ?? [];
  }

  /** Background command processes owned by this child Session (or a nested child when `targetSessionId` is given). */
  listBackgroundCommands(targetSessionId?: string): BackgroundCommandInfo[] {
    if (this.killed) return [];
    return this.handle.listBackgroundCommands?.(targetSessionId) ?? [];
  }

  /** Kills one background command process of this child Session (or a nested child when `targetSessionId` is given). */
  killBackgroundCommand(processId: string, targetSessionId?: string): boolean {
    if (this.killed) return false;
    return this.handle.killBackgroundCommand?.(processId, targetSessionId) ?? false;
  }

  /** Detaches one executing tool call of this child Session (or a nested child when `targetSessionId` is given). */
  detachToolCall(toolCallId: string, targetSessionId?: string): ToolDetachResult {
    if (this.killed) return "not_running";
    return this.handle.detachToolCall?.(toolCallId, targetSessionId) ?? "not_running";
  }

  /** Live nested subagent child sessions owned by this child Session. */
  listNestedSubagents(): BackgroundSubagentInfo[] {
    if (this.killed) return [];
    return this.handle.listBackgroundSubagents?.() ?? [];
  }

  /** Aborts one nested subagent child session's current run. */
  abortNestedSubagentRun(childSessionId: string, stoppedBy?: string): boolean {
    if (this.killed) return false;
    return this.handle.abortBackgroundSubagentRun?.(childSessionId, stoppedBy) ?? false;
  }

  // Run-state observer (host liveness): fired on every isRunning flip — startRun and the
  // pump's settle. The event carries no payload; observers re-read `running`.
  private stateListener: (() => void) | null = null;

  /** Attaches the single run-state listener (the manager's aggregate notifier). */
  onStateChange(cb: () => void): void {
    this.stateListener = cb;
  }

  private notifyState(): void {
    this.stateListener?.();
  }

  /** Takes the buffered child-session messages (already tagged with origin, for the parent tool to forward). */
  drainMessages(): AmspRecord[] {
    if (this.messages.length === 0) return [];
    const out = this.messages;
    this.messages = [];
    return out;
  }

  /** Takes the currently unread child Agent text (including the drop marker); clears the buffer. */
  drainText(): string {
    return this.textBuffer.drain();
  }

  /** The child's most recent complete assistant text, across every round; null before it says anything (see the pump). */
  private lastAnswer: string | null = null;

  /** What the child last said — the idempotent snapshot input_subagent returns and a completion report carries. */
  get lastAssistantText(): string | null {
    return this.lastAnswer;
  }

  /** External wakeup (e.g. the parent tool call was aborted): makes a waiting `waitWake` return immediately. */
  wakeup(): void {
    this.wakeSignal.notify();
  }

  // Settle watcher (completion reports of a session left running unattended): once armed, fires
  // at the end of EVERY round (later input_subagent rounds included), until disarmed. A round
  // the parent's model aborted stays silent — it reads the outcome directly (see abortRun).
  private settleWatcher: (() => void) | null = null;

  /** Arms the completion-report watcher (replacing any previous one); fires immediately (microtask) when the session is already idle with a terminal state. */
  onSettled(cb: () => void): void {
    this.settleWatcher = cb;
    if (!this.isRunning && this.exitInfo !== null) queueMicrotask(() => this.fireSettleWatcher());
  }

  /** Disarms the completion-report watcher (deliberate kill / dispose). */
  clearSettleWatcher(): void {
    this.settleWatcher = null;
  }

  /**
   * Whether the round in flight will end with a completion report: running, with the watcher
   * armed and this round not silenced (a host-started round, see startRun). The parent is
   * then still owed a result, so it is not quiescent (see Session.hasOutstandingBackgroundWork).
   */
  get reportsRound(): boolean {
    return this.isRunning && !this.killed && this.settleWatcher !== null && this.reportCurrentRun;
  }

  /** Attaches the standing approval sink of a background launch (see persistentApprove) and drains anything already queued. */
  setPersistentApprovalSink(approve: ApproveFn): void {
    this.persistentApprove = approve;
    void this.pumpApprovals();
  }

  /**
   * Host-provided session-lifetime fallback approval sink (see
   * EnvironmentInterface.setSubagentApprovalFallback): consulted when neither a window sink
   * nor a background launch's standing sink exists, so a child's approval escalates to the
   * user instead of parking until the model's next poll. Lowest precedence of the three.
   */
  private fallbackApprove: ApproveFn | null = null;

  /** Attaches the host fallback approval sink (see fallbackApprove) and drains anything already queued. */
  setFallbackApprovalSink(approve: ApproveFn): void {
    this.fallbackApprove = approve;
    void this.pumpApprovals();
  }

  /** The active standing sink: a background launch's own, else the host fallback; null without either. */
  private standingApprove(): ApproveFn | null {
    return this.persistentApprove ?? this.fallbackApprove;
  }

  /** Whether a live forwarding tap is attached (host paths attach one on first touch; see setMessageTap). */
  get hasMessageTap(): boolean {
    return this.forwardTap !== null;
  }

  /** Attaches the live forwarding tap of a background launch (see forwardTap), flushing the buffered backlog through it in order. */
  setMessageTap(tap: (msg: AmspRecord) => void): void {
    const backlog = this.messages;
    this.messages = [];
    this.forwardTap = tap;
    for (const msg of backlog) tap(msg);
  }

  /** Whether the round in flight (or the last one) should fire the settle watcher: false for host-initiated rounds (see startRun). */
  private reportCurrentRun = true;

  /** Polls that wait on the round, and whether the report of a stop waits for them (see holdStopReport). */
  private polls = 0;
  private heldStop = false;

  private fireSettleWatcher(): void {
    const cb = this.settleWatcher;
    if (!cb || this.killed || !this.reportCurrentRun) return;
    this.heldStop = this.polls > 0 && this.exitInfo?.status === "stopped";
    if (!this.heldStop) cb();
  }

  /**
   * A stop is told once. While a poll waits on the round, the report of one is held; the
   * returned release takes whether the poll returned the round's end. If it did, its result has
   * told the stop; if not, the report goes out once the last of the polls has given up.
   */
  holdStopReport(): (told: boolean) => void {
    this.polls += 1;
    return (told) => {
      this.polls -= 1;
      if (told) this.heldStop = false;
      else if (this.heldStop) this.fireSettleWatcher();
    };
  }

  /** Waits for "woken up" or `ms` to expire, whichever comes first. */
  async waitWake(ms: number): Promise<void> {
    await this.wakeSignal.wait(ms);
  }

  /**
   * Attaches an approval sink: the parent tool call active within the window hands in its own
   * `ctx.approve`, and queued approval requests are consulted with Human through it one at a
   * time. Returns a detach function (called when the window ends); a later attach replaces the
   * former one.
   */
  attachApprovalSink(approve: ApproveFn): () => void {
    const epoch = ++this.sinkEpoch;
    let onDetach!: () => void;
    const detached = new Promise<void>((resolve) => {
      onDetach = resolve;
    });
    this.sink = { approve, detached };
    void this.pumpApprovals();
    return () => {
      if (this.sinkEpoch === epoch) this.sink = null;
      onDetach();
    };
  }

  /**
   * Cleanup: aborts the current run, denies pending approvals, releases child Session resources;
   * idempotent. `reason` is the abort reason the run sees (a server shutdown's makes its Trace
   * record `server_shutdown`); the child's own children are ended with it first, so they record
   * the same cause.
   */
  kill(reason?: unknown): void {
    if (this.killed) return;
    this.killed = true;
    if (reason !== undefined) void this.handle.disposeSubagents?.(reason).catch(() => {});
    this.abortCtrl.abort(reason);
    for (const req of [...this.approvals]) this.settle(req, "deny");
    // If running, released by pump's finally after it finishes; otherwise released immediately.
    if (!this.isRunning) this.settled = this.release();
    this.wakeSignal.notify();
  }

  /** Releases the child Session. A release that fails leaves nothing to do, and nobody may be waiting for it (an eviction). */
  private async release(): Promise<void> {
    try {
      await this.handle.dispose();
    } catch {
      // The child is gone either way.
    }
  }

  /** Synchronous hard-kill path: the child Session runs in-process with no separate OS resources, so this is equivalent to `kill`. */
  killHard(): void {
    this.kill();
  }

  // -------------------------------------------------------------------------
  // Internal: pump and buffering
  // -------------------------------------------------------------------------

  /**
   * Drives one round: buffers messages and text, settling the terminal state when it ends. The
   * round is one `handle.run`, and one more for a message that came as its Task ended.
   *
   * A round can fail before a held message got to the child's model. The round's note then
   * names it, and with the note the report or tool result that carries it. A round a person
   * started reports to nobody: there the message opens the next round, as it would have a moment
   * later. A stop drops it.
   */
  private async pump(messages: AmspRecord[], runCtrl: AbortController): Promise<void> {
    let wroteAny = false;
    // Whether the round was cut off early (a user abort, a terminal LLM failure, a
    // mid-task compaction failure): read from the run generator's return value — the
    // child engine states it directly; a cut-off round is reported failed, not completed.
    let cut: RunCutoff | null = null;
    try {
      // Either scope ends the round: the session-lifetime kill, or this run's own abort.
      // Manual iteration (not for-await) so the handle's return value — whether the round
      // was cut off — is read; a child session failure doesn't throw.
      const signal = AbortSignal.any([this.abortCtrl.signal, runCtrl.signal]);
      const run = (input: AmspRecord[]) =>
        this.handle.run({ messages: input, signal, approve: this.childApprove });
      let it = run(messages);
      for (;;) {
        const res = await it.next();
        if (res.done) {
          // Older embedders' handles may return nothing: that counts as ran-to-completion.
          cut = res.value ?? null;
          if (cut !== null || signal.aborted || this.undelivered.length === 0) break;
          it = run(this.undelivered.splice(0).flat());
          continue;
        }
        const msg = res.value;
        this.deliverSteering();
        this.bufferMessage(msg);
        if ((msg.origin?.length ?? 0) === 1) {
          const p = msg.payload as {
            type?: string;
            event_type?: string;
            text?: string;
          };
          if (
            p.type === "partial_text" &&
            p.event_type === "delta" &&
            typeof p.text === "string" &&
            p.text
          ) {
            wroteAny = true;
            this.appendText(p.text);
          } else if (
            p.type === "text" &&
            (p as { role?: string }).role === "assistant" &&
            typeof p.text === "string" &&
            p.text
          ) {
            // The child's most recent COMPLETE utterance: what input_subagent hands the model
            // and what a completion report carries — an idempotent "what it last said"
            // snapshot rather than an incremental delta drain.
            wroteAny = true;
            this.lastAnswer = p.text;
          } else if (
            p.type === "text" &&
            this.handedOn.length > 0 &&
            p.text?.includes(firstLine(this.handedOn[0]!))
          ) {
            // The child's input on its way to the model, with the oldest message handed on in it.
            this.handedOn.shift();
          }
        }
        this.wakeSignal.notify();
      }
      if (cut !== null) {
        // The note reaches the parent model: the cause code plus the raw detail.
        const detail = cut.errorMessage;
        const cause = cut.errorCode ?? (cut.kind === "abort" ? "aborted" : cut.kind);
        this.exitInfo = {
          status: "failed",
          note: `[subagent ${cut.kind === "abort" ? "aborted" : "failed"}: ${cause}${detail ? ` — ${detail}` : ""}]`,
        };
      } else if (!wroteAny) {
        this.exitInfo = {
          status: "completed",
          note: "[subagent finished without a text answer]",
        };
      } else {
        this.exitInfo = { status: "completed" };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.exitInfo = { status: "failed", note: `[subagent error: ${message}]` };
    }
    if (this.stopper !== null && this.exitInfo.status === "failed") {
      const stoppedBy = this.stopper;
      this.exitInfo = { status: "stopped", stoppedBy, note: `[subagent stopped by ${stoppedBy}]` };
    }
    // The round is over only once the killed child's own release (its children's) is.
    if (this.killed) await this.release();
    const stopped = this.killed || runCtrl.signal.aborted || cut?.kind === "abort";
    const held = [...this.handedOn.splice(0), ...this.undelivered.splice(0)];
    const failure = this.exitInfo;
    const lost = stopped || failure?.status !== "failed" ? [] : held;
    this.isRunning = false;
    this.lastUsed = Date.now();
    if (lost.length > 0 && !this.reportCurrentRun) {
      this.startRun(lost.flat(), { suppressDoneReport: true });
      return;
    }
    if (lost.length > 0) {
      const named = lost.map((input) => {
        const line = firstLine(input);
        return line === "" ? "a message without text" : `"${reportLabel(line)}"`;
      });
      this.exitInfo = {
        status: "failed",
        note: `${failure?.note} [not delivered to the subagent: ${named.join(", ")}]`,
      };
    }
    this.wakeSignal.notify();
    this.notifyState();
    this.fireSettleWatcher();
  }

  private bufferMessage(msg: AmspRecord): void {
    // A live tap (background launch) replaces buffering outright: the frontend receives the
    // message immediately, and a later poll must not deliver a second copy.
    if (this.forwardTap) {
      this.forwardTap(msg);
      return;
    }
    this.messages.push(msg);
    // Overflow drops the oldest: only affects frontend replay — the child Session's Trace and text buffer are unaffected.
    if (this.messages.length > MESSAGE_BUFFER_CAP) this.messages.shift();
  }

  private appendText(text: string): void {
    this.textBuffer.append(text);
  }

  // -------------------------------------------------------------------------
  // Internal: approval queue
  // -------------------------------------------------------------------------

  /** Approval callback handed to the child Session: the request is queued and waits for some parent tool call to consult Human and give a decision. */
  private readonly childApprove: ApproveFn = (toolCall, context) => {
    if (this.killed) return Promise.resolve("deny");
    return new Promise<ApprovalDecision>((resolve) => {
      this.approvals.push({
        toolCall,
        ...(context !== undefined ? { context } : {}),
        settled: false,
        resolve,
      });
      this.wakeSignal.notify(); // Wake the parent tool call waiting within the window, so it can consult as soon as possible
      void this.pumpApprovals();
    });
  };

  /** Settles an approval decision: first to arrive wins, late/duplicate decisions are ignored. */
  private settle(req: PendingApproval, decision: ApprovalDecision): void {
    if (req.settled) return;
    req.settled = true;
    const idx = this.approvals.indexOf(req);
    if (idx >= 0) this.approvals.splice(idx, 1);
    req.resolve(decision);
    this.wakeSignal.notify();
  }

  /**
   * Hands the request at the head of the queue to an approval sink, one at a time: the
   * window sink of an active run_subagent/input_subagent call when attached, else the
   * standing sink of a background launch (persistentApprove). A window consultation stops
   * when the window ends (the sink is detached) — unresolved requests stay queued for the
   * next sink; a standing consultation simply awaits the decision (there is no window to
   * end). If a consultation already in flight resolves late, the decision still takes
   * effect via settle.
   */
  private async pumpApprovals(): Promise<void> {
    if (this.pumpingApprovals) return;
    this.pumpingApprovals = true;
    try {
      while ((this.sink !== null || this.standingApprove() !== null) && this.approvals.length > 0) {
        const req = this.approvals[0]!;
        const sink = this.sink;
        if (sink === null) {
          await this.standingApprove()!(...consultArgs(req)).then(
            (d) => this.settle(req, d),
            () => this.settle(req, "deny"), // An approval sink error is treated as a denial (avoids leaving the child session stuck forever)
          );
          continue;
        }
        const answer = sink.approve(...consultArgs(req)).then(
          (d) => this.settle(req, d),
          () => this.settle(req, "deny"),
        );
        await Promise.race([answer, sink.detached]);
        if (req.settled) continue;
        if (this.sink && this.sink !== sink) continue; // The sink was replaced by a new call: retry with the new sink
        if (this.standingApprove() !== null) continue; // Window gone but a standing sink exists: fall through to it next round
        break; // The sink was detached and still unresolved: stay queued for the next sink
      }
    } finally {
      this.pumpingApprovals = false;
    }
  }
}

/** The text of a round's input records (a text payload's `text`, joined); other payloads carry none. */
function roundInputText(messages: readonly AmspRecord[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    const p = m.payload as { type?: string; text?: unknown };
    if (p.type === "text" && typeof p.text === "string") parts.push(p.text);
  }
  return parts.join("\n");
}

/**
 * The first line of a message that has text: what it is recognized by in the child's input,
 * whichever way that wraps and joins it, and what a report quotes of it.
 */
function firstLine(messages: readonly AmspRecord[]): string {
  const lines = roundInputText(messages).split("\n");
  return lines.find((line) => line.trim() !== "")?.trim() ?? "";
}

/** The arguments a sink is consulted with: the call, plus its context when the child's wrapper attached one. */
function consultArgs(req: PendingApproval): Parameters<ApproveFn> {
  return req.context === undefined ? [req.toolCall] : [req.toolCall, req.context];
}

/** Converts a run's terminal state into a tool result (note is appended outside the truncation, so it isn't lost with long output). A child run that failed or was stopped is fatal for this call — nothing retries a tool. */
export function resultForSubagentExit(exit: SubagentExit | null): ToolResult {
  if (!exit) return { status: "completed" };
  return {
    status: exit.status === "completed" ? "completed" : "fatal",
    ...(exit.note !== undefined ? { note: exit.note } : {}),
  };
}
