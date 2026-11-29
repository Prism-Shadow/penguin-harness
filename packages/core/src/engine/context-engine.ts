/**
 * context_engine — the ReAct loop.
 *
 * The engine only handles AMSP records: it moves them between the Human, the LLM and the
 * Environment, and writes every observable action to the Trace. The Human is the SDK's
 * boundary, not an interface of its own — input is the Prompt passed to `run` with the abort
 * signal and the approval callback in `RunOptions`, output is the record stream `run` yields.
 *
 * One `run` drives a whole Task: each request's tool calls are approved one at a time as they
 * finish streaming and run concurrently, their outputs are streamed in completion order and
 * fed back in call order, and the Task ends when a turn calls no tool. The LLM object is
 * stateful — it keeps the history — so each request is handed only what is new: the Prompt
 * first, then the previous turn's tool outputs.
 *
 * This module is the Task loop and the context's state. What it is built from lives beside it:
 * one request (request.ts), a tool call's approval and execution (tool-calls.ts), what an
 * unfinished turn still owes the model (carry-over.ts), the reconnect ladder (reconnect.ts),
 * the steering queue (steering.ts), the Trace file a context opens (context-trace.ts), and a
 * compaction's requests (compaction.ts) under its policy (compaction-policy.ts).
 */
import {
  abortEvent,
  addTokenCounts,
  compactionBegin,
  compactionEnd,
  emptyTokenCounts,
  isModelMessage,
  userText,
} from "@prismshadow/amsp/records";
import { buildContextSummaryText } from "@prismshadow/amsp/markers";
import type {
  AmspRecord,
  CompactionEndPayload,
  CompactionMode,
  CompactionReason,
  StopReason,
  TokenCounts,
  TokenUsagePayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  LLMInterface,
  LLMOutcome,
  PreToolUseFn,
  RunCutoff,
  ThinkingLevelName,
  UserPromptOutcome,
} from "../interfaces/index.js";
import { DEFAULT_MAX_TURN_ATTEMPTS } from "../interfaces/llm.js";
import { errorMessage } from "../internal/error-message.js";
import { carryOverAfter, withRetriedTurns } from "./carry-over.js";
import { buildCompactionHandoff } from "./compaction-carry.js";
import { compactAvailability, compactionTrigger } from "./compaction-policy.js";
import type { CompactAvailability, CompactionSettings } from "./compaction-policy.js";
import { summarize } from "./compaction.js";
import type { NoSummary } from "./compaction.js";
import { ContextTrace } from "./context-trace.js";
import type { ContextEngineDeps, OpenedContext, RunOptions } from "./engine-deps.js";
import { ReconnectLadder } from "./reconnect.js";
import { handedOffRefusal, imageRejection } from "./refusal.js";
import { hasInputImages, replaceInputImages } from "./rejected-images.js";
import { runRequest } from "./request.js";
import type { RequestHost, RequestResult } from "./request.js";
import { SteeringQueue, carriesSteering } from "./steering.js";
import { dispatchToolCall } from "./tool-calls.js";

/** Refusal hand-offs one run may take (see handOffContext); a further refusal ends the run like any fatal request. */
const MAX_REFUSAL_HANDOFFS = 3;

const typeOf = (msg: AmspRecord): string | undefined => (msg.payload as { type?: string }).type;

const isText = (msg: AmspRecord): boolean => typeOf(msg) === "text";

/** The text of a text record; "" for any other. */
function textOf(msg: AmspRecord): string {
  const text = (msg.payload as { text?: unknown }).text;
  return typeof text === "string" ? text : "";
}

/** What one `run` holds for all of its turns. */
interface RunContext {
  approve: ApproveFn;
  preToolUse: PreToolUseFn | undefined;
  signal: AbortSignal | undefined;
  /** Refusals of this run answered by a hand-off so far. */
  handoffs: number;
}

/** A compaction's span as its `compaction_end` describes it. */
interface CompactionSpan {
  reason: CompactionReason;
  mode: CompactionMode;
  /** The span's requests that were not tool rounds; absent when it made none. */
  attempt?: number;
}

/** A context the opener returned, and the records it published while opening. */
interface OpenedNext {
  opened: OpenedContext;
  records: AmspRecord[];
}

/** How closing the running context ended: the next one is open, with `opening`, or none could be opened. */
type Closed<O> = { kind: "opened"; opening: O } | { kind: "failed"; errorMessage: string };

/** The text the next context opens with when a summarize compaction closes the running one. */
type Opening =
  /** The summary the model wrote. */
  | { kind: "summary"; summary: string }
  /**
   * A hand-off in a summary's place: `note` when the caller brings its own (a model switch),
   * else the note built from the closing Trace file and `template`. `error` is why there is no
   * summary.
   */
  | {
      kind: "handoff";
      error: NoSummary;
      note?: AmspRecord | undefined;
      template?: string | undefined;
    };

/**
 * How a summarize compaction ended. `summary` and `handoff` opened the next context;
 * `aborted` (the user stopped it) and `failed` (no next context could be opened) kept the
 * running one, with the input it is still owed.
 */
type CompactionOutcome =
  /** The next context opens with the model's summary, which absorbed everything folded in. */
  | { kind: "summary"; opening: AmspRecord }
  /** The next context opens with a hand-off, which absorbed nothing: the text input the compaction held rides on behind it. */
  | { kind: "handoff"; opening: AmspRecord; unabsorbed: AmspRecord[] }
  | { kind: "aborted"; owed: AmspRecord[] }
  | { kind: "failed"; owed: AmspRecord[]; errorMessage: string };

/** The status a compaction's outcome reads as. */
function statusOf(outcome: CompactionOutcome): StopReason {
  if (outcome.kind === "aborted") return "aborted";
  return outcome.kind === "failed" ? "fatal" : "completed";
}

/** How a run ends on a request that failed for good: the failure's own error pair. */
function llmFailure(outcome: LLMOutcome): RunCutoff {
  return {
    kind: "llm_failure",
    ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
    ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
  };
}

