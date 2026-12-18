/**
 * context_engine — the ReAct loop, whole, in this one file.
 *
 * The engine handles AMSP records only: it moves them between the Human, the LLM and the
 * Environment, and writes every observable action to the Trace. Human is the SDK's boundary,
 * not an interface: input is the Prompt passed to `run` (plus the abort signal and the approval
 * callback in `RunOptions`), output is the record stream `run` yields. The LLM object is
 * stateful — it holds the history — so the engine only ever hands it what is new.
 *
 * The algorithm, in the order this file tells it:
 *
 *   1. A **Task** (`run`) is a loop of requests. The Prompt, with whatever the engine still
 *      holds for the model (a context's opening, a carry-over), is the first turn's input.
 *   2. A **request** (`request`) streams one reply. Each complete tool call goes through the
 *      approval boundary the moment it arrives and, allowed, runs at once — concurrently with
 *      the stream and with the other calls; approvals stay one at a time. The request is then
 *      **judged** (`judgeTurnRequest`): exactly one next step per outcome.
 *        - commit   → the turn is over: the compaction checkpoint, then the tool outputs (and
 *                     anything injected meanwhile) are the next turn's input; with neither, the
 *                     Task ends.
 *        - resend / wait → the same turn again: a refusal over images at once without them, a
 *                     transient failure after the reconnect ladder's wait.
 *        - hand_off → the provider refuses the context itself: it is closed and the turn goes
 *                     again behind a hand-off note.
 *        - stop / give_up → the run ends; what the model is still owed is held as carry-over.
 *   3. A **compaction** (`runCompaction`) closes the running context and opens the next. However
 *      it is decided — a summary the model wrote, a hand-off note where none could be had, a
 *      discard, a model switch, a stop — it ends in one step, `closeContext`, which takes the
 *      way the context closes as data (`Closing`).
 *
 * State lives in the `ContextEngine` fields and changes only in this file. Everything beside
 * it in this folder is a helper that owns no state and drives nothing:
 *
 *   types.ts             the contract with the composition layer (deps, options, settings)
 *   carry-over.ts        what an uncommitted turn leaves to be sent again
 *   refusal.ts           which provider refusals the engine answers itself
 *   backoff.ts           the reconnect ladder's arithmetic and one wait on it
 *   compaction-rules.ts  when a compaction is due, what counts as a summary, what streams
 *   compaction-carry.ts  the hand-off note, built from a closed Trace file
 *   rejected-images.ts   an input's images replaced by a note
 *   steering.ts          a steering input as request input
 *   tool-calls.ts        the outputs the engine writes itself; outputs paired with calls
 *   session-events.ts    PRFC-0017 tool/model/compaction/batch event helpers and projection assembly
 *   host-calls.ts        a host callback that may throw or never answer
 *   trace-writes.ts      best-effort Trace writes
 *   payloads.ts          reading a record's payload
 *
 * Docs: packages/docs/content/agent-loop.{zh,en}.md (site path /docs/agent-loop).
 */
