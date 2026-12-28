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
 *   3. A **compaction** (`runCompaction`) closes the running context and opens the next. Its four
 *      stages — prune old tool outputs, summarize, restore the working state, fit what is left
 *      into the next context — are `compaction/pipeline-runner.ts`; the engine hands it the
 *      running context, sends its requests, and takes over the context it opened. A request the
 *      provider refused is handed off without a summary (`handOffContext`), and a model switch
 *      with nothing to summarize only replaces the context (`replaceContext`).
 *
 * State lives in the `ContextEngine` fields and changes only in this file. Everything beside
 * it in this folder is a helper that owns no state and drives nothing:
 *
 *   types.ts             the contract with the composition layer (deps, options, settings)
 *   carry-over.ts        what an uncommitted turn leaves to be sent again
 *   refusal.ts           which provider refusals the engine answers itself
 *   backoff.ts           the reconnect ladder's arithmetic and one wait on it
 *   compaction-rules.ts  when a compaction is due, which of its calls run, what streams
 *   compaction/          the compaction pipeline: its stages, and the turns a context holds
 *   compaction-carry.ts  the hand-off note, built from a closed Trace file
 *   rejected-images.ts   an input's images replaced by a note
 *   steering.ts          a steering input as request input
 *   tool-calls.ts        the outputs the engine writes itself; outputs paired with calls
 *   host-calls.ts        a host callback that may throw or never answer
 *   trace-writes.ts      best-effort Trace writes
 *   payloads.ts          reading a record's payload
 *
 * Docs: packages/docs/content/agent-loop.{zh,en}.md (site path /docs/agent-loop).
 */
import { basename } from "node:path";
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
import {
  extractCarriedUserRequest,
  MARKER_TAGS,
  startsWithMarker,
  unwrapSyntheticBlock,
} from "@prismshadow/amsp/markers";
import type { CarriedUserRequestItem } from "@prismshadow/amsp/markers";
import type {
  AmspRecord,
  ApprovalDecision,
  CompactionEndPayload,
  CompactionMode,
  CompactionReason,
  SessionMetaPayload,
  StopReason,
  TextPayload,
  TokenCounts,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  LLMInterface,
  LLMOutcome,
  PreToolUseFn,
  PreToolUseOutcome,
  RunCutoff,
  ThinkingLevelName,
  ToolDefinition,
  UserPromptFn,
} from "../interfaces/index.js";
import { DEFAULT_MAX_TURN_ATTEMPTS, isInterruptedToolCall } from "../interfaces/llm.js";
import { runCompactionHooks } from "../hooks/compaction-hook.js";
import type { CompactionHook } from "../hooks/compaction-hook.js";
import { MergeQueue } from "../internal/merge-queue.js";
import { abortCodeOf } from "../internal/server-lifecycle.js";
import {
  approximateMessagesTokens,
  approximateTokens,
  compactionReserve,
  resolveContextWindow,
} from "../llm/context-limits.js";
import {
  DEFAULT_PRUNE_PROTECT_RECENT_TOKENS,
  DEFAULT_PRUNE_STRIP_OLD_IMAGES,
  DEFAULT_PRUNE_TOOL_OUTPUTS_ENABLED,
  DEFAULT_RETAIN_TOKENS,
  DEFAULT_RESTORE_BACKGROUND_TASKS,
  DEFAULT_RESTORE_RECENT_FILES,
  DEFAULT_RESTORE_SCRATCHPAD_PLAN,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
  resolveCompactionPolicy,
} from "../state/compaction-config.js";
import type { ResolvedCompactionPolicy } from "../state/compaction-config.js";
import { formatTraceFileName, parseTraceFileName } from "../trace/file-name.js";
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
  compactionPaused,
  compactionTrigger,
  gateRefusal,
  ridesCompactionStream,
} from "./compaction-rules.js";
import {
  applyCircuitBreakerTransition,
  assembleHistoryAndCarryOver,
  assembleOpeningMessage,
  cloneCanonicalTurn,
  collectRestoreState,
  CompactionFocusError,
  computeHeadroomLimits,
  ensureHarnessSender,
  estimateFirstRequestTotalTokens,
  evaluateToolOutputPruning,
  executeCompactionPipeline,
  flattenCarriedTurnsToRecords,
  handoffOf,
  isHumanReadEpochBoundary,
  projectTurnsForModel,
  reconstructTrimStateFromOpening,
  renderRestoredStateSections,
  runIterativeHeadroomTrim,
  validateCompactFocusInput,
} from "./compaction/index.js";
import type {
  CanonicalTurn,
  CompactionEndDetail,
  CompactionRuntimeState,
  CompactionTurnResult,
  ExecutePipelineResult,
  PendingTurnOneTrimState,
  PipelineOpenedContext,
} from "./compaction/index.js";
import { askHost } from "./host-calls.js";
import { isText, isToolOutput, messageOf, textOf } from "./payloads.js";
import { asRetriedAttempt, errorPairOf, isTransient, refusalAnswer } from "./refusal.js";
import { hasInputImages, replaceInputImages } from "./rejected-images.js";
import { carriesSteering, steeringMessages } from "./steering.js";
import { deniedOutput, outputsInCallOrder, toolErrorOutput } from "./tool-calls.js";
import { writeBestEffort } from "./trace-writes.js";
import type {
  CompactAvailability,
  CompactionSettings,
  CompactionToolGate,
  ContextEngineDeps,
  OpenedContext,
  RunOptions,
  TraceSink,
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
  /** What a commit puts into the history: the complete thinking, text and tool calls, in order. */
  committed: AmspRecord[];
  /**
   * Whether the stream delivered anything at all: proof that the connection was up and the
   * model was writing, which is what resets the reconnect ladder. Wider than the collected
   * records — a tool call cut off mid-stream is never dispatched, yet its bytes arrived.
   */
  receivedContent: boolean;
  next: Next;
}

/** Where a request's tool calls are decided and run: its merged stream, the outputs in completion order, and the Human boundary. */
interface CallContext {
  out: MergeQueue;
  outputs: AmspRecord[];
  approve: ApproveFn;
  signal?: AbortSignal | undefined;
}