export class ContextEngine {
  /** Per-context settings: the first context's from the deps, then whatever each opened context brings (see `adopt`). */
  private maxTurns: number;
  /** Compaction settings in force. Baseline per context (deps, then each opened context), and re-read from `deps.readCompaction` at every checkpoint in between. */
  private compaction: CompactionSettings | undefined;
  /** Whether a `readCompaction` failure has already been reported; one line per Session, not one per checkpoint. */
  private compactionReadWarned = false;
  private readonly maxReconnects: number;
  private readonly maxTurnAttempts: number;
  private readonly compactionMaxReconnects: number;
  private readonly ladder: ReconnectLadder;
  private readonly steering: SteeringQueue;
  private readonly trace: ContextTrace;
  /** What a request and a tool call are given of this engine (see RequestHost). */
  private readonly host: RequestHost;
  /** The running context's LLM object; replaced by the one `openNextContext` returns when a context is closed. */
  private llm: LLMInterface;
  /** What the kept context is still owed after an interrupted, failed or cut-off run: sent ahead of the next run's input. */
  private pendingCarryOver: AmspRecord[] = [];
  /** The text a compaction at a Task boundary opened the next context with: it leads the next run's first request, merged with that run's Prompt. */
  private pendingOpening: AmspRecord | null = null;
  /** First-run records still owed to the Trace, written after the first run's input (see ContextEngineDeps.bootstrapRecords). */
  private pendingBootstrapRecords: AmspRecord[] | null;
  /** Session cumulative turn count: one per LLM Request that completed and reported usage, across Tasks; zero again once a context is closed. */
  private sessionTurns = 0;
  /** Whether the running context was opened by closing another (`adopt`); meaningless once a turn completes on it. */
  private fromCompaction = false;
  /**
   * The Session's thinking-level pin, the one request parameter that may move mid-context.
   * Undefined = no pin: the LLM object's construction default applies. Every request — a turn's
   * and a compaction's alike — goes out at the effective level, and its `request_begin` records
   * it.
   */
  private thinkingLevel?: ThinkingLevelName;
  /** Most recent token_usage's request.total: the context usage figure. */
  private lastRequestTotal = 0;
  /** The Session-cumulative token series. The engine is its one author: an LLM object lives for one context, the engine for the Session. */
  private sessionTokens: TokenCounts = emptyTokenCounts();
  /** Whether a `run` is in flight (gates `steer`; a compaction does not count). */
  private taskRunning = false;

  constructor(private readonly deps: ContextEngineDeps) {
    this.maxTurns = deps.maxTurns ?? -1;
    this.maxReconnects = deps.maxReconnects ?? 5;
    this.maxTurnAttempts = deps.maxTurnAttempts ?? DEFAULT_MAX_TURN_ATTEMPTS;
    this.compactionMaxReconnects = deps.compactionMaxReconnects ?? this.maxReconnects;
    this.ladder = new ReconnectLadder(
      deps.reconnectBackoffMs ?? 2000,
      deps.reconnectBackoffMaxMs ?? 30_000,
    );
    this.steering = new SteeringQueue(deps.foldInputImages);
    this.compaction = deps.compaction;
    this.llm = deps.llm;
    this.pendingBootstrapRecords = deps.bootstrapRecords ?? null;
    // A resumed Session starts from what its Trace replay recovered.
    const init = deps.initialState;
    this.pendingCarryOver = init?.carryOver ?? [];
    this.pendingOpening = init?.pendingSummary ?? null;
    this.sessionTurns = init?.sessionTurns ?? 0;
    this.fromCompaction = init?.fromCompaction ?? false;
    this.sessionTokens = init?.sessionTokens ?? emptyTokenCounts();
    this.lastRequestTotal = init?.lastRequestTotal ?? 0;
    this.trace = new ContextTrace(deps.trace, {
      meta: deps.sessionMeta,
      records: deps.toolList ? [deps.toolList] : [],
      // A resumed context that has not completed a turn still opens with its text: the one
      // already on its own file, or the one a closed file left pending.
      opening: init?.openingSummary ?? this.pendingOpening,
      filePending: init?.pendingTraceRotation,
    });
    this.host = {
      environment: deps.environment,
      llm: () => this.llm,
      thinkingLevel: () => this.thinkingLevel ?? this.llm.defaultThinkingLevel,
      write: (msg) => this.trace.write(msg),
      observeUsage: (msg) => this.observeUsage(msg),
    };
  }

  // ---------------------------------------------------------------------------
  // What a host asks between and during runs
  // ---------------------------------------------------------------------------

  /** Whether a `run` is in flight (the Session's notice routing keys on this: a running task delivers notices at the next boundary; an idle one goes through the host). */
  get isTaskRunning(): boolean {
    return this.taskRunning;
  }

  /**
   * Whether a run with no new input would still send something: the carry-over a failed or
   * interrupted run left behind, or a Task-boundary compaction's opening waiting to lead the
   * next request. A host's Retry of a failed or interrupted run is exactly such a run, so this
   * is what it checks before starting one.
   */
  hasPendingInput(): boolean {
    return this.pendingCarryOver.length > 0 || this.pendingOpening !== null;
  }

  /** Moves the Session's thinking level mid-context; applies from the next request, a turn's or a compaction's. */
  setThinkingLevel(level: ThinkingLevelName): void {
    this.thinkingLevel = level;
  }

  /**
   * Queues a steering message for the running Task: it is delivered with the next request
   * input as a standalone `[user_steering]` user message — alongside that turn's tool
   * outputs, or alone as the continuation input when the turn produced no tool calls.
   * `input` is an AmspRecord list, the shape `run` takes a Prompt in: its user text becomes
   * the block's body and its images ride behind that text, exactly as a Prompt carries them;
   * on a model without vision they are folded into path lines at delivery. Returns false when
   * no Task is running (the host should then submit the message as a normal task instead).
   *
   * An input with neither text nor images queues nothing and still returns true: `false` is
   * specifically "send this as a normal task", which would be the wrong advice for an empty
   * one. Every host guards against this already; the check is here so an empty
   * `[user_steering]` block can't reach the model through a host that forgets.
   */
  steer(input: AmspRecord[]): boolean {
    if (!this.taskRunning) return false;
    if (input.some(carriesSteering)) this.steering.push(input);
    return true;
  }

