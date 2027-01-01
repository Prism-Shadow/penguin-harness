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
 *   as the parent tool's own output to the LLM; one per round, so that a call never reads another
 *   round's; capped in capacity (prevents memory bloat), overflow drops the oldest with a marker;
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
  BackgroundTaskDoneEvent,
  RunCutoff,
  SubagentHandle,
  ThinkingLevelName,
  ToolCallListing,
  ToolDetachResult,
} from "../../../interfaces/index.js";
import type { ToolResult } from "../types.js";
import { CappedTextBuffer, WakeSignal } from "../background/index.js";

/** Message buffer count cap: overflow drops the oldest (only frontend replay is affected — the child Session has its own Trace). */
const MESSAGE_BUFFER_CAP = 4096;
/** Text buffer capacity cap (characters): prevents a chatty child Agent from blowing up memory. */
const OUTPUT_BUFFER_CAP = 1024 * 1024; // 1 MiB

/** Terminal state of one run. */
export interface SubagentExit {
  status: "completed" | "failed";
  note?: string;
}

/**
 * One round of the child: what it was asked, how it ended, and the completion report its end owes
 * the parent. The next round can start the moment this one is over, before a caller that waited
 * on it has woken up or its report has gone out, so both go by the round and not by the child.
 */
export class SubagentRound {
  running = true;
  /** What the model said the call that started it is for; empty when it said nothing, and for a round the host started. */
  purpose = "";
  /** Since when its end is owed to the parent (epoch ms): its start, or the later moment the parent claimed it (see claimRoundReport). */
  owedSince = Date.now();
  /** Its terminal state; null while it runs. */
  exit: SubagentExit | null = null;
  /** The child's most recent complete assistant text in it; null before it says anything (see the pump). */
  answer: string | null = null;
  /** Its text deltas that no call has read yet, including the drop marker. */
  readonly unread = new CappedTextBuffer(OUTPUT_BUFFER_CAP, "earlier subagent output");
  /** Whether the host stopped it and the parent is to be told (see abortRun). */
  stopped = false;
  /** Whether a host took its report back (see EnvironmentInterface.silenceBackgroundWork): it is the parent's work still, unlike a round the host started. */
  silenced = false;
  /** The completion report sent for it, if one was (see armSubagentDoneReport): a call that returns the round's end itself withdraws it. */
  report: BackgroundTaskDoneEvent | null = null;
  /** Callers waiting on the round itself (see hold). */
  private waiting = 0;
  /** Sends the report that came due while they waited. */
  private due: (() => void) | null = null;

  constructor(
    /** What it was asked to do: the text it was started with, else the model's first message to it. */
    public prompt: string,
    /** What the child had said last when the round began; null for nothing. */
    private readonly saidBefore: string | null,
    /** Whether its end is still to be reported: not for a round the host started (see startRun) or one that was aborted, unless a call has left it unattended since (see claimRoundReport); nor once it was reported, or seen by a caller that returns it. */
    public reports: boolean,
  ) {}

  /** What the child has said last as of this round, words from before it included: the idempotent snapshot a poll returns. */
  get lastSaid(): string | null {
    return this.answer ?? this.saidBefore;
  }

  /** Reports the round's end through `send`, at most once: now, or when the callers waiting on the round have all let go of it without seeing the end. */
  reportEnd(send: () => void): void {
    if (!this.reports) return;
    if (this.waiting > 0) {
      this.due = send;
      return;
    }
    this.reports = false;
    send();
  }

  /**
   * Holds the report back while a caller waits on the round itself (input_subagent's poll
   * window). The returned release takes whether the caller saw the round end: if it did, its own
   * result carries the outcome and nothing is left to report; if it did not (it gave up first), a
   * report that came due meanwhile is sent now, unless another caller still waits. A round still
   * running at the release reports its end as usual.
   */
  hold(): (sawEnd: boolean) => void {
    this.waiting += 1;
    let held = true;
    return (sawEnd) => {
      if (!held) return;
      held = false;
      this.waiting -= 1;
      if (sawEnd) this.reports = false;
      if (this.due) this.reportEnd(this.due);
    };
  }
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
  /** Timestamp of the last access (used for the eviction policy). */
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