import {
  abortEvent,
  addTokenCounts,
  approvalDecision,
  compactionBegin,
  compactionEnd,
  emptyTokenCounts,
  isCompleteModelMessage,
  isModelMessage,
  isSessionMeta,
  requestBegin,
  requestEnd,
  subagentEvent,
  userText,
} from "@prismshadow/amsp/records";
import { buildContextSummaryText } from "@prismshadow/amsp/markers";
import type {
  AmspRecord,
  ApprovalDecision,
  CompactionEndPayload,
  CompactionMode,
  CompactionReason,
  ErrorCode,
  StopReason,
  TokenCounts,
  TokenUsagePayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type { SessionEventName, SessionEventResult } from "../hooks/session-events.js";
import type {
  ApproveFn,
  LLMInterface,
  LLMOutcome,
  PreToolUseFn,
  PreToolUseOutcome,
  RunCutoff,
  ThinkingLevelName,
  UserPromptFn,
} from "../interfaces/index.js";
import { DEFAULT_MAX_TURN_ATTEMPTS, isInterruptedToolCall } from "../interfaces/llm.js";
import { projectHookOutput } from "../internal/hook-projection.js";
import { MergeQueue } from "../internal/merge-queue.js";
import { reconnectDelayMs, startWait } from "./backoff.js";
import type { Wait } from "./backoff.js";
import {
  buildCarryOver,
  interruptedOutput,
  transcribeAttempt,
  withRetriedBlock,
} from "./carry-over.js";
import type { Attempt } from "./carry-over.js";
import { buildCompactionHandoff } from "./compaction-carry.js";
import {
  compactAvailability,
  compactionSummary,
  compactionTrigger,
  gateRefusal,
  reminderLine,
  replyText,
  ridesCompactionStream,
} from "./compaction-rules.js";
import { askHost } from "./host-calls.js";
import { isText, isToolOutput, messageOf, textOf } from "./payloads.js";
import { asRetriedAttempt, errorPairOf, isTransient, refusalAnswer } from "./refusal.js";
import { hasInputImages, replaceInputImages } from "./rejected-images.js";
import {
  buildHookProjection,
  compactionTriggerKind,
  extractFeedbackText,
  extractRunningProcessId,
  findToolDefinition,
  hookToolNames,
  isShellExecTool,
  isShellInputTool,
  isTerminalInputCommandFatal,
  isUnknownProcessError,
  normalizeUpdatedInput,
  parseToolInput,
  validateUpdatedInput,
  withUpdatedToolInput,
} from "./session-events.js";
import type { BashLogicalCall, ToolBatchEntry } from "./session-events.js";
import { carriesSteering, steeringMessages } from "./steering.js";
import { deniedOutput, outputsInCallOrder, toolErrorOutput } from "./tool-calls.js";
import { openFileBestEffort, writeBestEffort } from "./trace-writes.js";
import type {
  CompactAvailability,
  CompactionSettings,
  CompactionToolGate,
  ContextEngineDeps,
  OpenedContext,
  RunOptions,
} from "./types.js";

export { reconnectDelayMs } from "./backoff.js";
export { compactAvailability } from "./compaction-rules.js";
export type {
  CompactAvailability,
  CompactabilityState,
  CompactionSettings,
  CompactionToolGate,
  CompactionToolVerdict,
  ContextEngineDeps,
  EngineInitialState,
  OpenContextOptions,
  OpenedContext,
  RunOptions,
  TraceSink,
} from "./types.js";

// ---------------------------------------------------------------------------
// The data the loop passes around
// ---------------------------------------------------------------------------

/**
 * What follows a request. Decided once, when its outcome arrives and before its `request_end`
 * is written — the record announces the decision (`retry_in_ms`) — and carried out by the loop
 * that sent it. Every outcome maps to exactly one step.
 */
type Next =
  /** The reply is committed to the history: go on from it. */
  | { step: "commit" }
  /** The run ends on this request: the user stopped it, or it failed for good. */
  | { step: "stop" }
  /** Refused over the input's images: send again at once with them replaced. No rung is used. */
  | { step: "resend" }
  /** Refused as sent, on a context that had accepted requests: close it and send again behind a hand-off note. */
  | { step: "hand_off" }
  /** A transient failure: send again after the wait of this rung of the reconnect ladder. */
  | { step: "wait"; rung: number; ms: number }
  /** A failure a resend could cure, with no resend left to make. */
  | { step: "give_up" };

/** A request's outcome as it is recorded, and the step that follows it. */
interface Verdict {
  outcome: LLMOutcome;
  next: Next;
}

/** One request, as the loop that sends it describes it. */
interface RequestPlan {
  signal?: AbortSignal | undefined;
  approve: ApproveFn;
  preToolUse?: PreToolUseFn | undefined;
  /**
   * A compaction's request. It goes out exactly as a turn's does — the same LLM object, toolset
   * and thinking level, or the provider's prompt cache would miss when the context is largest
   * (issue #84) — and differs in three things, each stated where `streamReply` applies it: it
   * counts no turn, only part of it rides the stream, and its tool calls wait for the reply to
   * commit instead of running as they arrive.
   */
  inCompaction: boolean;
  /** Attempts made before this one: the ordinal its `request_end` carries. */
  priorAttempts: number;
  /** The sender's policy: reads the raw outcome and whether anything was received. */
  judge: (raw: LLMOutcome, receivedContent: boolean) => Verdict;
}

/** What one request produced. */
interface Reply extends Attempt {
  /**
   * Whether the stream delivered anything at all: proof that the connection was up and the
   * model was writing, which is what resets the reconnect ladder. Wider than the collected
   * records — a tool call cut off mid-stream is never dispatched, yet its bytes arrived.
   */
  receivedContent: boolean;
  next: Next;
  /** Set when a session-event hook returned `continue: false` during this request or its tools. */
  halted?: boolean;
  /** Set when `PreModelRequest` blocked this request before contacting the LLM. */
  blockedByHook?: boolean;
  /** Settled tool batch entries in call order, populated only when `sessionEvents` is configured. */
  batch?: ToolBatchEntry[];
}

/** Where a request's tool calls are decided and run: its merged stream, the outputs in completion order, and the Human boundary. */
interface CallContext {
  out: MergeQueue;
  outputs: AmspRecord[];
  approve: ApproveFn;
  signal?: AbortSignal | undefined;
  /** Set when a tool-phase session-event hook returns `continue: false`. */
  halted: boolean;
  /** Settled batch entries keyed by `tool_call_id` (allocated only with `sessionEvents` on turns). */
  batch?: Map<string, ToolBatchEntry>;
}

/** Per-call hook context carried into `execute` when `sessionEvents` is configured. */
interface ToolExecutionMeta {
  logicalId: string;
  toolName: string;
  nativeToolName: string;
  effectiveInput: Record<string, unknown>;
  preContext?: string;
  preSource?: string;
}

/** A Task's options, defaults filled, and what the Task counts across its turns. */
interface Task {
  signal?: AbortSignal | undefined;
  approve: ApproveFn;
  preToolUse?: PreToolUseFn | undefined;
  /** Refusals this Task answered by a hand-off (at most `MAX_REFUSAL_HANDOFFS`). */
  handOffs: number;
}

/**
 * One turn in progress: an input sent until a request commits it.
 *
 * Resending is safe because **no failed attempt is ever committed to the LLM object's
 * history**: MMSP appends a turn only after its stream was consumed to the end and
 * validated, so a cut stream, an unparseable payload or an outright rejection leaves the
 * history untouched (the one attempt it does record — a full response with an abnormal finish
 * reason — is taken back out by GenerativeModel before it reports `retryable`). Nothing can be
 * duplicated or left as an unanswered tool_use.
 */
interface Turn {
  /** What the turn owes the model. */
  input: AmspRecord[];
  /** What the next attempt sends: `input`, behind it the `[turn_retried]` block once an attempt failed. */
  attemptInput: AmspRecord[];
  /** The retry block's lines: what every failed attempt produced so far. */
  retried: string[];
  /** Attempts made, whatever they received. The ceiling (`maxTurnAttempts`) counts these. */
  attempts: number;
  /** The tail of attempts that received nothing. The ladder (`maxReconnects`) counts these. */
  consecutive: number;
}

const newTurn = (input: AmspRecord[]): Turn => ({
  input,
  attemptInput: input,
  retried: [],
  attempts: 0,
  consecutive: 0,
});

/** The error pair a record carries. */
interface ErrorPair {
  errorCode?: ErrorCode;
  errorMessage?: string;
}

/** A compaction as its event pair names it. A model switch that records no pair has none. */
interface Span {
  reason: CompactionReason;
  mode: CompactionMode;
  /** The span's requests that were not tool rounds: the `attempt` its end carries. */
  attempt?: number;
}

/**
 * How a context closes: the one thing that differs between every way it can. `closeContext`
 * reads the rest off this.
 *
 * | as        | decided by                              | the next context opens with       | of the input the old one held, rides on |
 * | --------- | --------------------------------------- | --------------------------------- | --------------------------------------- |
 * | `summary` | the model wrote one                     | the summary                       | nothing: the summary absorbed it        |
 * | `handoff` | no summary could be had                 | `note`, else the in-place note    | its text                                |
 * | `discard` | the settings say so                     | nothing                           | all but its tool outputs                |
 * | `switch`  | a model switch that asks for no summary | `note`, else the opening it had   | its text                                |
 * | `aborted` | the user stopped the compaction         | — the context is kept             | — what the kept context is still owed   |
 *
 * Tool outputs never cross: they pair with calls of the closed context.
 */
type Closing =
  | { as: "summary"; summary: string }
  /** `error` is why there is no summary: the pair the `compaction_end` carries. */
  | { as: "handoff"; error: ErrorPair; note?: AmspRecord | undefined }
  | { as: "discard" }
  | { as: "switch"; note?: AmspRecord | undefined }
  | { as: "aborted" };

/** Which of the input a closing context still held rides on into the next one (see `Closing`). */
const RIDES_ON: Record<Exclude<Closing["as"], "aborted">, (record: AmspRecord) => boolean> = {
  summary: () => false,
  handoff: isText,
  discard: (record) => !isToolOutput(record),
  switch: isText,
};

/** How `closeContext` left the engine: on the next context, or still on the one it had. */
type Closed =
  | { status: "completed" }
  | { status: "aborted" }
  /** No next context could be opened. */
  | { status: "fatal"; errorMessage: string };

/** Outcome of `runCompaction`: either `closeContext`'s result, or stopped upfront by `PreCompact`. */
type CompactionResult = Closed | { status: "blocked" };

/** A compaction to run. */
interface CompactionPlan {
  reason: CompactionReason;
  mode: CompactionMode;
  /** The input the running context is still owed, which the compaction takes over. */
  folded: AmspRecord[];
  /** How the context closes, when that is known without asking the model. Absent: the model is asked for a summary. */
  closing?: Closing;
  signal?: AbortSignal | undefined;
  /** Decides the calls of the compaction's tool rounds. */
  approve?: ApproveFn | undefined;
  /** The note that stands in for a summary that could not be had, instead of the in-place one (a model switch's). */
  note?: AmspRecord | undefined;
}

/** What asking the model for a summary came to. */
interface Asked {
  closing: Closing;
  /** The requests that were not tool rounds. */
  attempts: number;
  /**
   * What the context is still owed if it is kept (issue #85): the folded input while no reply
   * was committed, else the outputs answering the latest committed reply's calls — the folded
   * input then lives in the LLM object's history and must never be sent again, since strict
   * providers reject the duplicates as stale tool_results.
   */
  owed: AmspRecord[];
}

/** Refusal hand-offs one Task may take; a further refusal ends the run like any fatal request. */
const MAX_REFUSAL_HANDOFFS = 3;

/** Upper bound on tracked running shell processes for logical `Bash` id correlation. */
const MAX_TRACKED_BASH_PROCESSES = 256;

const DENY_ALL: ApproveFn = async () => "deny";
const NOTHING_TO_WRITE: Promise<void> = Promise.resolve();

/** A request's `retry_in_ms`: the wait before the resend its step plans, absent when it plans none. */
function announcedWait(next: Next): number | undefined {
  if (next.step === "wait") return next.ms;
  return next.step === "resend" || next.step === "hand_off" ? 0 : undefined;
}

/** The cut-off of a run that ended on a failed request: the request's own error pair. */
const llmFailure = (outcome: LLMOutcome): RunCutoff => ({
  kind: "llm_failure",
  ...errorPairOf(outcome),
});

/** The cut-off of a run that ended on a compaction that kept its context without a stop. */
const compactionFailure = (closed: CompactionResult): RunCutoff => ({
  kind: "compaction_failure",
  ...(closed.status === "fatal" ? { errorMessage: closed.errorMessage } : {}),
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export class ContextEngine {
  // -- The running context ---------------------------------------------------

  /** The context's LLM object; `closeContext` swaps in the next one. */
  private llm: LLMInterface;
  /** Maximum turns per Task in this context; -1 removes the cap. */
  private maxTurns: number;
  /** Compaction settings in force: the context's baseline, re-read from `deps.readCompaction` wherever a decision is taken from them. */
  private compaction: CompactionSettings | undefined;
  /** Whether a `readCompaction` failure was already reported: one line per Session, not one per checkpoint. */
  private compactionReadWarned = false;
  /** Completed turns in this context (a request that reported usage and committed), across Tasks. */
  private sessionTurns = 0;
  /** The latest `token_usage`'s `request.total`: how full the context is. */
  private lastRequestTotal = 0;
  /** Whether this context was opened by closing another, which tells "just compacted" from "nothing said yet" while it has no turn. */
  private fromCompaction = false;

  // -- The Session, across contexts -----------------------------------------

  /** The Session-cumulative token series. Engine-authored: the LLM object lives for one context, the engine for the Session. */
  private sessionTokens: TokenCounts = emptyTokenCounts();
  /**
   * The Session's thinking-level pin (`setThinkingLevel`). Undefined: the LLM object's
   * construction default applies. A soft parameter: it moves mid-context, from the next request.
   */
  private thinkingLevel?: ThinkingLevelName;

  // -- What the model is still owed -----------------------------------------

  /** The text the running context opens with, until a request carries it: the next request's first input. */
  private pendingOpening: AmspRecord | null = null;
  /** Input a run could not deliver or a kept context is still owed: sent with the next request, behind the opening. Synthetic parts of it are never written to the Trace. */
  private carryOver: AmspRecord[] = [];

  // -- The Trace file the context has yet to open ----------------------------
  //
  // Closing a context does not split the Trace file. The split waits for the next record that
  // needs writing, so a compaction nothing follows leaves no file holding a head alone. The
  // file then opens with the context's head: its session_meta, its records, its opening.

  /** Whether the running context's file is still to be opened. */
  private fileToOpen = false;
  /** The context's `session_meta`: the first context's, then whatever each opened context brings (one that brings none keeps it). */
  private contextMeta: AmspRecord | undefined;
  /** The records behind the meta — the toolset and, when MCP servers connected, the connect pair: the first context's `toolList`, then what each opener emitted (one that emitted nothing keeps them). */
  private contextRecords: AmspRecord[];
  /**
   * The text the context opened with — a summary, a hand-off note, a switch's handoff — until
   * a turn completes on it: until then it is the only record of the conversation before. The
   * head is the one place it is written, so a switch away from a context that never answered
   * carries it to the next file.
   */
  private opening: AmspRecord | null = null;
  /** The first run's records still owed to the Trace (see ContextEngineDeps.bootstrapRecords); dropped with the first context if it closes before a run writes them. */
  private firstRunRecords: AmspRecord[] | null;

  // -- The running Task ------------------------------------------------------

  /** Whether a `run` is in flight. Gates `steer`; a compaction outside a run does not count. */
  private taskRunning = false;
  /**
   * User messages sent mid-run (`steer`), delivered with the next turn's input. Dropped when
   * the run exits: the abort or the Task's end already hands control back to the user, and
   * replaying stale steering into a later Task would surprise more than losing it.
   */
  private steeringQueue: AmspRecord[][] = [];
  /** The reconnect wait in progress, which `skipReconnectWait` ends early. */
  private reconnectWait: Wait | null = null;
  /** Live background shell processes keyed by `process_id` -> logical `Bash` call identity (Session-lifetime). */
  private readonly bashLogicalCalls = new Map<string, BashLogicalCall>();

  // -- Fixed for the Session -------------------------------------------------

  private readonly maxReconnects: number;
  private readonly maxTurnAttempts: number;
  private readonly reconnectBackoffMs: number;
  private readonly reconnectBackoffMaxMs: number;
  private readonly compactionMaxReconnects: number;

  constructor(private readonly deps: ContextEngineDeps) {
    this.llm = deps.llm;
    this.maxTurns = deps.maxTurns ?? -1;
    this.compaction = deps.compaction;
    this.contextMeta = deps.sessionMeta;
    this.contextRecords = deps.toolList ? [deps.toolList] : [];
    this.firstRunRecords = deps.bootstrapRecords ?? null;
    this.maxReconnects = deps.maxReconnects ?? 5;
    this.maxTurnAttempts = deps.maxTurnAttempts ?? DEFAULT_MAX_TURN_ATTEMPTS;
    this.reconnectBackoffMs = deps.reconnectBackoffMs ?? 2000;
    this.reconnectBackoffMaxMs = deps.reconnectBackoffMaxMs ?? 30_000;
    this.compactionMaxReconnects = deps.compactionMaxReconnects ?? this.maxReconnects;
    // A resumed Session: the state its Trace replay recovered.
    const resumed = deps.initialState;
    if (resumed) {
      this.carryOver = resumed.carryOver ?? [];
      this.pendingOpening = resumed.pendingSummary ?? null;
      // A resumed context that completed no turn still opens with its text: the one already
      // on its own file, or the one a closed file left pending.
      this.opening = resumed.openingSummary ?? this.pendingOpening;
      this.sessionTurns = resumed.sessionTurns ?? 0;
      this.fromCompaction = resumed.fromCompaction ?? false;
      this.sessionTokens = resumed.sessionTokens ?? emptyTokenCounts();
      this.lastRequestTotal = resumed.lastRequestTotal ?? 0;
      this.fileToOpen = resumed.pendingTraceRotation ?? false;
    }
  }

  // -------------------------------------------------------------------------
  // What a host asks between and during runs
  // -------------------------------------------------------------------------

  /** Whether a `run` is in flight (the Session routes a background notice by it: a running Task takes it at its next turn, an idle one through the host). */
  get isTaskRunning(): boolean {
    return this.taskRunning;
  }

  /**
   * Whether a run with no new input would still send something: the carry-over a failed or
   * interrupted run left behind, or the opening of a context no request ran on yet. A host's
   * Retry is exactly such a run, so this is what it checks before starting one.
   */
  hasPendingInput(): boolean {
    return this.carryOver.length > 0 || this.pendingOpening !== null;
  }

  /** Moves the Session's thinking level mid-context; applies from the next request, a turn's or a compaction's. */
  setThinkingLevel(level: ThinkingLevelName): void {
    this.thinkingLevel = level;
  }

  /**
   * Queues a steering message for the running Task: it is delivered with the next turn's
   * input as a standalone `[user_steering]` user message — beside that turn's tool outputs,
   * or alone when the turn called no tool, which then continues the Task instead of ending
   * it. `input` has the shape of a Prompt. Returns false when no Task is running: the host
   * should then submit the message as a Task of its own.
   *
   * An input with neither text nor images queues nothing and still returns true: `false`
   * means "send this as a normal Task", the wrong advice for an empty one.
   */
  steer(input: AmspRecord[]): boolean {
    if (!this.taskRunning) return false;
    if (input.some(carriesSteering)) this.steeringQueue.push(input);
    return true;
  }

  /**
   * Withdraws a queued steering input that was not delivered yet. `input` is the very list
   * passed to `steer`, matched by identity. Returns false when it is no longer queued — it was
   * delivered, or the run exited — which the host shows as "already delivered".
   */
  unsteer(input: AmspRecord[]): boolean {
    const i = this.steeringQueue.indexOf(input);
    if (i < 0) return false;
    this.steeringQueue.splice(i, 1);
    return true;
  }

  /**
   * Ends the reconnect wait in progress and sends the retry now (the user's "retry now" on
   * the countdown), as if the wait's time had passed: no attempt is used up. Returns false, a
   * benign no-op, when no wait is in progress. It wakes whichever loop is waiting, a turn's or
   * a compaction's.
   */
  skipReconnectWait(): boolean {
    return this.reconnectWait?.skip() ?? false;
  }

  /**
   * Whether compaction is possible, and the reason when it isn't. `compact()` yields nothing
   * in those cases, so a host that treats calling it as a successful start would wait forever
   * for a compaction that never begins: it asks here first.
   *
   *   - `unsupported`: compaction is not configured;
   *   - `empty`: the context has not completed a turn (a turn counts once its request commits
   *     and reports usage, so an interrupted first request leaves it empty);
   *   - `just_compacted`: nothing was said since the context was opened by a compaction.
   *
   * The rule is `compactAvailability`, which a Session resumed after a restart — it has no
   * engine yet — applies to its replayed state, so both answer alike.
   */
  compactability(): CompactAvailability {
    return compactAvailability({
      configured: Boolean(this.compaction && this.deps.openNextContext),
      sessionTurns: this.sessionTurns,
      fromCompaction: this.fromCompaction,
    });
  }

  /**
   * Whether the running context's Trace file is still to be opened: the next write opens it
   * and its `session_meta` rides the stream (see `openPendingContext`). A host that publishes
   * a run's input itself holds it behind that record, so the stream keeps the Trace's order.
   */
  contextOpenPending(): boolean {
    return this.fileToOpen && this.deps.trace !== undefined;
  }

  /** Whether `record` is the text the running context opens with (a model switch's handoff, written at its file's head and streamed with it). */
  opensWith(record: AmspRecord): boolean {
    return this.opening === record;
  }

  // -------------------------------------------------------------------------
  // 1. The Task
  // -------------------------------------------------------------------------

  /**
   * Runs a Task to its end, streaming its records. `prompt` is this call's new input only —
   * the history is the LLM object's. An empty `prompt` sends what the engine holds (see
   * `hasPendingInput`): a Retry of a failed or interrupted run.
   *
   * Returns how the run ended: null when it ran to completion, a `RunCutoff` — with the
   * terminal record's error pair — when it was cut off.
   * Docs: /docs/agent-loop § "The loop at a glance".
   */
  async *run(
    prompt: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    // The steering window is open exactly while this generator is driven. The `finally` covers
    // every exit, a consumer that stops pulling included.
    this.taskRunning = true;
    try {
      const task: Task = {
        signal: opts?.signal,
        // Unattended by default: nothing runs that nobody approved.
        approve: opts?.approve ?? DENY_ALL,
        preToolUse: opts?.preToolUse,
        handOffs: 0,
      };
      const first = yield* this.startTask(prompt, opts?.userPrompt, task.signal);
      if (!Array.isArray(first)) return first;

      let turn = newTurn(first);
      // One iteration is one request. Its verdict picks the one step that follows.
      for (let turnsStarted = 1; ;) {
        const reply = yield* this.request(turn.attemptInput, {
          signal: task.signal,
          approve: task.approve,
          preToolUse: task.preToolUse,
          inCompaction: false,
          priorAttempts: turn.attempts,
          judge: (raw, received) => this.judgeTurnRequest(raw, received, turn, task),
        });
        turn.attempts += 1;

        // A stop wins over every verdict: the stream was aborted, or `signal` fired while the
        // tools of a committed reply ran. Control goes back to the user.
        if (task.signal?.aborted || reply.outcome.status === "aborted") {
          this.carryOver = buildCarryOver(turn.attemptInput, reply);
          return yield* this.abortRun("user_abort");
        }
        // A session-event hook asked to halt (`continue: false`): hold what the model is owed
        // (preserving tool_use/tool_result pairing on a committed turn) and end the Task cleanly.
        if (reply.halted) {
          this.carryOver = reply.blockedByHook
            ? turn.input
            : buildCarryOver(turn.attemptInput, reply);
          return null;
        }

        switch (reply.next.step) {
          case "commit": {
            const next = yield* this.afterTurn(reply, task);
            if (!Array.isArray(next)) return next;
            // The turn cap. The input the next turn would send answers calls MMSP has
            // committed: dropped, the next message would be rejected for an unanswered
            // tool_use (issue #33), so it is held and sent with the next run.
            if (this.maxTurns > 0 && turnsStarted >= this.maxTurns) {
              this.carryOver = next;
              return yield* this.abortRun("max_turns", `reached max turns (${this.maxTurns})`);
            }
            turnsStarted += 1;
            turn = newTurn(next);
            break;
          }

          // A failure the identical request can never get past: a definitive rejection, a dead
          // credential. No abort event — that marks a user interruption — the `request_end`
          // already written is the terminal record.
          case "stop":
            this.carryOver = reply.blockedByHook
              ? turn.input
              : buildCarryOver(turn.attemptInput, reply);
            return llmFailure(reply.outcome);

          // The provider refused the request as sent, on a context it had accepted requests
          // on: what grew since — the history or this input — is refused, and would be on
          // every later run. The context closes on a span that holds no request, and the turn
          // goes again behind the hand-off note: its text alone, since its tool outputs pair
          // with calls of the closed context and the note quotes the last turn's. It is the
          // same turn — the turn cap is untouched and the ceiling keeps counting — on a fresh
          // retry block and ladder.
          case "hand_off": {
            await this.refreshCompaction();
            const closed = yield* this.runCompaction({
              reason: "context",
              mode: "summarize",
              folded: turn.input,
              closing: {
                as: "handoff",
                error: { ...errorPairOf(reply.outcome), errorCode: "rejected" },
              },
            });
            if (closed.status !== "completed") {
              this.carryOver = buildCarryOver(turn.attemptInput, reply);
              return compactionFailure(closed);
            }
            yield* this.openPendingContext();
            task.handOffs += 1;
            turn = { ...newTurn(this.takePendingInput()), attempts: turn.attempts };
            break;
          }

          // The same turn again. The retry input is the turn's input as it was sent, then a
          // `[turn_retried]` block with what the failed attempts produced and why the latest
          // failed, so the model carries on instead of running the tools again. When no
          // resend follows, that input is the carry-over: the next run sends it.
          case "resend":
          case "wait":
          case "give_up": {
            turn.retried.push(...transcribeAttempt(reply));
            // Refused over its images: they are replaced for good, not for one attempt — a
            // carry-over built from here on must not send them again either.
            if (reply.outcome.errorCode === "image_rejected" && hasInputImages(turn.input)) {
              turn.input = replaceInputImages(turn.input);
            }
            turn.attemptInput = withRetriedBlock(turn.input, turn.retried, reply.outcome);
            if (reply.next.step === "give_up") {
              // No abort event here either: the last `request_end` — `retryable`, with no
              // `retry_in_ms` — is the terminal record.
              this.carryOver = turn.attemptInput;
              return llmFailure(reply.outcome);
            }
            if (reply.next.step === "wait") {
              turn.consecutive = reply.next.rung;
              if (!(await this.waitToReconnect(reply.next.ms, task.signal))) {
                this.carryOver = turn.attemptInput;
                return yield* this.abortRun("backoff_interrupted");
              }
            }
            break;
          }
        }
      }
    } finally {
      this.taskRunning = false;
      this.steeringQueue = [];
    }
  }

  /**
   * Opens a Task: assembles the first turn's input and writes what is new of it. Returns that
   * input; null when there is nothing to send; a cut-off when the user stopped the Task before
   * its first request.
   */
  private async *startTask(
    prompt: AmspRecord[],
    userPrompt: UserPromptFn | undefined,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<AmspRecord, AmspRecord[] | RunCutoff | null> {
    // What the engine holds for the model goes first: the context's opening, then the
    // carry-over, then the Prompt.
    const held = this.takePendingInput();
    let input = held.length > 0 ? [...held, ...prompt] : prompt;
    // A run with no Prompt (a host's Retry) sends what is held. With nothing held either, and
    // no background notice to ride the first request, there is no request to make: end before
    // anything is written rather than send an empty input.
    if (input.length === 0 && !this.hasNotices()) return null;

    // Only the Prompt is written: what was held is on the Trace already where it is real, and
    // never written where it is synthetic. The first write after a compaction or a switch
    // opens the new context's file, whose `session_meta` goes out ahead of the input the host
    // echoes — the order the Trace has them in.
    yield* this.openPendingContext();
    for (const record of prompt) await this.write(record);

    // The user-prompt hooks, consulted once per Prompt, here, so what they answer lands right
    // behind the user's message — on the stream, in the Trace and in the request alike. A hook
    // that throws adds nothing: it must not cost the user their Prompt. A run with no Prompt
    // has none to consult on.
    if (userPrompt && prompt.length > 0) {
      const answer = await askHost(
        "userPrompt consult",
        "ignoring",
        () => userPrompt(prompt, signal),
        signal,
      );
      const added: AmspRecord[] = [];
      for (const record of answer?.records ?? []) {
        yield* this.emit(record);
        if (isModelMessage(record)) added.push(record);
      }
      if (added.length > 0) input = [...input, ...added];
    }

    // The first run only: the MCP connect pair, then the toolset, follow the input into the
    // Trace (ContextEngineDeps.bootstrapRecords has the reason for the order).
    if (this.firstRunRecords) {
      for (const record of this.firstRunRecords) await this.write(record);
      this.firstRunRecords = null;
      if (this.deps.toolList) await this.write(this.deps.toolList);
    }

    // Stopped before the request went out: the input is held exactly as it is — nothing was
    // produced that would need flattening, and its images survive.
    if (signal?.aborted) {
      this.carryOver = input;
      return yield* this.abortRun("user_abort");
    }

    // Background notices that arrived while the Session sat idle ride the first request,
    // behind the Prompt.
    const notices = yield* this.deliverNotices();
    return notices.length > 0 ? [...input, ...notices] : input;
  }

  /**
   * The step after a request of a turn (see `Next`). The provider's refusals the engine
   * answers itself are recorded as retried attempts; a resend is planned only while both
   * budgets allow it: the ladder, which counts the attempts in a row that received nothing —
   * received content resets it, since a connection that delivered was a working one and its
   * drop is a fresh fault — and the ceiling, which counts every attempt and so bounds an
   * endpoint that streams a little and drops, or a reply that keeps hitting its output cap.
   */
  private judgeTurnRequest(raw: LLMOutcome, received: boolean, turn: Turn, task: Task): Verdict {
    const lastAttempt = turn.attempts + 1 >= this.maxTurnAttempts;
    // A hand-off needs a context the provider accepted a request on (so never two in a row),
    // a next one to open, and room in the Task's allowance.
    const mayHandOff =
      !lastAttempt &&
      this.sessionTurns > 0 &&
      this.compaction !== undefined &&
      this.deps.openNextContext !== undefined &&
      task.handOffs < MAX_REFUSAL_HANDOFFS;
    const answer = refusalAnswer(raw, turn.attemptInput, mayHandOff);
    const outcome = answer ? asRetriedAttempt(raw, answer) : raw;
    switch (outcome.status) {
      case "completed":
        return { outcome, next: { step: "commit" } };
      case "aborted":
      case "fatal":
        return { outcome, next: { step: "stop" } };
      case "retryable": {
        if (lastAttempt) return { outcome, next: { step: "give_up" } };
        if (answer === "hand_off") return { outcome, next: { step: "hand_off" } };
        if (answer === "replace_images") return { outcome, next: { step: "resend" } };
        const rung = (received ? 0 : turn.consecutive) + 1;
        if (rung > this.maxReconnects) return { outcome, next: { step: "give_up" } };
        return { outcome, next: { step: "wait", rung, ms: this.reconnectDelay(rung) } };
      }
    }
  }

  /**
   * A committed turn's aftermath: the compaction checkpoint, then the next turn's input.
   * Returns that input; null when the Task is over; a cut-off when a compaction that kept the
   * context ended the run.
   */
  private async *afterTurn(
    reply: Reply,
    task: Task,
  ): AsyncGenerator<AmspRecord, AmspRecord[] | RunCutoff | null> {
    // Tool outputs to send back mean the Task goes on, whatever else happens here.
    const midTask = reply.toolOutputs.length > 0;
    let compacted = false;

    // Batch-level feedback once all tool calls of the turn have settled, strictly in call order.
    let batchFeedback: AmspRecord | null = null;
    if (this.deps.sessionEvents && reply.batch && reply.batch.length > 0 && !task.signal?.aborted) {
      const batchRes = await this.fireEvent(
        "PostToolBatch",
        { tools: reply.batch, count: reply.batch.length },
        task.signal,
      );
      if (task.signal?.aborted) {
        this.carryOver = reply.toolOutputs;
        return yield* this.abortRun("user_abort");
      }
      const feedbackText = extractFeedbackText(batchRes);
      if (feedbackText !== null) {
        batchFeedback = userText(feedbackText, "harness");
        yield* this.emit(batchFeedback);
      }
      if (batchRes?.continue === false) {
        const pending = batchFeedback ? [...reply.toolOutputs, batchFeedback] : reply.toolOutputs;
        this.carryOver = [...this.takeCarryOver(), ...pending];
        return null;
      }
    }
    const turnOutputs = batchFeedback ? [...reply.toolOutputs, batchFeedback] : reply.toolOutputs;

    // The checkpoint: every committed request reported the context's usage, and all of the
    // turn's tool outputs are in and paired with their calls. The settings are consulted
    // here, so here they are re-read: the thresholds and the mode are the ones on disk now.
    await this.refreshCompaction();
    const due = this.compactionDue();
    // Nothing of a discarded context continues, the Task included: the discard waits for the
    // Task's end, and ends the run.
    if (due?.mode === "discard" && this.taskEnds(midTask)) {
      yield* this.runCompaction({ ...due, folded: this.carryOver, closing: { as: "discard" } });
      return null;
    }
    if (due?.mode === "summarize") {
      const closed = yield* this.runCompaction({
        ...due,
        folded: turnOutputs,
        signal: task.signal,
        approve: task.approve,
      });
      compacted = closed.status === "completed";
      // The context is kept, and holds what it is owed as carry-over. Mid-Task the turn's
      // outputs went into the compaction, so the Task cannot go on: the run ends, and the next
      // one resends like after any interruption. Only the user's stop is an abort; a failed
      // compaction's terminal record is its `compaction_end`. At the Task's end a stop hands
      // control straight back, and a failure is advisory — the next trigger compacts again.
      // When `PreCompact` blocked compaction before it began, keep the context and continue.
      if (closed.status !== "blocked") {
        if (!compacted && midTask) {
          return closed.status === "aborted"
            ? yield* this.abortRun("compaction_interrupted")
            : compactionFailure(closed);
        }
        if (closed.status === "aborted") return null;
      }
    }

    // The Task is over when the turn called no tool and nothing was injected meanwhile: the
    // final reply already streamed out. Read off the live queues, with no await between this
    // and the return — steering that arrived during a compaction must not be swallowed. What
    // a compaction left pending (the next context's opening, a kept context's due) rides the
    // next run.
    if (this.taskEnds(midTask)) return null;

    // The Task goes on. On a context a compaction just opened, the first input is its opening
    // — the turn's outputs were folded into the compaction, and the Task carries on from the
    // next steps the opening names — and its file opens now, ahead of what is injected.
    if (compacted) yield* this.openPendingContext();
    // Injected input: background notices first, then steering — the user's own words last.
    // The whole batch reaches the provider as one user message, so no two user messages are
    // ever adjacent on the wire; the per-message grain exists on the stream and in the Trace.
    const injected = [...(yield* this.deliverNotices()), ...(yield* this.deliverSteering())];
    // A source that announced input and delivered none: the Task is over after all.
    if (!midTask && injected.length === 0) return null;
    // Tool results go first and contiguous: what a kept context is owed, then this turn's.
    return compacted
      ? [...this.takePendingInput(), ...injected]
      : [...this.takeCarryOver(), ...turnOutputs, ...injected];
  }

  /** Whether the Task ends with a turn: it called no tool (`midTask` false) and no injected input waits. */
  private taskEnds(midTask: boolean): boolean {
    return !midTask && this.steeringQueue.length === 0 && !this.hasNotices();
  }

  /** Takes what the engine holds for the next request: the context's opening, then the carry-over. */
  private takePendingInput(): AmspRecord[] {
    const opening = this.pendingOpening;
    this.pendingOpening = null;
    const carried = this.takeCarryOver();
    return opening ? [opening, ...carried] : carried;
  }

  private takeCarryOver(): AmspRecord[] {
    const carried = this.carryOver;
    this.carryOver = [];
    return carried;
  }

  /**
   * Ends the run on an abort event carrying the machine-readable cause: a user interruption,
   * or the turn cap. The caller has set the carry-over; the LLM object's history is not
   * touched again.
   */
  private async *abortRun(
    errorCode: "user_abort" | "backoff_interrupted" | "compaction_interrupted" | "max_turns",
    errorMessage?: string,
  ): AsyncGenerator<AmspRecord, RunCutoff> {
    yield* this.emit(abortEvent(errorCode, errorMessage));
    if (errorCode !== "max_turns") return { kind: "abort", errorCode };
    return {
      kind: "max_turns",
      errorCode,
      ...(errorMessage !== undefined ? { errorMessage } : {}),
    };
  }

  // -- Injected input ---------------------------------------------------------

  /** Whether background notices wait at their source (see ContextEngineDeps.backgroundNotices). */
  private hasNotices(): boolean {
    return (this.deps.backgroundNotices?.pending() ?? 0) > 0;
  }

  /**
   * Drains the background-task notices: each goes out on the stream and into the Trace — the
   * consumer has seen it nowhere else — and all are returned as input for the next request.
   */
  private async *deliverNotices(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const notices = this.deps.backgroundNotices?.drain() ?? [];
    for (const record of notices) yield* this.emit(record);
    return notices;
  }

  /**
   * Drains the steering queue into `[user_steering]` user messages, one per queued input in
   * arrival order, each followed by its images. Steering is real user input the consumer never
   * saw, so every message goes out on the stream and into the Trace, and replay attributes it
   * to the next turn's input like any user message.
   */
  private async *deliverSteering(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const queued = this.steeringQueue;
    this.steeringQueue = [];
    const messages: AmspRecord[] = [];
    for (const input of queued) {
      messages.push(...(await steeringMessages(input, this.deps.foldInputImages)));
    }
    for (const record of messages) yield* this.emit(record);
    return messages;
  }

  // -- The reconnect ladder ---------------------------------------------------

  /** The wait before reconnect attempt `rung` (1-based) on the configured ladder. */
  private reconnectDelay(rung: number): number {
    return reconnectDelayMs(this.reconnectBackoffMs, this.reconnectBackoffMaxMs, rung);
  }

  /**
   * Waits out a reconnect delay. False when the user stopped the Task meanwhile — the abort
   * ends even a 30s wait at once; true when the time passed or `skipReconnectWait` cut it short.
   */
  private async waitToReconnect(ms: number, signal: AbortSignal | undefined): Promise<boolean> {
    const wait = startWait(ms, signal);
    this.reconnectWait = wait;
    try {
      return await wait.done;
    } finally {
      this.reconnectWait = null;
    }
  }

  // -------------------------------------------------------------------------
  // 2. One request
  // -------------------------------------------------------------------------

  /**
   * Sends `input` and streams the reply. Two kinds of producer write to one merged stream —
   * the reply itself (`streamReply`), and each tool call that was allowed to run — and this
   * generator is its single consumer, yielding records in the order they were produced. It
   * returns once the reply ended and every tool that started has finished.
   * Docs: /docs/agent-loop § "Lifecycle of a turn".
   */
  private async *request(
    input: AmspRecord[],
    plan: RequestPlan,
  ): AsyncGenerator<AmspRecord, Reply> {
    const calls: CallContext = {
      out: new MergeQueue(),
      outputs: [],
      approve: plan.approve,
      signal: plan.signal,
      halted: false,
      ...(this.deps.sessionEvents && !plan.inCompaction
        ? { batch: new Map<string, ToolBatchEntry>() }
        : {}),
    };
    const reply: Reply = {
      outcome: { status: "completed" },
      next: { step: "commit" },
      toolCalls: [],
      toolOutputs: [],
      segments: [],
      receivedContent: false,
    };
    calls.out.addProducer();
    const streamed = this.streamReply(input, plan, calls, reply).finally(() =>
      calls.out.removeProducer(),
    );
    for (
      let record: AmspRecord | null;
      (record = calls.out.poll() ?? (await calls.out.next())) !== null;
    ) {
      yield record;
    }
    await streamed;
    if (calls.halted) reply.halted = true;
    // Tools finish in any order; the model is answered in the order it asked.
    const ids = reply.toolCalls.map((call) => call.payload.tool_call_id);
    reply.toolOutputs = outputsInCallOrder(ids, calls.outputs).filter((out) => out !== undefined);
    if (calls.batch && calls.batch.size > 0) {
      reply.batch = [...new Set(ids)]
        .map((id) => calls.batch!.get(id))
        .filter((entry): entry is ToolBatchEntry => entry !== undefined);
    }
    return reply;
  }

  /**
   * The reply's producer: `request_begin`, the LLM stream record by record, the verdict, and
   * `request_end`. Fills `reply` as it goes. Never rejects.
   */
  private async streamReply(
    input: AmspRecord[],
    plan: RequestPlan,
    calls: CallContext,
    reply: Reply,
  ): Promise<void> {
    // The level is resolved once per request, so the value on `request_begin` is the value
    // the LLM is handed.
    const level =
      this.llm.withholdsThinking === true
        ? undefined
        : (this.thinkingLevel ?? this.llm.defaultThinkingLevel);
    let effectiveInput = input;
    if (this.deps.sessionEvents) {
      const pre = await this.fireEvent(
        "PreModelRequest",
        {
          attempt: plan.priorAttempts + 1,
          in_compaction: plan.inCompaction,
          message_count: input.length,
          ...(level !== undefined ? { thinking_level: level } : {}),
        },
        plan.signal,
      );
      if (plan.signal?.aborted) {
        reply.outcome = { status: "aborted" };
        reply.next = { step: "stop" };
        return;
      }
      if (pre?.continue === false || pre?.decision === "deny") {
        const blocked: LLMOutcome = {
          status: "fatal",
          errorCode: "denied",
          errorMessage: pre.reason ?? "Model request denied by PreModelRequest hook.",
        };
        const verdict = plan.judge(blocked, false);
        reply.outcome = verdict.outcome;
        reply.next = verdict.next;
        reply.blockedByHook = true;
        if (pre.continue === false) reply.halted = true;
        return;
      }
      if (typeof pre?.additionalContext === "string" && pre.additionalContext.trim() !== "") {
        const note = userText(pre.additionalContext, "harness");
        await this.publish(calls.out, note);
        effectiveInput = [...input, note];
      }
    }
    await this.publish(calls.out, requestBegin(level));

    let raw: LLMOutcome;
    // Whether this attempt reported its usage: a completed request does, and so does one cut
    // off at its output cap.
    let reportedUsage = false;
    let requestUsage: TokenCounts | undefined;
    // Which partial kinds of a compaction's request carried content.
    const partials = { text: false, thinking: false };
    let stream: AsyncGenerator<AmspRecord, LLMOutcome> | undefined;
    try {
      stream = this.llm.streamGenerate({
        newMessages: effectiveInput,
        ...(plan.signal ? { signal: plan.signal } : {}),
        ...(level !== undefined ? { thinkingLevel: level } : {}),
      });
      for (;;) {
        const step = await stream.next();
        if (step.done) {
          raw = step.value;
          break;
        }
        const record = step.value;
        reply.receivedContent = true;
        // Usage is stamped with the Session series before the record goes anywhere. Every
        // attempt's usage rides the stream: a failed attempt burns real tokens (issue #170).
        const usage = this.stampTokenUsage(record);
        if (usage) {
          reportedUsage = true;
          requestUsage = (record.payload as TokenUsagePayload).request;
        }
        // (2) Of a compaction's request only part rides the stream; all of it is written.
        if (!plan.inCompaction || usage || ridesCompactionStream(record, partials)) {
          calls.out.push(record);
        }
        await this.write(record);
        if (!isCompleteModelMessage(record)) continue;
        const kind = record.payload.type;
        // Segments closed on an interruption count too: the carry-over transcribes them.
        if (kind === "thinking" || kind === "text") reply.segments.push(record);
        else if (kind === "tool_call") {
          await this.onToolCall(record as AmspRecord<ToolCallPayload>, plan, calls, reply);
        }
      }
    } catch (err) {
      // The LLM interface is contracted never to throw, and so is everything a record meets on
      // its way through. When something throws anyway, the request is taken for one that failed
      // for good — it gets its `request_end`, and the run its carry-over — rather than left to
      // reject this producer while the stream is still being drained. The LLM's stream is
      // closed, not waited for: it may be the very thing that is stuck.
      raw = { status: "fatal", errorCode: "malformed", errorMessage: messageOf(err) };
      void stream?.return({ status: "aborted" }).catch(() => {});
    }

    const { outcome, next } = plan.judge(raw, reply.receivedContent);
    reply.outcome = outcome;
    reply.next = next;
    // (1) A turn counts once its request commits and reported usage; a compaction's request
    // is no turn. With a turn completed, the text the context opened with is history.
    if (!plan.inCompaction && reportedUsage && outcome.status === "completed") {
      this.sessionTurns += 1;
      this.opening = null;
    }
    // The end carries the failure's detail — a retried request produces no abort, so this is
    // the only place the real reason is recorded — the attempt's ordinal, which never rewinds
    // when the ladder resets (a clean first try stays unstamped), and the wait before the
    // resend, when one is planned.
    const retryInMs = announcedWait(next);
    await this.publish(
      calls.out,
      requestEnd(outcome.status, {
        ...errorPairOf(outcome),
        ...(outcome.status !== "completed" || plan.priorAttempts > 0
          ? { attempt: plan.priorAttempts + 1 }
          : {}),
        ...(retryInMs !== undefined ? { retryInMs } : {}),
      }),
    );

    if (this.deps.sessionEvents && !plan.signal?.aborted) {
      const post = await this.fireEvent(
        "PostModelRequest",
        {
          attempt: plan.priorAttempts + 1,
          in_compaction: plan.inCompaction,
          status: outcome.status,
          next_step: next.step,
          received_content: reply.receivedContent,
          tool_call_count: reply.toolCalls.length,
          ...(outcome.errorCode !== undefined ? { error_code: outcome.errorCode } : {}),
          ...(outcome.errorMessage !== undefined ? { error_message: outcome.errorMessage } : {}),
          ...(requestUsage !== undefined ? { token_usage: requestUsage } : {}),
        },
        plan.signal,
      );
      if (post?.continue === false) reply.halted = true;
    }
  }

  /**
   * A complete tool call arrived on the stream. A turn's call goes to the Human boundary now
   * and, allowed, starts running — without holding up the stream or the next call's approval.
   */
  private async onToolCall(
    call: AmspRecord<ToolCallPayload>,
    plan: RequestPlan,
    calls: CallContext,
    reply: Reply,
  ): Promise<void> {
    // A call the LLM closed early — its request was interrupted or cut off before the call's
    // own end arrived — is written with the arguments that came, and that is all: its request
    // is never committed, so it joins no ledger, runs nothing and gets no output.
    if (isInterruptedToolCall(call)) return;
    reply.toolCalls.push(call);
    // (3) A compaction's calls wait for the reply to commit (see `answerCompactionCalls`).
    // After a stop nothing new is dispatched; the stream is still consumed to its end.
    if (plan.inCompaction || plan.signal?.aborted) return;
    await this.processToolCall(call, calls, plan.preToolUse);
  }

  /**
   * Runs one complete tool call through `PreToolUse` (PRFC-0017 and legacy), argument-rewrite
   * validation, `[command_policy]` + approval (`PermissionRequest` on manual routes), and
   * concurrent execution. Without `sessionEvents`, takes the unchanged no-hook path directly.
   */
  private async processToolCall(
    call: AmspRecord<ToolCallPayload>,
    calls: CallContext,
    legacyPreToolUse?: PreToolUseFn,
  ): Promise<void> {
    if (!this.deps.sessionEvents) {
      const hooked = legacyPreToolUse
        ? await askHost(
            "preToolUse consult",
            "ignoring",
            () => legacyPreToolUse(call),
            calls.signal,
          )
        : null;
      for (const event of hooked?.events ?? []) await this.publish(calls.out, event);
      if (calls.signal?.aborted) return;
      await this.decideAndRun(call, calls, hooked);
      return;
    }

    const id = call.payload.tool_call_id;
    const nativeName = call.payload.name;
    const names = hookToolNames(nativeName);
    const rawInput = parseToolInput(call.payload.arguments);
    const inputPid =
      isShellInputTool(nativeName) && typeof rawInput["process_id"] === "string"
        ? rawInput["process_id"]
        : undefined;
    const logicalId =
      (inputPid !== undefined ? this.bashLogicalCalls.get(inputPid)?.toolUseId : undefined) ?? id;

    if (calls.halted) {
      await this.denyToolCall(
        id,
        logicalId,
        names,
        rawInput,
        "deny",
        { events: [], decision: "deny", name: "PreToolUse", reason: "halted by hook" },
        calls,
      );
      return;
    }

    // Long shell calls share one logical Bash lifecycle: PreToolUse fires once on exec_command;
    // input_command polls/stdin writes skip PreToolUse while still passing command policy + approval.
    let preRes: SessionEventResult | null = null;
    if (!isShellInputTool(nativeName)) {
      preRes = await this.fireEvent(
        "PreToolUse",
        {
          tool_name: names.toolName,
          native_tool_name: names.nativeToolName,
          tool_input: rawInput,
          tool_use_id: logicalId,
        },
        calls.signal,
      );
      if (calls.signal?.aborted) return;
    }

    if (preRes?.continue === false) calls.halted = true;
    if (preRes?.decision === "deny" || preRes?.continue === false) {
      await this.denyToolCall(
        id,
        logicalId,
        names,
        rawInput,
        "deny",
        {
          events: [],
          decision: "deny",
          name: "PreToolUse",
          ...(preRes.reason !== undefined ? { reason: preRes.reason } : {}),
        },
        calls,
      );
      return;
    }

    // Rewritten input is validated and cloned onto a separate execution call; the original
    // provider `tool_call` record (and Trace) remain immutable.
    let execCall = call;
    let effectiveInput = rawInput;
    const updatedInput = preRes?.updatedInput;
    const hasUpdatedInput = updatedInput !== undefined;
    if (hasUpdatedInput) {
      const schema = await this.toolSchemaFor(nativeName);
      if (calls.signal?.aborted) return;
      effectiveInput = normalizeUpdatedInput(nativeName, rawInput, updatedInput);
      const validationError = validateUpdatedInput(nativeName, effectiveInput, schema);
      if (validationError !== null) {
        const invalid = toolErrorOutput(
          id,
          `PreToolUse updatedInput failed validation: ${validationError}`,
        ) as AmspRecord<ToolCallOutputPayload>;
        await this.publish(calls.out, invalid);
        calls.outputs.push(invalid);
        this.recordBatch(calls, {
          tool_use_id: logicalId,
          tool_call_id: id,
          tool_name: names.toolName,
          native_tool_name: names.nativeToolName,
          tool_input: rawInput,
          tool_response: invalid.payload.output,
          status: "fatal",
        });
        return;
      }

      execCall = withUpdatedToolInput(call, effectiveInput);
    }

    const hooked = legacyPreToolUse
      ? await askHost(
          "preToolUse consult",
          "ignoring",
          () => legacyPreToolUse(execCall),
          calls.signal,
        )
      : null;
    for (const event of hooked?.events ?? []) await this.publish(calls.out, event);
    if (calls.signal?.aborted) return;

    if (hooked?.decision === "deny") {
      await this.denyToolCall(id, logicalId, names, effectiveInput, "deny", hooked, calls);
      return;
    }

    // Never allow PreToolUse `allow` to skip `calls.approve`: `[command_policy]` lives on the
    // approval wrapper and always outranks hook allows (deny -> forbidden, ask -> policy prompt
    // without permissionRequest). Rewritten inputs always re-authorize through approval.
    const preAllowed = preRes?.decision === "allow" && !hasUpdatedInput;
    const permissionRequest = async (): Promise<"allow" | "deny" | undefined> => {
      if (preAllowed) return "allow";
      const perm = await this.fireEvent(
        "PermissionRequest",
        {
          tool_name: names.toolName,
          native_tool_name: names.nativeToolName,
          tool_input: effectiveInput,
          tool_use_id: logicalId,
        },
        calls.signal,
      );
      if (perm?.continue === false) {
        calls.halted = true;
        return "deny";
      }
      if (perm?.decision === "allow" || perm?.decision === "deny") return perm.decision;
      return undefined;
    };

    const decision: ApprovalDecision =
      hooked?.decision === "allow" && !hasUpdatedInput && preRes?.decision !== "ask"
        ? "allow"
        : ((await askHost(
            "approve callback",
            "denying",
            () =>
              calls.approve(execCall, {
                permissionRequest,
                ...(preRes?.decision === "ask" ? { forceAsk: true } : {}),
              }),
            calls.signal,
          )) ?? "deny");
    if (calls.signal?.aborted) return;
    if (decision !== "allow") {
      await this.denyToolCall(id, logicalId, names, effectiveInput, decision, hooked, calls);
      return;
    }
    await this.publish(calls.out, approvalDecision("allow", id));
    const meta: ToolExecutionMeta = {
      logicalId,
      toolName: names.toolName,
      nativeToolName: names.nativeToolName,
      effectiveInput,
      ...(preRes?.additionalContext !== undefined ? { preContext: preRes.additionalContext } : {}),
      ...(preRes?.source !== undefined ? { preSource: preRes.source } : {}),
    };
    calls.out.addProducer();
    void this.execute(execCall, calls, meta).finally(() => calls.out.removeProducer());
  }

  /** Publishes a denial's `approval_decision` and `aborted` tool output, recording batch metadata. */
  private async denyToolCall(
    toolCallId: string,
    logicalId: string,
    names: { toolName: string; nativeToolName: string },
    toolInput: Record<string, unknown>,
    decision: ApprovalDecision,
    hooked: PreToolUseOutcome | null,
    calls: CallContext,
  ): Promise<void> {
    await this.publish(calls.out, approvalDecision(decision, toolCallId));
    const denied = deniedOutput(toolCallId, decision, hooked);
    await this.publish(calls.out, denied);
    calls.outputs.push(denied);
    this.recordBatch(calls, {
      tool_use_id: logicalId,
      tool_call_id: toolCallId,
      tool_name: names.toolName,
      native_tool_name: names.nativeToolName,
      tool_input: toolInput,
      tool_response: (denied.payload as ToolCallOutputPayload).output,
      status: "aborted",
    });
  }

  /**
   * One call through the approval boundary, a turn's and a compaction round's alike. The
   * decision is the pre-tool-use hook's when it gave one (the Session already let the command
   * policy have the last word on an allow), else the approval callback's — which, throwing,
   * denies: an exception must not leave a committed tool_use unanswered. It is recorded as an
   * `approval_decision`. A denied call gets its output at once; an allowed one runs
   * concurrently. Once the user stopped the Task during the decision, nothing is recorded.
   */
  private async decideAndRun(
    call: AmspRecord<ToolCallPayload>,
    calls: CallContext,
    hooked: PreToolUseOutcome | null = null,
  ): Promise<void> {
    const id = call.payload.tool_call_id;
    const decision: ApprovalDecision =
      hooked?.decision === "deny" || hooked?.decision === "allow"
        ? hooked.decision
        : ((await askHost(
            "approve callback",
            "denying",
            () => calls.approve(call),
            calls.signal,
          )) ?? "deny");
    if (calls.signal?.aborted) return;
    await this.publish(calls.out, approvalDecision(decision, id));
    if (decision !== "allow") {
      const denied = deniedOutput(id, decision, hooked);
      await this.publish(calls.out, denied);
      calls.outputs.push(denied);
      return;
    }
    calls.out.addProducer();
    void this.execute(call, calls).finally(() => calls.out.removeProducer());
  }

  /**
   * Runs one approved call in the Environment, streaming its partial and complete outputs.
   * Exactly one complete output per call ends up in `calls.outputs`, which keeps tool_use and
   * tool_result paired: the Environment is contracted to produce it and never throw, but it is
   * injectable, so a contract-breaking exception is collapsed into a failed output here rather
   * than rejecting a promise nobody awaits. Never rejects.
   */
  private async execute(
    call: AmspRecord<ToolCallPayload>,
    calls: CallContext,
    meta?: ToolExecutionMeta,
  ): Promise<void> {
    let answered = false;
    try {
      const outputs = this.deps.environment.executeTool({
        toolCall: call,
        ...(calls.signal ? { signal: calls.signal } : {}),
        // run_subagent hands the callback on: the child Session inherits the approval mode.
        approve: calls.approve,
      });
      for await (const out of outputs) {
        // A nested Session's record (it carries an origin) is forwarded for display only: its
        // content belongs to the child's own Trace, and feeding it back would pair a child's
        // output with a parent's call. The parent Trace gets one pointer per direct child, at
        // the child's `session_meta`, so a reopened Session can expand it; grandchildren are
        // the child Trace's to point at.
        if (out.origin && out.origin.length > 0) {
          calls.out.push(out);
          if (isSessionMeta(out) && out.origin.length === 1) {
            await this.write(subagentEvent(out.origin[0]!));
          }
          continue;
        }
        if (isCompleteModelMessage(out) && out.payload.type === "tool_call_output") {
          answered = true;
          if (!meta) {
            calls.out.push(out);
            await this.write(out);
            calls.outputs.push(out);
          } else {
            await this.settleToolOutput(out as AmspRecord<ToolCallOutputPayload>, calls, meta);
          }
          continue;
        }
        calls.out.push(out);
        await this.write(out);
      }
    } catch (err) {
      if (answered) {
        // The complete output was in: the pairing holds, so a warning is enough.
        process.stderr.write(`[penguin] environment threw after tool output: ${messageOf(err)}\n`);
        return;
      }
      const failed = toolErrorOutput(
        call.payload.tool_call_id,
        messageOf(err),
      ) as AmspRecord<ToolCallOutputPayload>;
      if (!meta) {
        await this.publish(calls.out, failed);
        calls.outputs.push(failed);
      } else {
        await this.settleToolOutput(failed, calls, meta);
      }
    }
  }

  /**
   * Settles one complete `tool_call_output` when `sessionEvents` is configured: tracks logical
   * `Bash` sessions across `exec_command`/`input_command`, fires `PostToolUse` (once at final
   * exit) and `ToolResultTransform`, attaches top-level `hook_projection` BEFORE publish while
   * keeping raw `payload` immutable, and pushes `projectHookOutput(record)` into `calls.outputs`.
   */
  private async settleToolOutput(
    rawRecord: AmspRecord<ToolCallOutputPayload>,
    calls: CallContext,
    meta: ToolExecutionMeta,
  ): Promise<void> {
    const rawOutput = rawRecord.payload.output;
    const status = rawRecord.payload.status;
    const rawToolCallId = rawRecord.payload.tool_call_id;

    let postTarget: {
      toolUseId: string;
      toolName: string;
      nativeToolName: string;
      toolInput: Record<string, unknown>;
    } | null = null;
    let resolvedLogicalId = meta.logicalId;

    if (isShellExecTool(meta.nativeToolName)) {
      const runningPid = status === "completed" ? this.runningProcessId(rawOutput) : null;
      if (runningPid !== null) {
        this.trackBashProcess(runningPid, {
          toolUseId: rawToolCallId,
          toolInput: meta.effectiveInput,
          nativeToolName: meta.nativeToolName,
        });
      } else if (!(status === "aborted" && calls.signal?.aborted)) {
        postTarget = {
          toolUseId: rawToolCallId,
          toolName: meta.toolName,
          nativeToolName: meta.nativeToolName,
          toolInput: meta.effectiveInput,
        };
      }
    } else if (isShellInputTool(meta.nativeToolName)) {
      const inputPid =
        typeof meta.effectiveInput["process_id"] === "string"
          ? meta.effectiveInput["process_id"]
          : undefined;
      const runningPid = status === "completed" ? this.runningProcessId(rawOutput) : null;
      if (runningPid !== null) {
        const existing = this.bashLogicalCalls.get(runningPid);
        if (existing) {
          resolvedLogicalId = existing.toolUseId;
        } else {
          this.trackBashProcess(runningPid, {
            toolUseId: rawToolCallId,
            toolInput: meta.effectiveInput,
            nativeToolName: meta.nativeToolName,
          });
        }
      } else if (status === "aborted") {
        // Poll interruption leaves the background shell process running.
      } else if (status === "fatal" && isUnknownProcessError(rawOutput)) {
        if (inputPid !== undefined) this.bashLogicalCalls.delete(inputPid);
      } else if (status === "fatal" && !isTerminalInputCommandFatal(rawOutput)) {
        // Non-terminal input_command validation / mixed Ctrl-C errors leave the process running.
      } else {
        const tracked = inputPid !== undefined ? this.bashLogicalCalls.get(inputPid) : undefined;
        if (inputPid !== undefined) this.bashLogicalCalls.delete(inputPid);
        resolvedLogicalId = tracked?.toolUseId ?? rawToolCallId;
        postTarget = {
          toolUseId: resolvedLogicalId,
          toolName: meta.toolName,
          nativeToolName: tracked?.nativeToolName ?? meta.nativeToolName,
          toolInput: tracked?.toolInput ?? meta.effectiveInput,
        };
      }
    } else if (!(status === "aborted" && calls.signal?.aborted)) {
      postTarget = {
        toolUseId: meta.logicalId,
        toolName: meta.toolName,
        nativeToolName: meta.nativeToolName,
        toolInput: meta.effectiveInput,
      };
    }

    let postRes: SessionEventResult | null = null;
    if (postTarget && !calls.signal?.aborted) {
      postRes = await this.fireEvent(
        "PostToolUse",
        {
          tool_name: postTarget.toolName,
          native_tool_name: postTarget.nativeToolName,
          tool_input: postTarget.toolInput,
          tool_response: rawOutput,
          tool_use_id: postTarget.toolUseId,
        },
        calls.signal,
      );
      if (postRes?.continue === false) calls.halted = true;
    }

    let transformRes: SessionEventResult | null = null;
    if (!calls.signal?.aborted) {
      transformRes = await this.fireEvent(
        "ToolResultTransform",
        {
          tool_name: meta.toolName,
          native_tool_name: meta.nativeToolName,
          tool_input: meta.effectiveInput,
          tool_use_id: resolvedLogicalId,
          tool_call_id: rawToolCallId,
          tool_response: rawOutput,
          output: rawOutput,
          status,
        },
        calls.signal,
      );
      if (transformRes?.continue === false) calls.halted = true;
    }

    const projection = buildHookProjection(rawOutput, {
      ...(meta.preContext !== undefined ? { preContext: meta.preContext } : {}),
      ...(meta.preSource !== undefined ? { preSource: meta.preSource } : {}),
      postResult: postRes,
      transformResult: transformRes,
    });
    const record: AmspRecord<ToolCallOutputPayload> = projection
      ? { ...rawRecord, hook_projection: projection }
      : rawRecord;
    await this.publish(calls.out, record);
    calls.outputs.push(projectHookOutput(record));

    this.recordBatch(calls, {
      tool_use_id: resolvedLogicalId,
      tool_call_id: rawToolCallId,
      tool_name: meta.toolName,
      native_tool_name: meta.nativeToolName,
      tool_input: meta.effectiveInput,
      tool_response: rawOutput,
      status,
      ...(projection !== null ? { projected_output: projection.output } : {}),
    });
  }

  /** Invokes the configured `sessionEvents` runner under `askHost`, passing the real signal. */
  private fireEvent(
    name: SessionEventName,
    data: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<SessionEventResult | null> {
    const runner = this.deps.sessionEvents;
    if (!runner) return Promise.resolve(null);
    const tracePath = this.deps.trace?.currentPath?.();
    const eventData =
      tracePath !== undefined && data["transcript_path"] === undefined
        ? { ...data, transcript_path: tracePath }
        : data;
    return askHost(`${name} hook`, "ignoring", () => runner(name, eventData, signal), signal);
  }

  /** Resolves a tool's parameter schema from the context's tool list, falling back to Environment. */
  private async toolSchemaFor(toolName: string): Promise<Record<string, unknown> | undefined> {
    const fromMeta = findToolDefinition(this.contextRecords, toolName);
    if (fromMeta !== undefined) return fromMeta.parameters;
    try {
      const defs = await this.deps.environment.listTools();
      return defs.find((def) => def.name === toolName)?.parameters;
    } catch {
      return undefined;
    }
  }

  /** Confirms a running `process_id` note against Environment's live command table when available. */
  private runningProcessId(output: string): string | null {
    const id = extractRunningProcessId(output);
    if (id === null) return null;
    if (!this.deps.environment.listBackgroundCommands) return id;
    return this.deps.environment.listBackgroundCommands().some((cmd) => cmd.processId === id)
      ? id
      : null;
  }

  /** Tracks a live background shell process with a bounded LRU-like map cap. */
  private trackBashProcess(processId: string, entry: BashLogicalCall): void {
    this.bashLogicalCalls.delete(processId);
    this.bashLogicalCalls.set(processId, entry);
    if (this.bashLogicalCalls.size > MAX_TRACKED_BASH_PROCESSES) {
      const oldest = this.bashLogicalCalls.keys().next().value;
      if (oldest !== undefined) this.bashLogicalCalls.delete(oldest);
    }
  }

  /** Records one settled tool entry into the turn's batch map when `PostToolBatch` tracking is active. */
  private recordBatch(calls: CallContext, entry: ToolBatchEntry): void {
    calls.batch?.set(entry.tool_call_id, entry);
  }

  /**
   * Records context usage from a `token_usage` event and stamps the Session series onto it;
   * returns whether `record` is one. The engine is the single author of `token_usage.session`:
   * the LLM reports per-request counts only.
   */
  private stampTokenUsage(record: AmspRecord): boolean {
    if (record.type !== "event_msg") return false;
    const payload = record.payload as Partial<TokenUsagePayload>;
    if (payload.type !== "token_usage") return false;
    if (payload.request) {
      this.lastRequestTotal = payload.request.total;
      this.sessionTokens = addTokenCounts(this.sessionTokens, payload.request);
      payload.session = this.sessionTokens;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // 3. Compaction: closing a context and opening the next
  // -------------------------------------------------------------------------

  /**
   * A compaction the user asked for (reason `manual`), between runs: no threshold is checked.
   * Yields nothing when compaction is unavailable (see `compactability`), in particular on a
   * context with no completed turn — compacting twice in a row would replace the summary
   * nobody consumed yet with an empty one. The carry-over an interrupted run left is the
   * compaction's to take over (see `Closing`). Returns the compaction's terminal status.
   */
  async *compact(opts?: {
    signal?: AbortSignal | undefined;
    /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
    mode?: CompactionMode;
    /** Approves the calls of the compaction's tool rounds, as `RunOptions.approve` does a turn's; absent denies them all. */
    approve?: ApproveFn | undefined;
    /** The note that stands in for a summary that could not be had, instead of the in-place one (a model switch passes its own). */
    handoff?: AmspRecord | undefined;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    await this.refreshCompaction();
    if (!this.compaction || !this.deps.openNextContext || this.sessionTurns === 0) return;
    const mode = opts?.mode ?? this.compaction.mode;
    const carried = this.takeCarryOver();
    const closed = yield* this.runCompaction({
      reason: "manual",
      mode,
      folded: carried,
      ...(mode === "discard" ? { closing: { as: "discard" } } : {}),
      signal: opts?.signal,
      approve: opts?.approve,
      note: opts?.handoff,
    });
    if (closed.status === "blocked") {
      this.carryOver = carried;
      return undefined;
    }
    return closed.status;
  }

  /**
   * A model switch's rotation, between runs: closes the running context and opens the next.
   * Which model the next one runs on is the opener's business (`openNextContext`, which the
   * Session owns).
   *
   * - A context with completed turns is compacted, always by summary: that is what the next
   *   model continues from. The request is an ordinary compaction request on the running LLM
   *   object, so it extends the prefix the provider has cached; `handoff` stands in when no
   *   summary can be had. Short of `completed`, the context stays as it was.
   * - A context with none has nothing to summarize and is simply replaced: no request, no
   *   event pair. Nothing is written until the next context is open, so an opener that throws
   *   propagates with the Trace and the context as they were.
   * - With no compaction configured there is no summary to ask for: given a `handoff`, the
   *   context is handed over with it.
   *
   * The Session records the switch itself (a `session_update`). Returns the terminal status.
   */
  async *switchContext(
    signal?: AbortSignal,
    handoff?: AmspRecord,
    approve?: ApproveFn,
  ): AsyncGenerator<AmspRecord, StopReason> {
    if (this.sessionTurns === 0) return yield* this.replaceContext();
    if (!this.compaction) return handoff ? yield* this.replaceContext(handoff) : "fatal";
    return (yield* this.compact({ signal, mode: "summarize", approve, handoff })) ?? "fatal";
  }

  /**
   * A model switch's rotation away from a model that cannot be asked for a summary: nothing is
   * sent and no compaction pair is written. A context with completed turns is replaced by one
   * that opens with `handoff` in the summary's place; one with none keeps the opening it had.
   */
  async *handOverContext(handoff: AmspRecord): AsyncGenerator<AmspRecord, StopReason> {
    return yield* this.replaceContext(this.sessionTurns > 0 ? handoff : undefined);
  }

  /** Replaces the running context with no compaction on the record (see `Closing`, `switch`). */
  private async *replaceContext(note?: AmspRecord): AsyncGenerator<AmspRecord, StopReason> {
    return (yield* this.closeContext(null, { as: "switch", note }, this.carryOver)).status;
  }

  /**
   * Re-reads the live compaction settings where the host supplies a reader, wherever the
   * engine is about to decide from them: the checkpoint and the entries into a compaction. An
   * edit on disk thus reaches the conversation that is running. It refreshes a baseline and
   * never creates one — whether compaction is configured stays a constant of the Session. A
   * read that throws keeps the settings in force and warns once: compacting at the previous
   * threshold beats failing a run over a file that was briefly unreadable.
   */
  private async refreshCompaction(): Promise<void> {
    if (!this.compaction || !this.deps.readCompaction) return;
    try {
      this.compaction = await this.deps.readCompaction();
    } catch (err) {
      if (this.compactionReadWarned) return;
      this.compactionReadWarned = true;
      process.stderr.write(
        `[penguin] compaction settings could not be re-read: ${messageOf(err)}; keeping the settings in force.\n`,
      );
    }
  }

  /** The compaction the context is due for at this checkpoint, if any: why, and in which mode. */
  private compactionDue(): { reason: CompactionReason; mode: CompactionMode } | null {
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext) return null;
    const reason = compactionTrigger(settings, {
      contextTokens: this.lastRequestTotal,
      turns: this.sessionTurns,
    });
    return reason ? { reason, mode: settings.mode } : null;
  }

  /**
   * A compaction, whole: its `compaction_begin`, the decision how the context closes — known
   * beforehand for a discard and for a refused request's hand-off, asked of the model otherwise
   * — and the close, which writes its `compaction_end`.
   */
  private async *runCompaction(plan: CompactionPlan): AsyncGenerator<AmspRecord, CompactionResult> {
    const { reason, mode, folded } = plan;
    const trigger = compactionTriggerKind(reason);
    if (this.deps.sessionEvents) {
      const pre = await this.fireEvent(
        "PreCompact",
        {
          trigger,
          reason,
          mode,
          context: this.lastRequestTotal,
          turns: this.sessionTurns,
        },
        plan.signal,
      );
      if (plan.signal?.aborted) {
        this.carryOver = folded;
        return { status: "aborted" };
      }
      if (pre?.continue === false || pre?.decision === "deny") {
        return { status: "blocked" };
      }
    }
    yield* this.emit(
      compactionBegin({ reason, mode, context: this.lastRequestTotal, turns: this.sessionTurns }),
    );
    const { closing, attempts, owed }: Asked = plan.closing
      ? { closing: plan.closing, attempts: 0, owed: folded }
      : yield* this.askForSummary(plan);
    const span: Span = { reason, mode, ...(attempts > 0 ? { attempt: attempts } : {}) };
    const closed = yield* this.closeContext(span, closing, folded, owed);
    if (this.deps.sessionEvents && closed.status === "completed") {
      await this.fireEvent(
        "PostCompact",
        { trigger, reason, mode, status: "completed" },
        plan.signal,
      );
    }
    return closed;
  }

  /**
   * Asks the model for the summary of its context: the compaction Prompt goes to the running
   * LLM object as one user turn behind `folded` — an unanswered tool_use would get the request
   * itself rejected (issue #33) — and each further request only appends to what the one before
   * left.
   *
   * A committed reply that holds the summary ends it. Any other reply is a tool round: its
   * calls are answered — run while a round is left (`maxRounds`) and the gate and the approval
   * allow — and the `reminder` line goes back with the outputs. When the rounds are used up,
   * or a request fails for good — refused, cut at the output cap, or transient past the
   * `compactionMaxReconnects` ladder, which spans the whole compaction so a provider that
   * cannot produce the summary is given up on in bounded time — the context is handed off
   * instead, with the reason. A stop at any point of the asking keeps the context.
   *
   * The Prompt and the reminders are written to the Trace and stay off the stream.
   * Docs: /docs/agent-loop § "Compaction".
   */
  private async *askForSummary(plan: CompactionPlan): AsyncGenerator<AmspRecord, Asked> {
    // The settings were re-read by whoever chose the mode that led here, so the prompt comes
    // from the same read as that decision.
    const settings = this.compaction!;
    const { signal, note } = plan;
    const approve = plan.approve ?? DENY_ALL;
    const maxRounds = settings.maxRounds ?? 0;
    let requests = 0;
    let rounds = 0;
    let transport = 0;
    let owed = plan.folded;
    const ended = (closing: Closing): Asked => ({ closing, attempts: requests - rounds, owed });
    // A stop that lands before the hand-off is decided is a stop.
    const handOff = (error: ErrorPair): Asked =>
      ended(signal?.aborted ? { as: "aborted" } : { as: "handoff", error, note });
    const line = async (text: string): Promise<AmspRecord> => {
      const record = userText(text);
      await this.write(record);
      return record;
    };

    let input = [...plan.folded, await line(settings.prompt)];
    for (;;) {
      if (signal?.aborted) return ended({ as: "aborted" });
      const sent = input;
      const reply = yield* this.request(sent, {
        signal,
        approve,
        inCompaction: true,
        priorAttempts: requests - rounds,
        judge: (raw) => this.judgeCompactionRequest(raw, sent, transport),
      });
      requests += 1;
      if (reply.halted) {
        return handOff({
          ...errorPairOf(reply.outcome),
          errorCode: reply.outcome.errorCode ?? "denied",
        });
      }

      switch (reply.next.step) {
        // Only a stop ends a compaction's request this way: a failure hands off instead.
        case "stop":
          return ended({ as: "aborted" });

        case "commit": {
          const called = reply.toolCalls.length > 0;
          const roundLeft = rounds < maxRounds;
          owed = called
            ? yield* this.answerCompactionCalls(
                reply.toolCalls,
                roundLeft ? this.deps.compactionToolGate : undefined,
                approve,
                signal,
              )
            : [];
          // A stop while the calls were answered: the reply counts as a round, not an attempt.
          if (signal?.aborted) {
            rounds += 1;
            return ended({ as: "aborted" });
          }
          const summary = compactionSummary(replyText(reply.segments), called);
          if (summary !== null) return ended({ as: "summary", summary });
          const reminder = roundLeft ? reminderLine(settings.reminder, rounds + 1, maxRounds) : "";
          // Nothing more to send: the rounds are used up, or there is neither an output nor a
          // reminder to send back.
          if (!roundLeft || (owed.length === 0 && reminder === "")) {
            return handOff({
              errorCode: "malformed",
              errorMessage: called
                ? "the response called tools instead of writing a summary"
                : "the response contained no usable summary",
            });
          }
          rounds += 1;
          input = reminder === "" ? owed : [...owed, await line(reminder)];
          break;
        }

        // Not committed: the input is still owed in full, and every resend starts from it.
        case "resend":
          input = replaceInputImages(input);
          break;

        case "wait":
          transport = reply.next.rung;
          if (!(await this.waitToReconnect(reply.next.ms, signal))) return ended({ as: "aborted" });
          break;

        case "hand_off":
        case "give_up":
          return handOff({
            ...errorPairOf(reply.outcome),
            errorCode: reply.outcome.errorCode ?? "malformed",
          });
      }
    }
  }

  /**
   * The step after a request of a compaction (see `Next`). A refusal over images is sent again
   * with them replaced; a transient failure waits on the compaction's own ladder; every other
   * failure — a cut reply is final here, a resend would only be cut again — gives up on the
   * summary, which hands the context off.
   */
  private judgeCompactionRequest(raw: LLMOutcome, input: AmspRecord[], transport: number): Verdict {
    const answer = refusalAnswer(raw, input, false);
    if (answer) return { outcome: asRetriedAttempt(raw, answer), next: { step: "resend" } };
    switch (raw.status) {
      case "completed":
        return { outcome: raw, next: { step: "commit" } };
      case "aborted":
        return { outcome: raw, next: { step: "stop" } };
      case "fatal":
        return { outcome: raw, next: { step: "give_up" } };
      case "retryable": {
        const rung = transport + 1;
        if (!isTransient(raw) || rung > this.compactionMaxReconnects) {
          return { outcome: raw, next: { step: "give_up" } };
        }
        return { outcome: raw, next: { step: "wait", rung, ms: this.reconnectDelay(rung) } };
      }
    }
  }

  /**
   * Answers every call of a committed compaction reply, in call order and once per id (a
   * provider reusing an id is answered once, as in a turn): refused at once when no round is
   * left (`gate` absent) or by the gate, else through the approval boundary as a turn's call
   * is. After a stop, every call still without an output gets an interrupted placeholder,
   * written and streamed, so the kept context stays pairable and a resume reads the same
   * pairing. The outputs are the next request's input.
   */
  private async *answerCompactionCalls(
    toolCalls: AmspRecord<ToolCallPayload>[],
    gate: CompactionToolGate | undefined,
    approve: ApproveFn,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const asked = new Map<string, AmspRecord<ToolCallPayload>>();
    for (const call of toolCalls) {
      if (!asked.has(call.payload.tool_call_id)) asked.set(call.payload.tool_call_id, call);
    }
    const ids = [...asked.keys()];
    const calls: CallContext = {
      out: new MergeQueue(),
      outputs: [],
      approve,
      signal,
      halted: false,
    };
    calls.out.addProducer();
    const answering = (async () => {
      for (const [id, call] of asked) {
        if (signal?.aborted) break;
        const refusal = gateRefusal(call, gate);
        if (refusal === null) {
          await this.processToolCall(call, calls);
          continue;
        }
        const refused = toolErrorOutput(id, refusal);
        await this.publish(calls.out, refused);
        calls.outputs.push(refused);
      }
    })().finally(() => calls.out.removeProducer());
    for (
      let record: AmspRecord | null;
      (record = calls.out.poll() ?? (await calls.out.next())) !== null;
    ) {
      yield record;
    }
    await answering;

    const answers = outputsInCallOrder(ids, calls.outputs);
    for (const [i, id] of ids.entries()) {
      if (answers[i]) continue;
      const placeholder = interruptedOutput(id);
      await this.write(placeholder);
      yield placeholder;
      answers[i] = placeholder;
    }
    return answers as AmspRecord[];
  }

  /**
   * Closes the running context and opens the next: the one step every way of closing a
   * context ends in (see `Closing`). In order:
   *
   *   1. A compaction the user stopped closes nothing: its `compaction_end` says `aborted`.
   *   2. The next context is opened. Until it exists the running one stays whole, so an
   *      opener that throws keeps it: the span ends `fatal` with the reason — or, for a switch
   *      that records no span, the error propagates with nothing written.
   *   3. The text the next context opens with is built. It may read the closing Trace file,
   *      which is still the current one: the split is armed only in step 5.
   *   4. `compaction_end` is written, `completed` — into the closing file. A hand-off's
   *      carries the error pair that says why there is no summary, and the opening itself.
   *   5. The next context becomes the running one, and what its opener published while
   *      opening goes out, behind the `compaction_end`.
   *
   * The engine then holds what the model is owed next: on the next context its opening and
   * what rides on of `folded`; on a kept context `owed`.
   */
  private async *closeContext(
    span: Span | null,
    closing: Closing,
    folded: AmspRecord[],
    owed: AmspRecord[] = folded,
  ): AsyncGenerator<AmspRecord, Closed> {
    // 1.
    if (closing.as === "aborted") {
      if (span) yield* this.emit(compactionEnd({ ...span, status: "aborted" }));
      this.carryOver = owed;
      return { status: "aborted" };
    }

    // 2.
    const published: AmspRecord[] = [];
    let next: OpenedContext;
    try {
      next = await this.deps.openNextContext!({ emit: (record) => published.push(record) });
    } catch (err) {
      if (!span) throw err;
      const errorMessage = messageOf(err);
      yield* this.emit(compactionEnd({ ...span, status: "fatal", errorMessage }));
      this.carryOver = owed;
      return { status: "fatal", errorMessage };
    }

    // 3.
    const tracePath = this.deps.trace?.currentPath?.();
    const error = closing.as === "handoff" ? closing.error : {};
    const end = span ? compactionEnd({ ...span, status: "completed", ...error }) : null;
    const opening = await this.openingText(closing, tracePath, end);

    // 4. The end that is written is the end the hand-off note was built from, the note added.
    if (end) {
      const handoff =
        closing.as === "handoff" && opening
          ? { text: textOf(opening), ...(tracePath !== undefined ? { trace_path: tracePath } : {}) }
          : null;
      yield* this.emit(handoff ? { ...end, payload: { ...end.payload, handoff } } : end);
    }

    // 5.
    this.adopt(next, published);
    // A switch that brings no note keeps the opening the replaced context had, pending or not.
    if (opening || closing.as !== "switch") {
      this.opening = opening;
      this.pendingOpening = opening;
    }
    this.carryOver = folded.filter(RIDES_ON[closing.as]);
    yield* published;
    return { status: "completed" };
  }

  /** The text the next context opens with (see `Closing`); null when the closing brings none. */
  private async openingText(
    closing: Exclude<Closing, { as: "aborted" }>,
    tracePath: string | undefined,
    end: AmspRecord<CompactionEndPayload> | null,
  ): Promise<AmspRecord | null> {
    switch (closing.as) {
      case "summary":
        return userText(buildContextSummaryText(closing.summary, tracePath));
      case "handoff":
        return closing.note ?? (await this.inPlaceHandoff(tracePath, end));
      case "switch":
        return closing.note ?? null;
      case "discard":
        return null;
    }
  }

  /**
   * The hand-off note written in place when no summary could be had: the one
   * `deps.buildHandoff` builds from the closing Trace file, the settings' template and the
   * `compaction_end` about to be written, or — without a builder, or when it throws — the bare
   * note, which is pure string work, so this step cannot fail.
   */
  private async inPlaceHandoff(
    tracePath: string | undefined,
    end: AmspRecord<CompactionEndPayload> | null,
  ): Promise<AmspRecord> {
    const template = this.compaction?.handoffNote;
    if (this.deps.buildHandoff && end) {
      try {
        return await this.deps.buildHandoff(template, end);
      } catch (err) {
        process.stderr.write(
          `[penguin] the compaction hand-off note could not be built: ${messageOf(err)}; using the bare note.\n`,
        );
      }
    }
    return userText(
      buildCompactionHandoff([], {
        ...(tracePath !== undefined ? { tracePath } : {}),
        ...(template !== undefined ? { template } : {}),
      }),
    );
  }

  /**
   * Makes an opened context the running one: its LLM object, whatever it brings of its own —
   * its `session_meta` and records for the head of its Trace file, its settings — and fresh
   * counters. Its file is left to be opened by the next write.
   */
  private adopt(next: OpenedContext, published: AmspRecord[]): void {
    this.llm = next.llm;
    if (next.maxTurns !== undefined) this.maxTurns = next.maxTurns;
    // The new baseline. A `readCompaction` reader re-reads the same file at the next
    // checkpoint and agrees with it; this settles the Session that has no reader, where a
    // rotation is the only way the settings change.
    if (next.compaction) this.compaction = next.compaction;
    this.sessionTurns = 0;
    this.lastRequestTotal = 0;
    this.fromCompaction = true;
    this.fileToOpen = true;
    if (next.sessionMeta) this.contextMeta = next.sessionMeta;
    if (published.length > 0) this.contextRecords = published;
    // First-run records no run wrote describe the context this one replaces.
    this.firstRunRecords = null;
  }

  // -------------------------------------------------------------------------
  // Records out: the stream and the Trace
  // -------------------------------------------------------------------------

  /**
   * Opens the running context's Trace file when it is still to be opened, and streams its
   * `session_meta`: every `session_meta` of the main Session is on the stream exactly once, at
   * the moment it is written. Called right before the write that opens the file — a run's
   * input (the Session calls it before it yields a continued Task's input) and the first input
   * of a context opened mid-Task. The records the opener emitted were streamed when the context
   * opened and are only written here.
   */
  async *openPendingContext(): AsyncGenerator<AmspRecord> {
    const meta = await this.openPendingFile();
    if (meta) yield meta;
  }

  /** Splits the Trace file and writes the context's head, when that is still to do. Returns the `session_meta` it wrote, for the caller to stream. */
  private async openPendingFile(): Promise<AmspRecord | null> {
    const trace = this.deps.trace;
    if (!trace || !this.fileToOpen) return null;
    this.fileToOpen = false;
    const head = [this.contextMeta, ...this.contextRecords, this.opening].filter((r) => r != null);
    await openFileBestEffort(trace, head);
    return this.contextMeta ?? null;
  }

  /** A record on the stream, then in the Trace. */
  private async *emit(record: AmspRecord): AsyncGenerator<AmspRecord> {
    yield record;
    await this.write(record);
  }

  /** A record on a request's merged stream, then in the Trace. */
  private publish(out: MergeQueue, record: AmspRecord): Promise<void> {
    out.push(record);
    return this.write(record);
  }

  /**
   * Writes a record to the Trace, best-effort (see trace-writes.ts). A context whose file is
   * still to be opened gets it opened first — a backstop: the writes that come first after a
   * compaction go through `openPendingContext`, which also streams the file's `session_meta`.
   */
  private write(record: AmspRecord): Promise<void> {
    const trace = this.deps.trace;
    if (!trace) return NOTHING_TO_WRITE;
    if (!this.fileToOpen) return writeBestEffort(trace, record);
    return this.openPendingFile().then(() => writeBestEffort(trace, record));
  }
}