  /**
   * Withdraws a queued steering input that has not been delivered yet. `input` is the exact
   * list previously passed to `steer` (matched by identity — the host that queued it is the
   * one recalling it, and it holds the reference). Returns false when the entry is no longer
   * in the queue: it was already drained into the next request input (or the run exited),
   * which the host surfaces as "already delivered" rather than an error.
   */
  unsteer(input: AmspRecord[]): boolean {
    return this.steering.withdraw(input);
  }

  /**
   * Skips the reconnect wait in progress and sends the retry at once (the user's "retry now"
   * on the countdown), whichever loop is waiting — a turn's or a compaction's. The skipped
   * wait costs no attempt. Returns false, a benign no-op, when no wait is in progress.
   */
  skipReconnectWait(): boolean {
    return this.ladder.skip();
  }

  /**
   * Whether compaction is possible, and the **reason** when it isn't.
   *
   * `compact()` is a no-op that yields nothing in these cases; a UI that treats invoking it as
   * a successful start would wait forever for a compaction row that never arrives, so callers
   * give their feedback from this answer first.
   *
   *   - `unsupported`: compaction capability is not configured;
   *   - `empty`: the current context hasn't completed a single turn (a turn counts only once
   *     its request finishes normally, so the count is still 0 right after the first request
   *     is interrupted);
   *   - `just_compacted`: no new conversation since the last compaction. Both cases have zero
   *     turns, and they mean two completely different things to the user.
   */
  compactability(): CompactAvailability {
    return compactAvailability({
      configured: Boolean(this.compaction && this.deps.openNextContext),
      sessionTurns: this.sessionTurns,
      fromCompaction: this.fromCompaction,
    });
  }

  /**
   * Whether a compaction left the next context's Trace file to open: the next write opens it and
   * streams its session_meta (see `openPendingContext`). A host that publishes a run's input itself
   * holds it behind that record, so the stream keeps the Trace's order.
   */
  contextOpenPending(): boolean {
    return this.trace.opensFile;
  }

  /** Whether `record` is the text the running context opens with (a model switch's handoff, written at its file's head and streamed with it). */
  opensWith(record: AmspRecord): boolean {
    return this.trace.openingText === record;
  }

  /**
   * Opens the file a compaction or a switch left pending, when one is, and streams its
   * session_meta: the main Session's every session_meta is on the stream exactly once, at the
   * moment it is written. Called right before the write that opens the file — a run's input (a
   * Task's first write, after its `task_begin`; the Session calls it before yielding a continued
   * Task's input) and a mid-Task opening. The records the opener emitted were streamed when the
   * context opened and are only written here.
   */
  async *openPendingContext(): AsyncGenerator<AmspRecord> {
    const meta = await this.trace.openPending();
    if (meta) yield meta;
  }

  // ---------------------------------------------------------------------------
  // The Task loop
  // ---------------------------------------------------------------------------

  /**
   * Runs a Task to completion, streaming out AmspRecord. `newMessages` is this call's Prompt
   * (only the newly added input, not the full history — the stateful LLM object keeps that);
   * `opts.signal` is the abort signal, `opts.approve` the per-tool approval callback. An empty
   * `newMessages` sends only what is held (see `hasPendingInput`) — a Retry of a failed or
   * interrupted run — and returns null at once when nothing is. The return value says how the
   * run ended: null = ran to completion; a RunCutoff = ended early, with the terminal record's
   * error pair.
   */
  async *run(
    newMessages: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    // The steering window is open only while this generator is being driven. Whatever is
    // still queued when the run exits — abort and failure included — is discarded: the exit
    // already hands control back to the user, and silently replaying stale steering into a
    // later Task would be more surprising than losing it.
    this.taskRunning = true;
    try {
      return yield* this.runTask(newMessages, opts);
    } finally {
      this.taskRunning = false;
      this.steering.clear();
    }
  }

  private async *runTask(
    newMessages: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    const run: RunContext = {
      // Conservative default: deny, so nothing is approved by accident when unattended.
      approve: opts?.approve ?? (async () => "deny"),
      preToolUse: opts?.preToolUse,
      signal: opts?.signal,
      handoffs: 0,
    };

    // The first request's input: a Task-boundary compaction's opening, the carry-over left by
    // the last run, then this call's Prompt.
    const opening = this.pendingOpening;
    this.pendingOpening = null;
    const carryOver = this.pendingCarryOver;
    this.pendingCarryOver = [];
    const held = opening ? [opening, ...carryOver] : carryOver;
    let input = held.length ? [...held, ...newMessages] : newMessages;
    // A run with no Prompt of its own (a host's Retry) sends what is held. With nothing held
    // either, and no background notice to ride the first request, there is no request to make:
    // end here, before anything is written, rather than send the provider an empty input.
    if (input.length === 0 && this.pendingNoticeCount() === 0) return null;

    // The Prompt is written to the Trace and not echoed to the stream. The carry-over is not
    // written: its real messages were written when they were produced, and its synthetic ones
    // are sent to the model only. The first write after a compaction or a switch opens the new
    // context's file, so its session_meta streams here, ahead of the input the host echoes.
    yield* this.openPendingContext();
    for (const msg of newMessages) await this.trace.write(msg);
    const hooked = yield* this.consultUserPrompt(newMessages, opts);
    if (hooked.length > 0) input = [...input, ...hooked];
    if (this.pendingBootstrapRecords) {
      // First run only: the connect pair, then the toolset record, follow the input.
      for (const msg of this.pendingBootstrapRecords) await this.trace.write(msg);
      this.pendingBootstrapRecords = null;
      if (this.deps.toolList) await this.trace.write(this.deps.toolList);
    }

    if (run.signal?.aborted) {
      // Aborted before any request went out: the input is held exactly as it is — not
      // flattened, so a replay matches and images are not lost. It is already written, and is
      // not written again when it is sent.
      this.pendingCarryOver = input;
      yield* this.emitAbort("user_abort");
      return { kind: "abort", errorCode: "user_abort" };
    }

    // Background notices that arrived while the Session sat idle, and were not taken by the
    // host as a task input of their own, ride the first request behind the Prompt.
    const notices = yield* this.deliverNotices();
    if (notices.length > 0) input = [...input, ...notices];

    for (let turnCount = 0; ; turnCount += 1) {
      // A non-positive cap is no cap.
      if (this.maxTurns > 0 && turnCount >= this.maxTurns) {
        // The input was never sent, and it usually holds the previous turn's tool outputs,
        // whose calls are committed: dropping them would leave a tool_use unanswered, which
        // the provider rejects. It is held for the next run instead.
        this.pendingCarryOver = input;
        const errorMessage = `reached max turns (${this.maxTurns})`;
        yield* this.emitAbort("max_turns", errorMessage);
        return { kind: "max_turns", errorCode: "max_turns", errorMessage };
      }
      const turn = yield* this.completeTurn(input, run);
      if ("cutoff" in turn) return turn.cutoff;
      const next = yield* this.afterTurn(turn.result, run);
      if ("end" in next) return next.end;
      input = next.input;
    }
  }

