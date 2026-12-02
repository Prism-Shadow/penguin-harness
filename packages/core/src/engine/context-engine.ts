/**
 * context_engine — orchestrates the ReAct loop.
 *
 * context_engine only handles AMSP records, orchestrating the flow of events between the
 * Human, LLM, and Environment interfaces, and writes every observable action to Trace.
 * The initial version keeps a linear message history.
 *
 * Human is the SDK's input/output boundary: there is no "Human implementation/interface".
 * Input is the Prompt list passed to `run`, plus the abort signal `signal` and the
 * per-tool approval callback `approve` in `RunOptions`; output is the AmspRecord stream
 * produced by `run`.
 *
 * Docs: packages/docs/content/agent-loop.{zh,en}.md (site path /docs/agent-loop) documents
 * the turn lifecycle, carry-over, reconnect and compaction implemented here.
 *
 * Approval is an **in-turn interaction** and tool calls are **async/incremental** (see
 * comment #24):
 *   - A single `run` call automatically runs the entire ReAct loop (no more resuming in batches);
 *   - Each tool_call is emitted as soon as its stream completes → `await approve` → if
 *     allowed, it runs via Environment;
 *   - Execution **does not block** continued consumption of the LLM stream or approval of
 *     the next tool (executions can overlap), but approvals still happen one at a time;
 *   - partial/complete `tool_call_output` is yielded in **completion order**;
 *   - once all tool outputs for the turn are ready, they become the next turn's LLM input;
 *     the Task ends once a turn produces no more tool_call.
 *
 * Implementation note: an internal queue merges "the LLM event stream + N concurrent tool
 * output streams" into a single yield sequence. GenerativeModel is a stateful object
 * (MMSP maintains the history); each turn the engine only hands it the "new" messages:
 * the user Prompt on the first turn, and the previous turn's tool_call_output afterward.
 */