/** A Task's options, defaults filled, and what the Task counts across its turns. */
interface Task {
  signal?: AbortSignal | undefined;
  approve: ApproveFn;
  preToolUse?: PreToolUseFn | undefined;
  /** The compaction hooks in force, asked at a checkpoint where no threshold is reached. */
  compactionHooks: () => readonly CompactionHook[];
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

/** A compaction the checkpoint decided on. */
interface DueCompaction {
  reason: CompactionReason;
  /** What the summary is to concentrate on, as whoever asked for it said. */
  focus?: string;
  /** Due by the soft threshold alone, which the Task's end is measured against. */
  isPostTurnTrigger?: boolean;
}

/** A compaction to run, beyond its reason and the input it takes over. */
interface CompactionPlan {
  /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
  mode?: CompactionMode;
  focus?: string | undefined;
  isPostTurnTrigger?: boolean | undefined;
  signal?: AbortSignal | undefined;
  /** Decides the calls of the compaction's tool rounds. */
  approve?: ApproveFn | undefined;
  /** The note that stands in for a summary that could not be had, instead of the in-place one (a model switch's). */
  handoff?: AmspRecord | undefined;
  isModelSwitch?: boolean | undefined;
  /** The user input it takes over is still to be answered: it rides on in the next opening. */
  preservePendingHumanInputs?: boolean;
  /** The outgoing model cannot be reached: hand off without asking it for a summary. */
  skipUnreachableInBandSummarize?: boolean | undefined;
  /** Runs right before the next context is adopted (a switch persists its `session_update` there); throwing keeps the context. */
  beforeCommit?: (() => Promise<void>) | undefined;
}

/** How a replaced or refused context's text input rides on: tool outputs pair with calls of the context left behind. */
const withoutOutputs = (records: readonly AmspRecord[]): AmspRecord[] =>
  records.filter((record) => !isToolOutput(record));

/** Refusal hand-offs one Task may take; a further refusal ends the run like any fatal request. */
const MAX_REFUSAL_HANDOFFS = 3;

const DENY_ALL: ApproveFn = async () => "deny";
const NOTHING_TO_WRITE: Promise<void> = Promise.resolve();
const NO_META: Promise<null> = Promise.resolve(null);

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
const compactionFailure = (errorMessage: string | undefined): RunCutoff => ({
  kind: "compaction_failure",
  ...(errorMessage !== undefined ? { errorMessage } : {}),
});

/** The context window a `session_meta` records. */
function windowOf(meta: AmspRecord | undefined): number | undefined {
  const window = meta && isSessionMeta(meta) ? meta.payload.model_context_window : undefined;
  return typeof window === "number" ? window : undefined;
}

/** The toolset among a context's records, the latest one. */
function toolsIn(records: readonly AmspRecord[]): ToolDefinition[] | undefined {
  const list = records.findLast(
    (record) => (record.payload as { type?: string }).type === "tool_list_ready",
  );
  return (list?.payload as { tools?: ToolDefinition[] } | undefined)?.tools;
}

/** A discarded context has no summary a focus could shape. */
function refuseFocusOnDiscard(focus: string | undefined, mode: CompactionMode | undefined): void {
  if (focus === undefined || mode !== "discard") return;
  throw new CompactionFocusError(
    "Compaction focus is not supported when compaction mode is discard.",
  );
}

/** An opened context, as the pipeline reads it to fit the opening into. */
function pipelineContext(next: OpenedContext, records: AmspRecord[]): PipelineOpenedContext {
  const { sessionMeta, modelHasVision, compaction } = next;
  return {
    llm: next.llm,
    ...(sessionMeta && isSessionMeta(sessionMeta) ? { sessionMeta: sessionMeta.payload } : {}),
    ...(modelHasVision !== undefined ? { modelHasVision } : {}),
    ...(compaction !== undefined ? { maxContextLength: compaction.maxContextLength } : {}),
    ...(compaction?.postTurnRatio !== undefined ? { postTurnRatio: compaction.postTurnRatio } : {}),
    records,
    ...(next.onCommit !== undefined ? { onCommit: next.onCommit } : {}),
    ...(next.onAbort !== undefined ? { onAbort: next.onAbort } : {}),
  };
}

/** Whether a record is text the engine wrote for the model alone (a `[turn_aborted]`, a `[turn_retried]`). */
const isSynthetic = (record: AmspRecord): boolean =>
  isText(record) && unwrapSyntheticBlock(textOf(record)) !== null;

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export class ContextEngine {
  // -- The running context ---------------------------------------------------

  /** The context's LLM object; `adopt` swaps in the next one. */
  private llm: LLMInterface;
  /** Maximum turns per Task in this context; -1 removes the cap. */
  private maxTurns: number;
  /** Compaction settings in force: the context's baseline, re-read from `deps.readCompaction` wherever a decision is taken from them. */
  private compaction: CompactionSettings | undefined;
  /** Whether a `readCompaction` failure was already reported: one line per Session, not one per checkpoint. */
  private compactionReadWarned = false;
  /** Completed turns in this context (a request that reported usage and committed), across Tasks. */
  private sessionTurns = 0;
  /** The `request.total` of the latest completed turn: how full the context is. A compaction's requests don't move it. */
  private lastRequestTotal = 0;
  /** Whether this context was opened by closing another, which tells "just compacted" from "nothing said yet" while it has no turn. */
  private fromCompaction = false;
  /** Turns the closed context handed over verbatim (`retain_tokens`, or pruned but kept): the LLM object's history starts with them. */
  private retainedTurns: CanonicalTurn[] = [];
  /** Turns committed in this context. */
  private localTurns: CanonicalTurn[] = [];
  /** The context's opening as the model got it: without the user requests it carries, which are sent as such. Kept for the context's life. */
  private priorOpening: AmspRecord | null = null;
  /** Whether the context's model accepts images. */
  private modelHasVision: boolean;

  // -- The Session, across contexts -----------------------------------------

  /** The Session-cumulative token series. Engine-authored: the LLM object lives for one context, the engine for the Session. */
  private sessionTokens: TokenCounts = emptyTokenCounts();
  /**
   * The Session's thinking-level pin (`setThinkingLevel`). Undefined: the LLM object's
   * construction default applies. A soft parameter: it moves mid-context, from the next request.
   */
  private thinkingLevel?: ThinkingLevelName;
  /** The compaction circuit breaker, and whether the last compaction could get below the threshold at all. */
  private compactionState: CompactionRuntimeState;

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

  /** Whether the running context's file is still to be opened. While its head cannot be written, nothing is. */
  private fileToOpen = false;
  /** The opening of that file while it is under way: writes that meet it wait for the one split. */
  private openingFile: Promise<AmspRecord | null> | null = null;
  /** How much of the head a sink without `rotateWithHeader` took: -1 before the split. A retry goes on from there. */
  private headWritten = -1;
  /** What the pending opening was assembled from, to fit it again when the first turn's input turns out larger. */
  private pendingTrimState: PendingTurnOneTrimState | null = null;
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
  /** The in-flight run's abort signal: its reason tells a user's stop from a server shutdown. */
  private runSignal: AbortSignal | undefined;
  /**
   * User messages sent mid-run (`steer`), delivered with the next turn's input. Dropped when
   * the run exits: the abort or the Task's end already hands control back to the user, and
   * replaying stale steering into a later Task would surprise more than losing it.
   */
  private steeringQueue: AmspRecord[][] = [];
  /** A compaction asked for during the run, taken at its next checkpoint; dropped when the run exits. */
  private queuedCompact: { reason: "manual" | "hook"; focus?: string } | null = null;
  /** The reconnect wait in progress, which `skipReconnectWait` ends early. */
  private reconnectWait: Wait | null = null;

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
    const digest = deps.compaction?.configDigest;
    this.compactionState = {
      consecutiveSummarizeFailures: 0,
      consecutiveFatalRotations: 0,
      noReclaimArmed: false,
      ...(digest !== undefined ? { configDigest: digest } : {}),
      ...resumed?.compactionState,
    };
    this.modelHasVision = (resumed?.modelHasVision ?? deps.modelHasVision) !== false;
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
      this.retainedTurns = (resumed.retainedTurns ?? []).map(cloneCanonicalTurn);
      this.localTurns = (resumed.localTurns ?? []).map(cloneCanonicalTurn);
      this.priorOpening = resumed.priorOpening !== undefined ? resumed.priorOpening : this.opening;
      if (this.compactionState.noReclaimArmed) {
        this.compactionState.noReclaimFloor ??= this.lastRequestTotal;
      }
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

  /**
   * Whether `record` is the text the running context opens with (a model switch's handoff,
   * written at its file's head and streamed with it): that very record, or one that says the
   * same at the same moment — a compaction marks its opening as the harness's in a copy.
   */
  opensWith(record: AmspRecord): boolean {
    const { opening } = this;
    if (opening === record) return true;
    return (
      opening !== null &&
      opening.type === record.type &&
      opening.timestamp === record.timestamp &&
      isText(opening) &&
      isText(record) &&
      textOf(opening) === textOf(record)
    );
  }

  /** The text the running context opens with, until a turn completes on it (null then, and after a discard). */
  currentOpening(): AmspRecord | null {
    return this.opening;
  }

  /** The compaction mode in force, or undefined when compaction is not configured. */
  currentCompactionMode(): CompactionMode | undefined {
    return this.compaction?.mode;
  }

  /** A snapshot of the circuit breaker. */
  getCompactionRuntimeState(): CompactionRuntimeState {
    return { ...this.compactionState };
  }

  /** The context's figures, for the stop and compaction hooks and for diagnostics. */
  compactionMetrics(): {
    contextTokens: number;
    compactionThreshold: number;
    contextWindow: number;
    sessionTurns: number;
    mode: CompactionMode | undefined;
  } {
    return {
      contextTokens: this.lastRequestTotal,
      compactionThreshold: this.compaction?.maxContextLength ?? -1,
      contextWindow: resolveContextWindow(this.contextWindow()) ?? 128_000,
      sessionTurns: this.sessionTurns,
      mode: this.compaction?.mode,
    };
  }

  /** What stands between now and a checkpoint, for a dry run that has to answer as the run would. */
  liveCheckpointState(): {
    taskRunning: boolean;
    hasQueuedCompact: boolean;
    queuedCompactReason?: "manual" | "hook";
    queuedCompactFocus?: string;
    hasSteering: boolean;
    hasPendingNotices: boolean;
  } {
    const queued = this.queuedCompact;
    return {
      taskRunning: this.taskRunning,
      hasQueuedCompact: queued !== null,
      ...(queued !== null ? { queuedCompactReason: queued.reason } : {}),
      ...(queued?.focus !== undefined ? { queuedCompactFocus: queued.focus } : {}),
      hasSteering: this.steeringQueue.length > 0,
      hasPendingNotices: this.hasNotices(),
    };
  }

  /** Approximate tokens of the user's own input the context is still owed. */
  pendingHumanInputTokens(): number {
    return approximateMessagesTokens(
      withoutOutputs(this.carryOver).filter((record) => !isSynthetic(record)),
    );
  }

  /** Approximate tokens the running LLM object's fixed prefix holds beyond the system prompt. */
  currentToolSchemaTokens(): number {
    const base = this.llm.baseInputTokens ?? 0;
    return Math.max(0, base - approximateTokens(this.metaOfContext()?.system_prompt ?? ""));
  }

  /**
   * Queues a compaction for the running Task's next checkpoint, in place of one queued before.
   * It ends with the run: a stop before the checkpoint drops it.
   */
  queueCompact(focus?: string): void {
    const normalized = validateCompactFocusInput(focus);
    this.queuedCompact = {
      reason: "manual",
      ...(normalized !== undefined ? { focus: normalized } : {}),
    };
  }

  /** Drops a queued compaction. */
  cancelQueuedCompact(): void {
    this.queuedCompact = null;
  }

  /** Whether a compaction is queued on the running Task. */
  hasQueuedCompact(): boolean {
    return this.queuedCompact !== null;
  }

  /** The Session's model entry changed (a `session_update`): what failed before says nothing about it now. */
  notifyModelUpdated(): void {
    this.resetBreaker();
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
    this.runSignal = opts?.signal;
    try {
      const task: Task = {
        signal: opts?.signal,
        // Unattended by default: nothing runs that nobody approved.
        approve: opts?.approve ?? DENY_ALL,
        preToolUse: opts?.preToolUse,
        compactionHooks: opts?.compactionHooks ?? (() => []),
        handOffs: 0,
      };
      const first = yield* this.startTask(prompt, opts?.userPrompt, task);
      if (!Array.isArray(first)) return first;
      const fitted = yield* this.fitWindow(first, task, true);
      if (!Array.isArray(fitted)) return fitted;

      let turn = newTurn(fitted);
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
          if (reply.outcome.status === "completed") {
            this.recordTurn(turn.attemptInput, reply.committed, this.carryOver);
          }
          return yield* this.abortRun("user_abort");
        }

        switch (reply.next.step) {
          case "commit": {
            this.recordTurn(turn.attemptInput, reply.committed, reply.toolOutputs);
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
            const fitted = yield* this.fitWindow(next, task, false);
            if (!Array.isArray(fitted)) return fitted;
            turn = newTurn(fitted);
            break;
          }

          // A failure the identical request can never get past: a definitive rejection, a dead
          // credential. No abort event — that marks a user interruption — the `request_end`
          // already written is the terminal record.
          case "stop":
            this.carryOver = buildCarryOver(turn.attemptInput, reply);
            return llmFailure(reply.outcome);

          // The provider refused the request as sent, on a context it had accepted requests
          // on: what grew since — the history or this input — is refused, and would be on
          // every later run. The context closes on a span that holds no request, and the turn
          // goes again behind the hand-off note: its text alone, since its tool outputs pair
          // with calls of the closed context and the note quotes the last turn's. It is the
          // same turn — the turn cap is untouched and the ceiling keeps counting — on a fresh
          // retry block and ladder.
          case "hand_off": {
            const text = turn.input.filter(isText);
            const handed = yield* this.handOffContext(reply.outcome, text);
            if (!Array.isArray(handed)) {
              this.carryOver = buildCarryOver(turn.attemptInput, reply);
              return compactionFailure(handed.errorMessage);
            }
            task.handOffs += 1;
            turn = { ...newTurn([...handed, ...text]), attempts: turn.attempts };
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
      this.runSignal = undefined;
      this.steeringQueue = [];
      this.queuedCompact = null;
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
    task: Task,
  ): AsyncGenerator<AmspRecord, AmspRecord[] | RunCutoff | null> {
    const { signal } = task;
    // What the engine holds for the model goes first: the context's opening, then the
    // carry-over, then the Prompt.
    const held = this.takePendingInput();
    // A run with no Prompt (a host's Retry) sends what is held. With nothing held either, and
    // no background notice to ride the first request, there is no request to make: end before
    // anything is written rather than send an empty input.
    if (held.length === 0 && prompt.length === 0 && !this.hasNotices()) return null;

    // The user-prompt hooks, consulted once per Prompt, before anything is written: a context
    // that is still to open its file fits its opening to the whole first input, and the head it
    // then writes is final. A hook that throws adds nothing: it must not cost the user their
    // Prompt. A run with no Prompt has none to consult on.
    const answer =
      userPrompt && prompt.length > 0
        ? await askHost("userPrompt consult", "ignoring", () => userPrompt(prompt, signal), signal)
        : null;
    const added = (answer?.records ?? []).filter(isModelMessage);
    // Background notices that arrived while the Session sat idle ride the first request,
    // behind the Prompt. A stopped Task leaves them at their source.
    const notices = signal?.aborted ? [] : (this.deps.backgroundNotices?.drain() ?? []);
    const whole = [...held, ...prompt, ...added, ...notices];
    let input = this.refitOpening(whole) ?? whole;

    // Only the Prompt and what came with it is written: what was held is on the Trace already
    // where it is real, and never written where it is synthetic. The first write after a
    // compaction or a switch opens the new context's file, whose `session_meta` goes out ahead
    // of the input the host echoes — the order the Trace has them in. What the hooks answered
    // lands right behind the user's message, on the stream, in the Trace and in the request.
    yield* this.openPendingContext();
    for (const record of prompt) await this.write(record);
    for (const record of answer?.records ?? []) yield* this.emit(record);

    // The first run only: the MCP connect pair, then the toolset, follow the input into the
    // Trace (ContextEngineDeps.bootstrapRecords has the reason for the order).
    if (this.firstRunRecords) {
      for (const record of this.firstRunRecords) await this.write(record);
      this.firstRunRecords = null;
      if (this.deps.toolList) await this.write(this.deps.toolList);
    }
    for (const record of notices) yield* this.emit(record);

    // Stopped before the request went out: the input is held exactly as it is — nothing was
    // produced that would need flattening, and its images survive.
    if (signal?.aborted) {
      this.carryOver = input;
      return yield* this.abortRun("user_abort");
    }

    // Notices that arrived meanwhile.
    input = [...input, ...(yield* this.deliverNotices())];

    // A context whose first turn has not completed and whose file is already written cannot be
    // refitted. When the turns it was handed and this input are over the hard limit together,
    // it is compacted once more, the unanswered user input riding on in the next opening.
    if (
      !this.fileToOpen &&
      this.fromCompaction &&
      this.localTurns.length === 0 &&
      this.retainedTurns.length > 0 &&
      this.compaction !== undefined &&
      this.compaction.mode !== "discard" &&
      this.deps.openNextContext !== undefined &&
      !input.some(isToolOutput) &&
      this.exceedsHardLimit(input)
    ) {
      return yield* this.shedContext(input, task);
    }
    return input;
  }

  /**
   * Keeps a turn's input inside the model's window. An input that would not fit behind the
   * context's history compacts the context first; when it does not fit even then, no request
   * goes out: a `request_begin`/`request_end` pair says why, and the run ends with the input
   * held. A context in `discard` mode is dropped here only where a discard may be: at the very
   * start of a Task, with no tool output to answer.
   */
  private async *fitWindow(
    input: AmspRecord[],
    task: Task,
    firstTurn: boolean,
  ): AsyncGenerator<AmspRecord, AmspRecord[] | RunCutoff> {
    if (!this.exceedsWindow(input)) return input;
    let fitted: AmspRecord[] = input;
    const mayCompact =
      this.compaction !== undefined &&
      this.deps.openNextContext !== undefined &&
      this.retainedTurns.length + this.localTurns.length > 0 &&
      (this.compaction.mode !== "discard" ||
        (firstTurn && this.taskEnds(input.some(isToolOutput))));
    if (mayCompact) {
      const shed = yield* this.shedContext(input, task);
      if (!Array.isArray(shed)) return shed;
      if (!this.exceedsWindow(shed)) return shed;
      fitted = shed;
    }
    const error = {
      errorCode: "invalid_input" as const,
      errorMessage:
        "Input exceeds model context window ceiling with no evictable conversation history.",
    };
    yield* this.emit(requestBegin(this.levelFor(this.llm)));
    yield* this.emit(requestEnd("fatal", error));
    this.carryOver = fitted;
    return { kind: "llm_failure", ...error };
  }

  /**
   * Compacts the context to make room for an input it is about to be sent. Returns the input
   * for the next context; the input as it was when the context had to be kept; a cut-off when
   * the user stopped the compaction.
   */
  private async *shedContext(
    input: AmspRecord[],
    task: Task,
  ): AsyncGenerator<AmspRecord, AmspRecord[] | RunCutoff> {
    const result = yield* this.runCompaction("context", input, {
      signal: task.signal,
      approve: task.approve,
      preservePendingHumanInputs: true,
    });
    if (result.status === "completed") {
      yield* this.openPendingContext();
      return [...this.takePendingInput(), ...withoutOutputs(input)];
    }
    // The context was kept. A compaction request that committed absorbed the tool outputs it was
    // sent, and may have left others to answer: those are owed in their place.
    this.carryOver = [];
    const owed =
      result.remainingCarryOver !== undefined
        ? [...result.remainingCarryOver, ...withoutOutputs(input)]
        : input;
    if (result.status === "aborted") {
      this.carryOver = owed;
      return yield* this.abortRun("compaction_interrupted");
    }
    return owed;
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

    // The checkpoint: every committed request reported the context's usage, and all of the
    // turn's tool outputs are in and paired with their calls. The settings are consulted
    // here, so here they are re-read: the thresholds and the mode are the ones on disk now.
    await this.refreshCompaction();
    const due = yield* this.compactionDue(task, midTask);
    const mode = this.compaction?.mode;
    // Nothing of a discarded context continues, the Task included: the discard waits for the
    // Task's end. A threshold is simply reached again there; what was asked for is queued.
    if (due && mode === "discard" && !this.taskEnds(midTask)) {
      if (due.reason === "manual" || (due.reason === "hook" && !this.manualCompactQueued())) {
        this.queuedCompact = {
          reason: due.reason,
          ...(due.focus !== undefined ? { focus: due.focus } : {}),
        };
      }
    } else if (due && mode === "discard") {
      const result = yield* this.runCompaction(due.reason, this.carryOver, {
        mode: "discard",
        signal: task.signal,
        approve: task.approve,
      });
      compacted = result.status === "completed";
      if (result.status === "aborted") return null;
    } else if (due) {
      const result = yield* this.runCompaction(due.reason, reply.toolOutputs, {
        focus: due.focus,
        isPostTurnTrigger: due.isPostTurnTrigger,
        signal: task.signal,
        approve: task.approve,
      });
      compacted = result.status === "completed";
      // The context is kept, and holds what it is owed as carry-over. Mid-Task the turn's
      // outputs went into the compaction, so the Task cannot go on: the run ends, and the next
      // one resends like after any interruption. Only the user's stop is an abort; a failed
      // compaction's terminal record is its `compaction_end`. At the Task's end a stop hands
      // control straight back, and a failure is advisory — the next trigger compacts again.
      if (result.status !== "completed" && midTask) {
        return result.status === "aborted"
          ? yield* this.abortRun("compaction_interrupted")
          : compactionFailure(result.errorMessage);
      }
      if (result.status === "aborted") return null;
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
    if (!compacted) return [...this.takeCarryOver(), ...reply.toolOutputs, ...injected];
    const next = [...this.takePendingInput(), ...injected];
    // Everything the next context holds can already be its history (turns carried over, with no
    // output left to answer): the model is then told to go on.
    return next.length > 0
      ? next
      : midTask
        ? [userText("Continue from the retained context above.", "harness")]
        : null;
  }

  /**
   * The compaction due at this checkpoint, if any. In this order: one queued during the run, the
   * settings' thresholds, then the compaction hooks, which are asked only where nothing else is
   * due (never in a subagent's Session, and not while the breaker has paused automatic
   * compaction). What a hook answers goes on the record. A hook takes its time: a compaction
   * the user queues meanwhile comes first.
   */
  private async *compactionDue(
    task: Task,
    midTask: boolean,
  ): AsyncGenerator<AmspRecord, DueCompaction | null> {
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext || this.sessionTurns === 0) return null;
    const queued = this.takeQueuedCompact();
    if (queued) return queued;
    if (compactionPaused(settings, this.compactionState)) return null;
    const due = compactionTrigger(settings, {
      contextTokens: this.lastRequestTotal,
      turns: this.sessionTurns,
      taskEnds: this.taskEnds(midTask),
      noReclaimArmed: this.compactionState.noReclaimArmed,
    });
    if (due) return due;
    // Read once: the checkpoint is finished with the hooks it began with.
    const hooks = task.compactionHooks();
    if (hooks.length === 0 || this.metaOfContext()?.source === "subagent") {
      return null;
    }

    const { mode: _mode, ...metrics } = this.compactionMetrics();
    const tracePath = this.deps.trace?.currentPath?.();
    const answer = await runCompactionHooks(hooks, {
      sessionId: this.sessionId(),
      ...(tracePath !== undefined ? { tracePath } : {}),
      ...(this.deps.sessionScratchpadDir !== undefined
        ? { scratchpadDir: this.deps.sessionScratchpadDir }
        : {}),
      phase: this.taskEnds(midTask) ? "task_end" : "turn_end",
      ...metrics,
      ...(task.signal !== undefined ? { signal: task.signal } : {}),
    });
    for (const event of answer.events) yield* this.emit(event);
    if (this.manualCompactQueued()) return this.takeQueuedCompact();
    if (!answer.compact) return null;
    return { reason: "hook", ...(answer.focus !== undefined ? { focus: answer.focus } : {}) };
  }

  private takeQueuedCompact(): DueCompaction | null {
    const queued = this.queuedCompact;
    this.queuedCompact = null;
    return queued;
  }

  private manualCompactQueued(): boolean {
    return this.queuedCompact?.reason === "manual";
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
    cause: "user_abort" | "backoff_interrupted" | "compaction_interrupted" | "max_turns",
    errorMessage?: string,
  ): AsyncGenerator<AmspRecord, RunCutoff> {
    // A stop the host made for a server shutdown is recorded as such, whatever phase it hit.
    const errorCode = cause === "max_turns" ? cause : abortCodeOf(this.runSignal, cause);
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
    };
    const reply: Reply = {
      outcome: { status: "completed" },
      next: { step: "commit" },
      toolCalls: [],
      toolOutputs: [],
      segments: [],
      committed: [],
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
    // Tools finish in any order; the model is answered in the order it asked.
    const ids = reply.toolCalls.map((call) => call.payload.tool_call_id);
    reply.toolOutputs = outputsInCallOrder(ids, calls.outputs).filter((out) => out !== undefined);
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
    const level = this.levelFor(this.llm);
    await this.publish(calls.out, requestBegin(level));

    let raw: LLMOutcome;
    // Whether this attempt reported its usage: a completed request does, and so does one cut
    // off at its output cap.
    let reportedUsage = false;
    let contextTokens = 0;
    // Which partial kinds of a compaction's request carried content.
    const partials = { text: false, thinking: false };
    let stream: AsyncGenerator<AmspRecord, LLMOutcome> | undefined;
    try {
      stream = this.llm.streamGenerate({
        newMessages: input,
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
        const total = this.stampTokenUsage(record);
        const usage = total !== null;
        reportedUsage ||= usage;
        if (total) contextTokens = total;
        // (2) Of a compaction's request only part rides the stream; all of it is written.
        if (!plan.inCompaction || usage || ridesCompactionStream(record, partials)) {
          calls.out.push(record);
        }
        await this.write(record);
        if (!isCompleteModelMessage(record)) continue;
        const kind = record.payload.type;
        if (record.payload.role !== "user" && !isInterruptedToolCall(record)) {
          reply.committed.push(record);
        }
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
    // is no turn, and its size says nothing about the context a turn is sent on. With a turn
    // completed, the text the context opened with is history.
    if (!plan.inCompaction && reportedUsage && outcome.status === "completed") {
      this.sessionTurns += 1;
      this.opening = null;
      if (contextTokens > 0) {
        // The context has grown past what the last compaction could not get below: from here
        // on there is something to reclaim again.
        if (contextTokens > (this.compactionState.noReclaimFloor ?? 0)) this.disarmNoReclaim();
        this.lastRequestTotal = contextTokens;
      }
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
    // The pre-tool-use hooks come before the approval, each answer on the record in stream
    // order. A hook that throws has no opinion.
    const { preToolUse } = plan;
    const hooked = preToolUse
      ? await askHost("preToolUse consult", "ignoring", () => preToolUse(call), plan.signal)
      : null;
    for (const event of hooked?.events ?? []) await this.publish(calls.out, event);
    if (plan.signal?.aborted) return;
    await this.decideAndRun(call, calls, hooked);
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
  private async execute(call: AmspRecord<ToolCallPayload>, calls: CallContext): Promise<void> {
    let answered = false;
    try {
      const outputs = this.deps.environment.executeTool({
        toolCall: call,
        ...(calls.signal ? { signal: calls.signal } : {}),
        // run_subagent hands the callback on: the child Session inherits the approval mode.
        approve: calls.approve,
      });
      for await (const out of outputs) {
        calls.out.push(out);
        // A nested Session's record (it carries an origin) is forwarded for display only: its
        // content belongs to the child's own Trace, and feeding it back would pair a child's
        // output with a parent's call. The parent Trace gets one pointer per direct child, at
        // the child's `session_meta`, so a reopened Session can expand it; grandchildren are
        // the child Trace's to point at.
        if (out.origin && out.origin.length > 0) {
          if (isSessionMeta(out) && out.origin.length === 1) {
            await this.write(subagentEvent(out.origin[0]!));
          }
          continue;
        }
        await this.write(out);
        if (isCompleteModelMessage(out) && out.payload.type === "tool_call_output") {
          calls.outputs.push(out);
          answered = true;
        }
      }
    } catch (err) {
      if (answered) {
        // The complete output was in: the pairing holds, so a warning is enough.
        process.stderr.write(`[penguin] environment threw after tool output: ${messageOf(err)}\n`);
        return;
      }
      const failed = toolErrorOutput(call.payload.tool_call_id, messageOf(err));
      await this.publish(calls.out, failed);
      calls.outputs.push(failed);
    }
  }

  /** The level a request on `llm` is sent with: none where the model withholds its thinking. */
  private levelFor(llm: LLMInterface): ThinkingLevelName | undefined {
    if (llm.withholdsThinking === true) return undefined;
    return this.thinkingLevel ?? llm.defaultThinkingLevel;
  }

  /**
   * Stamps the Session series onto a `token_usage` event; returns the request's total, or null
   * when `record` is no usage. The engine is the single author of `token_usage.session`: the
   * LLM reports per-request counts only.
   */
  private stampTokenUsage(record: AmspRecord): number | null {
    if (record.type !== "event_msg") return null;
    const payload = record.payload as Partial<TokenUsagePayload>;
    if (payload.type !== "token_usage") return null;
    if (!payload.request) return 0;
    this.sessionTokens = addTokenCounts(this.sessionTokens, payload.request);
    payload.session = this.sessionTokens;
    return payload.request.total;
  }

  /**
   * Notes a committed turn: what a later compaction prunes, keeps or evicts, and what the size of
   * the next input is estimated behind. Its input is the user's: the opening, tool outputs (they
   * belong to the turn that asked for them) and the engine's own blocks are left out.
   */
  private recordTurn(
    input: readonly AmspRecord[],
    assistant: readonly AmspRecord[],
    toolOutputs: readonly AmspRecord[],
  ): void {
    const first = this.localTurns.length === 0 && this.retainedTurns.length === 0;
    const userInputs = withoutOutputs(input).filter(
      (record) => !isSynthetic(record) && !(first && record === this.priorOpening),
    );
    const model = this.modelOfContext();
    const ordinal = this.localTurns.length;
    this.localTurns.push({
      shardFilename: this.traceFileName(),
      ordinal,
      ...(model !== undefined ? { model } : {}),
      startsNewReadEpoch: ordinal === 0 || isHumanReadEpochBoundary(userInputs),
      userInputs,
      assistant: [...assistant],
      toolOutputs: [...toolOutputs],
    });
  }

  // -------------------------------------------------------------------------
  // 3. Compaction: closing a context and opening the next
  // -------------------------------------------------------------------------

  /**
   * A compaction the user asked for (reason `manual`), between runs: no threshold is checked.
   * Yields nothing when compaction is unavailable (see `compactability`), in particular on a
   * context with no completed turn — compacting twice in a row would replace the summary
   * nobody consumed yet with an empty one. The carry-over an interrupted run left is the
   * compaction's to take over. Returns the compaction's terminal status. A `focus` that cannot
   * be used — too long, or in `discard` mode — throws here, before the first record.
   */
  compact(
    opts: {
      signal?: AbortSignal | undefined;
      /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
      mode?: CompactionMode;
      /** Approves the calls of the compaction's tool rounds, as `RunOptions.approve` does a turn's; absent denies them all. */
      approve?: ApproveFn | undefined;
      /** The note that stands in for a summary that could not be had, instead of the in-place one (a model switch passes its own). */
      handoff?: AmspRecord | undefined;
      /** What the summary is to concentrate on (at most 4,000 characters); the next opening records it. */
      focus?: string | undefined;
      isModelSwitch?: boolean | undefined;
      /** The settings `validateCompact` answered with, so that what was checked is what runs. */
      pinnedCompaction?: CompactionSettings | undefined;
      skipUnreachableInBandSummarize?: boolean | undefined;
      beforeCommit?: (() => Promise<void>) | undefined;
    } = {},
  ): AsyncGenerator<AmspRecord, StopReason | undefined> {
    const focus = validateCompactFocusInput(opts.focus);
    const settings = opts.pinnedCompaction ?? this.compaction;
    refuseFocusOnDiscard(focus, opts.mode ?? settings?.mode);
    return this.compactNow({ ...opts, focus }, opts.pinnedCompaction);
  }

  private async *compactNow(
    plan: CompactionPlan,
    pinned: CompactionSettings | undefined,
  ): AsyncGenerator<AmspRecord, StopReason | undefined> {
    if (pinned !== undefined) this.compaction = pinned;
    else await this.refreshCompaction();
    const mode = plan.mode ?? this.compaction?.mode;
    refuseFocusOnDiscard(plan.focus, mode);
    if (!mode || !this.deps.openNextContext || this.sessionTurns === 0) return;
    const result = yield* this.runCompaction("manual", this.takeCarryOver(), { ...plan, mode });
    return result.status;
  }

  /**
   * Checks the options of a compaction the user asks for against the settings on disk now, and
   * returns those settings; throws a CompactionFocusError for a focus that cannot be used.
   */
  async validateCompact(opts?: {
    focus?: string | undefined;
    mode?: CompactionMode;
  }): Promise<CompactionSettings | undefined> {
    const focus = validateCompactFocusInput(opts?.focus);
    await this.refreshCompaction();
    refuseFocusOnDiscard(focus, opts?.mode ?? this.compaction?.mode);
    return this.compaction;
  }

  /**
   * A compaction a hook asked for at the Task's end (a `stop` hook that answers `compact`). It
   * stands under the rules of an automatic one: none while the breaker paused them, and a
   * discard waits — queued — while steering or a notice still continues the Task.
   */
  async *compactForHook(opts?: {
    focus?: string;
    signal?: AbortSignal;
    approve?: ApproveFn;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    await this.refreshCompaction();
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext || this.sessionTurns === 0) return;
    if (compactionPaused(settings, this.compactionState)) return;
    const discards = settings.mode === "discard";
    if (discards && !this.taskEnds(false)) {
      if (!this.manualCompactQueued()) this.queuedCompact = { reason: "hook" };
      return;
    }
    const result = yield* this.runCompaction("hook", this.takeCarryOver(), {
      signal: opts?.signal,
      approve: opts?.approve,
      ...(discards ? {} : { focus: opts?.focus }),
    });
    return result.status;
  }

  /** Re-reads the live settings, for a host about to decide something from them. */
  async refreshCompactionPolicy(): Promise<void> {
    await this.refreshCompaction();
  }

  /** The settings as they are on disk now. */
  async peekCompaction(): Promise<CompactionSettings | undefined> {
    await this.refreshCompaction();
    return this.compaction;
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
   * The Session records the switch itself (a `session_update`, in `beforeCommit`). Returns the
   * terminal status.
   */
  async *switchContext(
    signal?: AbortSignal,
    handoff?: AmspRecord,
    approve?: ApproveFn,
    opts: { skipUnreachableInBandSummarize?: boolean; beforeCommit?: () => Promise<void> } = {},
  ): AsyncGenerator<AmspRecord, StopReason> {
    const { beforeCommit } = opts;
    if (this.sessionTurns === 0) {
      return yield* this.replaceContext(undefined, { signal, beforeCommit });
    }
    if (!this.compaction) {
      return handoff ? yield* this.replaceContext(handoff, { signal, beforeCommit }) : "fatal";
    }
    const status = yield* this.compact({
      ...opts,
      signal,
      mode: "summarize",
      approve,
      handoff,
      isModelSwitch: true,
    });
    return status ?? "fatal";
  }

  /**
   * A model switch's rotation away from a model that cannot be asked for a summary: nothing is
   * sent and no compaction pair is written. A context with completed turns is replaced by one
   * that opens with `handoff` in the summary's place; one with none keeps the opening it had.
   */
  async *handOverContext(
    handoff: AmspRecord,
    opts: {
      signal?: AbortSignal | undefined;
      beforeCommit?: (() => Promise<void>) | undefined;
    } = {},
  ): AsyncGenerator<AmspRecord, StopReason> {
    return yield* this.replaceContext(this.sessionTurns > 0 ? handoff : undefined, opts);
  }

  /**
   * Replaces the running context with no compaction on the record. The next one opens with
   * `note`; without one it keeps what the replaced context opened with, the turns it was handed
   * included. The text input the replaced context was owed rides on. An opener or a
   * `beforeCommit` that throws propagates, with the context as it was.
   */
  private async *replaceContext(
    note: AmspRecord | undefined,
    opts: {
      signal?: AbortSignal | undefined;
      beforeCommit?: (() => Promise<void>) | undefined;
    },
  ): AsyncGenerator<AmspRecord, StopReason> {
    const { signal, beforeCommit } = opts;
    if (signal?.aborted) return "aborted";
    const published: AmspRecord[] = [];
    let next: OpenedContext;
    try {
      next = await this.deps.openNextContext!({ emit: (record) => published.push(record) });
    } catch (err) {
      if (signal?.aborted) return "aborted";
      throw err;
    }
    if (signal?.aborted) {
      next.onAbort?.();
      return "aborted";
    }
    try {
      await beforeCommit?.();
    } catch (err) {
      next.onAbort?.();
      throw err;
    }
    next.onCommit?.();

    this.adopt(next, published);
    this.localTurns = [];
    const text = this.carryOver.filter(isText);
    this.carryOver = text;
    if (note) {
      this.opening = note;
      this.pendingOpening = note;
      this.priorOpening = note;
      this.retainedTurns = [];
    } else if (this.retainedTurns.length > 0 && this.llm.setHistory) {
      // The turns are kept as the next model receives them (another model's reasoning and
      // fidelity data stripped) and stamped with it: that is what the next file's head records,
      // so a resume replays exactly what the model was sent.
      const model = this.modelOfContext();
      const { turns } = this.projectForContext(this.retainedTurns);
      this.retainedTurns = turns.map((turn) => ({ ...turn, ...(model ? { model } : {}) }));
      this.pendingOpening = null;
      this.carryOver = this.seedHistory(text);
    } else {
      this.retainedTurns = [];
    }
    yield* published;
    return "completed";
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
      this.noteDigest(this.compaction);
    } catch (err) {
      if (this.compactionReadWarned) return;
      this.compactionReadWarned = true;
      process.stderr.write(
        `[penguin] compaction settings could not be re-read: ${messageOf(err)}; keeping the settings in force.\n`,
      );
    }
  }

  /** An edited policy starts with a closed breaker. The first digest seen is the baseline: a resumed Session keeps its counters. */
  private noteDigest(settings: CompactionSettings): void {
    const { configDigest } = settings;
    if (configDigest === undefined || configDigest === this.compactionState.configDigest) return;
    if (this.compactionState.configDigest !== undefined) this.resetBreaker();
    this.compactionState.configDigest = configDigest;
  }

  private resetBreaker(): void {
    applyCircuitBreakerTransition(this.compactionState, { kind: "policy_change" });
    this.disarmNoReclaim();
  }

  private disarmNoReclaim(): void {
    this.compactionState.noReclaimArmed = false;
    delete this.compactionState.noReclaimFloor;
  }

  /**
   * A compaction, whole: the pipeline (`compaction/pipeline-runner.ts`) decides how the context
   * closes and writes its `compaction_begin`/`compaction_end` pair; the engine sends the
   * requests, opens the next context, and then holds what the model is owed next. `folded` is
   * the input the running context is still owed, which the compaction takes over:
   *
   * | the context is closed by | the next one opens with | of `folded`, rides on behind it |
   * | ------------------------ | ----------------------- | ------------------------------- |
   * | a summary                | the summary             | nothing: the summary absorbed it |
   * | a hand-off               | `handoff`, else the note | its text                       |
   * | a discard                | nothing                 | all but its tool outputs        |
   *
   * Behind the opening stand the turns that were kept verbatim. Tool outputs never cross
   * otherwise: they pair with calls of the closed context. A compaction that was stopped, or
   * could not open a next context, keeps the running one: it is then owed `folded` still, or
   * what the latest committed reply left to answer (issue #85) — `folded` then lives in the LLM
   * object's history, and strict providers reject the duplicates as stale tool_results.
   */
  private async *runCompaction(
    reason: CompactionReason,
    folded: readonly AmspRecord[],
    plan: CompactionPlan,
  ): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
    // The settings were re-read by whoever chose the mode that led here.
    const settings = this.compaction!;
    const { mode, focus, signal, handoff } = plan;
    const approve = plan.approve ?? DENY_ALL;
    const { trace, sessionScratchpadDir, restorationPolicy } = this.deps;
    const closingTracePath = trace?.currentPath?.();
    const input = withoutOutputs(folded);
    const meta = this.metaOfContext();
    const published: AmspRecord[] = [];
    let next: OpenedContext | undefined;

    const result = yield* executeCompactionPipeline({
      reason,
      policy: this.resolvedPolicy(settings),
      ...(mode !== undefined ? { modeOverride: mode } : {}),
      ...(plan.isPostTurnTrigger ? { isPostTurnTrigger: true } : {}),
      priorOpening: this.priorOpening,
      committedTurns: [...this.retainedTurns, ...this.localTurns],
      foldedToolOutputs: folded.filter(isToolOutput),
      pendingHumanInputs: input.filter((record) => !isSynthetic(record)),
      syntheticResiduals: input.filter(isSynthetic),
      ...(focus !== undefined ? { focus } : {}),
      ...(plan.isModelSwitch ? { isModelSwitch: true } : {}),
      ...(plan.preservePendingHumanInputs ? { preservePendingHumanInputs: true } : {}),
      ...(plan.skipUnreachableInBandSummarize ? { skipUnreachableInBandSummarize: true } : {}),
      ...(signal !== undefined ? { signal } : {}),
      approve,
      compactionState: this.compactionState,
      sessionTokens: this.sessionTokens,
      sessionId: this.sessionId(),
      ...(closingTracePath !== undefined ? { closingTracePath } : {}),
      workspaceDir: this.workspaceDir(),
      ...(sessionScratchpadDir !== undefined ? { sessionScratchpadDir } : {}),
      ...(meta !== undefined ? { activeContextMeta: meta } : {}),
      activeBaseTokens: this.baseTokens(this.llm, this.contextMeta, this.contextRecords),
      activeTools: await this.currentTools(),
      env: this.deps.environment,
      ...(restorationPolicy !== undefined ? { resolveRestorationPolicy: restorationPolicy } : {}),
      ...(handoff !== undefined ? { handoffOverride: handoff } : {}),
      ...(settings.handoffNote !== undefined ? { rawHandoffTemplate: settings.handoffNote } : {}),
      callbacks: {
        emitCompactionBegin: (r, m) => this.emitCompactionBegin(r, m),
        emitCompactionEnd: (r, m, status, detail) =>
          this.emit(compactionEnd({ reason: r, mode: m, status, ...detail })),
        ...(trace !== undefined
          ? {
              writeTraceStrict: (record: AmspRecord) => this.writeStrict(record),
              commitCompactionEndStrict: async (
                r: CompactionReason,
                m: CompactionMode,
                detail?: CompactionEndDetail,
              ) => {
                const end = compactionEnd({ reason: r, mode: m, status: "completed", ...detail });
                return (await this.writeStrict(end)) ? end : null;
              },
            }
          : {}),
        writeTrace: (record) => this.write(record),
        runInBandTurn: (sent, turn) => this.compactionRequest(sent, turn, approve),
        runIsolatedTurn: (llm, sent, turn) => this.isolatedRequest(llm, sent, turn),
        answerCompactionCalls: (toolCalls, roundLeft, app, sig) =>
          this.answerCompactionCalls(
            toolCalls,
            roundLeft ? this.deps.compactionToolGate : undefined,
            app,
            sig,
          ),
        retryDelayMs: (rung) =>
          rung > this.compactionMaxReconnects ? undefined : this.reconnectDelay(rung),
        backoff: (rung, sig) => this.waitToReconnect(this.reconnectDelay(rung), sig),
        openNextContext: async (): Promise<PipelineOpenedContext> => {
          next = await this.deps.openNextContext!({ emit: (record) => published.push(record) });
          return pipelineContext(next, published);
        },
        buildLegacyHandoff: (template, tracePath, closing) =>
          this.inPlaceHandoff(template, tracePath, closing),
        ...(this.deps.createIsolatedCompactionClient !== undefined
          ? { createIsolatedClient: this.deps.createIsolatedCompactionClient }
          : {}),
        ...(plan.beforeCommit !== undefined ? { beforeCommit: plan.beforeCommit } : {}),
        onWarning: (message) => {
          process.stderr.write(`[penguin] ${message}\n`);
        },
      },
    });

    if (result.status !== "completed") {
      for (const turn of result.inBandCommittedTurns) {
        this.recordTurn(turn.userInputs, turn.assistant, turn.toolOutputs);
      }
      this.carryOver = result.remainingCarryOver ?? [...folded];
      return result;
    }

    this.adopt(next!, published);
    this.pendingTrimState = result.pendingTrimState ?? null;
    this.opening = result.traceOpening;
    this.priorOpening = result.wirePendingOpening ?? this.wireOpening(result.traceOpening);
    this.pendingOpening = result.pendingOpening ?? null;
    this.retainedTurns = result.carriedTurns;
    this.localTurns = [];
    const ridesOn = plan.preservePendingHumanInputs
      ? []
      : (mode ?? settings.mode) === "discard"
        ? input
        : result.usedFallback
          ? input.filter(isText)
          : [];
    this.carryOver = [...(result.postRotationCarryOver ?? []), ...ridesOn];
    yield* published;
    return result;
  }

  /** A compaction's `compaction_begin`, written before it is streamed. Returns its timestamp; undefined when it could not be written, and the compaction must not start. */
  private async *emitCompactionBegin(
    reason: CompactionReason,
    mode: CompactionMode,
  ): AsyncGenerator<AmspRecord, string | undefined> {
    const begin = compactionBegin({
      reason,
      mode,
      context: this.lastRequestTotal,
      turns: this.sessionTurns,
    });
    if (!(await this.writeStrict(begin))) return undefined;
    yield begin;
    return begin.timestamp;
  }

  /**
   * One request of a compaction on the running LLM object, sent as a turn's is: it extends the
   * prefix the provider has cached. The compaction Prompt and the reminders are written by the
   * pipeline and stay off the stream.
   */
  private async *compactionRequest(
    input: AmspRecord[],
    opts: { signal?: AbortSignal; attempt: number; rung: number },
    approve: ApproveFn,
  ): AsyncGenerator<AmspRecord, CompactionTurnResult> {
    const reply = yield* this.request(input, {
      signal: opts.signal,
      approve,
      inCompaction: true,
      priorAttempts: opts.attempt - 1,
      judge: (raw) => this.judgeCompactionRequest(raw, input, opts.rung),
    });
    return {
      status: reply.outcome.status,
      ...errorPairOf(reply.outcome),
      text: reply.committed.filter(isText).map(textOf).join(""),
      toolCalls: reply.toolCalls,
      assistantRecords: reply.committed,
    };
  }

  /**
   * The step after a request of a compaction (see `Next`), which its `request_end` announces; the
   * pipeline takes the same one off the outcome. A refusal over images is sent again with them
   * replaced; a transient failure waits on the compaction's own ladder, of which `rung` is next;
   * every other failure — a cut reply is final here, a resend would only be cut again — gives up
   * on the summary, which hands the context off.
   */
  private judgeCompactionRequest(raw: LLMOutcome, input: AmspRecord[], rung: number): Verdict {
    const answer = refusalAnswer(raw, input, false);
    if (answer) return { outcome: asRetriedAttempt(raw, answer), next: { step: "resend" } };
    switch (raw.status) {
      case "completed":
        return { outcome: raw, next: { step: "commit" } };
      case "aborted":
        return { outcome: raw, next: { step: "stop" } };
      case "fatal":
        return { outcome: raw, next: { step: "give_up" } };
      case "retryable":
        return !isTransient(raw) || rung > this.compactionMaxReconnects
          ? { outcome: raw, next: { step: "give_up" } }
          : { outcome: raw, next: { step: "wait", rung, ms: this.reconnectDelay(rung) } };
    }
  }

  /**
   * One request of a compaction on a client of its own (`summarize_model`, or the retry on a
   * trimmed head). The running LLM object's history and the context's size stay as they are.
   * Its `request_begin` says `isolated` and is written before anything of it, so that a crash
   * never leaves its input to be taken for the Session's.
   */
  private async *isolatedRequest(
    llm: LLMInterface,
    input: AmspRecord[],
    opts: {
      attempt: number;
      stream: boolean;
      provider?: string;
      modelId?: string;
      signal?: AbortSignal;
    },
  ): AsyncGenerator<AmspRecord, CompactionTurnResult> {
    const level =
      llm.withholdsThinking === true
        ? undefined
        : (llm.defaultThinkingLevel ?? this.levelFor(this.llm));
    yield* this.emit(
      requestBegin(level, {
        ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
        ...(opts.modelId !== undefined ? { modelId: opts.modelId } : {}),
        isolated: true,
      }),
    );
    const partials = { text: false, thinking: false };
    const toolCalls: AmspRecord<ToolCallPayload>[] = [];
    const committed: AmspRecord[] = [];
    let outcome: LLMOutcome;
    let stream: AsyncGenerator<AmspRecord, LLMOutcome> | undefined;
    try {
      stream = llm.streamGenerate({
        newMessages: input,
        ...(opts.signal ? { signal: opts.signal } : {}),
        ...(level !== undefined ? { thinkingLevel: level } : {}),
      });
      for (;;) {
        const step = await stream.next();
        if (step.done) {
          outcome = step.value;
          break;
        }
        const record = step.value;
        const usage = this.stampTokenUsage(record) !== null;
        if (usage || (opts.stream && ridesCompactionStream(record, partials))) yield record;
        await this.write(record);
        if (!isCompleteModelMessage(record) || isInterruptedToolCall(record)) continue;
        if (record.payload.role === "user") continue;
        committed.push(record);
        if (record.payload.type === "tool_call") {
          toolCalls.push(record as AmspRecord<ToolCallPayload>);
        }
      }
    } catch (err) {
      // The interface is contracted never to throw (see `streamReply`).
      outcome = { status: "fatal", errorCode: "malformed", errorMessage: messageOf(err) };
      void stream?.return({ status: "aborted" }).catch(() => {});
    }
    yield* this.emit(
      requestEnd(outcome.status, {
        ...errorPairOf(outcome),
        ...(outcome.status !== "completed" || opts.attempt > 1 ? { attempt: opts.attempt } : {}),
      }),
    );
    return {
      status: outcome.status,
      ...errorPairOf(outcome),
      text: committed.filter(isText).map(textOf).join(""),
      toolCalls,
      assistantRecords: committed,
    };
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
    const calls: CallContext = { out: new MergeQueue(), outputs: [], approve, signal };
    calls.out.addProducer();
    const answering = (async () => {
      for (const [id, call] of asked) {
        if (signal?.aborted) break;
        const refusal = gateRefusal(call, gate);
        if (refusal === null) {
          await this.decideAndRun(call, calls);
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
   * Answers a refused request (see `Next`, `hand_off`): the provider would not take the context
   * as it is, so it is closed on a span that holds no request, whatever the mode says — a
   * refusal in the middle of a Task must not wipe what the Task is about. The next context opens
   * with the hand-off note and the restored working state. Where pruning old tool outputs takes
   * at least the reserve off the history and what is left fits the window, the pruned turns are
   * kept behind the note.
   *
   * `refused` is the refused input's text, which the caller sends again behind the opening.
   * Returns what goes ahead of it; the reason when the context had to be kept.
   */
  private async *handOffContext(
    outcome: LLMOutcome,
    refused: readonly AmspRecord[],
  ): AsyncGenerator<AmspRecord, AmspRecord[] | { errorMessage: string }> {
    await this.refreshCompaction();
    const settings = this.compaction!;
    const policy = this.resolvedPolicy(settings);
    const workspaceDir = this.workspaceDir();
    const span = { reason: "context", mode: "summarize" } as const;
    const error = { ...errorPairOf(outcome), errorCode: "rejected" as const };
    const fail = (): void =>
      applyCircuitBreakerTransition(this.compactionState, {
        kind: "compaction_end",
        ...span,
        status: "fatal",
      });

    if ((yield* this.emitCompactionBegin(span.reason, span.mode)) === undefined) {
      fail();
      return { errorMessage: "Failed to persist compaction_begin to Trace." };
    }

    const turns = [...this.retainedTurns, ...this.localTurns];
    const tracePath = this.deps.trace?.currentPath?.();
    const { restoreState } = policy;
    const restorationPolicy = this.deps.restorationPolicy?.();
    const restored =
      restoreState.recentFiles || restoreState.scratchpadPlan || restoreState.backgroundTasks
        ? await collectRestoreState({
            config: restoreState,
            evictedPrefix: turns,
            allTurns: turns,
            workspaceDir,
            ...(this.deps.sessionScratchpadDir !== undefined
              ? { sessionScratchpadDir: this.deps.sessionScratchpadDir }
              : {}),
            sessionId: this.sessionId(),
            env: this.deps.environment,
            ...(restorationPolicy !== undefined ? { restorationPolicy } : {}),
          })
        : null;

    const published: AmspRecord[] = [];
    let next: OpenedContext;
    try {
      next = await this.deps.openNextContext!({ emit: (record) => published.push(record) });
    } catch (err) {
      const errorMessage = messageOf(err);
      fail();
      yield* this.emit(compactionEnd({ ...span, status: "fatal", errorMessage }));
      return { errorMessage };
    }

    // What the next context has room for.
    const nextMeta = next.sessionMeta ?? this.contextMeta;
    const nextSettings = next.compaction ?? settings;
    const limits = computeHeadroomLimits({
      contextWindow: windowOf(nextMeta),
      effectiveThreshold: nextSettings.maxContextLength,
      postTurnRatio: nextSettings.postTurnRatio,
    });
    const targetBaseTokens = this.baseTokens(next.llm, nextMeta, published);

    // The refused input: the user's texts are named in the opening too, so that a restart before
    // they are answered still has them; an opening among them (its context never answered) is not
    // the user's.
    const isOpening = (record: AmspRecord): boolean =>
      startsWithMarker(textOf(record), MARKER_TAGS.contextSummary) ||
      startsWithMarker(textOf(record), MARKER_TAGS.modelSwitchFrom);
    const extraPendingInputs = refused.filter(isOpening);
    const carriedItems = refused
      .filter((record) => !isOpening(record))
      .map((record): CarriedUserRequestItem => {
        const { text, sender } = record.payload as TextPayload;
        return { text, ...(sender !== undefined ? { sender } : {}) };
      });
    const assembly = {
      outcome: "fallback_error" as const,
      ...(settings.handoffNote !== undefined
        ? { customHandoffTemplate: settings.handoffNote }
        : {}),
      defaultZeroLlmTemplate: DEFAULT_ZERO_LLM_HANDOFF_NOTE,
      defaultErrorTemplate: policy.handoffNote,
      ...error,
      carriedItems,
      ...(tracePath !== undefined ? { tracePath } : {}),
      workspaceDir,
    };

    // The pruned turns, where they may be kept.
    let kept: CanonicalTurn[] = [];
    if (
      policy.pruneToolOutputs.enabled &&
      turns.length > 0 &&
      next.llm.setHistory &&
      Number.isFinite(limits.usableWindow)
    ) {
      const pruned = evaluateToolOutputPruning(turns, policy.pruneToolOutputs, {
        workspaceDir,
        ...(tracePath !== undefined ? { tracePath } : {}),
      });
      const total = estimateFirstRequestTotalTokens({
        targetBaseTokens,
        openingMessage: assembleOpeningMessage({
          ...assembly,
          evictedPrefix: [],
          retainedTail: pruned.turns,
          restoredState: null,
        }),
        retainedTail: pruned.turns,
        extraPendingInputs,
      });
      if (
        pruned.savedTokens >= compactionReserve(limits.usableWindow) &&
        total <= limits.windowCeiling
      ) {
        kept = pruned.turns;
      }
    }
    const evicted = kept.length > 0 ? [] : turns;

    // With nothing to put beside it, the note the Trace gives is the opening; anything else, and
    // a note too large, is assembled and trimmed to fit.
    let opening: AmspRecord | null = null;
    if (
      kept.length === 0 &&
      carriedItems.length === 0 &&
      renderRestoredStateSections(restored, evicted, kept, workspaceDir).sections.length === 0
    ) {
      const closing = compactionEnd({ ...span, status: "completed", ...error });
      const note = await this.inPlaceHandoff(settings.handoffNote, tracePath, closing);
      const total = estimateFirstRequestTotalTokens({
        targetBaseTokens,
        openingMessage: note,
        retainedTail: [],
        extraPendingInputs,
      });
      if (total <= limits.hardLimit && total <= limits.windowCeiling) opening = note;
    }
    let noReclaimFloor: number | undefined;
    if (opening === null) {
      const fitted = runIterativeHeadroomTrim({
        limits,
        targetBaseTokens,
        assembly: {
          ...assembly,
          evictedPrefix: evicted,
          retainedTail: kept,
          restoredState: restored,
        },
        summarizeRanOnEvicted: false,
        extraPendingInputs,
        protectRetainedTail: true,
      });
      if (fitted.exceededWindowCeiling) {
        next.onAbort?.();
        const errorMessage =
          "Refusal hand-off opening exceeds destination model context window ceiling.";
        fail();
        yield* this.emit(
          compactionEnd({ ...span, status: "fatal", errorCode: "invalid_input", errorMessage }),
        );
        return { errorMessage };
      }
      opening = ensureHarnessSender(fitted.openingMessage);
      kept = fitted.retainedTail;
      if (fitted.exceededHardLimit) noReclaimFloor = fitted.minimalTotal;
    }

    // The closing file says what the next context opens with, then ends.
    const handoff = handoffOf(opening, tracePath);
    const end = compactionEnd({
      ...span,
      status: "completed",
      ...error,
      ...(handoff !== undefined ? { handoff } : {}),
    });
    for (const record of [
      ...(opening !== null ? [opening] : []),
      ...flattenCarriedTurnsToRecords(kept),
      end,
    ]) {
      if (await this.writeStrict(record)) continue;
      next.onAbort?.();
      const errorMessage = "Failed to persist the refusal hand-off to Trace.";
      fail();
      yield* this.emit(compactionEnd({ ...span, status: "fatal", errorMessage }));
      return { errorMessage };
    }
    next.onCommit?.();
    applyCircuitBreakerTransition(this.compactionState, {
      kind: "compaction_end",
      ...span,
      status: "completed",
      errorCode: error.errorCode,
    });
    this.disarmNoReclaim();
    if (noReclaimFloor !== undefined) {
      this.compactionState.noReclaimArmed = true;
      this.compactionState.noReclaimFloor = noReclaimFloor;
    }

    this.adopt(next, published);
    this.opening = opening;
    this.priorOpening = this.wireOpening(opening);
    this.pendingOpening = null;
    this.retainedTurns = kept;
    this.localTurns = [];
    yield end;
    yield* published;
    yield* this.openPendingContext();
    if (kept.length > 0) return this.seedHistory([]);
    return this.priorOpening !== null ? [this.priorOpening] : [];
  }

  /**
   * The hand-off note written in place when no summary could be had: the one
   * `deps.buildHandoff` builds from the closing Trace file, the settings' template and the
   * `compaction_end` about to be written, or — without a builder, or when it throws — the bare
   * note, which is pure string work, so this step cannot fail.
   */
  private async inPlaceHandoff(
    template: string | undefined,
    tracePath: string | undefined,
    closing: AmspRecord<CompactionEndPayload>,
  ): Promise<AmspRecord> {
    if (this.deps.buildHandoff) {
      try {
        return ensureHarnessSender(await this.deps.buildHandoff(template, closing))!;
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
      "harness",
    );
  }

  /**
   * Makes an opened context the running one: its LLM object, whatever it brings of its own —
   * its `session_meta` and records for the head of its Trace file, its settings — and fresh
   * counters. Its file is left to be opened by the next write. What it opens with is the
   * caller's to set.
   */
  private adopt(next: OpenedContext, published: AmspRecord[]): void {
    this.llm = next.llm;
    if (next.maxTurns !== undefined) this.maxTurns = next.maxTurns;
    if (next.modelHasVision !== undefined) this.modelHasVision = next.modelHasVision;
    // The new baseline. A `readCompaction` reader re-reads the same file at the next
    // checkpoint and agrees with it; this settles the Session that has no reader, where a
    // rotation is the only way the settings change.
    if (next.compaction) {
      this.compaction = next.compaction;
      this.noteDigest(next.compaction);
    }
    this.sessionTurns = 0;
    this.lastRequestTotal = 0;
    this.fromCompaction = true;
    this.fileToOpen = true;
    this.headWritten = -1;
    this.pendingTrimState = null;
    if (next.sessionMeta) this.contextMeta = next.sessionMeta;
    if (published.length > 0) this.contextRecords = published;
    // First-run records no run wrote describe the context this one replaces.
    this.firstRunRecords = null;
  }

  // -- The size of a context --------------------------------------------------

  /**
   * Fits the opening of a context whose file is not written yet to the first input it will be
   * sent with: what was assembled when the context opened left room for no Prompt of any size.
   * Returns the input to send, or null when all of it fits as it is.
   */
  private refitOpening(input: readonly AmspRecord[]): AmspRecord[] | null {
    if (
      !this.compaction ||
      !this.fileToOpen ||
      !this.fromCompaction ||
      this.localTurns.length > 0 ||
      (this.retainedTurns.length === 0 && this.opening === null)
    ) {
      return null;
    }
    const limits = this.headroomLimits();
    if (!Number.isFinite(limits.softLimit)) return null;
    const targetBaseTokens = this.baseTokens(this.llm, this.contextMeta);
    const tracePath = this.deps.trace?.currentPath?.();
    const workspaceDir = this.workspaceDir();
    const state =
      this.pendingTrimState ??
      reconstructTrimStateFromOpening({
        opening: this.opening,
        retainedTail: this.retainedTurns,
        limits,
        targetBaseTokens,
        workspaceDir,
        sessionId: this.sessionId(),
        ...(tracePath !== undefined ? { tracePath } : {}),
      });
    if (!state || state.outcome === "discard") return null;

    const extras = withoutOutputs(input).filter(
      (record) => record !== this.priorOpening && record !== this.opening,
    );
    const total = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: this.opening,
      retainedTail: this.retainedTurns,
      extraPendingInputs: extras,
    });
    if (total <= limits.softLimit) return null;
    const { restoredState } = state;
    const trimmable =
      this.retainedTurns.length > 0 ||
      (restoredState !== null &&
        (restoredState.fileCandidates.length > 0 ||
          restoredState.userMessages.length > 0 ||
          Boolean(restoredState.scratchpad?.planContent) ||
          (restoredState.scratchpad?.fileListing.length ?? 0) > 0 ||
          Boolean(restoredState.backgroundTasksSection))) ||
      (total > limits.hardLimit &&
        ((state.summaryBody?.length ?? 0) > 400 ||
          (state.customHandoffTemplate?.length ?? 0) > 400 ||
          (state.focus?.length ?? 0) > 256));
    if (!trimmable) return null;

    const fitted = runIterativeHeadroomTrim({
      limits,
      targetBaseTokens,
      assembly: {
        outcome: state.outcome,
        ...(state.summaryBody !== undefined ? { summaryBody: state.summaryBody } : {}),
        ...(state.customHandoffTemplate !== undefined
          ? { customHandoffTemplate: state.customHandoffTemplate }
          : {}),
        ...(state.defaultZeroLlmTemplate !== undefined
          ? { defaultZeroLlmTemplate: state.defaultZeroLlmTemplate }
          : {}),
        ...(state.defaultErrorTemplate !== undefined
          ? { defaultErrorTemplate: state.defaultErrorTemplate }
          : {}),
        ...(state.errorCode !== undefined ? { errorCode: state.errorCode } : {}),
        ...(state.errorMessage !== undefined ? { errorMessage: state.errorMessage } : {}),
        evictedPrefix: [...state.evictedPrefix],
        retainedTail: this.llm.setHistory ? this.projectForContext(this.retainedTurns).turns : [],
        restoredState,
        ...(state.focus !== undefined ? { focus: state.focus } : {}),
        carriedItems: state.carriedItems,
        ...(state.tracePath !== undefined ? { tracePath: state.tracePath } : {}),
        workspaceDir,
        ...(state.modelSwitchOrigin !== undefined
          ? { modelSwitchOrigin: state.modelSwitchOrigin }
          : {}),
      },
      summarizeRanOnEvicted: state.summarizeRanOnEvicted,
      extraPendingInputs: extras,
    });
    this.pendingTrimState = {
      ...state,
      evictedPrefix: fitted.evictedPrefix,
      retainedTail: fitted.retainedTail,
      restoredState: fitted.restoredState,
    };
    this.opening = fitted.openingMessage;
    this.priorOpening = this.wireOpening(fitted.openingMessage);
    this.retainedTurns = fitted.retainedTail;
    if (this.retainedTurns.length > 0 && this.llm.setHistory) return this.seedHistory(extras);
    this.llm.setHistory?.([]);
    return [...(this.priorOpening ? [this.priorOpening] : []), ...extras];
  }

  /** Puts the opening and the turns the context was handed into the LLM object's history. Returns what is owed on top: the last turn's outputs, then `input`. */
  private seedHistory(input: readonly AmspRecord[]): AmspRecord[] {
    const { history, carryOver } = assembleHistoryAndCarryOver({
      priorOpening: this.priorOpening,
      retainedTurns: this.retainedTurns,
      localTurns: [],
      pendingUserInputs: input,
    });
    this.llm.setHistory!(history);
    return carryOver;
  }

  /** Turns as the running context's model takes them. */
  private projectForContext(turns: readonly CanonicalTurn[]): { turns: CanonicalTurn[] } {
    const targetModel = this.modelOfContext();
    return projectTurnsForModel(turns, [], {
      ...(targetModel !== undefined ? { targetModel } : {}),
      targetVision: this.modelHasVision,
    });
  }

  private headroomLimits(): ReturnType<typeof computeHeadroomLimits> {
    return computeHeadroomLimits({
      contextWindow: this.contextWindow(),
      effectiveThreshold: this.compaction?.maxContextLength ?? 0,
      postTurnRatio: this.compaction?.postTurnRatio,
    });
  }

  /** Whether the turns the context was handed are over its hard limit together with `input`. */
  private exceedsHardLimit(input: readonly AmspRecord[]): boolean {
    const { hardLimit } = this.headroomLimits();
    if (!Number.isFinite(hardLimit)) return false;
    return this.estimateWith(this.retainedTurns, input) > hardLimit;
  }

  /** Whether `input` would not fit the model's window behind the context's history. */
  private exceedsWindow(input: readonly AmspRecord[]): boolean {
    const { windowCeiling } = this.headroomLimits();
    if (!Number.isFinite(windowCeiling)) return false;
    const turns = [...this.retainedTurns, ...this.localTurns];
    if (turns.length === 0) {
      const base = this.baseTokens(this.llm, this.contextMeta);
      return base + approximateMessagesTokens([...input]) > windowCeiling;
    }
    // The outputs an input answers calls with are counted with the turn that made the calls.
    const uncounted = turns.at(-1)!.toolOutputs.length === 0 ? input.filter(isToolOutput) : [];
    return this.estimateWith(turns, input) + approximateMessagesTokens(uncounted) > windowCeiling;
  }

  private estimateWith(turns: CanonicalTurn[], input: readonly AmspRecord[]): number {
    return estimateFirstRequestTotalTokens({
      targetBaseTokens: this.baseTokens(this.llm, this.contextMeta),
      openingMessage: this.priorOpening,
      retainedTail: turns,
      extraPendingInputs: withoutOutputs(input),
    });
  }

  /** The tokens a client's fixed prefix takes: what it says itself, else the system prompt and toolset of its context. */
  private baseTokens(
    llm: LLMInterface,
    meta: AmspRecord | undefined,
    records: readonly AmspRecord[] = [],
  ): number {
    if (llm.baseInputTokens !== undefined && llm.baseInputTokens > 0) return llm.baseInputTokens;
    const tools = toolsIn(records.length > 0 ? records : this.contextRecords) ?? [];
    const prompt = meta && isSessionMeta(meta) ? meta.payload.system_prompt : "";
    return (
      approximateTokens(prompt) + (tools.length > 0 ? approximateTokens(JSON.stringify(tools)) : 0)
    );
  }

  // -- What the running context is --------------------------------------------

  private metaOfContext(): SessionMetaPayload | undefined {
    const meta = this.contextMeta;
    return meta && isSessionMeta(meta) ? meta.payload : undefined;
  }

  private modelOfContext(): { provider: string; modelId: string } | undefined {
    const meta = this.metaOfContext();
    return meta && { provider: meta.provider, modelId: meta.model_id };
  }

  private contextWindow(): number | undefined {
    return windowOf(this.contextMeta);
  }

  private workspaceDir(): string {
    return this.deps.workspaceDir || (this.metaOfContext()?.workspace ?? "");
  }

  private async currentTools(): Promise<ToolDefinition[]> {
    return toolsIn(this.contextRecords) ?? (await this.deps.environment.listTools());
  }

  private sessionId(): string {
    const named = parseTraceFileName(basename(this.deps.trace?.currentPath?.() ?? ""));
    return this.metaOfContext()?.session_id ?? named?.sessionId ?? "session";
  }

  /** The name of the running context's Trace file (what its turns are filed under, with or without a Trace). */
  private traceFileName(): string {
    const path = this.deps.trace?.currentPath?.();
    if (path) return basename(path);
    return formatTraceFileName(this.sessionId(), this.deps.trace?.currentIndex?.() ?? 1);
  }

  /** An opening as the model gets it: without the user requests it names, which are sent as such. */
  private wireOpening(opening: AmspRecord | null): AmspRecord | null {
    if (!opening || !isText(opening)) return opening;
    if ((opening.payload as TextPayload).sender !== "harness") return opening;
    const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(textOf(opening));
    if (carriedItems.length === 0) return opening;
    return openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;
  }

  /**
   * The settings as the policy the pipeline runs by: the one the Agent resolved, or — for an
   * embedder that supplies plain settings — the same resolution of what they say.
   */
  private resolvedPolicy(settings: CompactionSettings): ResolvedCompactionPolicy {
    if (settings.policy) return settings.policy;
    const { pruneToolOutputs: prune, restoreState: restore, configDigest } = settings;
    const { sessionScratchpadDir } = this.deps;
    const limit = (value: number): number => (value <= 0 ? -1 : value);
    const resolved = resolveCompactionPolicy({
      agent: {
        mode: settings.mode,
        max_context_length: limit(settings.maxContextLength),
        max_session_turns: limit(settings.maxSessionTurns),
        ...(settings.postTurnRatio !== undefined
          ? { post_turn_ratio: settings.postTurnRatio }
          : {}),
        ...(settings.maxConsecutiveFailures !== undefined
          ? { max_consecutive_failures: settings.maxConsecutiveFailures }
          : {}),
        prune_tool_outputs: {
          enabled: prune?.enabled ?? DEFAULT_PRUNE_TOOL_OUTPUTS_ENABLED,
          protect_recent_tokens: prune?.protectRecentTokens ?? DEFAULT_PRUNE_PROTECT_RECENT_TOKENS,
          strip_old_images: prune?.stripOldImages ?? DEFAULT_PRUNE_STRIP_OLD_IMAGES,
        },
        retain_tokens: settings.retainTokens ?? DEFAULT_RETAIN_TOKENS,
        ...(settings.summarizeModel !== undefined
          ? { summarize_model: settings.summarizeModel }
          : {}),
        restore_state: {
          recent_files: restore?.recentFiles ?? DEFAULT_RESTORE_RECENT_FILES,
          scratchpad_plan: restore?.scratchpadPlan ?? DEFAULT_RESTORE_SCRATCHPAD_PLAN,
          background_tasks: restore?.backgroundTasks ?? DEFAULT_RESTORE_BACKGROUND_TASKS,
        },
        prompt: settings.prompt,
        ...(settings.maxRounds !== undefined ? { max_rounds: settings.maxRounds } : {}),
        ...(settings.reminder !== undefined ? { reminder: settings.reminder } : {}),
        ...(settings.handoffNote !== undefined ? { handoff_note: settings.handoffNote } : {}),
      },
      contextWindow: this.contextWindow(),
      ...(sessionScratchpadDir !== undefined ? { scratchpadDir: sessionScratchpadDir } : {}),
    });
    return {
      ...resolved,
      maxContextLength: settings.maxContextLength,
      ...(configDigest !== undefined ? { configDigest } : {}),
    };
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

  /** Opens the context's file when that is still to do. Returns the `session_meta` it wrote, for the caller to stream. */
  private openPendingFile(): Promise<AmspRecord | null> {
    const { trace } = this.deps;
    if (!trace || !this.fileToOpen) return NO_META;
    this.openingFile ??= this.splitFile(trace).finally(() => (this.openingFile = null));
    return this.openingFile;
  }

  /**
   * Splits the Trace file and writes the context's head: its `session_meta`, its records, its
   * opening and the turns it was handed. A failure is reported and leaves the file to be opened
   * by the next write: a record behind half a head could not be replayed.
   */
  private async splitFile(trace: TraceSink): Promise<AmspRecord | null> {
    const head = [
      this.contextMeta,
      ...this.contextRecords,
      this.opening,
      ...flattenCarriedTurnsToRecords(this.retainedTurns),
    ].filter((record) => record != null);
    try {
      if (trace.rotateWithHeader) await trace.rotateWithHeader(head);
      else {
        if (this.headWritten < 0) {
          await trace.rotate?.();
          this.headWritten = 0;
        }
        for (; this.headWritten < head.length; this.headWritten++) {
          await trace.write(head[this.headWritten]!);
        }
      }
    } catch (err) {
      process.stderr.write(`[trace] rotate failed: ${messageOf(err)}\n`);
      return null;
    }
    this.fileToOpen = false;
    this.headWritten = -1;
    this.pendingTrimState = null;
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
    return this.openPendingFile().then(() =>
      this.fileToOpen ? undefined : writeBestEffort(trace, record),
    );
  }

  /**
   * Writes a record that must be on disk before the engine goes on (a compaction's begin, what
   * its closing file says of the next context, its end). Returns whether it is.
   */
  private async writeStrict(record: AmspRecord): Promise<boolean> {
    const { trace } = this.deps;
    if (!trace) return true;
    await this.openPendingFile();
    if (this.fileToOpen) return false;
    try {
      await trace.write(record);
      return true;
    } catch (err) {
      process.stderr.write(`[trace] strict write failed: ${messageOf(err)}\n`);
      return false;
    }
  }
}