  /**
   * Consults the user-prompt hooks once for this call's Prompt, so what they answer lands right
   * behind the user's message — on the stream, in the Trace and in the request input alike.
   * Returns the user texts among their records. A consult that throws adds nothing: a broken
   * hook must not cost the user their Prompt. A call with no new input has no Prompt to consult
   * on — a retry resends a turn whose own Prompt was consulted when it was first sent.
   */
  private async *consultUserPrompt(
    newMessages: AmspRecord[],
    opts: RunOptions | undefined,
  ): AsyncGenerator<AmspRecord, AmspRecord[]> {
    if (!opts?.userPrompt || newMessages.length === 0 || opts.signal?.aborted) return [];
    let expanded: UserPromptOutcome | null = null;
    try {
      expanded = await opts.userPrompt(newMessages, opts.signal);
    } catch (err) {
      process.stderr.write(`[penguin] userPrompt consult threw: ${errorMessage(err)}; ignoring.\n`);
    }
    const contexts: AmspRecord[] = [];
    for (const record of expanded?.records ?? []) {
      yield* this.emit(record);
      if (isModelMessage(record)) contexts.push(record);
    }
    return contexts;
  }

  /**
   * Sends one turn until its request completes or the run ends: the reconnect loop.
   *
   * What makes a resend safe is that **no attempt that did not complete is ever committed to
   * the LLM object's history** — a cut stream, a payload that failed to parse and an outright
   * rejection all leave it untouched (a response that arrived whole on an abnormal finish
   * reason is taken back out before it is reported). So nothing is duplicated or left as an
   * unanswered tool_use by sending the turn's input again, unchanged, behind a `[turn_retried]`
   * block carrying what the failed attempts had produced.
   *
   * Two counters, because the ladder and the ceiling answer different questions: `attempts` is
   * every attempt the turn has made, `consecutive` only the tail that received nothing.
   */
  private async *completeTurn(
    turnInput: AmspRecord[],
    run: RunContext,
  ): AsyncGenerator<AmspRecord, { result: RequestResult } | { cutoff: RunCutoff }> {
    const { approve, preToolUse, signal } = run;
    let input = turnInput;
    let attemptInput = input;
    const failed: RequestResult[] = [];
    let attempts = 0;
    let consecutive = 0;
    for (;;) {
      const sent = attemptInput;
      const resend = attempts + 1 < this.maxTurnAttempts;
      // A refusal hands off only on a context the provider has accepted a request on (never
      // twice in a row), with a next context to open, within this run's allowance.
      const canHandOff =
        this.sessionTurns > 0 &&
        this.compaction !== undefined &&
        this.deps.openNextContext !== undefined &&
        run.handoffs < MAX_REFUSAL_HANDOFFS &&
        resend;
      let handOff = false;
      const turn = yield* runRequest(this.host, sent, {
        signal,
        priorAttempts: attempts,
        settle: (raw, facts) => {
          // A turn is one request that completed and reported its usage; an attempt cut off at
          // its output cap reports usage too and is no turn.
          if (facts.reportedUsage && raw.status === "completed") {
            this.sessionTurns += 1;
            this.trace.turnCompleted();
          }
          const images = imageRejection(raw, sent);
          const handed = images === null && canHandOff ? handedOffRefusal(raw) : null;
          handOff = handed !== null;
          const outcome = images ?? handed ?? raw;
          // No wait is announced once no resend is allowed. A resend without the images and
          // a hand-off wait for nothing.
          if (!resend) return { outcome };
          if (images !== null || handed !== null) return { outcome, retryInMs: 0 };
          // Received content resets the ladder, so the wait announced is the one waited.
          const rung = (facts.receivedContent ? 0 : consecutive) + 1;
          return {
            outcome,
            retryInMs:
              outcome.status === "retryable"
                ? this.ladder.delayMs(rung, this.maxReconnects)
                : undefined,
          };
        },
        onToolCall: (call, tools) =>
          dispatchToolCall(this.host, call, tools, { approve, preToolUse, signal }),
      });
      attempts += 1;
      const outcome = turn.outcome;

      // A user interruption — the LLM stream was aborted, or `signal` fired while tools ran —
      // hands control back to the user.
      if (signal?.aborted || outcome.status === "aborted") {
        this.pendingCarryOver = carryOverAfter(sent, turn);
        yield* this.emitAbort("user_abort");
        return { cutoff: { kind: "abort", errorCode: "user_abort" } };
      }
      // `fatal` ends the run: the identical request can never succeed, so the ladder would
      // only delay the actionable message the outcome carries. No abort event — abort marks a
      // user interruption, and the `request_end` already written is the terminal record.
      if (outcome.status === "fatal") {
        this.pendingCarryOver = carryOverAfter(sent, turn);
        return { cutoff: llmFailure(outcome) };
      }
      if (outcome.status === "completed") return { result: turn };

      // The provider refused the request as sent on a context it accepted requests on: what
      // grew since — the history or this input — is refused, and would be on every later run.
      // The context is closed with no request and the next opens with the hand-off note; the
      // turn is sent again behind it, its text alone (tool outputs pair with calls of the
      // closed context, and the note quotes the last turn's). It is the same turn: the turn
      // cap is unaffected, the ceiling keeps counting, the retry ledger and the ladder restart.
      if (handOff) {
        const handed = yield* this.handOffContext(outcome);
        if (handed.kind === "failed") {
          this.pendingCarryOver = carryOverAfter(sent, turn);
          return { cutoff: { kind: "compaction_failure", errorMessage: handed.errorMessage } };
        }
        run.handoffs += 1;
        input = [handed.opening, ...input.filter(isText)];
        attemptInput = input;
        failed.length = 0;
        consecutive = 0;
        continue;
      }

      // A refusal of an input that holds images is retried with something the engine can
      // change: every image in the turn's input becomes the fixed note saying the picture was
      // dropped, and the provider's text reaches the model through the retry block's
      // `[request_error]` line. The input is checked again here, so an LLM that reports the
      // code itself with nothing to strip takes the ordinary ladder below. The stripped input
      // replaces the turn's input from here on — a later interruption, failure or exhausted
      // budget builds its carry-over from it, and resending the image would only be refused
      // again. Nothing transient is waited out, so there is no backoff and no rung; the
      // ceiling still counts the attempt. A second rejection finds no image left and ends the
      // run through the fatal path above.
      if (
        outcome.status === "retryable" &&
        outcome.errorCode === "image_rejected" &&
        hasInputImages(input)
      ) {
        input = replaceInputImages(input);
        failed.push(turn);
        attemptInput = withRetriedTurns(input, failed);
        if (attempts >= this.maxTurnAttempts) {
          this.pendingCarryOver = attemptInput;
          return { cutoff: llmFailure(outcome) };
        }
        continue;
      }

      // `retryable` remains: reconnect within the same run. The class is deliberately wide —
      // the LLM interface sends every unclassifiable error here, because its fatal detector is
      // an allowlist and a gateway phrasing a transient fault its own way must keep its
      // retries. A response cut off at its output cap takes the same path.
      failed.push(turn);
      attemptInput = withRetriedTurns(input, failed);
      // Received content resets the ladder: an attempt the stream sent anything to had a
      // working connection and a model writing into it, so its drop is a fresh transport
      // fault, not the n-th piece of evidence that the endpoint is unreachable. What bounds a
      // stream that sends a few tokens and drops every time is the ceiling, not the ladder.
      if (turn.receivedContent) consecutive = 0;
      // Exhausted: the run ends with no abort event. The last failure's `request_end`, which
      // announced no wait, is the terminal record.
      if (consecutive >= this.maxReconnects || attempts >= this.maxTurnAttempts) {
        this.pendingCarryOver = attemptInput;
        return { cutoff: llmFailure(outcome) };
      }
      consecutive += 1;
      if (!(await this.ladder.wait(consecutive, signal))) {
        this.pendingCarryOver = attemptInput;
        yield* this.emitAbort("backoff_interrupted");
        return { cutoff: { kind: "abort", errorCode: "backoff_interrupted" } };
      }
    }
  }