import {
  abortEvent,
  approvalDecision,
  compactionBegin,
  compactionEnd,
  addTokenCounts,
  emptyTokenCounts,
  isCompleteModelMessage,
  isModelMessage,
  isSessionMeta,
  requestBegin,
  requestEnd,
  subagentEvent,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import { hasInputImages, replaceInputImages } from "./rejected-images.js";
import { buildCompactionHandoff } from "./compaction-carry.js";
import {
  attachSyntheticTurnMeta,
  getSyntheticTurnMeta,
  renderSyntheticTurnRecord,
  stripUncommittedThinkingFromRecord,
  type SyntheticTurnAttempt,
  type TurnOriginIdentity,
} from "../llm/wire-projection.js";
import {
  buildContextSummaryText,
  buildTurnAbortedBlock,
  extractSummary,
  stripRequestErrorLines,
  summaryInTags,
  transcribeRequestError,
  transcribeUserInput,
  unwrapSyntheticBlock,
  userSteeringText,
} from "@prismshadow/amsp/markers";
import type {
  ErrorCode,
  ApprovalDecision,
  CompactionMode,
  CompactionReason,
  AmspRecord,
  StopReason,
  TextPayload,
  TextSender,
  TokenCounts,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  RunCutoff,
  ApproveFn,
  PreToolUseFn,
  PreToolUseOutcome,
  UserPromptFn,
  UserPromptOutcome,
  EnvironmentInterface,
  LLMInterface,
  LLMOutcome,
  ThinkingLevelName,
} from "../interfaces/index.js";
import { DEFAULT_MAX_TURN_ATTEMPTS, isInterruptedToolCall } from "../interfaces/llm.js";
import { MergeQueue } from "../internal/merge-queue.js";

/** Trace sink: `write` a complete/event/meta message; `rotate` starts a new file (compaction splits files). */
export interface TraceSink {
  write(msg: AmspRecord): Promise<void>;
  /** Optional: start a new Trace file (index+1), used to record the new model context after compaction. */
  rotate?(): Promise<void>;
  /** Optional: absolute path of the file the next `write` lands in (what stop hooks read the conversation from). */
  currentPath?(): string;
}

/**
 * Resolved context compaction settings (defaults filled in by the composition layer).
 * Docs: /docs/agent-loop § "Compaction".
 */
export interface CompactionSettings {
  /** Context token threshold (uses the most recent token_usage's request.total); <=0 disables it. */
  maxContextLength: number;
  /** Session cumulative turn threshold (counted per LLM Request, across Tasks); <=0 means no limit. */
  maxSessionTurns: number;
  mode: CompactionMode;
  /** Prompt used for summarize compaction. */
  prompt: string;
  /** Replies short of the summary a summarize compaction answers; absent or <= 0: none. */
  maxRounds?: number;
  /**
   * The line sent behind a non-summary reply's tool outputs; `{{ROUNDS_USED}}` and
   * `{{ROUNDS_LEFT}}` are filled when it is sent. Blank: no line.
   */
  reminder?: string;
  /** The hand-off note's template (see ContextEngineDeps.buildHandoff). Blank: the quoted data alone. */
  handoffNote?: string;
}

/** What the gate answers for one call (see ContextEngineDeps.compactionToolGate). */
export type CompactionToolVerdict = { allow: true } | { allow: false; reason: string };

/** Decides which tool calls a compaction tool round may run (see ContextEngineDeps.compactionToolGate). */
export type CompactionToolGate = (toolCall: AmspRecord<ToolCallPayload>) => CompactionToolVerdict;

/**
 * A model context opened by {@link ContextEngineDeps.openNextContext} after a completed compaction:
 * the fresh LLM object, plus what the opener re-read for it — the `session_meta` the rotated
 * Trace file opens with (so that file's head describes the context it records) and the
 * per-context engine settings. Every optional field absent means "the previous context's
 * stays": an opener that could not re-read the Agent State returns the LLM alone.
 */
export interface OpenedContext {
  llm: LLMInterface;
  sessionMeta?: AmspRecord;
  /** Maximum LLM turns per Task in this context; -1 removes the cap. */
  maxTurns?: number;
  /** Compaction settings of this context (thresholds, mode, Prompt). */
  compaction?: CompactionSettings;
  /** Origin identity of this context's model and connection, for per-turn origin tracking. */
  origin?: TurnOriginIdentity;
}

/** What {@link ContextEngineDeps.openNextContext} is called with. */
export interface OpenContextOptions {
  /**
   * Publishes a record the opener produces while opening — the `mcp_connect_begin` /
   * `mcp_connect_end` pair bracketing its MCP connect, and the `tool_list_ready` carrying the
   * context's toolset. The engine holds them until the context is open — a compaction is
   * declared complete only then — and yields them in call order right after the
   * `compaction_end`; it writes them at the head of the rotated Trace file right after the
   * context's `session_meta`, so the new file is self-contained. An opener that emits nothing
   * leaves the previous context's toolset record in place there.
   */
  emit: (msg: AmspRecord) => void;
}

/** How a summarize compaction ended (see summarizeContext): only `completed` replaces it. */
type CompactionResult =
  | {
      status: "completed";
      /** The next context's first input: one user text, carried as a summary is. */
      opening: AmspRecord;
      /** Text input the compaction held and did not absorb (a hand-off absorbs nothing): it rides on behind `opening`. */
      residual: AmspRecord[];
    }
  | {
      status: "aborted" | "fatal";
      /**
       * What the kept context is still owed, which every caller holds as its carry-over (issue
       * #85): the folded input when no compaction response was committed (only a `completed`
       * request commits), else the outputs answering the latest committed response's calls —
       * the folded input then lives in the old LLM object's history and must never be resent,
       * since strict providers reject the duplicates as stale tool_results.
       */
      pending: AmspRecord[];
      /** Why the next context could not be opened (`fatal`). */
      errorMessage?: string;
    };

/**
 * Options for `run`.
 * Docs: /docs/agent-loop § "Inputs and outputs".
 */
export interface RunOptions {
  /** Abort signal (e.g. Ctrl-C). */
  signal?: AbortSignal;
  /** Per-tool approval callback; defaults to denying everything (conservative, to avoid accidental approval when unattended). */
  approve?: ApproveFn;
  /** Pre-tool-use hook consult, called before `approve` for each complete tool_call; its events are recorded on the stream, its decision applied (see {@link PreToolUseFn}). */
  preToolUse?: PreToolUseFn;
  /** User-prompt hook consult, called once with this call's Prompt after it is written and before the first request — never for a call with no new input, which has no Prompt; its records follow the Prompt on the stream and in the Trace, and the user texts among them join the request input (see {@link UserPromptFn}). */
  userPrompt?: UserPromptFn;
}

/**
 * Engine initial state (used for Session resumption): derived by replaying Trace, so the
 * resumed engine behaves the same as before the process
 * exited. Not passed when creating a normal new Session.
 */
export interface EngineInitialState {
  /** Pending input (carry-over): resent alongside new input on the first `run` after resumption (synthetic placeholders exist only in memory, never written to Trace). */
  carryOver?: AmspRecord[];
  /** Canonical unprojected carry-over (before target-specific wire projection), retained for subsequent lossless switches. */
  canonicalCarryOver?: AmspRecord[];
  /** Index-aligned origin model identity for `canonicalCarryOver` (or `carryOver`). */
  canonicalCarryOverOrigins?: (TurnOriginIdentity | undefined)[];
  /** Canonical committed history records retained across lossless switches in this open shard. */
  canonicalHistory?: AmspRecord[];
  /** Index-aligned origin model identity for `canonicalHistory`. */
  canonicalHistoryOrigins?: (TurnOriginIdentity | undefined)[];
  /** Origin identity of the active model context at construction / resumption. */
  initialOrigin?: TurnOriginIdentity;
  /** Summary recovered from a completed summarize compaction: used as the prefix of the next `run` input (merged with the user Prompt). */
  pendingSummary?: AmspRecord;
  /** The summary (or a model switch's handoff) the resumed context opened with, when it is already on the context's own file and no turn has completed since (see ResumeResult.openingSummary). */
  openingSummary?: AmspRecord;
  /** Carried-over Session cumulative turn count. */
  sessionTurns?: number;
  /**
   * The resumed context was opened by a **completed** compaction (the Trace's last record is a
   * completed `compaction_end`), so it is legitimately empty. Restores `fromCompaction`, which
   * is what keeps `compactability()` answering "just compacted" rather than "nothing said yet"
   * after a restart — both have zero turns and are not the same message to a user.
   */
  fromCompaction?: boolean;
  /** Carried-over Session cumulative token counts (the engine resumes its own accumulator from them). */
  sessionTokens?: TokenCounts;
  /** Most recent token_usage's request.total (the context usage figure, keeps compaction threshold checks continuous). */
  lastRequestTotal?: number;
  /** Recovered from a completed compaction: the context is already closed, so rotate the Trace file (index+1, writing session_meta) before the first write. */
  pendingTraceRotation?: boolean;
}

export interface ContextEngineDeps {
  llm: LLMInterface;
  environment: EnvironmentInterface;
  /** Optional Trace writer; the writer is responsible for filtering out streaming partial_* messages. */
  trace?: TraceSink;
  /** Engine initial state (derived by replaying Trace on Session resumption). */
  initialState?: EngineInitialState;
  /** Maximum LLM turns for a single Task in the first context; -1 removes the cap. Omitted means -1 too — the agent-config default and the SDK fallback agree (unlimited). A context `openNextContext` opens may bring its own. */
  maxTurns?: number;
  /**
   * Maximum automatic retries for LLM timeout/reconnect within a single run. Defaults
   * to 5: with the default backoff (2s base, 30s ceiling) that is 2+4+8+16+30 ≈ 60s of
   * total patience — transient provider failures (restarts, rate limits) get a real
   * recovery window instead of five retries burning out in about a second (issue #218).
   */
  maxReconnects?: number;
  /**
   * Absolute ceiling on the attempts a single turn may make, counting every attempt whether
   * or not it received anything. Defaults to `DEFAULT_MAX_TURN_ATTEMPTS`. It only binds once
   * received content has reset the consecutive ladder (`maxReconnects`) at least once, and
   * exists to keep that reset from turning an endpoint that streams a few tokens and drops — or
   * a response that keeps stopping at its output cap, each attempt billed in full — into a long
   * retry loop. The compaction loop does not use it: its requests run on
   * `compactionMaxReconnects` alone.
   */
  maxTurnAttempts?: number;
  /**
   * Exponential backoff base (ms): the wait before reconnect retry N is
   * `base × 2^(N−1)`, capped at `reconnectBackoffMaxMs` (see reconnectDelayMs).
   * Defaults to 2000.
   */
  reconnectBackoffMs?: number;
  /** Ceiling (ms) for a single reconnect backoff wait. Defaults to 30000. */
  reconnectBackoffMaxMs?: number;
  /**
   * Transport-class retries of a summarize compaction's requests, counted across the whole
   * compaction on the turn loop's backoff ladder. Defaults to the shared `maxReconnects`: a
   * compaction request is an ordinary LLM request and deserves the same patience (issue #170).
   */
  compactionMaxReconnects?: number;
  /**
   * Opens a fresh model context after compaction: the new LLM object, plus whatever the
   * opener re-read for the new context — its session_meta and its engine settings (see
   * {@link OpenedContext}) — and, through `opts.emit`, the records it produced while opening
   * (see {@link OpenContextOptions}). May rebuild the toolset and connect MCP servers, hence
   * possibly async and possibly slow; the engine yields the emitted records live meanwhile.
   * Session token continuity is the engine's own bookkeeping — it seeds the returned LLM's
   * `sessionTokens` itself. Context compaction is unavailable if this is not provided.
   */
  openNextContext?: (opts: OpenContextOptions) => OpenedContext | Promise<OpenedContext>;
  /** The first context's compaction settings; only takes effect if provided together with `openNextContext`. A context `openNextContext` opens may bring its own. */
  compaction?: CompactionSettings;
  /**
   * Which tool calls a summarize compaction's tool rounds may run (see
   * CompactionSettings.maxRounds). The engine knows no tool by name: it asks this gate for each
   * call of a round, and a call the gate allows goes on to the approval callback and the
   * Environment exactly as a turn's would; a refused one is answered with a `fatal`
   * `[tool error] <reason>` output (a gate that throws refuses with its message). Absent: every
   * tool call in a compaction response is refused.
   */
  compactionToolGate?: CompactionToolGate;
  /**
   * Builds the hand-off note a compaction opens the next context with when no summary could be
   * had: a user text record the composition layer derives from the Trace file being closed,
   * filling `template` (CompactionSettings.handoffNote) when one is given. Absent or throwing,
   * the engine writes a bare note of its own.
   */
  buildHandoff?: (template?: string) => AmspRecord | Promise<AmspRecord>;
  /**
   * Live compaction settings, re-read at every point the engine consults them for a decision:
   * the post-request checkpoint (threshold and turn count), and the start of a compaction
   * (mode and prompt). This is what takes compaction configuration out of the strict tier —
   * an edit saved to the Agent's config reaches a running Session at its next checkpoint
   * instead of waiting for a rotation.
   *
   * Refreshes an existing baseline; it never creates one. An embedder that supplies only
   * `compaction` keeps today's fixed-per-context behaviour, and one that supplies neither has
   * no compaction at all — so whether compaction is *configured* stays a constant of the
   * Session, which is what `compactability()` may answer synchronously.
   *
   * The provider is expected to be cheap enough to call once per checkpoint (the Agent's caches
   * by the config file's identity on disk). A read that throws leaves the previous settings in
   * force and is logged once: a config file that briefly cannot be read must not end a run.
   */
  readCompaction?: () => CompactionSettings | Promise<CompactionSettings>;
  /**
   * The first context's session_meta message: written at the start of each Trace file a
   * compaction's rotation opens, until an `openNextContext` result brings the meta of the context
   * it opened — from then on that one is written, so every file's head describes its own
   * context.
   */
  sessionMeta?: AmspRecord;
  /**
   * The first context's tool_list_ready event (the resolved toolset). Written once right
   * after the first run's input (following `bootstrapRecords`), and again right after
   * sessionMeta on each Trace file a compaction's rotation opens — until an `openNextContext`
   * emits the records of the context it opened, which take its place there — so every
   * file's tool record stays self-contained. Held here alone; deliberately NOT part of
   * `bootstrapRecords`, so the one message isn't carried twice.
   */
  toolList?: AmspRecord;
  /** Invoked synchronously whenever a `request_end("completed")` commits an LLM request in this context. */
  onRequestCommitted?: (origin: TurnOriginIdentity | undefined) => void;
  /**
   * The first run's mcp_connect begin/end pair (empty without MCP), written once right
   * AFTER that run's input messages — followed by `toolList` — so the connect phase lands
   * inside the new turn in the Trace, after the user's message (their timestamps precede
   * the write; the file stays chronologically consistent because the input message was
   * created before the connect began). Streaming already yielded them live before the
   * engine existed. Present (possibly empty) marks "first-run records still owed". Owed
   * only while the first context runs: when that context is replaced before any run wrote
   * them (a compaction or a model switch on a Session just resumed, whose engine was built
   * outside a run), they are dropped with it — and the first-run write of `toolList` with
   * them — rather than landing behind the next run's input, in the next context's file.
   */
  bootstrapRecords?: AmspRecord[];
  /**
   * Input adapter for a session whose model has no vision: folds image messages into text
   * lines appended to the input's user text. Absent = the model takes images directly. `run`'s
   * Prompt is folded by the caller before it reaches the engine; this hook exists for the one
   * input the engine assembles itself — steering (see `steeringMessages`). A `null` answer
   * leaves the input as it is too: the caller's model can change between contexts (a model
   * switch), and only the caller knows whether the one running now takes images.
   *
   * Expected to settle rather than reject: it runs mid-Task, and Session's binding already
   * degrades a failure into text saying the images were dropped.
   */
  foldInputImages?: (messages: AmspRecord[]) => Promise<AmspRecord[] | null>;
  /**
   * Background-task completion notices (harness user messages the Session queues when a
   * `run_in_background` task settles — see Session's notice queue). Pull seam: the engine
   * drains at every input-assembly point — run start included — yielding each message to the
   * output stream and writing it to Trace (like steering, this text never reached the
   * consumer any other way); `pending` is the boundary peek that keeps a discard/summary
   * from ending the run while notices still wait. This drain IS the steering delivery path:
   * the source builds each message with `delivery: steering` on its block, marking it as
   * injected into an already-started Task rather than a task-starting input (only the host's
   * idle take produces the unstamped form). Absent = no notice source (tests, standalone
   * embedders).
   */
  backgroundNotices?: { drain(): AmspRecord[]; pending(): number };
}

const isImageMessage = (m: AmspRecord): boolean =>
  (m.payload as { type?: string }).type === "image_url";

const isTextMessage = (m: AmspRecord): boolean => (m.payload as { type?: string }).type === "text";

/** Whether a message carries steering of its own — an image, or text that isn't blank. */
const carriesSteering = (m: AmspRecord): boolean => {
  const p = m.payload as { type?: string; text?: string };
  return p.type === "image_url" || (p.type === "text" && (p.text ?? "").trim().length > 0);
};

/** Whether compaction is possible; when not `ok`, `compact()` is a no-op and yields no messages (see ContextEngine.compactability). */
export type CompactAvailability = "ok" | "unsupported" | "empty" | "just_compacted";

/** The context facts the availability rule reads (see `compactAvailability`). */
export interface CompactabilityState {
  /** Whether the compaction capability is configured at all (settings + the new-context LLM factory). */
  configured: boolean;
  /** Completed turns in the **current** context (reset by compaction, restored from Trace on resume). */
  sessionTurns: number;
  /** Whether the current context was opened by a completed compaction rather than by the user. */
  fromCompaction: boolean;
}

/**
 * The compaction-availability rule, stated once.
 *
 * Two callers answer the same question from different vantage points and must not drift apart:
 * a live `ContextEngine` reads its own counters, while a `Session` resumed after a process
 * restart has no engine yet (it is built by the first run's bootstrap) and answers from the
 * state its Trace replay recovered. Duplicating the rule is how "restart the client and it
 * claims there is nothing to compact" happens.
 */
export function compactAvailability(state: CompactabilityState): CompactAvailability {
  if (!state.configured) return "unsupported";
  if (state.sessionTurns > 0) return "ok";
  // Both remaining cases have zero turns and mean completely different things to the user.
  return state.fromCompaction ? "just_compacted" : "empty";
}

/** Result of executing one LLM turn (the return value of runTurn). */
interface TurnResult {
  /** All tool outputs for this turn, reordered to match the original tool_call order (for the next turn's LLM input). */
  toolOutputs: AmspRecord[];
  /** tool_calls issued by the model this turn (in original order, real requests only). */
  toolCalls: AmspRecord<ToolCallPayload>[];
  /** Complete thinking/text segments produced by the model this turn (including partial segments finalized on interruption), for carry-over flattening. */
  assistantSegments: AmspRecord[];
  /** All complete assistant `model_msg` records produced by this turn (`thinking`, `inline_thinking`, `text`, `inline_data`, `tool_call`), in stream order, for canonical committed history tracking. */
  committedOutputs: AmspRecord[];
  /**
   * Whether this attempt received anything at all from the LLM stream. It is what the
   * reconnect loop resets its ladder on: one message is proof the connection was established
   * and the model was producing. Deliberately wider than the collected arrays — a drop
   * mid-tool-call synthesizes a tool_call that is never dispatched and so never reaches
   * `toolCalls`, yet those bytes did arrive.
   */
  receivedContent: boolean;
  /** Terminal state of this turn's LLM request (completed / failed / aborted / timeout / malformed). */
  outcome: LLMOutcome;
  /** The provider refused the request and the refusal is answered by a hand-off (TurnOptions.handOff). */
  handOff: boolean;
}

/** Refusal hand-offs one run may take (see handOffContext); a further refusal ends the run like any fatal request. */
const MAX_REFUSAL_HANDOFFS = 3;

/** One request through the model (see runTurn): a turn's, or — `span` — a compaction's. */
interface TurnOptions {
  approve: ApproveFn;
  preToolUse?: PreToolUseFn | undefined;
  signal?: AbortSignal | undefined;
  /** Attempts before this one, a compaction's rounds not counted: the `request_end` ordinal. */
  attempts: number;
  /** What a failed request's `request_end` announces as `retry_in_ms`: the caller's next wait. */
  retryInMs: (outcome: LLMOutcome, receivedContent: boolean) => number | undefined;
  /** False once no resend is allowed: no wait is announced then. Default true. */
  resend?: boolean;
  /** Answer a `rejected` refusal of an image-free input with a hand-off (see handOffContext). */
  handOff?: boolean;
  /** A compaction's request: calls collected, not run; no turn counted (see streamsInSpan). */
  span?: boolean;
}

/**
 * Delay before reconnect attempt N (1-based): exponential growth from `base` with a hard
 * ceiling `max` — `min(base × 2^(N−1), max)`. With the defaults (2s base, 30s ceiling,
 * 5 reconnects) the ladder is 2s, 4s, 8s, 16s, 30s ≈ 60s of total patience: one shared
 * schedule serves every retryable class. The base is sized for the slow ones — transient
 * provider failures (restarts, rate limits) need seconds, not milliseconds, to
 * recover, and the old 250ms base burned the whole ladder in ~7.75s (issue #218); it also
 * keeps every planned wait at or above the hosts' 2s countdown floor (the Web App's
 * COUNTDOWN_MIN_MS), so no retry ever looks like a silent stall. Transport blips pay at
 * most one visible 2s wait — an acceptable trade for retries the user can see.
 */
export function reconnectDelayMs(base: number, max: number, attempt: number): number {
  return Math.min(base * 2 ** (attempt - 1), max);
}

export class ContextEngine {
  /** Per-context settings: the first context's from the deps, then whatever each opened context brings (see `adoptContext`). */
  private maxTurns: number;
  /** Compaction settings in force. Baseline per context (deps, then each opened context), and re-read from `deps.readCompaction` at every checkpoint in between. */
  private compaction: CompactionSettings | undefined;
  /** Whether a `readCompaction` failure has already been reported; one line per Session, not one per checkpoint. */
  private compactionReadWarned = false;
  private readonly maxReconnects: number;
  private readonly maxTurnAttempts: number;
  private readonly reconnectBackoffMs: number;
  private readonly reconnectBackoffMaxMs: number;
  private readonly compactionMaxReconnects: number;
  /** Interruption cleanup: content to resend generated when the previous run was aborted, held on the engine across runs. */
  private pendingCarryOver: AmspRecord[] = [];
  /** Canonical unprojected carry-over and its origins, preserved across lossless switches. */
  private canonicalCarryOver: AmspRecord[] = [];
  private canonicalCarryOverOrigins: (TurnOriginIdentity | undefined)[] = [];
  /** Canonical committed history and per-record origin identity for this open shard (cleared on compaction). */
  private canonicalHistory: AmspRecord[] = [];
  private canonicalHistoryOrigins: (TurnOriginIdentity | undefined)[] = [];
  /** Origin identity of the currently active model context. */
  private currentOrigin: TurnOriginIdentity | undefined;
  /** Current LLM object; swapped for the one `openNextContext` returns after a successful compaction (a fresh model context). */
  private llm: LLMInterface;
  /**
   * session_meta of the current context, written at the head of the Trace file the deferred
   * rotation opens (see `write`): the first context's at construction, then whatever meta each
   * `openNextContext` result brings — a context that brought none keeps the previous one.
   */
  private contextMeta: AmspRecord | undefined;
  /**
   * The records written right after `contextMeta` at that rotation — the context's toolset
   * record and, when it connected MCP servers, the connect pair before it: the first context's
   * `toolList` at construction, then what each `openNextContext` emitted — a context that emitted
   * nothing keeps the previous records.
   */
  private contextRecords: AmspRecord[];
  /** Session cumulative turn count: counted per LLM Request that produces token_usage, across Tasks; reset to zero after compaction completes. */
  private sessionTurns = 0;
  /** Whether the current context was produced by a compaction (`adoptContext`); this flag becomes meaningless once a new completed turn occurs. */
  private fromCompaction = false;
  /**
   * The Session's thinking-level pin — the soft-limited runtime parameter as engine-owned
   * state: `setThinkingLevel` (fed by the `Session.thinkingLevel` setter) moves it mid-context.
   * Undefined = no pin: the LLM object's construction default (the context's opening base)
   * applies. Each request — a turn and a compaction alike — goes out at the effective level
   * (`effectiveThinkingLevel`: this pin, else that default), and its `request_begin` records it.
   */
  private thinkingLevel?: ThinkingLevelName;
  /** Most recent token_usage's request.total, i.e. the current context usage figure. */
  private lastRequestTotal = 0;
  /** The Session-cumulative token series — engine-owned: accumulated from each token_usage's request counts and stamped onto the message before it is yielded or written (the LLM's lifetime is one context; the engine's is the Session). */
  private lastSessionTokens: TokenCounts = emptyTokenCounts();
  /** Summary produced by a Task-boundary compaction: used as the prefix of the next `run` input (merged with the next user Prompt). */
  private pendingSummary: AmspRecord | null = null;
  /**
   * The summary (or a model switch's handoff) the running context opened with, until a turn
   * completes on it: the only record of the conversation before the rotation. The rotation that
   * opens the context's file writes it at the head, after the meta and the opener's records —
   * the one place a context's opening is written — so a model switch away from a context that
   * never answered carries it to the next file's head.
   */
  private openingSummary: AmspRecord | null = null;
  /** Bootstrap records still owed to the Trace (written after the first run's input); see ContextEngineDeps.bootstrapRecords. */
  private pendingBootstrapRecords: AmspRecord[] | null = null;
  /**
   * Set to true once a compaction or a model switch completes: Trace rotation is deferred until
   * the next message that needs writing (see `write`) — so that if no further messages follow,
   * we don't create a file holding only the context's head. There is no exception. Whoever opens
   * the file streams its session_meta (see `openPendingContext`), and the rotation writes the
   * head, the text the context opens with included (see `rotateIfPending`).
   */
  private pendingTraceRotation = false;
  /**
   * Steering queue: user messages sent mid-run (`steer`). Drained at every next-input
   * assembly — after each turn (delivered as standalone `[user_steering]` user messages
   * alongside that turn's tool outputs, or alone as the continuation input when the turn
   * produced no tool calls) and after a completed mid-run compaction (so steering that
   * arrived during the compaction request is delivered, never swallowed). Only accepts
   * entries while a run is in flight; the queue is discarded **only when the run exits**
   * — abort, LLM failure, or a plain race with completion (the abort event / task end
   * already hands control back to the user, and silently replaying stale steering into a
   * later Task would be more surprising than losing it; hosts get `steer() === false`
   * after that point and fall back to a normal task).
   */
  private steeringQueue: AmspRecord[][] = [];
  /** Whether a `run` is currently in flight (gates `steer`; compaction does not count). */
  private taskRunning = false;

  /** Whether a `run` is in flight (the Session's notice routing keys on this: a running task delivers notices at the next boundary; an idle one goes through the host). */
  get isTaskRunning(): boolean {
    return this.taskRunning;
  }

  /**
   * Whether a run with no new input would still send something: the carry-over a failed or
   * interrupted run left behind, or a Task-boundary compaction's summary waiting to lead the
   * next request. A host's Retry of a failed or interrupted run is exactly such a run, so this
   * is what it checks before starting one.
   */
  hasPendingInput(): boolean {
    return this.pendingCarryOver.length > 0 || this.pendingSummary !== null;
  }

  /** Background notices still waiting at the source (boundary peek; see ContextEngineDeps.backgroundNotices). */
  private pendingNoticeCount(): number {
    return this.deps.backgroundNotices?.pending() ?? 0;
  }

  /**
   * Drains queued background-task notices into the stream: each is yielded and written to
   * Trace (mid-run input the consumer has never seen, same rationale as deliverSteering),
   * and returned for the caller to append to the next request input. Delivered BEFORE
   * steering at every assembly point — the user's own words come last.
   */
  private async *deliverBackgroundNotices(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    const messages = this.deps.backgroundNotices?.drain() ?? [];
    for (const msg of messages) {
      yield msg;
      await this.write(msg);
    }
    return messages;
  }

  constructor(private readonly deps: ContextEngineDeps) {
    this.pendingBootstrapRecords = deps.bootstrapRecords ?? null;
    this.maxTurns = deps.maxTurns ?? -1;
    this.maxReconnects = deps.maxReconnects ?? 5;
    this.maxTurnAttempts = deps.maxTurnAttempts ?? DEFAULT_MAX_TURN_ATTEMPTS;
    this.reconnectBackoffMs = deps.reconnectBackoffMs ?? 2000;
    this.reconnectBackoffMaxMs = deps.reconnectBackoffMaxMs ?? 30_000;
    this.compactionMaxReconnects = deps.compactionMaxReconnects ?? this.maxReconnects;
    this.compaction = deps.compaction;
    this.llm = deps.llm;
    this.contextMeta = deps.sessionMeta;
    this.contextRecords = deps.toolList ? [deps.toolList] : [];
    const metaPayload = deps.sessionMeta?.payload as
      { provider?: string; model_id?: string; system_prompt?: string } | undefined;
    this.currentOrigin =
      deps.initialState?.initialOrigin ??
      (metaPayload &&
      typeof metaPayload.provider === "string" &&
      typeof metaPayload.model_id === "string"
        ? {
            provider: metaPayload.provider,
            modelId: metaPayload.model_id,
            ...(typeof metaPayload.system_prompt === "string"
              ? { systemPrompt: metaPayload.system_prompt }
              : {}),
          }
        : undefined);
    // Session resumption: apply the initial state derived from replay.
    const init = deps.initialState;
    if (init) {
      this.pendingCarryOver = init.carryOver ?? [];
      this.canonicalCarryOver = init.canonicalCarryOver ?? [...this.pendingCarryOver];
      this.canonicalCarryOverOrigins =
        init.canonicalCarryOverOrigins ?? this.canonicalCarryOver.map(() => this.currentOrigin);
      this.canonicalHistory = init.canonicalHistory ? [...init.canonicalHistory] : [];
      this.canonicalHistoryOrigins = init.canonicalHistoryOrigins
        ? [...init.canonicalHistoryOrigins]
        : this.canonicalHistory.map(() => this.currentOrigin);
      this.pendingSummary = init.pendingSummary ?? null;
      // A resumed context that has not completed a turn still opens with its summary: the one
      // already on its own file, or the one a closed file left pending.
      this.openingSummary = init.openingSummary ?? this.pendingSummary;
      this.sessionTurns = init.sessionTurns ?? 0;
      this.fromCompaction = init.fromCompaction ?? false;
      this.lastSessionTokens = init.sessionTokens ?? emptyTokenCounts();
      this.lastRequestTotal = init.lastRequestTotal ?? 0;
      this.pendingTraceRotation = init.pendingTraceRotation ?? false;
    }
  }

  /** Sets both wire `pendingCarryOver` and canonical unprojected carry-over together. */
  private setCarryOver(
    records: AmspRecord[],
    canonical?: { records: AmspRecord[]; origins: (TurnOriginIdentity | undefined)[] },
  ): void {
    this.pendingCarryOver = records;
    this.canonicalCarryOver = canonical ? [...canonical.records] : [...records];
    this.canonicalCarryOverOrigins = canonical
      ? [...canonical.origins]
      : records.map(() => this.currentOrigin);
  }

  /** Updates the active model context's origin identity (e.g. once connection capabilities resolve). */
  setCurrentOrigin(origin: TurnOriginIdentity): void {
    this.currentOrigin = origin;
  }

  /** Read-only snapshot of active context state used to stage and budget-check a model switch. */
  snapshotForSwitch(extraPendingInput: readonly AmspRecord[] = []): {
    history: readonly AmspRecord[];
    historyOrigins: readonly (TurnOriginIdentity | undefined)[];
    carryOver: AmspRecord[];
    carryOverOrigins: (TurnOriginIdentity | undefined)[];
    pendingSummary: AmspRecord | null;
    lastRequestTotal: number;
    sessionTurns: number;
    fromCompaction: boolean;
    pendingTraceRotation: boolean;
  } {
    const extraOrigins = extraPendingInput.map(() => this.currentOrigin);
    return {
      history: this.canonicalHistory,
      historyOrigins: this.canonicalHistoryOrigins,
      carryOver: [...this.canonicalCarryOver, ...extraPendingInput],
      carryOverOrigins: [...this.canonicalCarryOverOrigins, ...extraOrigins],
      pendingSummary: this.pendingSummary,
      lastRequestTotal: this.lastRequestTotal,
      sessionTurns: this.sessionTurns,
      fromCompaction: this.fromCompaction,
      pendingTraceRotation: this.pendingTraceRotation,
    };
  }

  /**
   * Swaps the active LLM and context settings in place for a lossless `"preserve"` switch without
   * rotating Trace shards, resetting `sessionTurns`, or discarding canonical committed history.
   */
  adoptPreservedContext(
    opened: OpenedContext,
    projectedCarryOver: AmspRecord[],
    extraPendingInput: readonly AmspRecord[] = [],
  ): void {
    this.llm = opened.llm;
    if (opened.sessionMeta) this.contextMeta = opened.sessionMeta;
    if (opened.maxTurns !== undefined) this.maxTurns = opened.maxTurns;
    if (opened.compaction) this.compaction = opened.compaction;
    if (extraPendingInput.length > 0) {
      this.canonicalCarryOver = [...this.canonicalCarryOver, ...extraPendingInput];
      this.canonicalCarryOverOrigins = [
        ...this.canonicalCarryOverOrigins,
        ...extraPendingInput.map(() => this.currentOrigin),
      ];
    }
    this.pendingCarryOver = projectedCarryOver;
    this.pendingBootstrapRecords = null;
    if (opened.origin) {
      this.currentOrigin = opened.origin;
    } else if (opened.sessionMeta) {
      const p = opened.sessionMeta.payload as {
        provider?: string;
        model_id?: string;
        system_prompt?: string;
      };
      if (typeof p.provider === "string" && typeof p.model_id === "string") {
        this.currentOrigin = {
          provider: p.provider,
          modelId: p.model_id,
          ...(typeof p.system_prompt === "string" ? { systemPrompt: p.system_prompt } : {}),
        };
      }
    }
  }

  /** Moves the Session's thinking level mid-context (see the `thinkingLevel` field); applies from the next request, turn or compaction. */
  setThinkingLevel(level: ThinkingLevelName): void {
    this.thinkingLevel = level;
  }

  /**
   * The level the next request goes out at: the pin, else the LLM object's construction
   * default. Resolved here, once per request, so the value written on `request_begin` is the
   * value handed to the LLM; undefined when neither exists (no level is sent).
   */
  private effectiveThinkingLevel(): ThinkingLevelName | undefined {
    return this.thinkingLevel ?? this.llm.defaultThinkingLevel;
  }

  /**
   * Runs a Task to completion, streaming out AmspRecord. `newMessages` is this call's
   * Prompt (only the newly added input, not the full history — history is maintained by the
   * stateful GenerativeModel); `opts.signal` is the abort signal, `opts.approve` is the
   * per-tool approval callback. An empty `newMessages` sends only what is held (see
   * `hasPendingInput`) — a Retry of a failed or interrupted run — and returns null at once
   * when nothing is.
   * Docs: /docs/agent-loop § "The loop at a glance".
   */
  async *run(
    newMessages: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    // Steering window: only while this generator is being driven. The finally also covers
    // abort/failure exits — anything still queued is discarded (see steeringQueue).
    this.taskRunning = true;
    try {
      // The return value says how the run ended (yield* propagates it): null = ran to
      // completion; a RunCutoff = ended early, with the terminal record's error pair.
      return yield* this.runToCompletion(newMessages, opts);
    } finally {
      this.taskRunning = false;
      this.steeringQueue = [];
    }
  }

  /**
   * Queues a steering message for the running Task: it is delivered with the next request
   * input as a standalone `[user_steering]` user message — alongside that turn's tool
   * outputs, or alone as the continuation input when the turn produced no tool calls.
   * `input` is an AmspRecord list, the shape `run` takes a Prompt in: its user text becomes
   * the block's body and its images ride behind that text, exactly as a Prompt carries them;
   * on a model without vision they are folded into path lines at delivery (see
   * deliverSteering). Returns false when no Task is running (the host should then submit the
   * message as a normal task instead).
   *
   * An input with neither text nor images queues nothing and still returns true: `false` is
   * specifically "send this as a normal task", which would be the wrong advice for an empty
   * one. Every host guards against this already; the check is here so an empty
   * `[user_steering]` block can't reach the model through a host that forgets.
   */
  steer(input: AmspRecord[]): boolean {
    if (!this.taskRunning) return false;
    if (!input.some(carriesSteering)) return true;
    this.steeringQueue.push(input);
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
    const i = this.steeringQueue.indexOf(input);
    if (i < 0) return false;
    this.steeringQueue.splice(i, 1);
    return true;
  }

  /**
   * Drains the steering queue into standalone `[user_steering]` user messages (one per
   * queued entry, in arrival order, each followed by its images), yielding every message to
   * the output stream and writing it to Trace — steering is real user input: unlike a normal
   * Prompt (which the render layer already holds locally) this text never reached the
   * consumer, and replay attributes it positionally to the next turn's input like any other
   * user message. Returns the messages for the caller to append to the next request input;
   * an empty queue is a no-op.
   */
  private async *deliverSteering(): AsyncGenerator<AmspRecord, AmspRecord[]> {
    if (this.steeringQueue.length === 0) return [];
    const drained = this.steeringQueue;
    this.steeringQueue = [];
    const messages: AmspRecord[] = [];
    for (const input of drained) messages.push(...(await this.steeringMessages(input)));
    for (const msg of messages) {
      yield msg;
      await this.write(msg);
    }
    return messages;
  }

  /**
   * One queued steering input -> the messages carrying it: its user text collected into the
   * `[user_steering]`-wrapped message, followed by everything else it held — the images, on a
   * vision model. That is the shape a Prompt uses, so every consumer down the line — LLM
   * client, Trace, replay — already knows it.
   *
   * When `deps.foldInputImages` is given, the input goes through it **before** the wrapping so
   * the images land inside the block: `parseUserSteeringText` only recognizes a text that is
   * exactly one block, and anything appended after the closing tag would cost the message its
   * steering identity — every render layer would read it as a new Task.
   */
  private async steeringMessages(input: AmspRecord[]): Promise<AmspRecord[]> {
    // No images, no fold: an image-free steering message is the same message either way.
    const folded = input.some(isImageMessage) ? await this.deps.foldInputImages?.(input) : null;
    const messages = folded ?? input;
    const texts: string[] = [];
    // The delivered [user_steering] message keeps the queued input's sender: a parent agent
    // steering its child (input_subagent) records as "parent_agent" in the child's Trace,
    // while human steering keeps the field absent — origin stays a structural fact.
    let sender: TextSender | undefined;
    const rest: AmspRecord[] = [];
    for (const msg of messages) {
      const p = msg.payload as { type?: string; role?: string; text?: string; sender?: TextSender };
      if (p.type === "text" && p.role === "user") {
        texts.push(p.text ?? "");
        sender ??= p.sender;
      } else rest.push(msg);
    }
    // `foldInputImages` is public API, so a third-party adapter can return something else, and
    // both ways it can break lose the picture: an image that survived the fold goes to the one
    // model known to refuse it, and no text at all means the images were dropped rather than
    // written down as paths. Name the contract instead of delivering a steering message that
    // lost what it was sent to carry.
    if (folded && (rest.some(isImageMessage) || texts.length === 0)) {
      throw new Error("foldInputImages must return the input's images folded into a user text.");
    }
    return [userText(userSteeringText(texts.join("\n\n")), sender), ...rest];
  }

  /** The actual Task loop behind `run` (split out so run's finally can close the steering window on every exit path). */
  private async *runToCompletion(
    newMessages: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    const signal = opts?.signal;
    // Default approval policy: deny (conservative). CLI/Web will inject a real callback (interactive or permission-mode based).
    const approve: ApproveFn = opts?.approve ?? (async () => "deny");
    const preToolUse = opts?.preToolUse;

    // Merge the Task-boundary compaction summary (the new context's first input, merged with
    // this Prompt), the carry-over left over from the last interruption, and this call's new
    // input, to form this Request's input.
    const summary = this.pendingSummary;
    this.pendingSummary = null;
    const carryOver = this.pendingCarryOver;
    const canonicalCarry = this.canonicalCarryOver.length > 0 ? this.canonicalCarryOver : carryOver;
    const canonicalCarryOrigins =
      this.canonicalCarryOverOrigins.length === canonicalCarry.length
        ? this.canonicalCarryOverOrigins
        : canonicalCarry.map(() => this.currentOrigin);
    this.pendingCarryOver = [];
    this.canonicalCarryOver = [];
    this.canonicalCarryOverOrigins = [];
    const prefix = summary ? [summary, ...carryOver] : carryOver;
    let input = prefix.length ? [...prefix, ...newMessages] : newMessages;
    let canonicalFirstInput: AmspRecord[] = [
      ...(summary ? [summary] : []),
      ...canonicalCarry,
      ...newMessages,
    ];
    let canonicalFirstOrigins: (TurnOriginIdentity | undefined)[] = [
      ...(summary ? [this.currentOrigin] : []),
      ...canonicalCarryOrigins,
      ...newMessages.map(() => this.currentOrigin),
    ];
    // A run with no Prompt of its own (a host's Retry of a failed or interrupted run) sends what
    // is held. With nothing held either — no summary, no carry-over, no background notice to
    // ride the first request — there is no request to make: end here, before anything is
    // written, rather than send the provider an empty input. Hosts ask `hasPendingInput` first;
    // this is the backstop.
    if (input.length === 0 && this.pendingNoticeCount() === 0) return null;

    // Input is written to Trace (Prompt record, incl. audit trail) but not replayed to
    // the render layer. carry-over is not written to Trace: real messages (tool outputs etc.)
    // are already written when produced; synthetic content (flatten text, backfilled
    // placeholders) is **sent to the model only, never persisted** — Trace records only real
    // messages, and resumption replay best-effort reconstructs from original messages.
    // Exception: the compaction summary, which is the new
    // context's first input record: the rotation writes it at the new file's head.
    // The first write after a compaction or a switch opens the new context's file: its
    // session_meta streams here, ahead of the input the host echoes, in the order the Trace
    // has them.
    yield* this.openPendingContext();
    for (const msg of newMessages) await this.write(msg);
    // User-prompt hooks (RunOptions.userPrompt, wired by the Session from the Agent's
    // installed hook packages): consulted once per Prompt, here, so what they answer lands
    // right behind the user's message — on the stream, in the Trace and in the request
    // input alike. A throw collapses to nothing to add: a broken hook must not cost the
    // user their Prompt. A call with no new input has no Prompt to consult on: a retry
    // resends a turn whose own Prompt was consulted when it was first sent.
    if (opts?.userPrompt && newMessages.length > 0 && !signal?.aborted) {
      let expanded: UserPromptOutcome | null = null;
      try {
        expanded = await opts.userPrompt(newMessages, signal);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`[penguin] userPrompt consult threw: ${message}; ignoring.\n`);
      }
      const contexts: AmspRecord[] = [];
      for (const record of expanded?.records ?? []) {
        yield record;
        await this.write(record);
        if (isModelMessage(record)) contexts.push(record);
      }
      if (contexts.length > 0) {
        input = [...input, ...contexts];
        canonicalFirstInput = [...canonicalFirstInput, ...contexts];
        canonicalFirstOrigins = [
          ...canonicalFirstOrigins,
          ...contexts.map(() => this.currentOrigin),
        ];
      }
    }
    if (this.pendingBootstrapRecords) {
      // First run only: the connect pair, then the toolset record, follow the input into
      // the Trace (see ContextEngineDeps.bootstrapRecords for the ordering rationale).
      for (const msg of this.pendingBootstrapRecords) await this.write(msg);
      this.pendingBootstrapRecords = null;
      if (this.deps.toolList) await this.write(this.deps.toolList);
    }

    if (signal?.aborted) {
      // Aborted before the Request was issued: the input is held **as-is** as carry-over
      // (trailing-input semantics: input the Request never got to send is kept unchanged)
      // — not flattened, so replay matches in-process behavior and
      // multimodal input isn't lost. The message is already written to Trace, so it won't be
      // rewritten on the next send.
      this.setCarryOver(input, { records: canonicalFirstInput, origins: canonicalFirstOrigins });
      yield* this.emitAbort("user_abort");
      return { kind: "abort", errorCode: "user_abort" };
    }

    let turnCount = 0;
    // Refusals of this run answered by a hand-off (at most MAX_REFUSAL_HANDOFFS).
    let handoffs = 0;
    // Each turn's LLM input: the first turn is the Prompt, later turns are the previous turn's
    // tool outputs. Background notices that arrived while the session sat idle (and were not
    // taken by the host as their own task input) ride the first request, behind the Prompt.
    let nextInput: AmspRecord[] = input;
    const startNotices = yield* this.deliverBackgroundNotices();
    if (startNotices.length > 0) {
      nextInput = [...nextInput, ...startNotices];
      canonicalFirstInput = [...canonicalFirstInput, ...startNotices];
      canonicalFirstOrigins = [
        ...canonicalFirstOrigins,
        ...startNotices.map(() => this.currentOrigin),
      ];
    }
    let canonicalNextInput: AmspRecord[] = canonicalFirstInput;
    let canonicalNextOrigins: (TurnOriginIdentity | undefined)[] = canonicalFirstOrigins;

    for (;;) {
      // max_turns guard: end the Task with an abort coded max_turns once exceeded. A
      // non-positive cap (-1 per the config contract "must be > 0 or -1") disables the guard —
      // same convention as maxSessionTurns in shouldCompact (issue #55: -1 used to trip
      // `0 >= -1` and stop before the first turn).
      if (this.maxTurns > 0 && turnCount >= this.maxTurns) {
        // This turn's pending input (usually the previous turn's tool outputs) was never
        // submitted to the LLM: hold it as carry-over, to be resent merged with new input on
        // the next `run` (same as interruption-cleanup case A) — the previous turn's assistant
        // tool_call has already been committed by MMSP, so discarding its paired output and
        // sending a fresh message would be rejected by the provider as an unanswered tool_use
        // (400, see issue #33).
        this.setCarryOver(nextInput, {
          records: canonicalNextInput,
          origins: canonicalNextOrigins,
        });
        const errorMessage = `reached max turns (${this.maxTurns})`;
        yield* this.emitAbort("max_turns", errorMessage);
        return { kind: "max_turns", errorCode: "max_turns", errorMessage };
      }
      turnCount += 1;

      // This turn's input. The safety invariant behind resending it: **no retryable attempt
      // is ever committed to MMSP's history**. MMSP appends a turn to `_history` only
      // after its stream has been consumed to the end and validated, so every abnormal exit —
      // whether the stream was cut, the payload failed to parse, or the request was rejected
      // outright — leaves history untouched.
      // Nothing can therefore be duplicated or left as an unanswered tool_use by a reconnect;
      // that is what makes it safe to resend this turn's input unchanged, appending a
      // `[turn_retried]` block carrying what the failed attempt already produced — the model
      // continues from there instead of re-running tools; the tag is distinct from the
      // user-interruption `[turn_aborted]`. (The one attempt MMSP does record — a fully
      // delivered response whose finish reason was not a normal one — is taken back out of its
      // history by GenerativeModel before it returns `retryable`, so it holds the same way.)
      const failedTurns: TurnResult[] = [];
      let attemptInput = nextInput;
      let canonicalAttemptInput = canonicalNextInput;
      let canonicalAttemptOrigins = canonicalNextOrigins;
      // Two counters, because the ladder and the ceiling answer different questions:
      // `attempts` is every attempt this turn has made, `consecutive` only the tail that
      // received nothing. Both live and die with the turn.
      let attempts = 0;
      let consecutive = 0;
      let turn: TurnResult;

      for (;;) {
        // Both LLM and Environment handle errors internally and guarantee a complete, closed
        // output with no thrown exceptions; the engine doesn't handle exceptions —
        // it decides retry/resend purely from `outcome`. The retry count so far is threaded
        // in so the turn's request_end can announce the planned backoff (retry_in_ms) —
        // the counter lives in this loop while the event is built inside the turn.
        // A refusal hands off only on a context the provider has accepted a request on (never
        // twice in a row), with a next context to open, within this run's allowance.
        const resend = attempts + 1 < this.maxTurnAttempts;
        turn = yield* this.runTurn(attemptInput, {
          approve,
          preToolUse,
          signal,
          attempts,
          resend,
          handOff:
            this.sessionTurns > 0 &&
            this.compaction !== undefined &&
            this.deps.openNextContext !== undefined &&
            handoffs < MAX_REFUSAL_HANDOFFS &&
            resend,
          retryInMs: (outcome, received) =>
            outcome.status === "retryable"
              ? this.retryDelayMs((received ? 0 : consecutive) + 1, this.maxReconnects)
              : undefined,
        });
        attempts += 1;

        // Completed LLM request: MMSP and Trace (`request_end("completed")`) have already
        // committed this attempt's input + assistant outputs. Commit them to canonical history
        // immediately — BEFORE checking whether `signal` fired during concurrent tool execution!
        if (turn.outcome.status === "completed") {
          this.canonicalHistory.push(...canonicalAttemptInput, ...turn.committedOutputs);
          this.canonicalHistoryOrigins.push(
            ...canonicalAttemptOrigins,
            ...turn.committedOutputs.map(() => this.currentOrigin),
          );
          this.deps.onRequestCommitted?.(this.currentOrigin);
          if (signal?.aborted) {
            this.setCarryOver(this.buildCarryOver(attemptInput, turn));
            yield* this.emitAbort("user_abort");
            return { kind: "abort", errorCode: "user_abort" };
          }
          break;
        }

        // User interruption while the LLM stream itself was still open (`outcome !== "completed"`).
        if (signal?.aborted || turn.outcome.status === "aborted") {
          this.setCarryOver(
            this.buildCarryOver(attemptInput, turn),
            this.buildCanonicalCarryOver(canonicalAttemptInput, canonicalAttemptOrigins, turn),
          );
          yield* this.emitAbort("user_abort");
          return { kind: "abort", errorCode: "user_abort" };
        }
        // `fatal` stops the run: a definitive provider rejection, a dead credential, or a
        // deterministic client-side rejection — the identical request can never succeed, so
        // the ladder would only delay the actionable message the outcome already carries.
        // No abort event: abort marks a user interruption, and the already-written
        // request_end (status `fatal`, `error_message`, no `retry_in_ms`) is the terminal
        // record frontends and observability read.
        if (turn.outcome.status === "fatal") {
          this.setCarryOver(
            this.buildCarryOver(attemptInput, turn),
            this.buildCanonicalCarryOver(canonicalAttemptInput, canonicalAttemptOrigins, turn),
          );
          return {
            kind: "llm_failure",
            ...(turn.outcome.errorCode !== undefined ? { errorCode: turn.outcome.errorCode } : {}),
            ...(turn.outcome.errorMessage !== undefined
              ? { errorMessage: turn.outcome.errorMessage }
              : {}),
          };
        }

        // The provider refused the request as sent on a context it accepted requests on: what
        // grew since — the history or this input — is refused, and would be on every later
        // run. The context is closed with no request and the next opens with the hand-off
        // note; the turn is sent again behind it, its text alone (tool outputs pair with calls
        // of the closed context, and the note quotes the last turn's). The same turn: the turn
        // cap is unaffected, the ceiling keeps counting, the retry ledger and the ladder restart.
        if (turn.handOff) {
          const handed = yield* this.handOffContext(turn.outcome);
          if ("errorMessage" in handed) {
            this.setCarryOver(
              this.buildCarryOver(attemptInput, turn),
              this.buildCanonicalCarryOver(canonicalAttemptInput, canonicalAttemptOrigins, turn),
            );
            return { kind: "compaction_failure", errorMessage: handed.errorMessage };
          }
          handoffs += 1;
          nextInput = [handed.opening, ...nextInput.filter(isTextMessage)];
          canonicalNextInput = [handed.opening, ...canonicalNextInput.filter(isTextMessage)];
          canonicalNextOrigins = canonicalNextInput.map(() => this.currentOrigin);
          attemptInput = nextInput;
          canonicalAttemptInput = canonicalNextInput;
          canonicalAttemptOrigins = canonicalNextOrigins;
          failedTurns.length = 0;
          consecutive = 0;
          continue;
        }

        // An image rejection is the one fatal outcome that retries: runTurn turned a provider
        // 4xx `retryable` because this input holds images (checked again here, so an LLM that
        // reports the code as retryable itself, with nothing to strip, takes the ordinary
        // ladder below). The provider refused a request the engine can change, so the retry
        // is not the identical request repeated: every image in the turn's input becomes the
        // fixed note that tells the model the picture was dropped, and the provider's text
        // reaches it through the `[request_error]` line of the retry block, like every other
        // retried failure's. The stripped input replaces the turn's input from here on, not
        // just this attempt's — an interruption, a later failure or an exhausted budget builds
        // its carry-over from it, and resending the image would only be refused again. Nothing
        // transient is being waited out, so there is no backoff and no rung on the ladder; the
        // ceiling still counts the attempt. A second rejection finds no image left and ends
        // the run through the fatal path above.
        if (
          turn.outcome.status === "retryable" &&
          turn.outcome.errorCode === "image_rejected" &&
          hasInputImages(nextInput)
        ) {
          nextInput = replaceInputImages(nextInput);
          canonicalNextInput = replaceInputImages(canonicalNextInput);
          failedTurns.push(turn);
          const retried = this.buildRetriedBlockRecord(failedTurns);
          attemptInput = retried ? [...nextInput, retried] : nextInput;
          canonicalAttemptInput = retried ? [...canonicalNextInput, retried] : canonicalNextInput;
          canonicalAttemptOrigins = retried
            ? [...canonicalNextOrigins, this.currentOrigin]
            : canonicalNextOrigins;
          if (attempts >= this.maxTurnAttempts) {
            this.setCarryOver(attemptInput, {
              records: canonicalAttemptInput,
              origins: canonicalAttemptOrigins,
            });
            return {
              kind: "llm_failure",
              errorCode: "image_rejected",
              ...(turn.outcome.errorMessage !== undefined
                ? { errorMessage: turn.outcome.errorMessage }
                : {}),
            };
          }
          continue;
        }

        // `retryable` remains: reconnect automatically within the same run.
        failedTurns.push(turn);
        const retried = this.buildRetriedBlockRecord(failedTurns);
        attemptInput = retried ? [...nextInput, retried] : nextInput;
        canonicalAttemptInput = retried ? [...canonicalNextInput, retried] : canonicalNextInput;
        canonicalAttemptOrigins = retried
          ? [...canonicalNextOrigins, this.currentOrigin]
          : canonicalNextOrigins;
        if (turn.receivedContent) consecutive = 0;
        if (consecutive >= this.maxReconnects || attempts >= this.maxTurnAttempts) {
          this.setCarryOver(attemptInput, {
            records: canonicalAttemptInput,
            origins: canonicalAttemptOrigins,
          });
          return {
            kind: "llm_failure",
            ...(turn.outcome.errorCode !== undefined ? { errorCode: turn.outcome.errorCode } : {}),
            ...(turn.outcome.errorMessage !== undefined
              ? { errorMessage: turn.outcome.errorMessage }
              : {}),
          };
        }
        consecutive += 1;
        if (!(await this.backoff(consecutive, signal))) {
          this.setCarryOver(attemptInput, {
            records: canonicalAttemptInput,
            origins: canonicalAttemptOrigins,
          });
          yield* this.emitAbort("backoff_interrupted");
          return { kind: "abort", errorCode: "backoff_interrupted" };
        }
      }

      // Compaction checkpoint: after every LLM Request produces token_usage. This also
      // applies mid-Task — when runTurn returns, all of this turn's
      // tool results are ready and paired with their tool_call.
      const midTask = turn.toolOutputs.length > 0;
      // The checkpoint is where compaction configuration is consulted, so it is where it is
      // re-read: the threshold and turn count `compactionTrigger` compares against, and the
      // `mode` picked from the same settings immediately below, are the values on disk right
      // now rather than the ones this context opened with.
      await this.refreshCompaction();
      const compactionReason = this.compactionTrigger();
      if (compactionReason) {
        const mode = this.compaction!.mode;
        if (mode === "discard") {
          // Once discarded, the current Task can't continue: defer until the Task really
          // ends (mid-Task, or steering/notices still queued that must continue the loop).
          // The queues are only peeked here — delivery happens at the input assembly below.
          if (!midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0) {
            yield* this.discardContext(compactionReason);
            return null;
          }
        } else {
          const result = yield* this.summarizeContext(
            compactionReason,
            midTask ? turn.toolOutputs : [],
            signal,
            approve,
          );
          if (result.status === "completed") {
            // Boundary check against the **live** queues: steering or a background notice
            // may have arrived during the multi-second compaction request and must not be
            // swallowed (no await sits between this check and the return, so the window
            // cannot reopen).
            if (!midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0) {
              // Task boundary: the opening is merged with the next user Prompt as the new
              // context's first input.
              this.pendingSummary = result.opening;
              this.setCarryOver(result.residual);
              return null;
            }
            // Mid-Task: the opening itself becomes the new LLM object's first input (this
            // turn's tool results were already folded into the compaction request); the Task
            // carries on from the next steps it names, with no hardcoded continuation
            // instruction appended. Queued steering (including anything that arrived during the
            // compaction) is delivered right after it as standalone [user_steering] user turns.
            yield* this.openPendingContext();
            const injected = [
              ...(yield* this.deliverBackgroundNotices()),
              ...(yield* this.deliverSteering()),
            ];
            nextInput = [result.opening, ...result.residual, ...injected];
            canonicalNextInput = [...nextInput];
            canonicalNextOrigins = nextInput.map(() => this.currentOrigin);
            continue;
          }
          // Aborted, or no next context could be opened: the original context and Trace index
          // stay, and the next trigger compacts again. What the kept context is still owed is
          // held as carry-over (see CompactionResult); mid-Task the run ends, and the next run
          // resends it merged with the user's message, exactly like any interrupted turn.
          this.setCarryOver(result.pending);
          if (midTask) {
            // Only the user interruption is an abort; a failed compaction's terminal
            // record is the compaction_end (status + error_message) already written.
            if (result.status === "aborted") {
              yield* this.emitAbort("compaction_interrupted");
              return { kind: "abort", errorCode: "compaction_interrupted" };
            }
            return {
              kind: "compaction_failure",
              ...(result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
            };
          }
          // Task boundary: the final reply has already streamed out. A user abort hands
          // control straight back; a failure falls through — queued steering may still
          // continue the loop, and the assembly below otherwise ends the run.
          if (result.status === "aborted") return null;
        }
      }

      // Next-input assembly — the injection delivery point: queued background notices
      // (harness user messages) and steering ([user_steering] user messages) ride alongside
      // this turn's tool outputs (or alone as the continuation input when the turn produced
      // no tool calls, instead of ending the Task — subject to the max-turns guard at the
      // top of the loop). Notices first; the user's own words come last. The whole batch is
      // user-side and reaches MMSP as ONE user message (streamGenerate merges a
      // request's input into a single UniMessage), so injections never put two adjacent
      // user messages on the wire — the per-message granularity exists only in the
      // AmspRecord stream and the Trace.
      const injected = [
        ...(yield* this.deliverBackgroundNotices()),
        ...(yield* this.deliverSteering()),
      ];
      // No tool_call this turn and nothing injected -> the Task ends (the final reply has
      // already been streamed out). A compaction stash, if any, rides the next run.
      if (!midTask && injected.length === 0) return null;
      // Anything a boundary compaction that kept the context stashed (outputs owed to its last
      // committed response) rides the very next request, ahead of the turn outputs so
      // tool_results stay contiguous and first.
      const stashed = this.pendingCarryOver;
      const stashedCanonical = this.canonicalCarryOver;
      const stashedCanonicalOrigins = this.canonicalCarryOverOrigins;
      this.pendingCarryOver = [];
      this.canonicalCarryOver = [];
      this.canonicalCarryOverOrigins = [];
      nextInput = [...stashed, ...turn.toolOutputs, ...injected];
      canonicalNextInput = [...stashedCanonical, ...turn.toolOutputs, ...injected];
      canonicalNextOrigins = [
        ...stashedCanonicalOrigins,
        ...turn.toolOutputs.map(() => this.currentOrigin),
        ...injected.map(() => this.currentOrigin),
      ];
      if (nextInput.length === 0) return null;
    }
  }

  /**
   * User-initiated compaction request (e.g. a CLI command): reuses the automatic compaction
   * flow without checking thresholds (reason=manual). Only callable at a Task boundary (between
   * runs); streams out paired compaction events. No-op when compaction is not configured.
   *
   * Carry-over left over from an interruption is cleaned up here too: summarize folds it into
   * the compaction request (structured tool outputs keep their pairing with the already
   * committed tool_call, otherwise the compaction request itself would be rejected by the
   * provider as an unanswered tool_use, see issue #33; flatten text is absorbed into the
   * summary); discard drops the structured outputs paired with the old context, keeping only the
   * self-contained flatten text.
   */
  /**
   * Whether compaction is possible, and the **reason** when it isn't.
   *
   * `compact()` is a no-op and **yields no messages** in these cases; if the UI treats invoking
   * it as a successful start, it ends up waiting forever for a compaction banner that never
   * arrives — that's exactly how "/compact does nothing after an interruption" happens. Callers
   * (Web / CLI) should give feedback upfront based on this.
   *
   *   - `unsupported`: compaction capability is not configured;
   *   - `empty`: the current context hasn't completed a single turn (`sessionTurns` only
   *     increments when `token_usage` arrives — a turn only counts once the request finishes
   *     normally, so it's still 0 right after the first request is interrupted);
   *   - `just_compacted`: no new conversation since the last compaction. Both cases have
   *     `sessionTurns` === 0, but they mean two completely different things to the user and must
   *     not be conflated.
   *
   * The rule itself lives in `compactAvailability` so that a Session resumed after a restart —
   * which has no engine yet — answers identically from its replayed state.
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
    return this.pendingTraceRotation && this.deps.trace !== undefined;
  }

  async *compact(opts?: {
    signal?: AbortSignal | undefined;
    /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
    mode?: CompactionMode;
    /** Approves the calls of the compaction's tool rounds, as `RunOptions.approve` does a turn's; absent denies them all. */
    approve?: ApproveFn | undefined;
    /** The note used at the hand-off rung instead of the in-place one (a model switch passes its own). */
    handoff?: AmspRecord | undefined;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    // The manual entry into a compaction, and the second place the live settings decide
    // something: the `mode` below, and the prompt summarizeContext reads from them.
    await this.refreshCompaction();
    if (!this.compaction || !this.deps.openNextContext) return;
    // The current context has no completed LLM turns: nothing to compact, return immediately.
    // This also guards against two /compact calls in a row — the new context is empty right
    // after the previous compaction, so running again would overwrite the not-yet-consumed
    // pendingSummary with an "empty summary," permanently losing the only record of the prior
    // conversation.
    if (this.sessionTurns === 0) return;
    if ((opts?.mode ?? this.compaction.mode) === "discard") {
      const status = yield* this.discardContext("manual");
      if (status === "completed") {
        this.setCarryOver(
          this.pendingCarryOver.filter(
            (m) => (m.payload as { type?: string }).type !== "tool_call_output",
          ),
        );
      }
      return status;
    }
    // Completed: the opening is pending, the text a hand-off did not absorb behind it.
    // Otherwise the context keeps what it is still owed (PR #87 review; see CompactionResult),
    // including canonical unprojected media if compaction was aborted/failed before rotating.
    const folded = this.pendingCarryOver;
    const savedCanonicalCarry = [...this.canonicalCarryOver];
    const savedCanonicalCarryOrigins = [...this.canonicalCarryOverOrigins];
    this.pendingCarryOver = [];
    this.canonicalCarryOver = [];
    this.canonicalCarryOverOrigins = [];
    const result = yield* this.summarizeContext(
      "manual",
      folded,
      opts?.signal,
      opts?.approve,
      opts?.handoff,
    );
    if (result.status === "completed") {
      this.pendingSummary = result.opening;
      this.setCarryOver(result.residual);
    } else {
      this.setCarryOver(result.pending);
      if (result.pending.length === folded.length && savedCanonicalCarry.length === folded.length) {
        this.canonicalCarryOver = savedCanonicalCarry;
        this.canonicalCarryOverOrigins = savedCanonicalCarryOrigins;
      }
    }
    return result.status;
  }

  /**
   * A model switch's rotation: closes the running context and opens the next one, in memory.
   * Which model the next context runs on is the opener's business (`openNextContext`, which
   * the Session owns); the engine only closes and opens. Callable at a Task boundary, with
   * compaction configured, like `compact()`.
   *
   * - A context with completed turns is closed by `compact()`, always in **summarize** mode:
   *   the summary is what the next model continues from. It is an ordinary compaction request
   *   on the running LLM object — the same model, prompt, toolset and parameters, one appended
   *   user turn — so it extends the prefix the provider has cached; `approve` answers its tool
   *   rounds' calls, and `handoff` takes the in-place note's rung.
   *   Short of `completed`, the context stays as it was.
   * - A context with none has nothing to summarize and is simply replaced: no request and no
   *   event pair. Its pending text rides on in memory. Nothing is written until the next
   *   context is open, so an opener that throws leaves the Trace as it was.
   * - With no compaction configured there is no summary to ask for: given a `handoff`, the
   *   context is handed over with a closing `unavailable` compaction pair.
   *
   * The next context's Trace file opens with its first message, like any rotation's: the
   * Session records the switch itself (a `session_update`), and asks `opensWith` whether the
   * handoff is what the next context opens with. Returns the terminal status.
   */
  async *switchContext(
    signal?: AbortSignal,
    handoff?: AmspRecord,
    approve?: ApproveFn,
    opts?: {
      autoFallback?: boolean;
      carryOverride?: AmspRecord[];
      canonicalCarryOverride?: {
        records: AmspRecord[];
        origins: (TurnOriginIdentity | undefined)[];
      };
    },
  ): AsyncGenerator<AmspRecord, StopReason> {
    if (this.sessionTurns === 0) {
      return yield* this.replaceContext(
        opts?.carryOverride ?? this.switchCarry(),
        undefined,
        opts?.canonicalCarryOverride,
      );
    }
    if (!this.compaction) {
      return handoff
        ? yield* this.handOverContext(handoff, {
            errorCode: "unavailable",
            errorMessage: "Context summarization is not configured.",
          })
        : "fatal";
    }
    if (
      opts?.autoFallback &&
      this.compaction.maxContextLength <= 0 &&
      this.compaction.mode === "discard"
    ) {
      return handoff
        ? yield* this.handOverContext(handoff, {
            errorCode: "unavailable",
            errorMessage: "Context summarization is disabled (compaction mode is discard).",
          })
        : "fatal";
    }
    const status = yield* this.compact({ signal, mode: "summarize", approve, handoff });
    return status ?? "fatal";
  }

  /**
   * A closing model switch's rotation when the outgoing model cannot summarize (absent from
   * local config/credentials, or summarization unconfigured): nothing is sent to the outgoing
   * model. When completed turns exist, writes a closing `summarize` compaction pair stamped
   * with `error` (`"unavailable"` by default) before rotating so replay distinguishes a closing
   * hand-off from a lossless `"preserve"` switch.
   */
  async *handOverContext(
    handoff: AmspRecord,
    error: { errorCode: ErrorCode; errorMessage?: string } = { errorCode: "unavailable" },
  ): AsyncGenerator<AmspRecord, StopReason> {
    if (this.sessionTurns === 0) return yield* this.replaceContext(this.switchCarry());
    const savedCarry = this.pendingCarryOver;
    const savedCanonical = this.canonicalCarryOver;
    const savedOrigins = this.canonicalCarryOverOrigins;
    const text = this.switchCarry();
    this.pendingCarryOver = [];
    this.canonicalCarryOver = [];
    this.canonicalCarryOverOrigins = [];
    yield* this.emitCompactionBegin("manual", "summarize");
    const rotated = yield* this.rotate(
      { reason: "manual", mode: "summarize", error },
      () => handoff,
    );
    if (rotated.status === "fatal") {
      this.setCarryOver(savedCarry, { records: savedCanonical, origins: savedOrigins });
      return "fatal";
    }
    this.pendingSummary = handoff;
    this.setCarryOver(text);
    return "completed";
  }

  /** A closing switch carries text alone with uncommitted partial thinking stripped: tool outputs and images stay with the context left behind. */
  private switchCarry(): AmspRecord[] {
    return this.pendingCarryOver
      .filter(isTextMessage)
      .map(stripUncommittedThinkingFromRecord)
      .filter((m) => (m.payload as TextPayload).text !== "");
  }

  /**
   * Replaces an empty/just-compacted running context; the next opens with `text` pending, after
   * `handoff` if given. Without one, the next context keeps the opening the replaced one had.
   * An opener that throws propagates with nothing written and the context unchanged.
   */
  private async *replaceContext(
    text: AmspRecord[],
    handoff?: AmspRecord,
    canonicalCarryOverride?: {
      records: AmspRecord[];
      origins: (TurnOriginIdentity | undefined)[];
    },
  ): AsyncGenerator<AmspRecord, StopReason> {
    yield* this.rotate(null, handoff && (() => handoff));
    const wireCarry = handoff ? [handoff, ...text] : text;
    const canonical = canonicalCarryOverride
      ? {
          records: handoff
            ? [handoff, ...canonicalCarryOverride.records]
            : canonicalCarryOverride.records,
          origins: handoff
            ? [this.currentOrigin, ...canonicalCarryOverride.origins]
            : canonicalCarryOverride.origins,
        }
      : undefined;
    this.setCarryOver(wireCarry, canonical);
    return "completed";
  }

  /** Whether `record` is the text the running context opens with (a model switch's handoff, written at its file's head and streamed with it). */
  opensWith(record: AmspRecord): boolean {
    return this.openingSummary === record;
  }

  /**
   * The wait the engine WILL apply before reconnect retry `n` (1-based) of a `retryable`
   * failure, or undefined past a budget of `cap` retries — an abort or a fallback follows
   * instead. Announced on the failure's `request_end` as `retry_in_ms` so the frontend can
   * render a live countdown; shares `reconnectDelayMs` with `backoff`, so the announced wait and
   * the actual sleep cannot drift. The turn loop's cap is `maxReconnects`, and received content
   * resets its ladder; the compaction's is `compactionMaxReconnects`, and its ladder spans the
   * whole compaction, so a provider that cannot produce the summary reaches the fallback in
   * bounded time.
   */
  private retryDelayMs(n: number, cap: number): number | undefined {
    return n > cap
      ? undefined
      : reconnectDelayMs(this.reconnectBackoffMs, this.reconnectBackoffMaxMs, n);
  }

  /** Resolves the in-progress backoff wait early ("retry now"); null when no wait is in progress. */
  private wakeBackoff: (() => void) | null = null;

  /**
   * Skips the in-progress reconnect backoff and fires the next retry immediately (the
   * user's "retry now" on the countdown): resolves the current wait as if its timer had
   * elapsed — the attempt counter is untouched, so the skipped wait never consumes an
   * extra attempt. Returns false (a benign no-op) when no reconnect wait is in progress;
   * idempotent under races — the wait settles exactly once whether the timer, a user
   * abort, or this skip lands first. Wakes whichever loop is waiting (the turn loop's
   * reconnect backoff, or a compaction retry's). Mirrors `steer` as the second
   * mid-run nudge hosts can reach through the Session.
   */
  skipReconnectWait(): boolean {
    const wake = this.wakeBackoff;
    if (!wake) return false;
    wake();
    return true;
  }

  /**
   * Exponential backoff before a reconnect retry (`reconnectDelayMs` of the configured
   * base/ceiling; attempt numbering starts at 1); returns false if the user interrupts
   * during the backoff — the abort listener also fires mid-wait, so even a 30s ceiling
   * wait hands control back immediately — letting the caller proceed to interruption
   * cleanup. A "retry now" skip (`skipReconnectWait`) resolves the wait early as true,
   * proceeding straight to the retry.
   */
  private backoff(attempt: number, signal?: AbortSignal): Promise<boolean> {
    const ms = reconnectDelayMs(this.reconnectBackoffMs, this.reconnectBackoffMaxMs, attempt);
    return new Promise<boolean>((resolve) => {
      if (signal?.aborted) {
        resolve(false);
        return;
      }
      // Settles exactly once: the timer, a user abort, and a "retry now" skip may race —
      // whichever lands first wins, the rest become no-ops (no double-fire).
      let settled = false;
      const settle = (proceed: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.wakeBackoff = null;
        resolve(proceed);
      };
      const onAbort = (): void => settle(false);
      const timer = setTimeout(() => settle(true), ms);
      signal?.addEventListener("abort", onAbort, { once: true });
      this.wakeBackoff = () => settle(true);
    });
  }

  /**
   * Runs one LLM turn: consumes the LLM stream, approving each complete tool_call immediately;
   * "allow" runs it concurrently (without blocking further stream consumption/approval), "deny"
   * feeds back an aborted output. partial/complete tool_call_output is yielded in completion
   * order. Returns all of this turn's tool outputs (for the next turn) and whether it was
   * interrupted midway.
   *
   * A compaction's requests go through here too (`span`): the same LLM object, frozen config,
   * toolset and effective thinking level as every turn — a changed tool list would change the
   * request prefix and invalidate the provider's prompt cache when the context is largest (#84).
   * Docs: /docs/agent-loop § "Lifecycle of a turn".
   */
  private async *runTurn(
    input: AmspRecord[],
    opts: TurnOptions,
  ): AsyncGenerator<AmspRecord, TurnResult> {
    const { approve, preToolUse, signal, span = false } = opts;
    // Which partial kinds of a compaction request carried content (see streamsInSpan).
    const partials = { text: false, thinking: false };
    const queue = new MergeQueue();
    // Tool outputs are collected in **completion order** (for streaming yield to the frontend);
    // the tool_calls' **original order** is recorded separately, and reordered back to original
    // order when fed into the next LLM turn (async tool calls: feedback order is preserved).
    const toolOutputs: AmspRecord[] = [];
    const toolCalls: AmspRecord<ToolCallPayload>[] = [];
    const callOrder: string[] = [];
    // This turn's complete thinking/text segments produced by the model (including partial
    // segments finalized on interruption), for carry-over flatten.
    const assistantSegments: AmspRecord[] = [];
    // Complete assistant model_msg items produced by this turn (for canonical committed history).
    const committedOutputs: AmspRecord[] = [];
    // This turn's LLM terminal state: taken from streamGenerate's generator return value.
    let outcome: LLMOutcome = { status: "completed" };
    let turnHandOff = false;
    // Set by the first message the stream yields (see TurnResult.receivedContent).
    let receivedContent = false;
    // Whether this attempt reported its usage (a completed request does, and so does one cut off
    // at its output cap).
    let sawUsage = false;

    // Driver task: consumes the LLM stream + approves one at a time + dispatches tool
    // execution. It is itself a producer.
    queue.addProducer();
    const drive = (async () => {
      try {
        // Request boundary events (replayability): start is
        // emitted when the request is issued, stop carries the terminal state at completion —
        // replay mechanically determines from these whether the turn was committed by MMSP.
        const level = this.effectiveThinkingLevel();
        const startEvt = requestBegin(level);
        queue.push(startEvt);
        await this.write(startEvt);
        // Iterate manually to capture the generator's **return value** (LLMOutcome); LLM
        // guarantees it never throws.
        const gen = this.llm.streamGenerate({
          newMessages: input,
          ...(signal ? { signal } : {}),
          ...(level !== undefined ? { thinkingLevel: level } : {}),
        });
        for (;;) {
          const res = await gen.next();
          if (res.done) {
            outcome = res.value;
            if (!span && sawUsage && outcome.status === "completed") {
              this.sessionTurns += 1;
              // A turn completed: the summary the context opened with is history now.
              this.openingSummary = null;
            }
            // A provider's 4xx on an input that holds images is taken as a rejection of the
            // images, whatever the message says: providers word these refusals too many ways
            // to match, and a wrong match would end the run on something a retry can fix. The
            // reconnect loop answers it: it replaces the images with a note and sends the turn
            // again at once, the provider's text in the retry block's `[request_error]` line
            // for the model to judge. The rejection is recorded as what it
            // turns out to be — a retried attempt, `retryable`, coded `image_rejected` — while
            // the same 4xx on an input with no image stays `fatal` as `rejected`: whatever it
            // refuses is in the committed history or the request's parameters, beyond the
            // reach of a retry, unless a hand-off (`handOff`) answers it: a retried attempt too.
            const refused = outcome.status === "fatal" && outcome.errorCode === "rejected";
            const imageRetry = refused && hasInputImages(input);
            const handOff = refused && !imageRetry && opts.handOff === true;
            if (imageRetry || handOff) {
              outcome = {
                status: "retryable",
                errorCode: imageRetry ? "image_rejected" : "rejected",
                ...(outcome.errorMessage !== undefined
                  ? { errorMessage: outcome.errorMessage }
                  : {}),
              };
            }
            // Non-completed outcomes carry the failure detail onto the event: a retried
            // request never produces an abort, so this is the only place observability
            // (the errors panel) can learn the real reason (e.g. a quota code). When the
            // engine will retry in-run, the planned backoff rides along as retry_in_ms
            // (the frontend's live countdown); absent on final failures and completions. An
            // image retry and a hand-off wait for nothing.
            const retryInMs =
              opts.resend === false
                ? undefined
                : imageRetry || handOff
                  ? 0
                  : opts.retryInMs(outcome, receivedContent);
            turnHandOff = handOff;
            const stopEvt = requestEnd(outcome.status, {
              ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
              ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
              // The authoritative attempt ordinal (1-based, within this retry run): the
              // turn's TOTAL attempt count, which never rewinds when received content resets
              // the backoff ladder — hosts render "attempt N", and a counter that went
              // backwards mid-turn would read as a lost attempt. A clean first-try completion
              // stays unstamped so the common case adds no noise.
              ...(outcome.status !== "completed" || opts.attempts > 0
                ? { attempt: opts.attempts + 1 }
                : {}),
              ...(retryInMs !== undefined ? { retryInMs } : {}),
            });
            queue.push(stopEvt);
            await this.write(stopEvt);
            break;
          }
          const msg = res.value;
          receivedContent = true;
          // token_usage reports a Request the provider finished (completed, or cut off at its
          // output cap and billed all the same): record the context usage / Session cumulative counts —
          // stamped onto the message BEFORE it is yielded or written, so the stream and the
          // Trace carry the Session series rather than the LLM's per-request stand-in. The
          // Session turn count (per committed LLM Request, across Tasks; used for compaction
          // threshold checks) waits for the outcome: an attempt cut off at its cap is no turn.
          // Every attempt's usage rides the stream (failed attempts burn real tokens, #170).
          const usage = this.observeTokenUsage(msg);
          if (usage) sawUsage = true;
          if (!span || usage || streamsInSpan(msg, partials)) queue.push(msg);
          await this.write(msg);
          // Collect complete thinking/text segments (including partial segments finalized on
          // interruption), for carry-over flatten, and all complete assistant items for
          // canonical committed history.
          if (isCompleteModelMessage(msg)) {
            if ((msg.payload as { role?: string }).role === "assistant") {
              committedOutputs.push(msg);
            }
            if (msg.payload.type === "thinking" || msg.payload.type === "text") {
              assistantSegments.push(msg);
            }
          }
          // Approve as soon as each complete tool_call finishes streaming. A tool call the LLM
          // closed early — its request was interrupted, failed or cut off before the call's
          // own end arrived — is written whole with the arguments that arrived, but marked (see
          // markInterruptedToolCall): it is never dispatched, isn't added to this turn's ledger,
          // and gets no paired output, since the request holding it is never committed. Its
          // Request's request_end says so; the reconnect (retryable) resends the
          // flattened carry-over, and the run-ending outcomes (aborted / fatal) exit directly.
          if (isCompleteModelMessage(msg) && msg.payload.type === "tool_call") {
            if (isInterruptedToolCall(msg)) continue;
            const tc = msg as AmspRecord<ToolCallPayload>;
            const toolCallId = tc.payload.tool_call_id;
            callOrder.push(toolCallId);
            toolCalls.push(tc);
            // Already interrupted: stop dispatching new tools, but keep consuming until the LLM
            // returns its outcome (the LLM will close out quickly and return aborted).
            if (span || signal?.aborted) continue;
            // Pre-tool-use hooks (RunOptions.preToolUse, wired by the Session from the
            // Agent's installed hook packages): consulted before the approval boundary,
            // every answer recorded as a `hook` event in stream order. A throw collapses
            // to no opinion — a broken hook must not decide anything.
            let hooked: PreToolUseOutcome | null = null;
            if (preToolUse) {
              try {
                hooked = await preToolUse(tc);
              } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                process.stderr.write(`[penguin] preToolUse consult threw: ${message}; ignoring.\n`);
              }
              if (hooked) {
                for (const ev of hooked.events) {
                  queue.push(ev);
                  await this.write(ev);
                }
              }
              if (signal?.aborted) continue;
            }
            // Approved calls run concurrently, without blocking further consumption of the
            // LLM stream or approval of the next tool.
            await this.decideAndRun(tc, queue, toolOutputs, approve, signal, hooked);
          }
        }
      } finally {
        queue.removeProducer();
      }
    })();

    // Single consumer: yield merged messages one at a time until all producers are done and
    // the queue is drained.
    for (;;) {
      const msg = await queue.next();
      if (msg === null) break;
      yield msg;
    }
    // Wait for the driver task to fully finish (state settles).
    await drive;

    // Feed into the next turn: reordered to the original tool_call order (each tool_call has
    // exactly one output, see the executeOne invariant).
    const orderedOutputs = outputsByCall(callOrder, toolOutputs).filter(
      (out): out is AmspRecord => out !== undefined,
    );
    return {
      toolOutputs: orderedOutputs,
      toolCalls,
      assistantSegments,
      committedOutputs,
      receivedContent,
      outcome,
      handOff: turnHandOff,
    };
  }

  /**
   * One call through the approval boundary, for a turn and a compaction round alike: the
   * decision — the pre-tool-use hook's when it gave one (deny refuses without asking, allow
   * approves without asking: the Session already gave the command policy the last word on an
   * allow), else the approval callback's, any throw of which collapses to deny so it never
   * escapes the engine and leaves a committed tool_use unanswered — recorded as an
   * `approval_decision` on the stream and in the Trace. A denied call gets an aborted output at
   * once, one fixed line naming the decider ("forbidden" is the command policy's answer; a hook
   * deny names the hook and its reason); an allowed one runs through `executeOne`
   * concurrently. Nothing is recorded once `signal` fired during the decision.
   */
  private async decideAndRun(
    tc: AmspRecord<ToolCallPayload>,
    queue: MergeQueue,
    outputs: AmspRecord[],
    approve: ApproveFn,
    signal: AbortSignal | undefined,
    hooked: PreToolUseOutcome | null = null,
  ): Promise<void> {
    const toolCallId = tc.payload.tool_call_id;
    let decision: ApprovalDecision;
    if (hooked?.decision === "deny" || hooked?.decision === "allow") {
      decision = hooked.decision;
    } else {
      try {
        decision = await approve(tc);
      } catch (err) {
        process.stderr.write(`[penguin] approve callback threw: ${messageOf(err)}; denying.\n`);
        decision = "deny";
      }
    }
    if (signal?.aborted) return;
    const decisionMsg = approvalDecision(decision, toolCallId);
    queue.push(decisionMsg);
    await this.write(decisionMsg);
    if (decision === "allow") {
      queue.addProducer();
      void this.executeOne(tc, queue, outputs, signal, approve).finally(() => {
        queue.removeProducer();
      });
      return;
    }
    const denied = toolCallOutput({
      output:
        hooked?.decision === "deny"
          ? `Tool call denied by the ${hooked.name ?? "pre_tool_use"} hook${hooked.reason ? `: ${hooked.reason}` : ""}.`
          : decision === "forbidden"
            ? "Tool call denied by policy."
            : "Tool call denied by user.",
      toolCallId,
      status: "aborted",
    });
    queue.push(denied);
    await this.write(denied);
    outputs.push(denied);
  }

  /**
   * Executes a single approved tool: streams its partial/complete tool_call_output (through the
   * queue), and collects the complete tool_call_output into toolOutputs.
   *
   * Environment is contracted to handle all errors internally: it guarantees exactly one
   * complete `tool_call_output` to close out and never throws. But since
   * EnvironmentInterface can be injected by consumers via a public API, if a contract-violating
   * exception escapes, this fire-and-forget promise would take down the process with an
   * unhandled rejection, and the missing output would leave the already-committed tool_use
   * unanswered (the next request gets rejected by the provider) — so a boundary safety net is
   * kept here, collapsing a contract-violating exception into a failed output. This guarantees
   * exactly one complete output per tool enters toolOutputs, keeping tool_use and tool_result
   * paired.
   */
  private async executeOne(
    toolCall: AmspRecord<ToolCallPayload>,
    queue: MergeQueue,
    toolOutputs: AmspRecord[],
    signal?: AbortSignal,
    approve?: ApproveFn,
  ): Promise<void> {
    let completed = false;
    try {
      for await (const out of this.deps.environment.executeTool({
        toolCall,
        ...(signal ? { signal } : {}),
        // Pass through the parent approval callback: run_subagent uses this so the child
        // Session inherits the parent Agent's approval mode.
        ...(approve ? { approve } : {}),
      })) {
        queue.push(out);
        // Nested-session messages carrying an origin: forwarded to the frontend as a stream;
        // their content is not written to the parent Trace (the child Session has its own
        // Trace). When a direct child session's (origin length 1) session_meta arrives, write a
        // subagent pointer event to the parent Trace (recording only the child Session id), so
        // reopening the session can recursively expand child Traces — pointers for grandchild
        // sessions are recorded by the child Trace itself, so only depth 1 is recognized here.
        // Never fed back — a child session's tool_call_output has no pairing with the parent's
        // tool_call, and feeding it back by mistake would be rejected by the Provider.
        if (out.origin && out.origin.length > 0) {
          if (isSessionMeta(out) && out.origin.length === 1) {
            await this.write(subagentEvent(out.origin[0]!));
          }
          continue;
        }
        await this.write(out);
        if (isCompleteModelMessage(out) && out.payload.type === "tool_call_output") {
          toolOutputs.push(out);
          completed = true;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (completed) {
        // Thrown only after the complete output was ready: pairing is intact, so just warn.
        process.stderr.write(`[penguin] environment threw after tool output: ${message}\n`);
        return;
      }
      const failed = toolCallOutput({
        output: `[tool error] ${message}`,
        toolCallId: toolCall.payload.tool_call_id,
        status: "fatal",
      });
      queue.push(failed);
      await this.write(failed);
      toolOutputs.push(failed);
    }
  }

  // -------------------------------------------------------------------------
  // Context compaction
  // -------------------------------------------------------------------------

  /**
   * Re-reads the live compaction settings, if the host supplies a provider. Called at every
   * point the engine is about to decide something from them — the post-request checkpoint and
   * the two entries into a compaction — so a threshold, turn count, mode or prompt edited on
   * disk applies to the conversation that is running.
   *
   * Only refreshes an existing baseline: a Session with no `compaction` in its deps has no
   * compaction capability, and a provider must not conjure one mid-run (see
   * ContextEngineDeps.readCompaction). A read that throws keeps the settings already in force
   * and warns once — the alternative, failing the run because a config file was momentarily
   * unreadable, is worse than compacting at the previous threshold.
   */
  private async refreshCompaction(): Promise<void> {
    if (!this.compaction || !this.deps.readCompaction) return;
    try {
      this.compaction = await this.deps.readCompaction();
    } catch (e) {
      if (this.compactionReadWarned) return;
      this.compactionReadWarned = true;
      const message = e instanceof Error ? e.message : String(e);
      process.stderr.write(
        `[penguin] compaction settings could not be re-read: ${message}; keeping the settings in force.\n`,
      );
    }
  }

  /**
   * Checks the compaction threshold: triggers once context usage (the most recent
   * token_usage's request.total) or the Session cumulative turn count **reaches** the threshold
   * (>=) — e.g. maxSessionTurns=1 compacts as soon as turn 1 completes, without waiting for the
   * next Task; when both are configured, either reaching its threshold triggers compaction.
   * Never triggers when compaction is not configured.
   * Docs: /docs/agent-loop § "Compaction".
   */
  private compactionTrigger(): CompactionReason | null {
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext) return null;
    if (settings.maxContextLength > 0 && this.lastRequestTotal >= settings.maxContextLength) {
      return "context";
    }
    if (settings.maxSessionTurns > 0 && this.sessionTurns >= settings.maxSessionTurns) {
      return "turns";
    }
    return null;
  }

  /**
   * Records context usage from a token_usage event and stamps the engine-authored session
   * series onto it; returns whether the message is a token_usage. The engine is the single
   * author of `token_usage.session`: the LLM reports per-request usage only (its lifetime is
   * one model context), and this method — on the turn path and the compaction path alike —
   * accumulates the request counts and overwrites the payload's `session` before the
   * message is yielded or written.
   */
  private observeTokenUsage(msg: AmspRecord): boolean {
    if (msg.type !== "event_msg") return false;
    const payload = msg.payload as Partial<TokenUsagePayload>;
    if (payload.type !== "token_usage") return false;
    if (payload.request) {
      this.lastRequestTotal = payload.request.total;
      this.lastSessionTokens = addTokenCounts(this.lastSessionTokens, payload.request);
      (payload as TokenUsagePayload).session = this.lastSessionTokens;
    }
    return true;
  }

  /**
   * `discard` compaction: sends no compaction request, simply discards the old context —
   * swaps in a new LLM object and splits a new Trace file, with the next turn's input used
   * unchanged as the new object's first input. Only runs at a Task boundary (deferred by the
   * caller while mid-Task).
   */
  private async *discardContext(
    reason: CompactionReason,
  ): AsyncGenerator<AmspRecord, "completed" | "fatal"> {
    yield* this.emitCompactionBegin(reason, "discard");
    return (yield* this.rotate({ reason, mode: "discard" })).status;
  }

  /**
   * A refused request's answer (see the turn loop), whatever the mode says: the context is
   * closed by a span that holds no request and ends `completed` with the provider's error, and
   * the next opens with the hand-off note, built from the closing file (its refusal section
   * reads that end).
   */
  private async *handOffContext(
    outcome: LLMOutcome,
  ): AsyncGenerator<AmspRecord, { opening: AmspRecord } | { errorMessage: string }> {
    await this.refreshCompaction();
    yield* this.emitCompactionBegin("context", "summarize");
    const rotated = yield* this.rotate(
      {
        reason: "context",
        mode: "summarize",
        error: {
          errorCode: "rejected",
          ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
        },
      },
      () => this.inPlaceHandoff(this.compaction?.handoffNote, this.deps.trace?.currentPath?.()),
    );
    if (rotated.status === "fatal") return { errorMessage: rotated.errorMessage };
    yield* this.openPendingContext();
    return { opening: rotated.opening! };
  }

  /**
   * `summarize` compaction: appends the compaction Prompt to the **old** LLM object — behind
   * `folded` (this turn's tool results mid-Task, or the carry-over), as one user turn: an
   * unanswered tool_use would get the compaction request itself rejected (issue #33) — and
   * opens the next context with what it got. The requests go through `runTurn` like a turn's,
   * so they carry the session's toolset **unchanged** (issue #84), and each only appends to the
   * history the one before it left.
   *
   * A committed reply that holds the summary (compactionSummary) opens the next context with it.
   * Any other has its calls answered — run while a round is left (`maxRounds`) and the gate and
   * the approval allow — and gets the `reminder` line, at most `maxRounds` times. Once they are
   * used up, or a request fails for good (refused, cut at the output limit, or transient past the
   * `compactionMaxReconnects` ladder), the next context opens with `handoff` or the hand-off
   * note, and the `compaction_end` carries the error pair saying why. A refusal over images is
   * sent again with the images replaced.
   *
   * It ends `completed`, `aborted` (a stop before the next context opens) or `fatal` (none could
   * be opened). Between the paired events the stream carries each request as runTurn streams a
   * span (issue #290) and every call with its decision and output; the Prompt and the reminders
   * stay Trace-only.
   * Docs: /docs/agent-loop § "Compaction".
   */
  private async *summarizeContext(
    reason: CompactionReason,
    folded: AmspRecord[],
    signal?: AbortSignal,
    approve: ApproveFn = async () => "deny",
    handoff?: AmspRecord,
  ): AsyncGenerator<AmspRecord, CompactionResult> {
    // Already refreshed: both entries into a compaction — the post-request checkpoint and
    // `compact()` — re-read the live settings before choosing the mode that lands here, so the
    // prompt below comes from the same read as that decision rather than a second one.
    const settings = this.compaction!;
    const gate = this.deps.compactionToolGate;
    const maxRounds = settings.maxRounds ?? 0;
    let requests = 0;
    let pending = folded;
    let rounds = 0;
    let transport = 0;
    let end: { summary: string } | { errorCode: ErrorCode; errorMessage?: string } | "aborted";
    // Tool results were written when executed; carry-over's synthetic content (flatten text,
    // placeholders) is never written; the Prompt and every reminder are written now, to the
    // old Trace only.
    const line = async (text: string): Promise<AmspRecord> => {
      const msg = userText(text);
      await this.write(msg);
      return msg;
    };
    // A failure the ladder waits out: a cut reply is final.
    const transient = (o: LLMOutcome): boolean =>
      o.status === "retryable" && o.errorCode !== "output_truncated";
    yield* this.emitCompactionBegin(reason, "summarize");
    let input = [...folded, await line(settings.prompt)];
    for (;;) {
      if (signal?.aborted) {
        end = "aborted";
        break;
      }
      const turn = yield* this.runTurn(input, {
        approve,
        signal,
        attempts: requests - rounds,
        retryInMs: (o) =>
          transient(o) ? this.retryDelayMs(transport + 1, this.compactionMaxReconnects) : undefined,
        span: true,
      });
      const r = turn.outcome;
      requests += 1;
      if (r.status === "aborted") {
        end = "aborted";
        break;
      }
      if (r.status === "completed") {
        // MMSP and Trace (`request_end("completed")`) committed this compaction round's input
        // and outputs: record them in canonical history too so an aborted multi-round compaction
        // never leaves an unanswered `tool_call_output` without its `tool_call` on a later switch.
        this.canonicalHistory.push(...input, ...turn.committedOutputs);
        this.canonicalHistoryOrigins.push(
          ...input.map(() => this.currentOrigin),
          ...turn.committedOutputs.map(() => this.currentOrigin),
        );
        this.deps.onRequestCommitted?.(this.currentOrigin);
        const text = turn.assistantSegments
          .filter(isTextMessage)
          .map((m) => (m.payload as TextPayload).text)
          .join("");
        const called = turn.toolCalls.length > 0;
        const open = rounds < maxRounds;
        const summary = compactionSummary(text, called);
        pending = called
          ? yield* this.answerCompactionCalls(
              turn.toolCalls,
              open ? gate : undefined,
              approve,
              signal,
            )
          : [];
        // A stop while the calls are answered counts the reply as a round, not an attempt.
        if (signal?.aborted) {
          rounds += 1;
          end = "aborted";
          break;
        }
        if (summary !== null) {
          end = { summary };
          break;
        }
        const reminder =
          open && settings.reminder?.trim()
            ? fillReminder(settings.reminder, rounds + 1, maxRounds)
            : "";
        // Nothing more is sent: the allowance is used up, or there is nothing to send.
        if (!open || (pending.length === 0 && reminder === "")) {
          end = {
            errorCode: "malformed",
            errorMessage: called
              ? "the response called tools instead of writing a summary"
              : "the response contained no usable summary",
          };
          break;
        }
        rounds += 1;
        input = reminder === "" ? pending : [...pending, await line(reminder)];
        continue;
      }
      // Not committed: the input is still owed in full, so every resend below starts from it.
      end = {
        errorCode: r.errorCode ?? "malformed",
        ...(r.errorMessage !== undefined ? { errorMessage: r.errorMessage } : {}),
      };
      if (r.errorCode === "image_rejected" && hasInputImages(input)) {
        input = replaceInputImages(input);
        continue;
      }
      if (!transient(r) || transport >= this.compactionMaxReconnects) break;
      transport += 1;
      if (!(await this.backoff(transport, signal))) {
        end = "aborted";
        break;
      }
    }
    // A stop that lands before the fallback is a stop.
    if (end !== "aborted" && !("summary" in end) && signal?.aborted) end = "aborted";
    const attempts = requests - rounds;

    if (end === "aborted") {
      yield* this.emitCompactionEnd(
        reason,
        "summarize",
        "aborted",
        attempts > 0 ? { attempt: attempts } : undefined,
      );
      return { status: "aborted", pending };
    }
    const summary = "summary" in end ? end.summary : null;
    // The opening names the file being closed: the rotation is armed only by the adopt.
    const tracePath = this.deps.trace?.currentPath?.();
    const rotated = yield* this.rotate(
      { reason, mode: "summarize", attempt: attempts, ...("summary" in end ? {} : { error: end }) },
      async () =>
        summary !== null
          ? userText(buildContextSummaryText(summary, tracePath))
          : (handoff ?? (await this.inPlaceHandoff(settings.handoffNote, tracePath))),
    );
    if (rotated.status === "fatal") {
      return { status: "fatal", pending, errorMessage: rotated.errorMessage };
    }
    // A hand-off absorbed nothing: the text input the compaction held rides on behind the note
    // (with uncommitted partial thinking stripped when crossing models via `handoff`).
    const residualText = folded.filter(isTextMessage);
    return {
      status: "completed",
      opening: rotated.opening!,
      residual:
        summary !== null
          ? []
          : handoff !== undefined
            ? residualText
                .map(stripUncommittedThinkingFromRecord)
                .filter((m) => (m.payload as TextPayload).text !== "")
            : residualText,
    };
  }

  /**
   * The hand-off note a context opens with when no summary could be had: the one
   * `deps.buildHandoff` builds from the Trace file and `template`, or — without one, or when it
   * throws — the bare note, which is pure string work, so this rung cannot fail.
   */
  private async inPlaceHandoff(
    template: string | undefined,
    tracePath: string | undefined,
  ): Promise<AmspRecord> {
    if (this.deps.buildHandoff) {
      try {
        return await this.deps.buildHandoff(template);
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
   * Answers every call of a committed compaction reply, in call order: refused at once when no
   * round is left (`gate` absent) or by the gate, else through `decideAndRun` as a turn's call
   * is. On an interruption every call still without an output gets an aborted placeholder,
   * written and streamed, so the old context stays pairable and a resume reads the same
   * pairing. The outputs are the next request's input.
   */
  private async *answerCompactionCalls(
    toolCalls: AmspRecord<ToolCallPayload>[],
    gate: CompactionToolGate | undefined,
    approve: ApproveFn,
    signal?: AbortSignal,
  ): AsyncGenerator<AmspRecord, AmspRecord[]> {
    // One output per tool_call_id (a provider reusing an id is answered once, as in runTurn).
    const ids = toolCalls.map((tc) => tc.payload.tool_call_id);
    const calls = toolCalls.filter((tc, i) => ids.indexOf(tc.payload.tool_call_id) === i);
    const queue = new MergeQueue();
    const outputs: AmspRecord[] = [];
    queue.addProducer();
    const drive = (async () => {
      try {
        for (const tc of calls) {
          if (signal?.aborted) break;
          const refusal = compactionRefusal(tc, gate);
          if (refusal === null) {
            await this.decideAndRun(tc, queue, outputs, approve, signal);
            continue;
          }
          const out = toolCallOutput({
            output: `[tool error] ${refusal}`,
            toolCallId: tc.payload.tool_call_id,
            status: "fatal",
          });
          queue.push(out);
          await this.write(out);
          outputs.push(out);
        }
      } finally {
        queue.removeProducer();
      }
    })();
    for (;;) {
      const msg = await queue.next();
      if (msg === null) break;
      yield msg;
    }
    await drive;
    const found = outputsByCall(ids, outputs);
    const answered: AmspRecord[] = [];
    for (const [i, tc] of calls.entries()) {
      let out = found[i];
      if (!out) {
        out = toolCallOutput({
          output: "[interrupted: tool aborted by user]",
          toolCallId: tc.payload.tool_call_id,
          status: "aborted",
        });
        await this.write(out);
        yield out;
      }
      answered.push(out);
    }
    return answered;
  }

  /**
   * Closes the running context and opens the next. The opener runs first; then the span's
   * `compaction_end` is written (when there is a span), then `opening` is built — it may read
   * the closing file, end included: the rotation is armed only by the adopt — then the context
   * is adopted and opens with it. An opener that throws ends the span `fatal` with its message
   * and keeps the context; with no span (a switch with nothing to record) it propagates, with
   * nothing written.
   */
  private async *rotate(
    span: {
      reason: CompactionReason;
      mode: CompactionMode;
      attempt?: number;
      /** Why a completion had no full summary: the error pair its `compaction_end` carries. */
      error?: { errorCode: ErrorCode; errorMessage?: string };
    } | null,
    opening?: () => AmspRecord | Promise<AmspRecord>,
  ): AsyncGenerator<
    AmspRecord,
    { status: "completed"; opening?: AmspRecord } | { status: "fatal"; errorMessage: string }
  > {
    const attempt = span?.attempt !== undefined ? { attempt: span.attempt } : {};
    // What the opener publishes while opening is held for adoptContext.
    const records: AmspRecord[] = [];
    let opened: OpenedContext;
    try {
      opened = await this.deps.openNextContext!({ emit: (msg) => records.push(msg) });
    } catch (err) {
      if (span === null) throw err;
      const errorMessage = messageOf(err);
      yield* this.emitCompactionEnd(span.reason, span.mode, "fatal", { ...attempt, errorMessage });
      return { status: "fatal", errorMessage };
    }
    if (span !== null) {
      yield* this.emitCompactionEnd(span.reason, span.mode, "completed", {
        ...attempt,
        ...span.error,
      });
    }
    const built = opening ? await opening() : undefined;
    yield* this.adoptContext(opened, records);
    // A compaction span replaces the opening or clears it (a discard has none); a replacement
    // with no handoff keeps the opening the replaced context had.
    this.openingSummary = built ?? (span === null ? this.openingSummary : null);
    if (!built) return { status: "completed" };
    return { status: "completed", opening: built };
  }

  /**
   * Makes an opened context the running one: swaps in its LLM object, adopts
   * whatever the opened context brings — its session_meta and toolset records for the rotated
   * Trace file's head, its engine settings — and resets the Session turn count and context
   * usage counter, then yields the records the opener published (after the compaction_end,
   * which must land in the old file).
   * Trace **does not** split files immediately — that's deferred until the next message that
   * needs writing, when it rotates and opens with the context's session_meta and records,
   * streaming the meta (see `openPendingContext`), avoiding an empty file if no further messages
   * follow the compaction or the switch.
   */
  private async *adoptContext(
    opened: OpenedContext,
    records: AmspRecord[],
  ): AsyncGenerator<AmspRecord> {
    this.pendingTraceRotation = true;
    this.llm = opened.llm;
    if (opened.sessionMeta) this.contextMeta = opened.sessionMeta;
    if (records.length > 0) this.contextRecords = records;
    if (opened.maxTurns !== undefined) this.maxTurns = opened.maxTurns;
    // The new context's baseline. A `readCompaction` provider re-reads the same file at the
    // next checkpoint and agrees with it; what this settles is the Session that has no
    // provider, where the rotation is still the only way compaction settings change.
    if (opened.compaction) this.compaction = opened.compaction;
    this.sessionTurns = 0;
    this.lastRequestTotal = 0;
    this.canonicalHistory = [];
    this.canonicalHistoryOrigins = [];
    this.canonicalCarryOver = [];
    this.canonicalCarryOverOrigins = [];
    if (opened.origin) {
      this.currentOrigin = opened.origin;
    } else if (opened.sessionMeta) {
      const p = opened.sessionMeta.payload as {
        provider?: string;
        model_id?: string;
        system_prompt?: string;
      };
      if (typeof p.provider === "string" && typeof p.model_id === "string") {
        this.currentOrigin = {
          provider: p.provider,
          modelId: p.model_id,
          ...(typeof p.system_prompt === "string" ? { systemPrompt: p.system_prompt } : {}),
        };
      }
    }
    // First-run records no run has written yet describe the context this one replaces: they
    // are dropped with it rather than written into this context's file.
    this.pendingBootstrapRecords = null;
    // Lets compactability() distinguish "just compacted" from "hasn't chatted yet" — both have
    // sessionTurns === 0, but they mean two completely different things to the user (being told
    // "no completed conversation turns yet" right after compacting is as good as saying nothing).
    this.fromCompaction = true;
    yield* records;
  }

  /** Yields and records a compaction start event (carrying reason/mode/current context usage/Session cumulative turns). */
  private async *emitCompactionBegin(
    reason: CompactionReason,
    mode: CompactionMode,
  ): AsyncGenerator<AmspRecord> {
    const msg = compactionBegin({
      reason,
      mode,
      context: this.lastRequestTotal,
      turns: this.sessionTurns,
    });
    yield msg;
    await this.write(msg);
  }

  /** Yields and records a compaction stop event: the result status — `completed` replaced the context, and with an error pair it did so without a full summary — plus its share of the RetryDetail block (final attempt ordinal, error detail). */
  private async *emitCompactionEnd(
    reason: CompactionReason,
    mode: CompactionMode,
    status: StopReason,
    detail?: { attempt?: number; errorCode?: ErrorCode; errorMessage?: string },
  ): AsyncGenerator<AmspRecord> {
    const msg = compactionEnd({ reason, mode, status, ...detail });
    yield msg;
    await this.write(msg);
  }

  /** User interruption, or the turn cap: emits an abort event carrying the machine-readable cause. Cleanup/resending is managed centrally by `run` via carry-over; the LLM history is never touched again. */
  private async *emitAbort(
    errorCode: "user_abort" | "backoff_interrupted" | "compaction_interrupted" | "max_turns",
    errorMessage?: string,
  ): AsyncGenerator<AmspRecord> {
    const msg = abortEvent(errorCode, errorMessage);
    yield msg;
    await this.write(msg);
  }

  /**
   * Builds the interruption resend content (carry-over, interruption cleanup)
   * based on the LLM's terminal state. Used only for the **exit** cleanup of the statuses that
   * end the run: `aborted` and `fatal` (a retried `retryable` does not reach here, and neither
   * does reconnect retry: retry input is assembled by withRetriedTurns, appending
   * `[turn_retried]` with the failed attempt's output, distinct from the user-interruption
   * `[turn_aborted]`):
   * - Model output completed (case A, outcome=completed): MMSP already committed an
   *   assistant turn containing `tool_call`, so it can only be resent as a structured
   *   `tool_call_output` to pair with it (cannot flatten, or the already-committed tool_call
   *   would be left unanswered and rejected).
   * - Model output incomplete (case B): the `tool_call_output` in this turn's input (paired
   *   with the previous completed turn) is kept as-is; the text input and this turn's
   *   thinking/text/tool call/result are flattened into a single `[turn_aborted]` plain-text
   *   user message.
   * Docs: /docs/agent-loop § "Interruption and carry-over".
   */
  private buildCarryOver(attemptInput: AmspRecord[], turn: TurnResult): AmspRecord[] {
    if (turn.outcome.status === "completed") {
      // Case A: every **committed** tool_call must have a paired output. If execution was
      // interrupted and some tool_calls were committed but never dispatched/completed, backfill
      // an interrupted-state placeholder for each, avoiding an unanswered tool_use in the next
      // turn that the provider would reject.
      const haveIds = new Set(
        turn.toolOutputs.map((o) => (o.payload as { tool_call_id?: string }).tool_call_id),
      );
      const backfill = turn.toolCalls
        .filter((tc) => !haveIds.has(tc.payload.tool_call_id))
        .map((tc) =>
          toolCallOutput({
            output: "[interrupted: tool aborted by user]",
            toolCallId: tc.payload.tool_call_id,
            status: "aborted",
          }),
        );
      // Placeholders are sent to the model only and not written to Trace (synthetic carry-over
      // isn't persisted); resumption replay re-synthesizes placeholders as needed to guarantee
      // pairing (pairing fallback). Real outputs were already
      // written when produced.
      return backfill.length ? [...turn.toolOutputs, ...backfill] : turn.toolOutputs;
    }
    return this.flattenCarryOver(attemptInput, turn);
  }

  /**
   * Case B: flattens this attempt's input and its produced content into carry-over. Structured
   * `tool_call_output` in the input (paired with the previous completed turn) is kept as-is;
   * everything else (text input, model thinking/text, this attempt's tool calls/results) is
   * transcribed into a single `[turn_aborted]` plain-text user message (includes all
   * completed and incomplete messages, including partial thinking/text). If the input text is
   * itself already a `[turn_aborted]` block (from a previous attempt or a previous run's
   * carry-over), its content is unwrapped and merged in, keeping a single-level structure. The
   * block ends with one `[request_error]` line when this attempt failed (`fatal` or
   * `retryable`): the failure's code and text, so the next request — the user's next message,
   * or a host's Retry — tells the model why the turn is being sent again. A merged block's own
   * request_error line is dropped first, so there is never more than one, and a user
   * interruption (no error) leaves none.
   *
   * TODO(multimodal): only text input is currently kept — `image_url` / `inline_data` input is
   * lost during flatten (the `[turn_aborted]` structure has no corresponding transcription yet);
   * multimodal carry-over support to be added later.
   */
  private flattenCarryOver(attemptInput: AmspRecord[], turn: TurnResult): AmspRecord[] {
    const structured = attemptInput.filter(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    );
    const textInputs = attemptInput.filter((m) => (m.payload as { type?: string }).type === "text");
    const flattened = this.buildTurnAbortedRecord(textInputs, turn);
    return [...structured, flattened];
  }

  /**
   * Preserves unprojected canonical `tool_call_output` records and their original turn origins
   * when an attempt fails or aborts on a switched model, while recording per-attempt origin
   * metadata on the flattened `[turn_aborted]` message.
   */
  private buildCanonicalCarryOver(
    canonicalInput: AmspRecord[],
    canonicalOrigins: (TurnOriginIdentity | undefined)[],
    turn: TurnResult,
  ): { records: AmspRecord[]; origins: (TurnOriginIdentity | undefined)[] } {
    const structured: AmspRecord[] = [];
    const structuredOrigins: (TurnOriginIdentity | undefined)[] = [];
    const textInputs: AmspRecord[] = [];
    for (let i = 0; i < canonicalInput.length; i++) {
      const m = canonicalInput[i]!;
      const t = (m.payload as { type?: string }).type;
      if (t === "tool_call_output") {
        structured.push(m);
        structuredOrigins.push(canonicalOrigins[i]);
      } else if (t === "text") {
        textInputs.push(m);
      }
    }
    const flattened = this.buildTurnAbortedRecord(textInputs, turn);
    return {
      records: [...structured, flattened],
      origins: [...structuredOrigins, this.currentOrigin],
    };
  }

  /** Builds a `[turn_aborted]` user message tagged with structured attempt origins for lossless projection. */
  private buildTurnAbortedRecord(textInputs: AmspRecord[], turn: TurnResult): AmspRecord {
    const prefixLines: string[] = [];
    const attempts: SyntheticTurnAttempt[] = [];
    for (const m of textInputs) {
      const structured = getSyntheticTurnMeta(m);
      if (structured) {
        prefixLines.push(...structured.prefixLines);
        attempts.push(...structured.attempts);
        continue;
      }
      const t = (m.payload as TextPayload).text;
      const inner = unwrapSyntheticBlock(t);
      if (inner !== null) {
        const kept = stripRequestErrorLines(inner);
        if (kept) prefixLines.push(kept);
      } else {
        prefixLines.push(transcribeUserInput(t));
      }
    }
    attempts.push({
      origin: this.currentOrigin,
      assistantSegments: turn.assistantSegments,
      toolCalls: turn.toolCalls,
      toolOutputs: turn.toolOutputs,
    });
    const errorLine = requestErrorLine(turn.outcome);
    const meta = {
      kind: "turn_aborted" as const,
      prefixLines,
      attempts,
      errorLine,
    };
    const rendered = renderSyntheticTurnRecord(meta) ?? buildTurnAbortedBlock([]);
    return attachSyntheticTurnMeta(userText(rendered), meta);
  }

  /**
   * Builds the `[turn_retried]` record appended to reconnect retry attempts, tagged with
   * structured attempt origins so foreign switches can strip uncommitted partial reasoning.
   */
  private buildRetriedBlockRecord(failedTurns: TurnResult[]): AmspRecord | null {
    const attempts: SyntheticTurnAttempt[] = failedTurns.map((t) => ({
      origin: this.currentOrigin,
      assistantSegments: t.assistantSegments,
      toolCalls: t.toolCalls,
      toolOutputs: t.toolOutputs,
    }));
    const last = failedTurns.at(-1);
    const errorLine = last ? requestErrorLine(last.outcome) : null;
    const meta = {
      kind: "turn_retried" as const,
      prefixLines: [],
      attempts,
      errorLine,
    };
    const rendered = renderSyntheticTurnRecord(meta);
    if (rendered === null) return null;
    return attachSyntheticTurnMeta(userText(rendered), meta);
  }

  /**
   * Performs the deferred Trace rotation when one is pending: splits the file and opens it with
   * the current context's head — its session_meta, its records (its MCP connect pair, if any,
   * and its toolset), then the text it opens with (`openingSummary`: a summary, a hand-off
   * note, or a switch's handoff), the one place a context's opening is written. Best-effort
   * like every Trace write. Returns the session_meta it wrote (attempted, whatever the
   * outcome), for the caller to stream; null when nothing was pending. Reached through
   * `openPendingContext` by the first write after a compaction or a switch, and through `write`
   * as a backstop.
   */
  private async rotateIfPending(): Promise<AmspRecord | null> {
    const trace = this.deps.trace;
    if (!trace || !this.pendingTraceRotation) return null;
    this.pendingTraceRotation = false;
    try {
      if (trace.rotate) await trace.rotate();
      if (this.contextMeta) await trace.write(this.contextMeta);
      for (const record of this.contextRecords) await trace.write(record);
      if (this.openingSummary) await trace.write(this.openingSummary);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] rotate failed: ${message}\n`);
    }
    return this.contextMeta ?? null;
  }

  /**
   * Opens the file a compaction or a switch left pending, when one is, and streams its
   * session_meta: the main Session's every session_meta is on the stream exactly once, at the
   * moment it is written. Called right before the write that opens the file — the run's input (a Task's
   * first write, after its `task_begin`; the Session calls it before yielding a continued
   * Task's input) and a mid-Task summary. The records the opener emitted were streamed when the
   * context opened and are only written here.
   */
  async *openPendingContext(): AsyncGenerator<AmspRecord> {
    const opened = await this.rotateIfPending();
    if (opened) yield opened;
  }

  /**
   * Trace writes are **best-effort**: observability should never interrupt the ReAct
   * loop, so write failures only warn rather than throw. The first write after compaction first
   * performs the deferred Trace rotation (see `rotateIfPending`) — a backstop: the two writes
   * that come first after a compaction (a run's input, a mid-Task summary) open the file through
   * `openPendingContext`, which streams its session_meta.
   */
  private async write(msg: AmspRecord): Promise<void> {
    await this.rotateIfPending();
    if (!this.deps.trace) return;
    try {
      await this.deps.trace.write(msg);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] write failed: ${message}\n`);
    }
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Why a compaction call may not run (its `[tool error]` text), or null when it may: no round left (no gate), or the gate's refusal — a gate that throws refuses with its message. */
function compactionRefusal(
  toolCall: AmspRecord<ToolCallPayload>,
  gate: CompactionToolGate | undefined,
): string | null {
  if (gate === undefined) return "the compaction request expects a summary, not tool calls";
  try {
    const verdict = gate(toolCall);
    return verdict.allow ? null : verdict.reason;
  } catch (err) {
    return messageOf(err);
  }
}

/**
 * The summary a committed compaction reply holds, or null. Text only: whatever extracts
 * non-empty — the lenient rule, which takes a tagless reply. Beside tool calls only a closed,
 * non-empty `[summary]` block is one; the text is then a preamble.
 */
function compactionSummary(text: string, calledTools: boolean): string | null {
  if (calledTools) {
    const tagged = summaryInTags(text);
    if (!tagged?.closed || tagged.text === "") return null;
  }
  return extractSummary(text) || null;
}

/** The reminder line, `{{ROUNDS_USED}}` and `{{ROUNDS_LEFT}}` filled. */
function fillReminder(template: string, used: number, max: number): string {
  return template
    .replaceAll("{{ROUNDS_USED}}", String(used))
    .replaceAll("{{ROUNDS_LEFT}}", String(max - used));
}

/**
 * Whether a compaction request's record rides the output stream (issue #290; every record is
 * written, and its token_usage always rides): the partial thinking, text and tool-call
 * fragments verbatim (all three phases, so the server's live tail opens and closes its fragment
 * and a join mid-compaction is seeded with the accumulated prefix) and the complete tool calls,
 * as a turn streams them; a complete thinking or text only when no partial of its kind carried
 * content, and never a blank one — so consumers see each character once.
 */
function streamsInSpan(msg: AmspRecord, partials: { text: boolean; thinking: boolean }): boolean {
  const p = msg.payload as { type?: string; text?: string; thinking?: string };
  if (p.type === "partial_text") {
    if (typeof p.text === "string" && p.text !== "") partials.text = true;
    return true;
  }
  if (p.type === "partial_thinking") {
    if (typeof p.thinking === "string" && p.thinking !== "") partials.thinking = true;
    return true;
  }
  if (p.type === "partial_tool_call") return true;
  if (!isCompleteModelMessage(msg)) return false;
  if (p.type === "text") return !partials.text && p.text !== "";
  if (p.type === "thinking") return !partials.thinking && p.thinking !== "";
  return p.type === "tool_call";
}

/**
 * The output answering each call, in call order and once per tool_call_id (a provider reusing
 * an id is answered once); undefined for a call that has none.
 */
function outputsByCall(
  ids: readonly string[],
  outputs: readonly AmspRecord[],
): (AmspRecord | undefined)[] {
  const byId = new Map<string, AmspRecord>();
  for (const out of outputs) {
    const id = (out.payload as { tool_call_id?: string }).tool_call_id;
    if (id !== undefined) byId.set(id, out);
  }
  return [...new Set(ids)].map((id) => byId.get(id));
}

/**
 * The `[request_error]` line for a failed attempt's outcome (`fatal` or `retryable`, with
 * whatever code and text it carries — an idle timeout has a code and no text), or null for an
 * outcome that is no failure: a completed request, or a user interruption.
 */
function requestErrorLine(outcome: LLMOutcome): string | null {
  if (outcome.status !== "fatal" && outcome.status !== "retryable") return null;
  if (outcome.errorCode === undefined && outcome.errorMessage === undefined) return null;
  return transcribeRequestError(outcome.errorCode, outcome.errorMessage);
}