  /** The round in flight, or else the last one; null before any. */
  round: SubagentRound | null = null;
  /** The current round, then the handle's release after a kill: what whenSettled resolves on. */
  private settled: Promise<void> = Promise.resolve();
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
    return this.round?.running ?? false;
  }

  /** Number of pending approval requests (the parent tool uses this to hint the model to poll again). */
  get pendingApprovals(): number {
    return this.approvals.length;
  }

  /** Whether there's unread output (buffered messages or text); used to re-check the predicate before waiting (see collect.ts). */
  get hasPending(): boolean {
    return this.messages.length > 0 || this.round?.unread.isEmpty === false;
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
   * parent must not receive a completion notice for it. Returns the round. Throws if already
   * disposed or still running (converted to an explanatory output by the caller).
   */
  startRun(messages: AmspRecord[], opts?: { suppressDoneReport?: boolean }): SubagentRound {
    if (this.killed) throw new Error("subagent session disposed");
    if (this.running) throw new Error("subagent is still running");
    const round = new SubagentRound(
      roundInputText(messages),
      this.round?.lastSaid ?? null,
      opts?.suppressDoneReport !== true,
    );
    this.round = round;
    this.runCtrl = new AbortController();
    this.notifyState();
    this.settled = this.pump(round, messages, this.runCtrl);
    return round;
  }

  /**
   * Makes the round in flight report its completion even though the host started it (see
   * startRun's suppressDoneReport): the model has just put its own stake in it — steered it,
   * or was waiting on it when the user moved the wait to the background — and was told the
   * result will arrive on its own. No-op when idle; an abort later still silences it.
   */
  claimRoundReport(): void {
    const { round } = this;
    if (!round?.running || round.reports) return;
    round.reports = true;
    round.owedSince = Date.now();
  }

  /** Resolves once the current round has finished writing, its release after a kill included. */
  whenSettled(): Promise<void> {
    return this.settled;
  }

  /**
   * Queues a steering message for the current run (the same channel a user steers the main
   * session with — see SubagentHandle.steer). False when idle, killed, or the handle predates
   * steering: the caller then falls back to a follow-up run or reports "not running".
   */
  steer(messages: AmspRecord[]): boolean {
    if (this.killed || !this.running) return false;
    return this.handle.steer?.(messages) ?? false;
  }

  /**
   * Aborts the CURRENT run only (see runCtrl); the session stays alive for steering and
   * follow-up prompts. False when no run is in flight. The exit lands asynchronously through
   * the pump (status failed with an aborted note), so callers observe settlement via
   * waitWake/running like any other run end.
   */
  abortRun(tellParent = false): boolean {
    if (this.killed || !this.round?.running) return false;
    // An abort is always an explicit actor's gesture whose outcome that actor sees directly
    // (the input_subagent call's own result, or the panel the user pressed stop on): the
    // settling round must not additionally fire a completion report at the parent. Unless the
    // parent goes on with nobody there to tell it (see EnvironmentInterface.reportAllBackgroundWork).
    if (tellParent) this.round.stopped = true;
    else this.round.reports = false;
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
  abortNestedSubagentRun(childSessionId: string): boolean {
    if (this.killed) return false;
    return this.handle.abortBackgroundSubagentRun?.(childSessionId) ?? false;
  }

  // Run-state observer (host liveness): fired on every flip of `running` — startRun and the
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

  /** External wakeup (e.g. the parent tool call was aborted): makes a waiting `waitWake` return immediately. */
  wakeup(): void {
    this.wakeSignal.notify();
  }

  // Settle watcher (completion reports of a session left running unattended): once armed, fires
  // at the end of EVERY round (later input_subagent rounds included), until disarmed. A round
  // ended by an explicit per-run abort stays silent — the aborter reads the outcome directly.
  private settleWatcher: ((round: SubagentRound) => void) | null = null;

  /** Arms the completion-report watcher (replacing any previous one); fires immediately (microtask) when the session is already idle with a terminal state still to be reported. */
  onSettled(cb: (round: SubagentRound) => void): void {
    this.settleWatcher = cb;
    const { round } = this;
    if (round && !round.running) queueMicrotask(() => this.fireSettleWatcher(round));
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
    if (this.killed || this.settleWatcher === null || !this.round) return false;
    return this.round.running && this.round.reports;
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

  private fireSettleWatcher(round: SubagentRound): void {
    const cb = this.settleWatcher;
    if (cb && !this.killed) round.reportEnd(() => cb(round));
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
    if (!this.running) this.settled = Promise.resolve(this.handle.dispose());
    this.wakeSignal.notify();
  }

  /** Synchronous hard-kill path: the child Session runs in-process with no separate OS resources, so this is equivalent to `kill`. */
  killHard(): void {
    this.kill();
  }

  // -------------------------------------------------------------------------
  // Internal: pump and buffering
  // -------------------------------------------------------------------------

  /** Drives one round of `handle.run`: buffers messages and text, settling the terminal state when it ends. */
  private async pump(
    round: SubagentRound,
    messages: AmspRecord[],
    runCtrl: AbortController,
  ): Promise<void> {
    let wroteAny = false;
    // Whether the round was cut off early (a user abort, a terminal LLM failure, a
    // mid-task compaction failure): read from the run generator's return value — the
    // child engine states it directly; a cut-off round is reported failed, not completed.
    let cut: RunCutoff | null = null;
    try {
      // Either scope ends the round: the session-lifetime kill, or this run's own abort.
      // Manual iteration (not for-await) so the handle's return value — whether the round
      // was cut off — is read; a child session failure doesn't throw.
      const it = this.handle.run({
        messages,
        signal: AbortSignal.any([this.abortCtrl.signal, runCtrl.signal]),
        approve: this.childApprove,
      });
      for (;;) {
        const res = await it.next();
        if (res.done) {
          // Older embedders' handles may return nothing: that counts as ran-to-completion.
          cut = res.value ?? null;
          break;
        }
        const msg = res.value;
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
            round.unread.append(p.text);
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
            round.answer = p.text;
          }
        }
        this.wakeSignal.notify();
      }
      if (cut !== null) {
        // The note reaches the parent model: the cause code plus the raw detail.
        const detail = cut.errorMessage;
        const cause = cut.errorCode ?? (cut.kind === "abort" ? "aborted" : cut.kind);
        round.exit = {
          status: "failed",
          note: `[subagent ${cut.kind === "abort" ? "aborted" : "failed"}: ${cause}${detail ? ` — ${detail}` : ""}]`,
        };
      } else if (!wroteAny) {
        round.exit = {
          status: "completed",
          note: "[subagent finished without a text answer]",
        };
      } else {
        round.exit = { status: "completed" };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      round.exit = { status: "failed", note: `[subagent error: ${message}]` };
    } finally {
      try {
        // The round is over only once the killed child's own release (its children's) is.
        if (this.killed) await this.handle.dispose();
      } finally {
        round.running = false;
        this.wakeSignal.notify();
        this.notifyState();
        this.fireSettleWatcher(round);
      }
    }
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

/** The arguments a sink is consulted with: the call, plus its context when the child's wrapper attached one. */
function consultArgs(req: PendingApproval): Parameters<ApproveFn> {
  return req.context === undefined ? [req.toolCall] : [req.toolCall, req.context];
}

/** Converts a run's terminal state into a tool result (note is appended outside the truncation, so it isn't lost with long output). A failed child run is fatal for this call — nothing retries a tool. */
export function resultForSubagentExit(exit: SubagentExit | null): ToolResult {
  if (!exit) return { status: "completed" };
  return {
    status: exit.status === "failed" ? "fatal" : exit.status,
    ...(exit.note !== undefined ? { note: exit.note } : {}),
  };
}