  /**
   * What follows a completed turn: the compaction checkpoint, then the next request's input —
   * or the run's end. A turn that called tools is mid-Task: all of its tool results are ready
   * and paired with their calls by the time its request returns.
   */
  private async *afterTurn(
    turn: RequestResult,
    run: RunContext,
  ): AsyncGenerator<AmspRecord, { input: AmspRecord[] } | { end: RunCutoff | null }> {
    const midTask = turn.toolOutputs.length > 0;
    // The checkpoint is where the compaction configuration is consulted, so it is where it is
    // re-read: the values compared and the mode acted on are the ones on disk right now.
    await this.refreshCompaction();
    const due = this.compactionDue();
    if (due?.settings.mode === "discard") {
      // A discarded context cannot carry the Task on, so a discard waits for the Task's real
      // end: not mid-Task, and not while steering or a notice is queued to continue it.
      if (!midTask && this.nothingQueued()) {
        yield* this.discardContext(due.reason);
        return { end: null };
      }
    } else if (due) {
      const outcome = yield* this.summarizeContext(
        due.settings,
        due.reason,
        midTask ? turn.toolOutputs : [],
        run.signal,
        run.approve,
      );
      if (outcome.kind === "summary" || outcome.kind === "handoff") {
        const unabsorbed = outcome.kind === "handoff" ? outcome.unabsorbed : [];
        // Asked of the queues as they are now: steering or a notice may have arrived during
        // the compaction's requests and must not be swallowed. No await sits between this
        // check and the return, so the window cannot reopen.
        if (!midTask && this.nothingQueued()) {
          // Task boundary: the opening leads the next run's first request.
          this.pendingOpening = outcome.opening;
          this.pendingCarryOver = unabsorbed;
          return { end: null };
        }
        // Mid-Task the opening itself is the new LLM object's first input — this turn's tool
        // results were folded into the compaction's request — and the Task carries on from the
        // next steps it names; nothing is appended to tell it to. What was queued, during the
        // compaction included, follows it.
        yield* this.openPendingContext();
        const injected = yield* this.deliverInjected();
        return { input: [outcome.opening, ...unabsorbed, ...injected] };
      }
      // The context is kept, with what it is still owed held for the next request. The next
      // trigger compacts again.
      this.pendingCarryOver = outcome.owed;
      if (midTask) {
        // Only the user's stop is an abort; a compaction that could not open the next context
        // has its own `compaction_end` as the terminal record.
        if (outcome.kind === "aborted") {
          yield* this.emitAbort("compaction_interrupted");
          return { end: { kind: "abort", errorCode: "compaction_interrupted" } };
        }
        return { end: { kind: "compaction_failure", errorMessage: outcome.errorMessage } };
      }
      // Task boundary: the final reply has already streamed out. A stop hands control back;
      // a failure falls through, since queued steering may still continue the Task.
      if (outcome.kind === "aborted") return { end: null };
    }

    // The next request's input: what was queued rides alongside this turn's tool outputs, or
    // alone as the continuation input when the turn called no tool. The whole batch is
    // user-side and reaches the provider as one user message, so an injection never puts two
    // user messages next to each other on the wire.
    const injected = yield* this.deliverInjected();
    // No tool call and nothing injected: the Task ends, its final reply already streamed.
    if (!midTask && injected.length === 0) return { end: null };
    // What a boundary compaction that kept the context left owed goes first, so tool results
    // stay contiguous.
    const owed = this.pendingCarryOver;
    this.pendingCarryOver = [];
    const input = [...owed, ...turn.toolOutputs, ...injected];
    return input.length === 0 ? { end: null } : { input };
  }

  // ---------------------------------------------------------------------------
  // Input that arrives while a Task runs
  // ---------------------------------------------------------------------------

  /** Background notices still waiting at the source (a peek; see ContextEngineDeps.backgroundNotices). */
  private pendingNoticeCount(): number {
    return this.deps.backgroundNotices?.pending() ?? 0;
  }

  /** Whether nothing waits to continue the Task: no steering and no background notice. A peek — delivery happens where the next input is assembled. */
  private nothingQueued(): boolean {
    return !this.steering.waiting && this.pendingNoticeCount() === 0;
  }

  /**
   * Drains the queued background-task notices into the stream and the Trace — input the
   * consumer has not seen any other way — and returns them for the next request's input.
   */
  private async *deliverNotices(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const notices = this.deps.backgroundNotices?.drain() ?? [];
    for (const msg of notices) yield* this.emit(msg);
    return notices;
  }

  /**
   * Drains the steering queue into the stream and the Trace as `[user_steering]` user messages
   * and returns them for the next request's input. Steering is real user input that never
   * reached the consumer, unlike a Prompt, and replay attributes it by position to the next
   * turn's input like any other user message.
   */
  private async *deliverSteering(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const messages = await this.steering.take();
    for (const msg of messages) yield* this.emit(msg);
    return messages;
  }

  /** Everything queued for the running Task: the notices first, the user's own words last. */
  private async *deliverInjected(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    return [...(yield* this.deliverNotices()), ...(yield* this.deliverSteering())];
  }

  // ---------------------------------------------------------------------------
  // Compaction and model switches, as a host starts them
  // ---------------------------------------------------------------------------

  /**
   * A user-initiated compaction: the automatic flow without the threshold check (reason
   * `manual`). Only callable at a Task boundary; streams the paired compaction events. A no-op
   * when compaction is not configured or the context has no completed turn — which also keeps
   * two calls in a row from replacing an opening that has not been sent yet with an empty one.
   *
   * Carry-over left by an interruption is dealt with here too: a summarize folds it into the
   * compaction's request, where the structured tool outputs keep their pairing with the
   * committed calls and the flattened text is absorbed; a discard drops the outputs, which pair
   * with the context being dropped, and keeps the self-contained text.
   */
  async *compact(opts?: {
    signal?: AbortSignal | undefined;
    /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
    mode?: CompactionMode;
    /** Approves the calls of the compaction's tool rounds, as `RunOptions.approve` does a turn's; absent denies them all. */
    approve?: ApproveFn | undefined;
    /** The note a hand-off opens the next context with instead of the in-place one (a model switch passes its own). */
    handoff?: AmspRecord | undefined;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    // The manual entry into a compaction, so the settings are re-read here as at a checkpoint.
    await this.refreshCompaction();
    if (!this.compaction || !this.deps.openNextContext) return;
    if (this.sessionTurns === 0) return;
    if ((opts?.mode ?? this.compaction.mode) === "discard") {
      const status = yield* this.discardContext("manual");
      if (status === "completed") {
        this.pendingCarryOver = this.pendingCarryOver.filter(
          (m) => typeOf(m) !== "tool_call_output",
        );
      }
      return status;
    }
    const folded = this.pendingCarryOver;
    this.pendingCarryOver = [];
    const outcome = yield* this.summarizeContext(
      this.compaction,
      "manual",
      folded,
      opts?.signal,
      opts?.approve,
      opts?.handoff,
    );
    if (outcome.kind === "summary" || outcome.kind === "handoff") {
      this.pendingOpening = outcome.opening;
      this.pendingCarryOver = outcome.kind === "handoff" ? outcome.unabsorbed : [];
    } else this.pendingCarryOver = outcome.owed;
    return statusOf(outcome);
  }

  /**
   * A model switch's rotation: closes the running context and opens the next one, in memory.
   * Which model the next context runs on is the opener's business (`openNextContext`, which
   * the Session owns); the engine only closes and opens. Callable at a Task boundary.
   *
   * - A context with completed turns is closed by `compact()`, always in **summarize** mode:
   *   the summary is what the next model continues from. It is an ordinary compaction request
   *   on the running LLM object — the same model, prompt, toolset and parameters, one appended
   *   user turn — so it extends the prefix the provider has cached; `approve` answers its tool
   *   rounds' calls, and `handoff` is what the next context opens with when no summary is had.
   *   Short of `completed`, the context stays as it was.
   * - A context with none has nothing to summarize and is simply replaced: no request and no
   *   event pair. Its pending text rides on in memory. Nothing is written until the next
   *   context is open, so an opener that throws leaves the Trace as it was.
   * - With no compaction configured there is no summary to ask for: given a `handoff`, the
   *   context is handed over with it.
   *
   * The next context's Trace file opens with its first message, like any rotation's: the
   * Session records the switch itself, and asks `opensWith` whether the handoff is what the
   * next context opens with. Returns the terminal status.
   */
  async *switchContext(
    signal?: AbortSignal,
    handoff?: AmspRecord,
    approve?: ApproveFn,
  ): AsyncGenerator<AmspRecord, StopReason> {
    if (this.sessionTurns === 0) return yield* this.replaceContext(this.switchCarry());
    if (!this.compaction) return handoff ? yield* this.handOverContext(handoff) : "fatal";
    const status = yield* this.compact({ signal, mode: "summarize", approve, handoff });
    return status ?? "fatal";
  }

  /**
   * A model switch's rotation for a model that cannot be asked for a summary: nothing is sent and
   * no compaction pair is written. A context with completed turns is replaced by one that opens
   * with `handoff` in the summary's place; one with none is replaced as `switchContext` does.
   */
  async *handOverContext(handoff: AmspRecord): AsyncGenerator<AmspRecord, StopReason> {
    const opening = this.sessionTurns > 0 ? handoff : undefined;
    return yield* this.replaceContext(this.switchCarry(), opening);
  }

  /** A switch carries text alone: tool outputs and images stay with the context left behind. */
  private switchCarry(): AmspRecord[] {
    return this.pendingCarryOver.filter(isText);
  }

  /**
   * Replaces the running context with no compaction span; the next opens with `text` pending,
   * after `handoff` if given: written and sent where a summary would be. Without one, the next
   * context keeps the opening the replaced one had. An opener that throws propagates with
   * nothing written and the context unchanged.
   */
  private async *replaceContext(
    text: AmspRecord[],
    handoff?: AmspRecord,
  ): AsyncGenerator<AmspRecord, StopReason> {
    const next = await this.openNext();
    yield* this.adopt(next, handoff ?? this.trace.openingText);
    this.pendingCarryOver = handoff ? [handoff, ...text] : text;
    return "completed";
  }

  // ---------------------------------------------------------------------------
  // Closing the running context
  // ---------------------------------------------------------------------------

  /**
   * Re-reads the live compaction settings, if the host supplies a provider. Called wherever
   * the engine is about to decide something from them — the post-request checkpoint and the
   * entries into a compaction — so a threshold, turn count, mode or prompt edited on disk
   * applies to the conversation that is running.
   *
   * Only refreshes an existing baseline: a Session with no `compaction` in its deps has no
   * compaction capability, and a provider must not conjure one mid-run. A read that throws
   * keeps the settings in force and warns once — failing the run because a config file was
   * momentarily unreadable is worse than compacting at the previous threshold.
   */
  private async refreshCompaction(): Promise<void> {
    if (!this.compaction || !this.deps.readCompaction) return;
    try {
      this.compaction = await this.deps.readCompaction();
    } catch (err) {
      if (this.compactionReadWarned) return;
      this.compactionReadWarned = true;
      process.stderr.write(
        `[penguin] compaction settings could not be re-read: ${errorMessage(err)}; keeping the settings in force.\n`,
      );
    }
  }

  /** The threshold the running context has reached, with the settings it was read from; null when none is, and always without the compaction capability. */
  private compactionDue(): { reason: CompactionReason; settings: CompactionSettings } | null {
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext) return null;
    const reason = compactionTrigger(settings, {
      contextTokens: this.lastRequestTotal,
      sessionTurns: this.sessionTurns,
    });
    return reason === null ? null : { reason, settings };
  }

  /**
   * Takes a token_usage's figures: the context usage, and the Session series, which is stamped
   * onto the record before it is streamed or written — the LLM reports per-request usage only,
   * on the turn path and the compaction path alike. Returns whether the record is a token_usage.
   */
  private observeUsage(msg: AmspRecord): boolean {
    if (msg.type !== "event_msg") return false;
    const payload = msg.payload as Partial<TokenUsagePayload>;
    if (payload.type !== "token_usage") return false;
    if (payload.request) {
      this.lastRequestTotal = payload.request.total;
      this.sessionTokens = addTokenCounts(this.sessionTokens, payload.request);
      (payload as TokenUsagePayload).session = this.sessionTokens;
    }
    return true;
  }

  /**
   * `discard` compaction: no request is sent and the old context is dropped — the next run's
   * input is the new LLM object's first input, unchanged. Only at a Task boundary (the caller
   * waits while mid-Task).
   */
  private async *discardContext(
    reason: CompactionReason,
  ): AsyncGenerator<AmspRecord, "completed" | "fatal"> {
    yield* this.emitCompactionBegin(reason, "discard");
    const closed = yield* this.closeContext({ reason, mode: "discard" }, null);
    return closed.kind === "failed" ? "fatal" : "completed";
  }

  /**
   * A refused request's answer (see `completeTurn`), whatever the mode says: the context is
   * closed by a span that holds no request and ends `completed` with the provider's error, and
   * the next opens with the hand-off note. Its file is opened here, since the turn goes on.
   */
  private async *handOffContext(
    refusal: LLMOutcome,
  ): AsyncGenerator<AmspRecord, Closed<AmspRecord>> {
    await this.refreshCompaction();
    yield* this.emitCompactionBegin("context", "summarize");
    const closed = yield* this.closeContext(
      { reason: "context", mode: "summarize" },
      {
        kind: "handoff",
        error: {
          errorCode: "rejected",
          ...(refusal.errorMessage !== undefined ? { errorMessage: refusal.errorMessage } : {}),
        },
        template: this.compaction?.handoffNote,
      },
    );
    if (closed.kind === "opened") yield* this.openPendingContext();
    return closed;
  }

  /**
   * `summarize` compaction: the compaction's requests on the old LLM object, with `folded`
   * (this turn's tool results mid-Task, or the carry-over) ahead of the Prompt, then the close.
   * A summary opens the next context; when none is had the next context opens with `handoff`
   * or the hand-off note, and the `compaction_end` carries the error pair saying why. Only a
   * stop, or a next context that cannot be opened, keeps the running one.
   *
   * `settings` are the ones the caller chose the mode from, so the prompt comes from the same
   * read as that decision.
   */
  private async *summarizeContext(
    settings: CompactionSettings,
    reason: CompactionReason,
    folded: AmspRecord[],
    signal?: AbortSignal,
    approve: ApproveFn = async () => "deny",
    handoff?: AmspRecord,
  ): AsyncGenerator<AmspRecord, CompactionOutcome> {
    yield* this.emitCompactionBegin(reason, "summarize");
    const run = yield* summarize(
      {
        host: this.host,
        ladder: this.ladder,
        maxReconnects: this.compactionMaxReconnects,
        gate: this.deps.compactionToolGate,
      },
      settings,
      folded,
      approve,
      signal,
    );
    if (run.end.kind === "aborted") {
      yield* this.emit(
        compactionEnd({
          reason,
          mode: "summarize",
          status: "aborted",
          ...(run.attempts > 0 ? { attempt: run.attempts } : {}),
        }),
      );
      return { kind: "aborted", owed: run.owed };
    }
    const span: CompactionSpan = { reason, mode: "summarize", attempt: run.attempts };
    const closed = yield* this.closeContext(
      span,
      run.end.kind === "summary"
        ? { kind: "summary", summary: run.end.summary }
        : {
            kind: "handoff",
            error: run.end.error,
            note: handoff,
            template: settings.handoffNote,
          },
    );
    if (closed.kind === "failed") {
      return { kind: "failed", owed: run.owed, errorMessage: closed.errorMessage };
    }
    return run.end.kind === "summary"
      ? { kind: "summary", opening: closed.opening }
      : { kind: "handoff", opening: closed.opening, unabsorbed: folded.filter(isText) };
  }

  /**
   * Closes the running context behind a compaction span and opens the next; `how` says what
   * the next one opens with, null for a discard, which opens with nothing. The opener runs
   * first, so the Trace never records a completed compaction for a context that does not exist;
   * then the opening is built, then the span's `compaction_end` is written — a hand-off's
   * carries the opening, so the opening comes first — then the next context is adopted and
   * opens with it. An opener that throws ends the span `fatal` with its message and keeps the
   * context.
   */
  private closeContext(span: CompactionSpan, how: null): AsyncGenerator<AmspRecord, Closed<null>>;
  private closeContext(
    span: CompactionSpan,
    how: Opening,
  ): AsyncGenerator<AmspRecord, Closed<AmspRecord>>;
  private async *closeContext(
    span: CompactionSpan,
    how: Opening | null,
  ): AsyncGenerator<AmspRecord, Closed<AmspRecord | null>> {
    let next: OpenedNext;
    try {
      next = await this.openNext();
    } catch (err) {
      const message = errorMessage(err);
      yield* this.emit(compactionEnd({ ...span, status: "fatal", errorMessage: message }));
      return { kind: "failed", errorMessage: message };
    }
    const end = {
      ...span,
      status: "completed" as const,
      ...(how?.kind === "handoff" ? how.error : {}),
    };
    // The opening names the file being closed: the next one opens only once it is adopted.
    const tracePath = this.trace.currentPath();
    let opening: AmspRecord | null = null;
    let handoff: { text: string; tracePath?: string } | undefined;
    if (how?.kind === "summary") {
      opening = userText(buildContextSummaryText(how.summary, tracePath));
    } else if (how?.kind === "handoff") {
      // The note quotes the error pair of the very end that carries the note: the end is
      // handed to the builder as it stands, then written with the hand-off on it.
      opening = how.note ?? (await this.handoffNote(how.template, tracePath, compactionEnd(end)));
      handoff = { text: textOf(opening), ...(tracePath !== undefined ? { tracePath } : {}) };
    }
    yield* this.emit(compactionEnd({ ...end, ...(handoff ? { handoff } : {}) }));
    yield* this.adopt(next, opening);
    return { kind: "opened", opening };
  }

  /**
   * The hand-off note a context opens with when no summary could be had: the one
   * `deps.buildHandoff` builds from the Trace file, `template` and `closing` — the span's
   * `compaction_end`, not written yet — or, without a builder or when it throws, the bare note,
   * which is pure string work, so this step cannot fail.
   */
  private async handoffNote(
    template: string | undefined,
    tracePath: string | undefined,
    closing: AmspRecord<CompactionEndPayload>,
  ): Promise<AmspRecord> {
    if (this.deps.buildHandoff) {
      try {
        return await this.deps.buildHandoff(template, closing);
      } catch (err) {
        process.stderr.write(
          `[penguin] the compaction hand-off note could not be built: ${errorMessage(err)}; using the bare note.\n`,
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

  /** Calls the opener, holding what it publishes while it opens. Throws what the opener throws. */
  private async openNext(): Promise<OpenedNext> {
    const open = this.deps.openNextContext;
    if (!open) throw new Error("no next context can be opened: openNextContext is not configured");
    const records: AmspRecord[] = [];
    const opened = await open({ emit: (msg) => records.push(msg) });
    return { opened, records };
  }

  /**
   * Makes an opened context the running one, which opens with `opening`: swaps in its LLM
   * object, takes the settings it brought, resets the turn count and the context usage figure,
   * and leaves its Trace file to be opened by its first record — headed by its session_meta
   * and the records its opener published, then `opening`. Those records are streamed here,
   * behind the `compaction_end`, which belongs to the old file.
   */
  private async *adopt(next: OpenedNext, opening: AmspRecord | null): AsyncGenerator<AmspRecord> {
    const { opened, records } = next;
    this.llm = opened.llm;
    if (opened.maxTurns !== undefined) this.maxTurns = opened.maxTurns;
    // The new context's baseline. A `readCompaction` provider re-reads the same file at the
    // next checkpoint and agrees with it; this settles the Session that has no provider, where
    // a rotation is the only way compaction settings change.
    if (opened.compaction) this.compaction = opened.compaction;
    this.sessionTurns = 0;
    this.lastRequestTotal = 0;
    // First-run records no run has written yet describe the context this one replaces: they
    // are dropped with it rather than written into this context's file.
    this.pendingBootstrapRecords = null;
    this.fromCompaction = true;
    this.trace.startContext({ meta: opened.sessionMeta, records }, opening);
    yield* records;
  }

  // ---------------------------------------------------------------------------
  // Records the engine authors
  // ---------------------------------------------------------------------------

  /** Streams a record and writes it to the Trace. */
  private async *emit(msg: AmspRecord): AsyncGenerator<AmspRecord> {
    yield msg;
    await this.trace.write(msg);
  }

  /** The compaction start event: the reason and mode, the context usage and the Session's turn count. */
  private emitCompactionBegin(
    reason: CompactionReason,
    mode: CompactionMode,
  ): AsyncGenerator<AmspRecord> {
    return this.emit(
      compactionBegin({
        reason,
        mode,
        context: this.lastRequestTotal,
        turns: this.sessionTurns,
      }),
    );
  }

  /** A user interruption, or the turn cap: an abort event carrying the machine-readable cause. What is still owed is held as carry-over by the caller; the LLM history is never touched. */
  private emitAbort(
    errorCode: "user_abort" | "backoff_interrupted" | "compaction_interrupted" | "max_turns",
    message?: string,
  ): AsyncGenerator<AmspRecord> {
    return this.emit(abortEvent(errorCode, message));
  }
}
