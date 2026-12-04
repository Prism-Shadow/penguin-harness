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
  buildTurnAbortedBlock,
  buildTurnRetriedBlock,
  extractCarriedUserRequest,
  MARKER_TAGS,
  startsWithMarker,
  stripRequestErrorLines,
  transcribeRequestError,
  transcribeText,
  transcribeThinking,
  transcribeToolCall,
  transcribeToolCallOutput,
  transcribeUserInput,
  unwrapSyntheticBlock,
  userSteeringText,
} from "@prismshadow/amsp/markers";
import type { CarriedUserRequestItem } from "@prismshadow/amsp/markers";
import type {
  ErrorCode,
  ApprovalDecision,
  CompactionMode,
  CompactionReason,
  AmspRecord,
  StopReason,
  TextPayload,
  TextSender,
  ThinkingPayload,
  TokenCounts,
  TokenUsagePayload,
  ToolCallOutputPayload,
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
  ToolDefinition,
} from "../interfaces/index.js";
import { DEFAULT_MAX_TURN_ATTEMPTS, isInterruptedToolCall } from "../interfaces/llm.js";
import { MergeQueue } from "../internal/merge-queue.js";
import {
  approximateMessagesTokens,
  approximateTokens,
  compactionReserve,
  resolveContextWindow,
} from "../llm/context-limits.js";
import {
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES,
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
import type {
  ResolvedCompactionPolicy,
  ResolvedPruneToolOutputs,
  ResolvedRestoreState,
} from "../state/compaction-config.js";
import type { ModelRef } from "../state/project-config.js";
import { runCompactionHooks } from "../hooks/compaction-hook.js";
import type { CompactionHook } from "../hooks/compaction-hook.js";
import {
  applyCircuitBreakerTransition,
  assembleHistoryAndCarryOver,
  assembleOpeningMessage,
  cloneCanonicalTurn,
  collectRestoreState,
  CompactionFocusError,
  computeHeadroomLimits,
  estimateFirstRequestTotalTokens,
  evaluateToolOutputPruning,
  executeCompactionPipeline,
  flattenCarriedTurnsToRecords,
  isHumanReadEpochBoundary,
  projectTurnsForModel,
  reconstructTrimStateFromOpening,
  renderRestoredStateSections,
  runIterativeHeadroomTrim,
  validateCompactFocusInput,
} from "./compaction/index.js";
import type {
  CanonicalTurn,
  CompactionRuntimeState,
  CompactionTurnResult,
  ExecutePipelineResult,
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  PendingTurnOneTrimState,
  PipelineOpenedContext,
  RestorationPolicy,
} from "./compaction/index.js";

/** Trace sink: `write` a complete/event/meta message; `rotate` starts a new file (compaction splits files). */
export interface TraceSink {
  write(msg: AmspRecord): Promise<void>;
  /** Optional: start a new Trace file (index+1), used to record the new model context after compaction. */
  rotate?(): Promise<void>;
  /** Optional: atomically start a new Trace file with its complete initial header (`session_meta`, opener records, and opening). */
  rotateWithHeader?(headerRecords: readonly AmspRecord[]): Promise<void>;
  /** Optional: absolute path of the file the next `write` lands in (what stop hooks read the conversation from). */
  currentPath?(): string;
  /** Optional: current 1-based shard index. */
  currentIndex?(): number;
  /** Optional: root `traces/` directory owning this Session's shards and checkpoints. */
  tracesRootDir?(): string;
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
  /** Optional post-turn soft trigger ratio in `[0.5, 1.0)`. */
  postTurnRatio?: number;
  /** Consecutive automatic failure ceiling before tripping the dual circuit breaker (default `3`). */
  maxConsecutiveFailures?: number;
  /** Deterministic pre-summary tool-output pruning settings (Stage 1). */
  pruneToolOutputs?: ResolvedPruneToolOutputs;
  /** Verbatim recent-turn retention token budget (default `0`). */
  retainTokens?: number;
  /** Optional auxiliary summarization model `{ provider, model_id }`. */
  summarizeModel?: ModelRef;
  /** Confined working-state restoration toggles (Stage 3). */
  restoreState?: ResolvedRestoreState;
  /** Full resolved two-layer compaction policy when supplied by `Agent`. */
  policy?: ResolvedCompactionPolicy;
  /** Deterministic SHA-256 digest of the resolved compaction policy. */
  configDigest?: string;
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
  /** Whether this context's model accepts image inputs (`false` strips images during retained-tail projection). */
  modelHasVision?: boolean;
  /** Maximum LLM turns per Task in this context; -1 removes the cap. */
  maxTurns?: number;
  /** Compaction settings of this context (thresholds, mode, Prompt). */
  compaction?: CompactionSettings;
  /** Commits staged target resources (environment/hooks/meta) once durable closure succeeds. */
  onCommit?: () => void;
  /** Discards staged target resources if compaction aborts or fails before closure. */
  onAbort?: () => void;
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
  /** Compaction trigger hooks consulted at turn/Task checkpoints when built-in triggers did not fire (PRFC-0046). */
  compactionHooks?: readonly CompactionHook[];
}

/**
 * Engine initial state (used for Session resumption): derived by replaying Trace, so the
 * resumed engine behaves the same as before the process
 * exited. Not passed when creating a normal new Session.
 */
export interface EngineInitialState {
  /** Pending input (carry-over): resent alongside new input on the first `run` after resumption (synthetic placeholders exist only in memory, never written to Trace). */
  carryOver?: AmspRecord[];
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
  /** Carried pre-open turns recovered from the shard. */
  retainedTurns?: CanonicalTurn[];
  /** Local committed canonical turns recovered from the open shard. */
  localTurns?: CanonicalTurn[];
  /** Extracted shard-head opening without `[Carried user request]` items. */
  priorOpening?: AmspRecord | null;
  /** Recovered dual circuit-breaker state from Trace records. */
  compactionState?: CompactionRuntimeState;
  /** Whether the resumed context's active model accepts image inputs (`true` unless explicitly `false`). */
  modelHasVision?: boolean;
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
  buildHandoff?: (
    template?: string,
    error?: { errorCode?: ErrorCode; errorMessage?: string },
  ) => AmspRecord | Promise<AmspRecord>;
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
  /** Workspace root directory for `prune_tool_outputs` file-read dedup and `restore_state`. */
  workspaceDir?: string;
  /** Session-scoped scratchpad directory (`<agentDir>/scratchpad/<sessionId>`) for `restore_state.scratchpad_plan`. */
  sessionScratchpadDir?: string;
  /** Live getter returning the Session's current confined restoration policy (`denyAll`, `maskPaths`, `protectedPaths`). */
  restorationPolicy?: () => RestorationPolicy | undefined;
  /** Optional builder for isolated compaction clients (`summarize_model` and `overflow_trim_head` retries). */
  createIsolatedCompactionClient?: (
    req: IsolatedCompactionClientRequest,
  ) => Promise<IsolatedCompactionClientHandle | null>;
  /** Optional clock override (ms) for deterministic `pre_turn` idle-window testing; defaults to `Date.now`. */
  nowMs?: () => number;
  /** Whether the initial context's model accepts image inputs (`false` strips images on projection). */
  modelHasVision?: boolean;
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
  /** Complete non-interrupted model messages produced by this turn (`thinking`, `text`, `tool_call`), for canonical turn tracking. */
  committedAssistant: AmspRecord[];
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
  /** Carried pre-open canonical turns inherited by the active context. */
  private retainedTurns: CanonicalTurn[] = [];
  /** Committed local canonical turns recorded on the active shard. */
  private localTurns: CanonicalTurn[] = [];
  /** Shard-head opening record (`openingWithoutCarried`) active across this shard's turns. */
  private activePriorOpening: AmspRecord | null = null;
  /** Dual circuit-breaker and `no_reclaim` state across the Session. */
  private compactionState: CompactionRuntimeState;
  /** Queued on-demand compaction (`penguin session compact` or deferred discard-mode hook), cancelled on Task abort. */
  private queuedCompact: { reason: "manual" | "hook"; focus?: string } | null = null;
  /** Mandatory minimal token floor when `noReclaimArmed` is set. */
  private noReclaimFloor = 0;
  /** Compaction settings returned by the latest `openNextContext`, applied at `adoptContext`. */
  private pendingOpenedCompaction: CompactionSettings | undefined;
  /** Whether the active model accepts image inputs (`true` unless explicitly `false`). */
  private currentModelHasVision = true;
  /** Structured opening state held while `pendingTraceRotation` is armed for deferred Turn-1 headroom re-trim. */
  private pendingTrimState: PendingTurnOneTrimState | null = null;
  /** Progress cursor (`-1` before `rotate()`, `0..N` during header writes) for custom `TraceSink`s without `rotateWithHeader`. */
  private legacyRotateHeaderProgress = -1;

  /** Whether a `run` is in flight (the Session's notice routing keys on this: a running task delivers notices at the next boundary; an idle one goes through the host). */
  get isTaskRunning(): boolean {
    return this.taskRunning;
  }

  /** Current circuit-breaker and `no_reclaim` state snapshot. */
  getCompactionRuntimeState(): CompactionRuntimeState {
    return { ...this.compactionState };
  }

  /** Queues an on-demand compaction for the next turn checkpoint (replacing any earlier queued focus). */
  queueCompact(focus?: string): void {
    const normalized = validateCompactFocusInput(focus);
    this.queuedCompact =
      normalized !== undefined ? { reason: "manual", focus: normalized } : { reason: "manual" };
  }

  /** Cancels any pending queued compaction (e.g. when a running Task aborts before reaching a checkpoint). */
  cancelQueuedCompact(): void {
    this.queuedCompact = null;
  }

  /** Whether an on-demand compaction is currently queued on the running Task. */
  hasQueuedCompact(): boolean {
    return this.queuedCompact !== null;
  }

  /** Live snapshot of Task/queue/steering/notice state for dry-run preview consistency. */
  liveCheckpointState(): {
    taskRunning: boolean;
    hasQueuedCompact: boolean;
    queuedCompactReason?: "manual" | "hook";
    queuedCompactFocus?: string;
    hasSteering: boolean;
    hasPendingNotices: boolean;
  } {
    return {
      taskRunning: this.taskRunning,
      hasQueuedCompact: this.queuedCompact !== null,
      ...(this.queuedCompact !== null ? { queuedCompactReason: this.queuedCompact.reason } : {}),
      ...(this.queuedCompact?.focus !== undefined
        ? { queuedCompactFocus: this.queuedCompact.focus }
        : {}),
      hasSteering: this.steeringQueue.length > 0,
      hasPendingNotices: this.pendingNoticeCount() > 0,
    };
  }

  /** Current compaction metrics snapshot for `stop` hooks and diagnostics. */
  compactionMetrics(): {
    contextTokens: number;
    compactionThreshold: number;
    contextWindow: number;
    sessionTurns: number;
    mode: CompactionMode | undefined;
  } {
    const window =
      resolveContextWindow(
        this.contextMeta && isSessionMeta(this.contextMeta)
          ? this.contextMeta.payload.model_context_window
          : undefined,
      ) ?? 128_000;
    return {
      contextTokens: this.lastRequestTotal,
      compactionThreshold: this.compaction?.maxContextLength ?? -1,
      contextWindow: window,
      sessionTurns: this.sessionTurns,
      mode: this.compaction?.mode,
    };
  }

  /** Resets circuit-breaker counters and `no_reclaim` (e.g., on `session_update`). */
  async notifyModelUpdated(): Promise<void> {
    this.compactionState.consecutiveSummarizeFailures = 0;
    delete this.compactionState.lastSummarizeErrorCode;
    this.compactionState.consecutiveFatalRotations = 0;
    this.compactionState.noReclaimArmed = false;
    this.noReclaimFloor = 0;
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
    const init = deps.initialState;
    this.compactionState = init?.compactionState
      ? {
          ...init.compactionState,
          ...(init.compactionState.configDigest === undefined &&
          deps.compaction?.configDigest !== undefined
            ? { configDigest: deps.compaction.configDigest }
            : {}),
        }
      : {
          consecutiveSummarizeFailures: 0,
          consecutiveFatalRotations: 0,
          noReclaimArmed: false,
          ...(deps.compaction?.configDigest !== undefined
            ? { configDigest: deps.compaction.configDigest }
            : {}),
        };
    // Session resumption: apply the initial state derived from replay.
    if (init) {
      this.pendingCarryOver = init.carryOver ?? [];
      this.pendingSummary = init.pendingSummary ?? null;
      this.openingSummary = init.openingSummary ?? this.pendingSummary;
      this.sessionTurns = init.sessionTurns ?? 0;
      this.fromCompaction = init.fromCompaction ?? false;
      this.lastSessionTokens = init.sessionTokens ?? emptyTokenCounts();
      this.lastRequestTotal = init.lastRequestTotal ?? 0;
      this.pendingTraceRotation = init.pendingTraceRotation ?? false;
      this.retainedTurns = (init.retainedTurns ?? []).map(cloneCanonicalTurn);
      this.localTurns = (init.localTurns ?? []).map(cloneCanonicalTurn);
      this.activePriorOpening =
        init.priorOpening !== undefined ? init.priorOpening : (this.openingSummary ?? null);
      this.noReclaimFloor = this.compactionState.noReclaimArmed
        ? (this.compactionState.noReclaimFloor ?? init.lastRequestTotal ?? 0)
        : 0;
    }
    this.currentModelHasVision = (init?.modelHasVision ?? deps.modelHasVision) !== false;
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
      this.queuedCompact = null;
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
    this.pendingCarryOver = [];
    const prefix = summary ? [summary, ...carryOver] : carryOver;
    let input = prefix.length ? [...prefix, ...newMessages] : newMessages;
    // A run with no Prompt of its own (a host's Retry of a failed or interrupted run) sends what
    // is held. With nothing held either — no summary, no carry-over, no background notice to
    // ride the first request — there is no request to make: end here, before anything is
    // written, rather than send the provider an empty input. Hosts ask `hasPendingInput` first;
    // this is the backstop.
    if (input.length === 0 && this.pendingNoticeCount() === 0) return null;

    // Consult user-prompt hooks in memory ahead of `openPendingContext` when a Prompt is present,
    // so Turn-1 headroom checks see hook-injected model records before `_002.jsonl` publishes its
    // header while preserving the exact `session_meta -> newMessages -> hook records` stream/Trace order.
    let hookExpanded: UserPromptOutcome | null = null;
    const hookContexts: AmspRecord[] = [];
    if (opts?.userPrompt && newMessages.length > 0 && !signal?.aborted) {
      try {
        hookExpanded = await opts.userPrompt(newMessages, signal);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`[penguin] userPrompt consult threw: ${message}; ignoring.\n`);
      }
      for (const record of hookExpanded?.records ?? []) {
        if (isModelMessage(record)) hookContexts.push(record);
      }
    }

    // Drain idle background notices before Turn-1 sizing so deferred `_002.jsonl` header sizing
    // sees `newMessages` + `hookContexts` + `queuedNotices` together without duplicating `hookContexts`.
    const queuedNotices = this.deps.backgroundNotices ? this.deps.backgroundNotices.drain() : [];
    let hookContextsAppended = false;
    if (
      this.pendingTraceRotation &&
      this.fromCompaction &&
      this.localTurns.length === 0 &&
      (this.retainedTurns.length > 0 || this.openingSummary !== null)
    ) {
      const adjusted = this.retrimPendingTurnOneBeforeOpen([
        ...carryOver,
        ...newMessages,
        ...hookContexts,
        ...queuedNotices,
      ]);
      if (adjusted !== null) {
        input = adjusted;
        hookContextsAppended = true;
      }
    }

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
    if (hookExpanded) {
      for (const record of hookExpanded.records) {
        yield record;
        await this.write(record);
      }
      if (!hookContextsAppended && hookContexts.length > 0) input = [...input, ...hookContexts];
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
      this.pendingCarryOver = hookContextsAppended ? input : [...input, ...queuedNotices];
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
    for (const notice of queuedNotices) {
      yield notice;
      await this.write(notice);
    }
    if (!hookContextsAppended && queuedNotices.length > 0) {
      nextInput = [...nextInput, ...queuedNotices];
    }
    const startNotices = yield* this.deliverBackgroundNotices();
    if (startNotices.length > 0) nextInput = [...nextInput, ...startNotices];

    // If `_002.jsonl` was already published on an earlier failed/aborted Turn-1 attempt and new
    // Turn-1 inputs overflow `hardLimit` while `retainedTurns` are still held, rotate append-only
    // to `_003.jsonl` carrying the unanswered `_002.jsonl` human inputs in `[Carried user request]`.
    const hasPendingToolOutputsAtStart = nextInput.some(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    );
    if (
      !this.pendingTraceRotation &&
      this.fromCompaction &&
      this.localTurns.length === 0 &&
      this.retainedTurns.length > 0 &&
      this.compaction &&
      this.compaction.mode !== "discard" &&
      !hasPendingToolOutputsAtStart &&
      this.deps.openNextContext
    ) {
      const overHard = this.exceedsActiveHardLimit(nextInput);
      if (overHard) {
        const rotated = yield* this.runCompactionPipeline("context", nextInput, {
          signal,
          approve,
          preservePendingHumanInputs: true,
        });
        if (rotated.status === "completed") {
          yield* this.openPendingContext();
          nextInput = [
            ...(rotated.pendingOpening ? [rotated.pendingOpening] : []),
            ...(rotated.postRotationCarryOver ?? []),
            ...nextInput.filter(
              (m) => (m.payload as { type?: string }).type !== "tool_call_output",
            ),
          ];
        } else if (rotated.status === "aborted") {
          this.pendingCarryOver = nextInput;
          yield* this.emitAbort("compaction_interrupted");
          return { kind: "abort", errorCode: "compaction_interrupted" };
        }
      }
    }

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
        this.pendingCarryOver = nextInput;
        const errorMessage = `reached max turns (${this.maxTurns})`;
        yield* this.emitAbort("max_turns", errorMessage);
        return { kind: "max_turns", errorCode: "max_turns", errorMessage };
      }
      turnCount += 1;

      // Deterministic finite `window_ceiling` guard before attempt 1.
      // Never run `discard` mid-Task or while tool outputs are active: `discard` is strictly
      // deferred to natural Task boundaries so an active tool call/result is never wiped.
      const windowOverflow = this.checkPreDispatchWindowCeiling(nextInput);
      if (windowOverflow.exceeded) {
        const hasToolOuts = nextInput.some(
          (m) => (m.payload as { type?: string }).type === "tool_call_output",
        );
        const allowDiscardHere =
          this.compaction?.mode !== "discard" ||
          (turnCount === 1 &&
            !hasToolOuts &&
            this.steeringQueue.length === 0 &&
            this.pendingNoticeCount() === 0);
        if (
          this.retainedTurns.length + this.localTurns.length > 0 &&
          this.compaction &&
          allowDiscardHere &&
          this.deps.openNextContext
        ) {
          const shed = yield* this.runCompactionPipeline("context", nextInput, {
            signal,
            approve,
            preservePendingHumanInputs: true,
          });
          if (shed.status === "completed") {
            yield* this.openPendingContext();
            nextInput = [
              ...(shed.pendingOpening ? [shed.pendingOpening] : []),
              ...(shed.postRotationCarryOver ?? []),
              ...nextInput.filter(
                (m) => (m.payload as { type?: string }).type !== "tool_call_output",
              ),
            ];
          } else if (shed.status === "aborted") {
            this.pendingCarryOver = nextInput;
            yield* this.emitAbort("compaction_interrupted");
            return { kind: "abort", errorCode: "compaction_interrupted" };
          }
        }
        const recheck = this.checkPreDispatchWindowCeiling(nextInput);
        if (recheck.exceeded) {
          const errorMessage =
            "Input exceeds model context window ceiling with no evictable conversation history.";
          const level = this.effectiveThinkingLevel();
          const startEvt = requestBegin(level);
          yield startEvt;
          await this.write(startEvt);
          const stopEvt = requestEnd("fatal", { errorCode: "invalid_input", errorMessage });
          yield stopEvt;
          await this.write(stopEvt);
          this.pendingCarryOver = nextInput;
          return { kind: "llm_failure", errorCode: "invalid_input", errorMessage };
        }
      }

      const failedTurns: TurnResult[] = [];
      let attemptInput = nextInput;
      // Two counters, because the ladder and the ceiling answer different questions:
      // `attempts` is every attempt this turn has made, `consecutive` only the tail that
      // received nothing. Both live and die with the turn.
      let attempts = 0;
      let consecutive = 0;
      let turn: TurnResult;

      for (;;) {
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

        // User interruption (the LLM stream was aborted, outcome=aborted, or `signal` fired
        // during tool execution): stop and hand control back to the user.
        if (signal?.aborted || turn.outcome.status === "aborted") {
          const carry = this.buildCarryOver(attemptInput, turn);
          if (turn.outcome.status === "completed") {
            this.recordCommittedLocalTurn(attemptInput, turn.committedAssistant, carry);
          }
          this.pendingCarryOver = carry;
          yield* this.emitAbort("user_abort");
          return { kind: "abort", errorCode: "user_abort" };
        }
        if (turn.outcome.status === "fatal") {
          this.pendingCarryOver = this.buildCarryOver(attemptInput, turn);
          return {
            kind: "llm_failure",
            ...(turn.outcome.errorCode !== undefined ? { errorCode: turn.outcome.errorCode } : {}),
            ...(turn.outcome.errorMessage !== undefined
              ? { errorMessage: turn.outcome.errorMessage }
              : {}),
          };
        }
        // Completed normally.
        if (turn.outcome.status === "completed") {
          this.recordCommittedLocalTurn(attemptInput, turn.committedAssistant, turn.toolOutputs);
          break;
        }

        if (turn.handOff) {
          const refusedTextInputs = nextInput.filter(isTextMessage);
          const handed = yield* this.handOffContext(turn.outcome, refusedTextInputs);
          if ("errorMessage" in handed) {
            this.pendingCarryOver = this.buildCarryOver(attemptInput, turn);
            return { kind: "compaction_failure", errorMessage: handed.errorMessage };
          }
          handoffs += 1;
          nextInput = [...handed.carryOver, ...refusedTextInputs];
          attemptInput = nextInput;
          failedTurns.length = 0;
          consecutive = 0;
          continue;
        }

        if (
          turn.outcome.status === "retryable" &&
          turn.outcome.errorCode === "image_rejected" &&
          hasInputImages(nextInput)
        ) {
          nextInput = replaceInputImages(nextInput);
          failedTurns.push(turn);
          attemptInput = this.withRetriedTurns(nextInput, failedTurns);
          if (attempts >= this.maxTurnAttempts) {
            this.pendingCarryOver = attemptInput;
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

        failedTurns.push(turn);
        attemptInput = this.withRetriedTurns(nextInput, failedTurns);
        if (turn.receivedContent) consecutive = 0;
        if (consecutive >= this.maxReconnects || attempts >= this.maxTurnAttempts) {
          this.pendingCarryOver = attemptInput;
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
          this.pendingCarryOver = attemptInput;
          yield* this.emitAbort("backoff_interrupted");
          return { kind: "abort", errorCode: "backoff_interrupted" };
        }
      }

      // Compaction checkpoint (PRFC-0046): evaluated after every completed ordinary turn when
      // `sessionTurns >= 1`, in priority order:
      // 1. Queued on-demand compaction (`reason: "manual"`)
      // 2. Hard context threshold (`reason: "context"`)
      // 3. Post-turn soft threshold (`reason: "context"`, natural Task boundary only)
      // 4. Turn-count threshold (`reason: "turns"`)
      // 5. Custom `compaction` trigger hooks (`reason: "hook"`, only when 1-4 did not fire)
      // In `mode === "discard"`, EVERY trigger defers until a natural Task boundary.
      const midTask = turn.toolOutputs.length > 0;
      await this.refreshCompaction();
      const atTaskBoundary =
        !midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0;
      const mode = this.compaction?.mode;

      let trigger: {
        reason: CompactionReason;
        focus?: string;
        isPostTurnTrigger?: boolean;
      } | null = null;

      if (this.sessionTurns >= 1 && this.compaction && this.deps.openNextContext) {
        if (this.queuedCompact !== null) {
          if (mode !== "discard" || atTaskBoundary) {
            const queued = this.queuedCompact;
            this.queuedCompact = null;
            trigger = {
              reason: queued.reason,
              ...(mode !== "discard" && queued.focus !== undefined ? { focus: queued.focus } : {}),
            };
          }
        } else {
          const builtin = this.compactionTrigger(atTaskBoundary);
          if (builtin !== null) {
            trigger = builtin;
          } else if (
            opts?.compactionHooks &&
            opts.compactionHooks.length > 0 &&
            !(
              this.deps.sessionMeta &&
              isSessionMeta(this.deps.sessionMeta) &&
              this.deps.sessionMeta.payload.source === "subagent"
            ) &&
            this.compactionState.consecutiveFatalRotations <
              (this.compaction.maxConsecutiveFailures ??
                DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES)
          ) {
            const metrics = this.compactionMetrics();
            const hookOutcome = await runCompactionHooks(opts.compactionHooks, {
              sessionId: this.currentSessionId(),
              ...(this.deps.trace?.currentPath?.() !== undefined
                ? { tracePath: this.deps.trace.currentPath() }
                : {}),
              ...(this.deps.sessionScratchpadDir !== undefined
                ? { scratchpadDir: this.deps.sessionScratchpadDir }
                : {}),
              phase: atTaskBoundary ? "task_end" : "turn_end",
              contextTokens: metrics.contextTokens,
              compactionThreshold: metrics.compactionThreshold,
              contextWindow: metrics.contextWindow,
              sessionTurns: metrics.sessionTurns,
              ...(signal !== undefined ? { signal } : {}),
            });
            for (const ev of hookOutcome.events) {
              yield ev;
              await this.write(ev);
            }
            const postHookBoundary =
              !midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0;
            // Re-check for a higher-priority manual compaction queued while awaiting the hook.
            const liveQueued = this.queuedCompact as {
              reason: "manual" | "hook";
              focus?: string;
            } | null;
            if (liveQueued !== null && liveQueued.reason === "manual") {
              if (mode !== "discard" || postHookBoundary) {
                this.queuedCompact = null;
                trigger = {
                  reason: "manual",
                  ...(mode !== "discard" && liveQueued.focus !== undefined
                    ? { focus: liveQueued.focus }
                    : {}),
                };
              }
            } else if (hookOutcome.compact) {
              if (mode === "discard" && !postHookBoundary) {
                if (liveQueued?.reason !== "manual") {
                  this.queuedCompact = { reason: "hook" };
                }
              } else {
                trigger = {
                  reason: "hook",
                  ...(mode !== "discard" && hookOutcome.focus !== undefined
                    ? { focus: hookOutcome.focus }
                    : {}),
                };
              }
            }
          }
        }
      }

      if (trigger) {
        if (mode === "discard") {
          // Re-verify natural Task boundary right before discard (steering/notices may have
          // arrived while awaiting compaction hooks).
          const stillAtTaskBoundary =
            !midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0;
          if (!stillAtTaskBoundary) {
            if (
              trigger.reason === "manual" ||
              (trigger.reason === "hook" && this.queuedCompact?.reason !== "manual")
            ) {
              this.queuedCompact = {
                reason: trigger.reason,
                ...(trigger.focus !== undefined ? { focus: trigger.focus } : {}),
              };
            }
          } else {
            const result = yield* this.runCompactionPipeline(trigger.reason, [], {
              modeOverride: "discard",
              signal,
              approve,
            });
            if (result.status === "completed") {
              if (this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0) {
                this.pendingSummary = result.pendingOpening ?? null;
                this.pendingCarryOver = [...(result.postRotationCarryOver ?? [])];
                return null;
              }
              // Steering or background notices arrived during the discard rotation: open the
              // new context and drain them cleanly instead of discarding or stranding them.
              yield* this.openPendingContext();
              const injected = [
                ...(yield* this.deliverBackgroundNotices()),
                ...(yield* this.deliverSteering()),
              ];
              nextInput = [
                ...(result.pendingOpening ? [result.pendingOpening] : []),
                ...(result.postRotationCarryOver ?? []),
                ...injected,
              ];
              if (nextInput.length === 0) {
                return null;
              }
              continue;
            }
          }
        } else {
          const result = yield* this.runCompactionPipeline(
            trigger.reason,
            midTask ? turn.toolOutputs : [],
            {
              signal,
              approve,
              ...(trigger.focus !== undefined ? { focus: trigger.focus } : {}),
              ...(trigger.isPostTurnTrigger ? { isPostTurnTrigger: true } : {}),
            },
          );
          if (result.status === "completed") {
            const carryOver = result.postRotationCarryOver ?? [];
            if (!midTask && this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0) {
              this.pendingSummary = result.pendingOpening ?? null;
              this.pendingCarryOver = [...carryOver];
              return null;
            }
            yield* this.openPendingContext();
            const injected = [
              ...(yield* this.deliverBackgroundNotices()),
              ...(yield* this.deliverSteering()),
            ];
            nextInput = [
              ...(result.pendingOpening ? [result.pendingOpening] : []),
              ...carryOver,
              ...injected,
            ];
            if (nextInput.length === 0) {
              nextInput = [userText("Continue from the retained context above.", "harness")];
            }
            continue;
          }
          this.pendingCarryOver =
            result.remainingCarryOver !== undefined
              ? result.remainingCarryOver
              : midTask
                ? turn.toolOutputs
                : [];
          if (midTask) {
            if (result.status === "aborted") {
              yield* this.emitAbort("compaction_interrupted");
              return { kind: "abort", errorCode: "compaction_interrupted" };
            }
            return {
              kind: "compaction_failure",
              ...(result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
            };
          }
          if (result.status === "aborted") return null;
          if (result.status === "fatal") return null;
        }
      }

      const injected = [
        ...(yield* this.deliverBackgroundNotices()),
        ...(yield* this.deliverSteering()),
      ];
      if (!midTask && injected.length === 0) return null;
      const stashed = this.pendingCarryOver;
      this.pendingCarryOver = [];
      nextInput = [...stashed, ...turn.toolOutputs, ...injected];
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

  /** Current in-memory compaction mode, or `undefined` when compaction is unconfigured. */
  currentCompactionMode(): CompactionMode | undefined {
    return this.compaction?.mode;
  }

  /** Refreshes and returns the active `CompactionSettings` snapshot without mutating turn state. */
  async peekCompaction(): Promise<CompactionSettings | undefined> {
    await this.refreshCompaction();
    return this.compaction;
  }

  /** Validates manual `/compact` options (including live-reloaded `mode === "discard"` rejection) and returns the snapshotted settings. */
  async validateCompact(opts?: {
    focus?: string | undefined;
    mode?: CompactionMode;
  }): Promise<CompactionSettings | undefined> {
    const normalizedFocus = validateCompactFocusInput(opts?.focus);
    await this.refreshCompaction();
    if (normalizedFocus !== undefined && (opts?.mode ?? this.compaction?.mode) === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    return this.compaction;
  }

  compact(opts?: {
    signal?: AbortSignal | undefined;
    /** Compacts in this mode whatever the settings say (a model switch always summarizes). */
    mode?: CompactionMode;
    /** Approves the calls of the compaction's tool rounds, as `RunOptions.approve` does a turn's; absent denies them all. */
    approve?: ApproveFn | undefined;
    /** The note used at the hand-off rung instead of the in-place one (a model switch passes its own). */
    handoff?: AmspRecord | undefined;
    /** Optional user focus instruction (`<= 4,000` chars) appended to `summarize` and recorded in the opening. */
    focus?: string | undefined;
    /** True when invoked from `switchContext`. */
    isModelSwitch?: boolean | undefined;
    /** Pre-validated compaction settings snapshot from `validateCompact` so validation and execution never drift. */
    pinnedCompaction?: CompactionSettings | undefined;
    /** Skip in-band summarization during model switch when the outgoing model is unreachable. */
    skipUnreachableInBandSummarize?: boolean | undefined;
    /** Optional hook invoked right before `opened.onCommit()` (e.g. persisting `session_update` before adopting a switched model). */
    beforeCommit?: (() => Promise<void>) | undefined;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    const normalizedFocus = validateCompactFocusInput(opts?.focus);
    const activeMode = opts?.mode ?? opts?.pinnedCompaction?.mode ?? this.compaction?.mode;
    if (normalizedFocus !== undefined && activeMode === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    return this.compactGenerator(opts, normalizedFocus);
  }

  private async *compactGenerator(
    opts:
      | {
          signal?: AbortSignal | undefined;
          mode?: CompactionMode;
          approve?: ApproveFn | undefined;
          handoff?: AmspRecord | undefined;
          focus?: string | undefined;
          isModelSwitch?: boolean | undefined;
          pinnedCompaction?: CompactionSettings | undefined;
          skipUnreachableInBandSummarize?: boolean | undefined;
          beforeCommit?: (() => Promise<void>) | undefined;
        }
      | undefined,
    normalizedFocus: string | undefined,
  ): AsyncGenerator<AmspRecord, StopReason | undefined> {
    if (opts?.pinnedCompaction !== undefined) {
      this.compaction = opts.pinnedCompaction;
    } else {
      await this.refreshCompaction();
    }
    if (normalizedFocus !== undefined && (opts?.mode ?? this.compaction?.mode) === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    if (!this.compaction || !this.deps.openNextContext) return;
    if (this.sessionTurns === 0) return;

    const effectiveMode = opts?.mode ?? this.compaction.mode;
    const folded = this.pendingCarryOver;
    this.pendingCarryOver = [];
    const result = yield* this.runCompactionPipeline("manual", folded, {
      modeOverride: effectiveMode,
      signal: opts?.signal,
      approve: opts?.approve,
      handoff: opts?.handoff,
      focus: normalizedFocus,
      isModelSwitch: opts?.isModelSwitch,
      skipUnreachableInBandSummarize: opts?.skipUnreachableInBandSummarize,
      ...(opts?.beforeCommit !== undefined ? { beforeCommit: opts.beforeCommit } : {}),
    });
    if (result.status === "completed") {
      this.pendingSummary = result.pendingOpening ?? null;
      const fallbackTexts =
        result.usedFallback || effectiveMode === "discard" ? folded.filter(isTextMessage) : [];
      this.pendingCarryOver = [...(result.postRotationCarryOver ?? []), ...fallbackTexts];
    } else {
      this.pendingCarryOver =
        result.remainingCarryOver !== undefined ? result.remainingCarryOver : folded;
    }
    return result.status;
  }

  /**
   * Hook-triggered compaction at Task end (e.g. `stop` hook returning `compact: true`).
   * Enforces the `sessionTurns >= 1` zero-turn loop guard, fatal circuit-breaker ceiling,
   * natural-boundary deferral for `discard` mode when steering/notices are pending, and ignores
   * `focus` in `discard` mode.
   */
  async *compactForHook(opts?: {
    focus?: string;
    signal?: AbortSignal;
    approve?: ApproveFn;
  }): AsyncGenerator<AmspRecord, StopReason | undefined> {
    await this.refreshCompaction();
    if (!this.compaction || !this.deps.openNextContext) return;
    if (this.sessionTurns === 0) return;
    const maxFailures =
      this.compaction.maxConsecutiveFailures ?? DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES;
    if (this.compactionState.consecutiveFatalRotations >= maxFailures) return;
    const effectiveMode = this.compaction.mode;
    if (effectiveMode === "discard") {
      const atTaskBoundary = this.steeringQueue.length === 0 && this.pendingNoticeCount() === 0;
      if (!atTaskBoundary) {
        if (this.queuedCompact?.reason !== "manual") {
          this.queuedCompact = { reason: "hook" };
        }
        return;
      }
    }
    const focus = effectiveMode === "discard" ? undefined : opts?.focus;
    const folded = this.pendingCarryOver;
    this.pendingCarryOver = [];
    const result = yield* this.runCompactionPipeline("hook", folded, {
      modeOverride: effectiveMode,
      ...(opts?.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts?.approve !== undefined ? { approve: opts.approve } : {}),
      ...(focus !== undefined ? { focus } : {}),
    });
    if (result.status === "completed") {
      this.pendingSummary = result.pendingOpening ?? null;
      const fallbackTexts =
        result.usedFallback || effectiveMode === "discard" ? folded.filter(isTextMessage) : [];
      this.pendingCarryOver = [...(result.postRotationCarryOver ?? []), ...fallbackTexts];
    } else {
      this.pendingCarryOver =
        result.remainingCarryOver !== undefined ? result.remainingCarryOver : folded;
    }
    return result.status;
  }

  /** Refreshes the live compaction policy from disk before a model switch or checkpoint decision. */
  async refreshCompactionPolicy(): Promise<void> {
    await this.refreshCompaction();
  }

  /**
   * A model switch's rotation: closes the running context and opens the next one, in memory.
   * Which model the next context runs on is the opener's business (`openNextContext`, which
   * the Session owns); the engine only closes and opens. Callable at a Task boundary, with
   * compaction configured, like `compact()`.
   */
  async *switchContext(
    signal?: AbortSignal,
    handoff?: AmspRecord,
    approve?: ApproveFn,
    switchOpts?: { skipUnreachableInBandSummarize?: boolean; beforeCommit?: () => Promise<void> },
  ): AsyncGenerator<AmspRecord, StopReason> {
    if (this.sessionTurns === 0) {
      return yield* this.replaceContext(this.switchCarry(), undefined, {
        signal,
        beforeCommit: switchOpts?.beforeCommit,
      });
    }
    await this.refreshCompaction();
    if (!this.compaction) {
      return handoff
        ? yield* this.handOverContext(handoff, {
            signal,
            beforeCommit: switchOpts?.beforeCommit,
          })
        : "fatal";
    }
    // A model switch summarizes on the reachable outgoing model's warm prefix even when the
    // Agent's compaction policy is `mode: "discard"`: the summary is what the target continues from.
    const status = yield* this.compact({
      signal,
      mode: "summarize",
      approve,
      handoff,
      isModelSwitch: true,
      skipUnreachableInBandSummarize: switchOpts?.skipUnreachableInBandSummarize,
      ...(switchOpts?.beforeCommit !== undefined ? { beforeCommit: switchOpts.beforeCommit } : {}),
    });
    return status ?? "fatal";
  }

  /**
   * A model switch's rotation for a model that cannot be asked for a summary: nothing is sent and
   * no compaction pair is written. A context with completed turns is replaced by one that opens
   * with `handoff` in the summary's place; one with none is replaced as `switchContext` does.
   */
  async *handOverContext(
    handoff: AmspRecord,
    opts?: { signal?: AbortSignal | undefined; beforeCommit?: (() => Promise<void>) | undefined },
  ): AsyncGenerator<AmspRecord, StopReason> {
    const opening = this.sessionTurns > 0 ? handoff : undefined;
    return yield* this.replaceContext(this.switchCarry(), opening, opts);
  }

  /** A switch carries text alone: tool outputs and images stay with the context left behind. */
  private switchCarry(): AmspRecord[] {
    return this.pendingCarryOver.filter(isTextMessage);
  }

  /**
   * Replaces the running context; the next opens with `text` pending, after `handoff` if given:
   * written and sent where a summary would be. Without one, the next context keeps the opening
   * the replaced one had. An opener that throws propagates with nothing written and the context
   * unchanged.
   */
  private async *replaceContext(
    text: AmspRecord[],
    handoff?: AmspRecord,
    opts?: { signal?: AbortSignal | undefined; beforeCommit?: (() => Promise<void>) | undefined },
  ): AsyncGenerator<AmspRecord, StopReason> {
    const hadRetained = handoff === undefined && this.retainedTurns.length > 0;
    const res = yield* this.rotate(null, handoff && (() => handoff), opts);
    if (res.status !== "completed") return res.status;
    if (handoff) {
      this.activePriorOpening = handoff;
      this.retainedTurns = [];
      this.localTurns = [];
      this.pendingCarryOver = [handoff, ...text];
      return "completed";
    }
    if (hadRetained && typeof this.llm.setHistory === "function") {
      const targetModel = this.activeModelFromMeta();
      const projected = projectTurnsForModel(this.retainedTurns, [], {
        ...(targetModel !== undefined ? { targetModel } : {}),
        targetVision: this.currentModelHasVision,
      });
      // Turns held over a switch are kept as the target receives them (foreign fidelity and
      // reasoning already stripped) and stamped with its model: that is what the next file's
      // header records, so a resume replays exactly what the target was sent.
      this.retainedTurns = projected.turns.map((t) => ({
        ...t,
        ...(targetModel !== undefined ? { model: targetModel } : {}),
      }));
      const { history, carryOver } = assembleHistoryAndCarryOver({
        priorOpening: this.activePriorOpening,
        retainedTurns: projected.turns,
        localTurns: [],
        pendingUserInputs: text,
      });
      this.llm.setHistory(history);
      this.pendingCarryOver = carryOver;
      return "completed";
    }
    this.retainedTurns = [];
    this.localTurns = [];
    this.pendingCarryOver = text;
    return "completed";
  }

  /** Whether `record` is the text the running context opens with (a model switch's handoff, written at its file's head and streamed with it). */
  opensWith(record: AmspRecord): boolean {
    if (this.openingSummary === record) return true;
    if (!this.openingSummary || this.openingSummary.type !== record.type) return false;
    if (this.openingSummary.timestamp !== record.timestamp) return false;
    const a = this.openingSummary.payload as { type?: string; role?: string; text?: string };
    const b = record.payload as { type?: string; role?: string; text?: string };
    return a.type === "text" && b.type === "text" && a.role === b.role && a.text === b.text;
  }

  /** Returns the `[model_switch_from]` opening record (`handoff` or pipeline-enriched `[model_switch_from]`) when the context opened with one. */
  switchOpeningRecord(fallbackHandoff: AmspRecord): AmspRecord | null {
    if (this.openingSummary === fallbackHandoff) return fallbackHandoff;
    if (this.openingSummary && this.openingSummary.type === "model_msg") {
      const t = (this.openingSummary.payload as { text?: string }).text;
      if (typeof t === "string" && t.startsWith("[model_switch_from]\n")) {
        return this.openingSummary;
      }
    }
    return null;
  }

  /** Returns the current pending `openingSummary` (`null` once a turn completes or on `discard`). */
  currentOpeningSummary(): AmspRecord | null {
    return this.openingSummary;
  }

  /** Approximate tokens of non-tool, non-synthetic human inputs currently waiting in `pendingCarryOver`. */
  pendingHumanInputTokens(): number {
    const human = this.pendingCarryOver.filter((m) => {
      const p = m.payload as { type?: string; role?: string; text?: string };
      if (p.type === "tool_call_output") return false;
      if (
        p.type === "text" &&
        typeof p.text === "string" &&
        unwrapSyntheticBlock(p.text) !== null
      ) {
        return false;
      }
      return true;
    });
    return approximateMessagesTokens(human);
  }

  /** Approximate tokens of resolved tool schemas beyond the system prompt on the current LLM client. */
  currentToolSchemaTokens(): number {
    const base = typeof this.llm.baseInputTokens === "number" ? this.llm.baseInputTokens : 0;
    const sp =
      this.contextMeta && isSessionMeta(this.contextMeta)
        ? this.contextMeta.payload.system_prompt
        : "";
    return Math.max(0, base - approximateTokens(sp));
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
    const partials = { text: false, thinking: false };
    const queue = new MergeQueue();
    const toolOutputs: AmspRecord[] = [];
    const toolCalls: AmspRecord<ToolCallPayload>[] = [];
    const callOrder: string[] = [];
    const assistantSegments: AmspRecord[] = [];
    const committedAssistant: AmspRecord[] = [];
    let outcome: LLMOutcome = { status: "completed" };
    let turnHandOff = false;
    let receivedContent = false;
    let sawUsage = false;
    let turnRequestTotal = 0;

    queue.addProducer();
    const drive = (async () => {
      try {
        const level = this.effectiveThinkingLevel();
        const startEvt = requestBegin(level);
        queue.push(startEvt);
        await this.write(startEvt);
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
              this.openingSummary = null;
              if (turnRequestTotal > 0) {
                if (this.compactionState.noReclaimArmed && turnRequestTotal > this.noReclaimFloor) {
                  this.compactionState.noReclaimArmed = false;
                  delete this.compactionState.noReclaimFloor;
                  this.noReclaimFloor = 0;
                }
                this.lastRequestTotal = turnRequestTotal;
              }
            }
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
          const reqTotal = this.observeTokenUsage(msg);
          const usage = reqTotal !== null;
          if (usage) {
            sawUsage = true;
            if (reqTotal > 0) turnRequestTotal = reqTotal;
          }
          if (!span || usage || streamsInSpan(msg, partials)) queue.push(msg);
          await this.write(msg);
          if (
            isCompleteModelMessage(msg) &&
            (msg.payload as { role?: string }).role !== "user" &&
            !isInterruptedToolCall(msg)
          ) {
            committedAssistant.push(msg);
          }
          if (
            isCompleteModelMessage(msg) &&
            (msg.payload.type === "thinking" || msg.payload.type === "text")
          ) {
            assistantSegments.push(msg);
          }
          if (isCompleteModelMessage(msg) && msg.payload.type === "tool_call") {
            if (isInterruptedToolCall(msg)) continue;
            const tc = msg as AmspRecord<ToolCallPayload>;
            const toolCallId = tc.payload.tool_call_id;
            callOrder.push(toolCallId);
            toolCalls.push(tc);
            if (span || signal?.aborted) continue;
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
            await this.decideAndRun(tc, queue, toolOutputs, approve, signal, hooked);
          }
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

    const orderedOutputs = outputsByCall(callOrder, toolOutputs).filter(
      (out): out is AmspRecord => out !== undefined,
    );
    return {
      toolOutputs: orderedOutputs,
      toolCalls,
      assistantSegments,
      committedAssistant,
      receivedContent,
      outcome,
      handOff: turnHandOff,
    };
  }

  /**
   * Executes an out-of-band isolated compaction request (`summarize_model` or `overflow_trim_head`)
   * without touching the active model client's history, `lastRequestTotal`, or `lastProviderDispatchEndMs`.
   */
  private async *runIsolatedTurn(
    isolatedLlm: LLMInterface,
    input: AmspRecord[],
    opts: {
      attempt: number;
      stream: boolean;
      provider?: string;
      modelId?: string;
      signal?: AbortSignal;
    },
  ): AsyncGenerator<AmspRecord, CompactionTurnResult> {
    const partials = { text: false, thinking: false };
    const toolCalls: AmspRecord<ToolCallPayload>[] = [];
    const assistantRecords: AmspRecord[] = [];
    let text = "";
    let outcome: LLMOutcome = { status: "completed" };

    // Persist `request_begin(isolated: true)` BEFORE any isolated prompt record so a crash
    // mid-write never leaves an untagged prompt in pending input (PRFC-0046).
    const level = isolatedLlm.defaultThinkingLevel ?? this.effectiveThinkingLevel();
    const startEvt = requestBegin(level, {
      ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
      ...(opts.modelId !== undefined ? { modelId: opts.modelId } : {}),
      isolated: true,
    });
    yield startEvt;
    await this.write(startEvt);

    const gen = isolatedLlm.streamGenerate({
      newMessages: input,
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(level !== undefined ? { thinkingLevel: level } : {}),
    });
    for (;;) {
      const res = await gen.next();
      if (res.done) {
        outcome = res.value;
        const stopEvt = requestEnd(outcome.status, {
          ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
          ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
          ...(outcome.status !== "completed" || opts.attempt > 1 ? { attempt: opts.attempt } : {}),
        });
        yield stopEvt;
        await this.write(stopEvt);
        break;
      }
      const msg = res.value;
      const usage = this.observeTokenUsage(msg) !== null;
      if (usage || (opts.stream && streamsInSpan(msg, partials))) {
        yield msg;
      }
      await this.write(msg);
      if (isCompleteModelMessage(msg)) {
        if (msg.payload.type === "text") {
          text += msg.payload.text;
          assistantRecords.push(msg);
        } else if (msg.payload.type === "thinking" || msg.payload.type === "inline_thinking") {
          assistantRecords.push(msg);
        } else if (msg.payload.type === "tool_call") {
          if (isInterruptedToolCall(msg)) continue;
          toolCalls.push(msg as AmspRecord<ToolCallPayload>);
          assistantRecords.push(msg);
        }
      }
    }

    return {
      status: outcome.status,
      ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
      ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
      text,
      toolCalls,
      assistantRecords,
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
      const next = await this.deps.readCompaction();
      if (next.configDigest !== undefined) {
        if (this.compactionState.configDigest === undefined) {
          // First refresh after initialization/resume: record baseline digest without
          // clearing recovered circuit-breaker counters.
          this.compactionState.configDigest = next.configDigest;
        } else if (next.configDigest !== this.compactionState.configDigest) {
          this.compactionState.consecutiveSummarizeFailures = 0;
          delete this.compactionState.lastSummarizeErrorCode;
          this.compactionState.consecutiveFatalRotations = 0;
          this.compactionState.noReclaimArmed = false;
          this.noReclaimFloor = 0;
          this.compactionState.configDigest = next.configDigest;
        }
      }
      this.compaction = next;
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
   * Checks built-in post-turn compaction thresholds in PRFC-0046 priority order:
   * hard context threshold -> post-turn soft threshold (Task boundary only) -> turn count.
   * Paused when `consecutiveFatalRotations >= maxConsecutiveFailures`.
   */
  private compactionTrigger(
    atTaskBoundary: boolean,
  ): { reason: CompactionReason; isPostTurnTrigger?: boolean } | null {
    const settings = this.compaction;
    if (!settings || !this.deps.openNextContext) return null;
    const maxFailures =
      settings.maxConsecutiveFailures ?? DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES;
    if (this.compactionState.consecutiveFatalRotations >= maxFailures) return null;

    if (settings.maxContextLength > 0 && !this.compactionState.noReclaimArmed) {
      if (this.lastRequestTotal >= settings.maxContextLength) {
        return { reason: "context" };
      }
      if (atTaskBoundary && settings.postTurnRatio !== undefined) {
        const postTurnThreshold = Math.max(
          1,
          Math.floor(settings.postTurnRatio * settings.maxContextLength),
        );
        if (this.lastRequestTotal >= postTurnThreshold) {
          return { reason: "context", isPostTurnTrigger: true };
        }
      }
    }
    if (settings.maxSessionTurns > 0 && this.sessionTurns >= settings.maxSessionTurns) {
      return { reason: "turns" };
    }
    return null;
  }

  /**
   * Accumulates `token_usage.request` into `lastSessionTokens` and stamps `token_usage.session`;
   * returns `request.total` (`0` when `request` is absent) or `null` when `msg` is not `token_usage`.
   * Callers update `lastRequestTotal` strictly on completed ordinary turns outside compaction spans.
   */
  private observeTokenUsage(msg: AmspRecord): number | null {
    if (msg.type !== "event_msg") return null;
    const payload = msg.payload as Partial<TokenUsagePayload>;
    if (payload.type !== "token_usage") return null;
    if (payload.request) {
      this.lastSessionTokens = addTokenCounts(this.lastSessionTokens, payload.request);
      (payload as TokenUsagePayload).session = this.lastSessionTokens;
      return payload.request.total;
    }
    return 0;
  }

  /**
   * Refused ordinary-request hand-off (PRFC-0046 corner case):
   * Always overrides `discard` so mid-Task refusal never wipes task context.
   * When `prune_tool_outputs` is enabled and deterministic pruning shrinks the projected payload
   * within the post-pruning window budget while reclaiming at least `compactionReserve(W)` tokens,
   * preserves the pruned turns alongside the refusal hand-off note and authorized `restore_state`
   * in zero LLM calls; otherwise rotates with the refusal hand-off note + bounded `restore_state`.
   */
  private async *handOffContext(
    outcome: LLMOutcome,
    refusedTextInputs: readonly AmspRecord[],
  ): AsyncGenerator<AmspRecord, { carryOver: AmspRecord[] } | { errorMessage: string }> {
    await this.refreshCompaction();
    const settings = this.compaction!;
    const policy = this.toResolvedPolicy(settings);

    const beginTs = yield* this.emitCompactionBegin("context", "summarize");
    if (beginTs === undefined) {
      const errorMessage = "Failed to persist compaction_begin to Trace.";
      this.compactionState.consecutiveFatalRotations += 1;
      return { errorMessage };
    }

    const allCommitted = [...this.retainedTurns, ...this.localTurns];
    const closingTracePath = this.deps.trace?.currentPath?.();
    const restoredState =
      policy.restoreState.recentFiles ||
      policy.restoreState.scratchpadPlan ||
      policy.restoreState.backgroundTasks
        ? await collectRestoreState({
            config: policy.restoreState,
            evictedPrefix: allCommitted,
            allTurns: allCommitted,
            workspaceDir: this.currentWorkspaceDir(),
            ...(this.deps.sessionScratchpadDir !== undefined
              ? { sessionScratchpadDir: this.deps.sessionScratchpadDir }
              : {}),
            sessionId: this.currentSessionId(),
            env: this.deps.environment,
            ...(this.deps.restorationPolicy?.() !== undefined
              ? { restorationPolicy: this.deps.restorationPolicy() }
              : {}),
          })
        : null;

    const openerRecords: AmspRecord[] = [];
    let opened: OpenedContext;
    try {
      opened = await this.deps.openNextContext!({ emit: (msg) => openerRecords.push(msg) });
    } catch (err) {
      const errorMessage = messageOf(err);
      this.compactionState.consecutiveFatalRotations += 1;
      yield* this.emitCompactionEnd("context", "summarize", "fatal", { errorMessage });
      return { errorMessage };
    }

    const effectiveMeta = opened.sessionMeta ?? this.contextMeta;
    const effectiveCompaction = opened.compaction ?? settings;
    const targetWindow =
      effectiveMeta &&
      isSessionMeta(effectiveMeta) &&
      typeof effectiveMeta.payload.model_context_window === "number"
        ? effectiveMeta.payload.model_context_window
        : undefined;
    const targetLimits = computeHeadroomLimits({
      ...(targetWindow !== undefined ? { contextWindow: targetWindow } : {}),
      effectiveThreshold: effectiveCompaction.maxContextLength,
      ...(effectiveCompaction.postTurnRatio !== undefined
        ? { postTurnRatio: effectiveCompaction.postTurnRatio }
        : {}),
    });
    const targetBaseTokens = this.estimateBaseTokens(opened.llm, effectiveMeta, openerRecords);

    const carriedItems: CarriedUserRequestItem[] = [];
    const syntheticRefusedInputs: AmspRecord[] = [];
    for (const m of refusedTextInputs) {
      const p = m.payload as Partial<TextPayload>;
      if (typeof p.text !== "string") {
        syntheticRefusedInputs.push(m);
        continue;
      }
      const isOpeningBlock =
        startsWithMarker(p.text, MARKER_TAGS.contextSummary) ||
        startsWithMarker(p.text, MARKER_TAGS.modelSwitchFrom);
      if (!isOpeningBlock) {
        carriedItems.push({
          text: p.text,
          ...(p.sender !== undefined ? { sender: p.sender } : {}),
        });
      } else {
        syntheticRefusedInputs.push(m);
      }
    }

    // Check if deterministic pruning reclaims >= reserve(W) and fits within post-pruning window budget.
    let preservedPrunedTurns: CanonicalTurn[] = [];
    if (
      policy.pruneToolOutputs.enabled &&
      allCommitted.length > 0 &&
      typeof opened.llm.setHistory === "function" &&
      Number.isFinite(targetLimits.usableWindow)
    ) {
      const pruned = evaluateToolOutputPruning(allCommitted, policy.pruneToolOutputs, {
        workspaceDir: this.currentWorkspaceDir(),
        ...(closingTracePath !== undefined ? { tracePath: closingTracePath } : {}),
      });
      const minReclaim = compactionReserve(targetLimits.usableWindow);
      const preCheckOpening = assembleOpeningMessage({
        outcome: "fallback_error",
        ...(settings.handoffNote !== undefined
          ? { customHandoffTemplate: settings.handoffNote }
          : {}),
        defaultZeroLlmTemplate: DEFAULT_ZERO_LLM_HANDOFF_NOTE,
        defaultErrorTemplate: policy.handoffNote,
        errorCode: "rejected",
        ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
        evictedPrefix: [],
        retainedTail: pruned.turns,
        restoredState: null,
        carriedItems,
        ...(closingTracePath !== undefined ? { tracePath: closingTracePath } : {}),
        workspaceDir: this.currentWorkspaceDir(),
      });
      const projectedPayload = estimateFirstRequestTotalTokens({
        targetBaseTokens,
        openingMessage: preCheckOpening,
        retainedTail: pruned.turns,
        extraPendingInputs: syntheticRefusedInputs,
      });
      if (pruned.savedTokens >= minReclaim && projectedPayload <= targetLimits.windowCeiling) {
        preservedPrunedTurns = pruned.turns;
      }
    }

    const restoredSectionsCount = renderRestoredStateSections(
      restoredState,
      preservedPrunedTurns.length > 0 ? [] : allCommitted,
      preservedPrunedTurns,
      this.currentWorkspaceDir(),
    ).sections.length;

    let finalOpening: AmspRecord | null;
    let finalRetainedTail: CanonicalTurn[];
    let exceededHardLimit = false;
    let exceededWindowCeiling = false;
    let minimalTotal = 0;

    if (
      preservedPrunedTurns.length === 0 &&
      restoredSectionsCount === 0 &&
      carriedItems.length === 0
    ) {
      const legacyOpening = await this.inPlaceHandoff(settings.handoffNote, closingTracePath, {
        errorCode: "rejected",
        ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
      });
      const legacyTotal = estimateFirstRequestTotalTokens({
        targetBaseTokens,
        openingMessage: legacyOpening,
        retainedTail: [],
        extraPendingInputs: syntheticRefusedInputs,
      });
      const legacyOverHard =
        Number.isFinite(targetLimits.hardLimit) && legacyTotal > targetLimits.hardLimit;
      const legacyOverWindow =
        Number.isFinite(targetLimits.windowCeiling) && legacyTotal > targetLimits.windowCeiling;
      if (!legacyOverHard && !legacyOverWindow) {
        finalOpening = legacyOpening;
        finalRetainedTail = [];
        minimalTotal = legacyTotal;
      } else {
        const trimResult = runIterativeHeadroomTrim({
          limits: targetLimits,
          targetBaseTokens,
          assembly: {
            outcome: "fallback_error",
            ...(settings.handoffNote !== undefined
              ? { customHandoffTemplate: settings.handoffNote }
              : {}),
            defaultZeroLlmTemplate: DEFAULT_ZERO_LLM_HANDOFF_NOTE,
            defaultErrorTemplate: policy.handoffNote,
            errorCode: "rejected",
            ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
            evictedPrefix: allCommitted,
            retainedTail: [],
            restoredState: null,
            carriedItems: [],
            ...(closingTracePath !== undefined ? { tracePath: closingTracePath } : {}),
            workspaceDir: this.currentWorkspaceDir(),
          },
          summarizeRanOnEvicted: false,
          extraPendingInputs: syntheticRefusedInputs,
          protectRetainedTail: true,
        });
        finalOpening = trimResult.openingMessage;
        finalRetainedTail = [];
        exceededHardLimit = trimResult.exceededHardLimit;
        exceededWindowCeiling = trimResult.exceededWindowCeiling;
        minimalTotal = trimResult.minimalTotal;
      }
    } else {
      const trimResult = runIterativeHeadroomTrim({
        limits: targetLimits,
        targetBaseTokens,
        assembly: {
          outcome: "fallback_error",
          ...(settings.handoffNote !== undefined
            ? { customHandoffTemplate: settings.handoffNote }
            : {}),
          defaultZeroLlmTemplate: DEFAULT_ZERO_LLM_HANDOFF_NOTE,
          defaultErrorTemplate: policy.handoffNote,
          errorCode: "rejected",
          ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
          evictedPrefix: preservedPrunedTurns.length > 0 ? [] : allCommitted,
          retainedTail: preservedPrunedTurns,
          restoredState,
          carriedItems,
          ...(closingTracePath !== undefined ? { tracePath: closingTracePath } : {}),
          workspaceDir: this.currentWorkspaceDir(),
        },
        summarizeRanOnEvicted: false,
        extraPendingInputs: syntheticRefusedInputs,
        protectRetainedTail: true,
      });
      finalOpening = trimResult.openingMessage;
      finalRetainedTail = trimResult.retainedTail;
      exceededHardLimit = trimResult.exceededHardLimit;
      exceededWindowCeiling = trimResult.exceededWindowCeiling;
      minimalTotal = trimResult.minimalTotal;
    }

    // Enforce destination window ceiling before committing `compaction_end(completed)`.
    if (exceededWindowCeiling) {
      opened.onAbort?.();
      const errorMessage =
        "Refusal hand-off opening exceeds destination model context window ceiling.";
      applyCircuitBreakerTransition(this.compactionState, {
        kind: "compaction_end",
        reason: "context",
        mode: "summarize",
        status: "fatal",
      });
      yield* this.emitCompactionEnd("context", "summarize", "fatal", {
        errorCode: "invalid_input",
        errorMessage,
      });
      return { errorMessage };
    }

    const prevStateSnapshot = { ...this.compactionState };
    applyCircuitBreakerTransition(this.compactionState, {
      kind: "compaction_end",
      reason: "context",
      mode: "summarize",
      status: "completed",
      errorCode: "rejected",
    });
    this.compactionState.noReclaimArmed = exceededHardLimit;
    this.noReclaimFloor = exceededHardLimit ? minimalTotal : 0;
    if (this.noReclaimFloor > 0) {
      this.compactionState.noReclaimFloor = this.noReclaimFloor;
    } else {
      delete this.compactionState.noReclaimFloor;
    }

    try {
      if (this.deps.trace) {
        if (finalOpening !== null) {
          const ok = await this.writeStrict(finalOpening);
          if (!ok) throw new Error("Failed to persist refusal hand-off opening to Trace.");
        }
        for (const rec of flattenCarriedTurnsToRecords(finalRetainedTail)) {
          const ok = await this.writeStrict(rec);
          if (!ok) throw new Error("Failed to persist carried turn record to Trace.");
        }
      }
      const endMsg = compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        errorCode: "rejected",
        ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
      });
      if (this.deps.trace) {
        const ok = await this.writeStrict(endMsg);
        if (!ok) throw new Error("Failed to persist compaction_end to Trace.");
      }
      yield endMsg;
    } catch (err) {
      opened.onAbort?.();
      const errorMessage = messageOf(err);
      Object.assign(this.compactionState, prevStateSnapshot);
      applyCircuitBreakerTransition(this.compactionState, {
        kind: "compaction_end",
        reason: "context",
        mode: "summarize",
        status: "fatal",
      });
      yield* this.emitCompactionEnd("context", "summarize", "fatal", { errorMessage });
      return { errorMessage };
    }

    yield* this.adoptContext(opened, openerRecords);
    this.openingSummary = finalOpening;
    const wireOpening = this.extractWirePriorOpening(finalOpening);
    this.activePriorOpening = wireOpening;
    this.retainedTurns = finalRetainedTail;
    this.localTurns = [];
    let refusalCarryOver: AmspRecord[] = wireOpening !== null ? [wireOpening] : [];
    if (finalRetainedTail.length > 0 && typeof this.llm.setHistory === "function") {
      const { history, carryOver } = assembleHistoryAndCarryOver({
        priorOpening: wireOpening,
        retainedTurns: finalRetainedTail,
        localTurns: [],
        pendingUserInputs: [],
      });
      this.llm.setHistory(history);
      refusalCarryOver = carryOver;
    }
    yield* this.openPendingContext();
    return { carryOver: refusalCarryOver };
  }

  /**
   * Runs the fixed 4-stage session compaction pipeline (PRFC-0046).
   */
  private async *runCompactionPipeline(
    reason: CompactionReason,
    pendingBatch: readonly AmspRecord[],
    opts?: {
      modeOverride?: CompactionMode;
      isPostTurnTrigger?: boolean;
      signal?: AbortSignal;
      approve?: ApproveFn;
      handoff?: AmspRecord;
      focus?: string;
      isModelSwitch?: boolean;
      preservePendingHumanInputs?: boolean;
      skipUnreachableInBandSummarize?: boolean;
      beforeCommit?: () => Promise<void>;
    },
  ): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
    const settings = this.compaction!;
    const approve: ApproveFn = opts?.approve ?? (async () => "deny");
    const policy = this.toResolvedPolicy(settings);

    const foldedToolOutputs: AmspRecord[] = [];
    const pendingHumanInputs: AmspRecord[] = [];
    const syntheticResiduals: AmspRecord[] = [];
    for (const m of pendingBatch) {
      const p = m.payload as { type?: string; role?: string; text?: string };
      if (p.type === "tool_call_output") {
        foldedToolOutputs.push(m);
      } else if (
        p.type === "text" &&
        p.role === "user" &&
        typeof p.text === "string" &&
        unwrapSyntheticBlock(p.text) !== null
      ) {
        syntheticResiduals.push(m);
      } else {
        pendingHumanInputs.push(m);
      }
    }

    this.pendingOpenedCompaction = undefined;
    let deferredOpenerRecords: AmspRecord[] = [];

    const result = yield* executeCompactionPipeline({
      reason,
      policy,
      ...(opts?.modeOverride !== undefined ? { modeOverride: opts.modeOverride } : {}),
      ...(opts?.isPostTurnTrigger ? { isPostTurnTrigger: true } : {}),
      priorOpening: this.activePriorOpening,
      committedTurns: [...this.retainedTurns, ...this.localTurns],
      foldedToolOutputs,
      pendingHumanInputs,
      syntheticResiduals,
      ...(opts?.focus !== undefined ? { focus: opts.focus } : {}),
      ...(opts?.isModelSwitch !== undefined ? { isModelSwitch: opts.isModelSwitch } : {}),
      ...(opts?.preservePendingHumanInputs !== undefined
        ? { preservePendingHumanInputs: opts.preservePendingHumanInputs }
        : {}),
      ...(opts?.skipUnreachableInBandSummarize !== undefined
        ? { skipUnreachableInBandSummarize: opts.skipUnreachableInBandSummarize }
        : {}),
      ...(opts?.signal !== undefined ? { signal: opts.signal } : {}),
      approve,
      compactionState: this.compactionState,
      sessionTokens: this.lastSessionTokens,
      sessionId: this.currentSessionId(),
      ...(this.deps.trace?.currentPath?.() !== undefined
        ? { closingTracePath: this.deps.trace.currentPath() }
        : {}),
      workspaceDir: this.currentWorkspaceDir(),
      ...(this.deps.sessionScratchpadDir !== undefined
        ? { sessionScratchpadDir: this.deps.sessionScratchpadDir }
        : {}),
      ...(this.contextMeta && isSessionMeta(this.contextMeta)
        ? { activeContextMeta: this.contextMeta.payload }
        : {}),
      activeBaseTokens: this.estimateBaseTokens(this.llm, this.contextMeta, this.contextRecords),
      activeTools: await this.currentTools(),
      env: this.deps.environment,
      ...(this.deps.restorationPolicy !== undefined
        ? { resolveRestorationPolicy: this.deps.restorationPolicy }
        : {}),
      ...(opts?.handoff !== undefined ? { handoffOverride: opts.handoff } : {}),
      ...(settings.handoffNote !== undefined ? { rawHandoffTemplate: settings.handoffNote } : {}),
      callbacks: {
        emitCompactionBegin: (r, m) => this.emitCompactionBegin(r, m),
        emitCompactionEnd: (r, m, s, d) => this.emitCompactionEnd(r, m, s, d),
        ...(this.deps.trace !== undefined
          ? {
              writeTraceStrict: (m) => this.writeStrict(m),
              commitCompactionEndStrict: async (r, m, d) => {
                const msg = compactionEnd({ reason: r, mode: m, status: "completed", ...d });
                const ok = await this.writeStrict(msg);
                return ok ? msg : null;
              },
            }
          : {}),
        writeTrace: (msg) => this.write(msg),
        runInBandTurn: (input, turnOpts) => this.runInBandCompactionTurn(input, turnOpts, approve),
        runIsolatedTurn: (llm, input, turnOpts) => this.runIsolatedTurn(llm, input, turnOpts),
        answerCompactionCalls: (toolCalls, allowRound, app, sig) =>
          this.answerCompactionCalls(
            toolCalls,
            allowRound ? this.deps.compactionToolGate : undefined,
            app,
            sig,
          ),
        retryDelayMs: (attempt) => this.retryDelayMs(attempt, this.compactionMaxReconnects),
        backoff: (attempt, sig) => this.backoff(attempt, sig),
        openNextContext: async (): Promise<PipelineOpenedContext> => {
          const emitted: AmspRecord[] = [];
          const opened = await this.deps.openNextContext!({ emit: (msg) => emitted.push(msg) });
          this.pendingOpenedCompaction = opened.compaction;
          deferredOpenerRecords = emitted;
          return {
            llm: opened.llm,
            ...(opened.sessionMeta && isSessionMeta(opened.sessionMeta)
              ? { sessionMeta: opened.sessionMeta.payload }
              : {}),
            ...(opened.modelHasVision !== undefined
              ? { modelHasVision: opened.modelHasVision }
              : {}),
            ...(opened.maxTurns !== undefined ? { maxTurns: opened.maxTurns } : {}),
            ...(opened.compaction?.maxContextLength !== undefined
              ? { maxContextLength: opened.compaction.maxContextLength }
              : {}),
            ...(opened.compaction?.postTurnRatio !== undefined
              ? { postTurnRatio: opened.compaction.postTurnRatio }
              : {}),
            records: emitted,
            ...(opened.onCommit !== undefined ? { onCommit: opened.onCommit } : {}),
            ...(opened.onAbort !== undefined ? { onAbort: opened.onAbort } : {}),
          };
        },
        buildLegacyHandoff: (template, tracePath, error) =>
          this.inPlaceHandoff(template, tracePath, error),
        ...(this.deps.createIsolatedCompactionClient !== undefined
          ? { createIsolatedClient: this.deps.createIsolatedCompactionClient }
          : {}),
        ...(opts?.beforeCommit !== undefined ? { beforeCommit: opts.beforeCommit } : {}),
        onWarning: (msg) => {
          process.stderr.write(`[penguin] ${msg}\n`);
        },
      },
    });

    if (result.status === "completed") {
      const openedCtx: OpenedContext = {
        llm: result.opened.llm,
        ...(this.pendingOpenedCompaction !== undefined
          ? { compaction: this.pendingOpenedCompaction }
          : {}),
        ...(result.opened.modelHasVision !== undefined
          ? { modelHasVision: result.opened.modelHasVision }
          : {}),
        ...(result.opened.maxTurns !== undefined ? { maxTurns: result.opened.maxTurns } : {}),
        ...(result.opened.sessionMeta !== undefined
          ? {
              sessionMeta: {
                timestamp: new Date().toISOString(),
                type: "session_meta",
                payload: result.opened.sessionMeta,
              } as AmspRecord,
            }
          : {}),
      };
      yield* this.adoptContext(openedCtx, deferredOpenerRecords);
      this.pendingTrimState = result.pendingTrimState ?? null;
      this.openingSummary = result.traceOpening;
      this.activePriorOpening =
        result.wirePendingOpening ?? this.extractWirePriorOpening(result.traceOpening);
      this.retainedTurns = result.carriedTurns;
      this.localTurns = [];
      this.noReclaimFloor = result.noReclaimFloor;
    } else if (result.inBandCommittedTurns.length > 0) {
      for (const committed of result.inBandCommittedTurns) {
        this.recordCommittedLocalTurn(
          committed.userInputs,
          committed.assistant,
          committed.toolOutputs,
        );
      }
    }

    return result;
  }

  private toResolvedPolicy(settings: CompactionSettings): ResolvedCompactionPolicy {
    if (settings.policy) return settings.policy;
    const base = resolveCompactionPolicy({
      agent: {
        mode: settings.mode,
        max_context_length: settings.maxContextLength <= 0 ? -1 : settings.maxContextLength,
        max_session_turns: settings.maxSessionTurns <= 0 ? -1 : settings.maxSessionTurns,
        ...(settings.postTurnRatio !== undefined
          ? { post_turn_ratio: settings.postTurnRatio }
          : {}),
        ...(settings.maxConsecutiveFailures !== undefined
          ? { max_consecutive_failures: settings.maxConsecutiveFailures }
          : {}),
        ...(settings.pruneToolOutputs !== undefined
          ? {
              prune_tool_outputs: {
                enabled: settings.pruneToolOutputs.enabled,
                protect_recent_tokens: settings.pruneToolOutputs.protectRecentTokens,
                strip_old_images: settings.pruneToolOutputs.stripOldImages,
              },
            }
          : {
              prune_tool_outputs: {
                enabled: DEFAULT_PRUNE_TOOL_OUTPUTS_ENABLED,
                protect_recent_tokens: DEFAULT_PRUNE_PROTECT_RECENT_TOKENS,
                strip_old_images: DEFAULT_PRUNE_STRIP_OLD_IMAGES,
              },
            }),
        retain_tokens: settings.retainTokens ?? DEFAULT_RETAIN_TOKENS,
        ...(settings.summarizeModel !== undefined
          ? { summarize_model: settings.summarizeModel }
          : {}),
        restore_state: settings.restoreState
          ? {
              recent_files: settings.restoreState.recentFiles,
              scratchpad_plan: settings.restoreState.scratchpadPlan,
              background_tasks: settings.restoreState.backgroundTasks,
            }
          : {
              recent_files: DEFAULT_RESTORE_RECENT_FILES,
              scratchpad_plan: DEFAULT_RESTORE_SCRATCHPAD_PLAN,
              background_tasks: DEFAULT_RESTORE_BACKGROUND_TASKS,
            },
        prompt: settings.prompt,
        ...(settings.maxRounds !== undefined ? { max_rounds: settings.maxRounds } : {}),
        ...(settings.reminder !== undefined ? { reminder: settings.reminder } : {}),
        ...(settings.handoffNote !== undefined ? { handoff_note: settings.handoffNote } : {}),
      },
      contextWindow: this.contextWindowFromCurrentMeta(),
      ...(this.deps.sessionScratchpadDir !== undefined
        ? { scratchpadDir: this.deps.sessionScratchpadDir }
        : {}),
    });
    return {
      ...base,
      maxContextLength: settings.maxContextLength,
      ...(settings.configDigest !== undefined ? { configDigest: settings.configDigest } : {}),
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
    error?: { errorCode?: ErrorCode; errorMessage?: string },
  ): Promise<AmspRecord> {
    if (this.deps.buildHandoff) {
      try {
        return await this.deps.buildHandoff(template, error);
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

  private async *rotate(
    span: {
      reason: CompactionReason;
      mode: CompactionMode;
      attempt?: number;
      error?: { errorCode: ErrorCode; errorMessage?: string };
    } | null,
    opening?: () => AmspRecord | Promise<AmspRecord>,
    opts?: { signal?: AbortSignal | undefined; beforeCommit?: (() => Promise<void>) | undefined },
  ): AsyncGenerator<
    AmspRecord,
    | { status: "completed"; opening?: AmspRecord }
    | { status: "aborted" }
    | { status: "fatal"; errorMessage: string }
  > {
    const attempt = span?.attempt !== undefined ? { attempt: span.attempt } : {};
    if (opts?.signal?.aborted) {
      if (span !== null) {
        yield* this.emitCompactionEnd(span.reason, span.mode, "aborted", attempt);
      }
      return { status: "aborted" };
    }
    const records: AmspRecord[] = [];
    let opened: OpenedContext;
    try {
      opened = await this.deps.openNextContext!({ emit: (msg) => records.push(msg) });
    } catch (err) {
      if (opts?.signal?.aborted) {
        if (span !== null) {
          yield* this.emitCompactionEnd(span.reason, span.mode, "aborted", attempt);
        }
        return { status: "aborted" };
      }
      if (span === null) throw err;
      const errorMessage = messageOf(err);
      yield* this.emitCompactionEnd(span.reason, span.mode, "fatal", { ...attempt, errorMessage });
      return { status: "fatal", errorMessage };
    }
    if (opts?.signal?.aborted) {
      opened.onAbort?.();
      if (span !== null) {
        yield* this.emitCompactionEnd(span.reason, span.mode, "aborted", attempt);
      }
      return { status: "aborted" };
    }
    if (span !== null) {
      yield* this.emitCompactionEnd(span.reason, span.mode, "completed", {
        ...attempt,
        ...span.error,
      });
    }
    const built = opening ? await opening() : undefined;
    if (opts?.beforeCommit) {
      try {
        await opts.beforeCommit();
      } catch (err) {
        opened.onAbort?.();
        throw err;
      }
    }
    yield* this.adoptContext(opened, records);
    this.openingSummary = built ?? (span === null ? this.openingSummary : null);
    if (!built) return { status: "completed" };
    return { status: "completed", opening: built };
  }

  private async *adoptContext(
    opened: OpenedContext,
    records: AmspRecord[],
  ): AsyncGenerator<AmspRecord> {
    opened.onCommit?.();
    this.pendingTraceRotation = true;
    this.pendingTrimState = null;
    this.legacyRotateHeaderProgress = -1;
    this.llm = opened.llm;
    if (opened.sessionMeta) this.contextMeta = opened.sessionMeta;
    if (opened.modelHasVision !== undefined) this.currentModelHasVision = opened.modelHasVision;
    if (records.length > 0) this.contextRecords = records;
    if (opened.maxTurns !== undefined) this.maxTurns = opened.maxTurns;
    if (opened.compaction) {
      if (
        opened.compaction.configDigest !== undefined &&
        opened.compaction.configDigest !== this.compactionState.configDigest
      ) {
        this.compactionState.consecutiveSummarizeFailures = 0;
        delete this.compactionState.lastSummarizeErrorCode;
        this.compactionState.consecutiveFatalRotations = 0;
        this.compactionState.noReclaimArmed = false;
        this.noReclaimFloor = 0;
        this.compactionState.configDigest = opened.compaction.configDigest;
      }
      this.compaction = opened.compaction;
    }
    this.sessionTurns = 0;
    this.lastRequestTotal = 0;
    this.pendingBootstrapRecords = null;
    this.fromCompaction = true;
    yield* records;
  }

  /** Yields and strictly records a compaction start event; returns undefined if strict Trace persistence fails. */
  private async *emitCompactionBegin(
    reason: CompactionReason,
    mode: CompactionMode,
  ): AsyncGenerator<AmspRecord, string | undefined> {
    const msg = compactionBegin({
      reason,
      mode,
      context: this.lastRequestTotal,
      turns: this.sessionTurns,
    });
    if (this.deps.trace) {
      const ok = await this.writeStrict(msg);
      if (!ok) return undefined;
    }
    yield msg;
    return msg.timestamp;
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
    const flattened = userText(this.buildTurnAbortedText(textInputs, turn));
    // flatten is sent to the model only and not written to Trace (synthetic carry-over isn't
    // persisted): resumption replay resends the discarded turn's **original input** as-is
    // (best-effort), with no dependency on this synthetic message.
    return [...structured, flattened];
  }

  /** Transcribes the interrupted turn's input, model thinking/text, tool calls/results and (after a failure) the error into a single `[turn_aborted]` plain-text block. */
  private buildTurnAbortedText(textInputs: AmspRecord[], turn: TurnResult): string {
    const lines: string[] = [];
    for (const m of textInputs) {
      const t = (m.payload as TextPayload).text;
      // If this text is itself already a synthetic block — a previous run's `[turn_aborted]`,
      // or this turn's reconnect-appended `[turn_retried]` — extract its inner lines and merge
      // them in directly, avoiding layered nesting / unbounded growth (keeping a single-level
      // structure). Its request_error line describes an older failure: dropped, so the block
      // carries this turn's outcome alone.
      const inner = unwrapSyntheticBlock(t);
      if (inner !== null) {
        const kept = stripRequestErrorLines(inner);
        if (kept) lines.push(kept);
      } else {
        lines.push(transcribeUserInput(t));
      }
    }
    lines.push(...transcribeTurnLines(turn.assistantSegments, turn.toolCalls, turn.toolOutputs));
    const error = requestErrorLine(turn.outcome);
    if (error !== null) lines.push(error);
    return buildTurnAbortedBlock(lines);
  }

  /**
   * Assembles the reconnect retry input: the original input is kept as-is (structure and
   * multimodal content preserved), with a `[turn_retried]` text appended at the end carrying
   * each failed attempt's thinking/text and tool calls/results produced so far, closed by one
   * `[request_error]` line with the latest failure's code and text — rebuilt from scratch on
   * every attempt, so a turn retried five times still carries one such line, not five. The
   * model reads why the request failed before it carries on, instead of being handed the same
   * input again with no word of what happened. The synthetic message is sent to the model only
   * and not written to Trace (same rule as flatten carry-over).
   * Docs: /docs/agent-loop § "Automatic reconnect".
   */
  private withRetriedTurns(input: AmspRecord[], failedTurns: TurnResult[]): AmspRecord[] {
    const lines = failedTurns.flatMap((t) =>
      transcribeTurnLines(t.assistantSegments, t.toolCalls, t.toolOutputs),
    );
    const last = failedTurns.at(-1);
    const error = last ? requestErrorLine(last.outcome) : null;
    if (error !== null) lines.push(error);
    if (lines.length === 0) return input;
    return [...input, userText(buildTurnRetriedBlock(lines))];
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
    try {
      const headerRecords: AmspRecord[] = [
        ...(this.contextMeta ? [this.contextMeta] : []),
        ...this.contextRecords,
        ...(this.openingSummary ? [this.openingSummary] : []),
        ...flattenCarriedTurnsToRecords(this.retainedTurns),
      ];
      if (trace.rotateWithHeader) {
        await trace.rotateWithHeader(headerRecords);
      } else {
        if (this.legacyRotateHeaderProgress < 0) {
          if (trace.rotate) await trace.rotate();
          this.legacyRotateHeaderProgress = 0;
        }
        while (this.legacyRotateHeaderProgress < headerRecords.length) {
          await trace.write(headerRecords[this.legacyRotateHeaderProgress]!);
          this.legacyRotateHeaderProgress += 1;
        }
      }
      this.pendingTraceRotation = false;
      this.pendingTrimState = null;
      this.legacyRotateHeaderProgress = -1;
      return this.contextMeta ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] rotate failed: ${message}\n`);
      return null;
    }
  }

  /**
   * Opens the file a compaction or a switch left pending, when one is, and streams its
   * session_meta: the main Session's every session_meta is on the stream exactly once, at the
   * moment it is written.
   */
  async *openPendingContext(): AsyncGenerator<AmspRecord> {
    const opened = await this.rotateIfPending();
    if (opened) yield opened;
  }

  /**
   * Trace writes are **best-effort**: observability should never interrupt the ReAct
   * loop, so write failures only warn rather than throw.
   */
  private async write(msg: AmspRecord): Promise<void> {
    await this.rotateIfPending();
    if (!this.deps.trace || this.pendingTraceRotation) return;
    try {
      await this.deps.trace.write(msg);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] write failed: ${message}\n`);
    }
  }

  /**
   * Strict Trace write used for isolated compaction `request_begin` and closure commits:
   * returns `true` when confirmed on disk, `false` if rotation or write failed.
   */
  private async writeStrict(msg: AmspRecord): Promise<boolean> {
    if (!this.deps.trace) return true;
    await this.rotateIfPending();
    if (this.pendingTraceRotation) return false;
    try {
      await this.deps.trace.write(msg);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] strict write failed: ${message}\n`);
      return false;
    }
  }

  private async *runInBandCompactionTurn(
    input: AmspRecord[],
    turnOpts: {
      attempt: number;
      stream: boolean;
      signal?: AbortSignal;
      resend?: boolean;
    },
    approve: ApproveFn,
  ): AsyncGenerator<AmspRecord, CompactionTurnResult> {
    const t = yield* this.runTurn(input, {
      approve,
      signal: turnOpts.signal,
      attempts: Math.max(0, turnOpts.attempt - 1),
      ...(turnOpts.resend !== undefined ? { resend: turnOpts.resend } : {}),
      retryInMs: (o) =>
        o.errorCode === "output_truncated"
          ? undefined
          : o.status === "retryable"
            ? this.retryDelayMs(turnOpts.attempt, this.compactionMaxReconnects)
            : undefined,
      span: true,
    });
    let text = "";
    for (const seg of t.committedAssistant) {
      if (isCompleteModelMessage(seg) && seg.payload.type === "text") {
        text += seg.payload.text;
      }
    }
    return {
      status: t.outcome.status,
      ...(t.outcome.errorCode !== undefined ? { errorCode: t.outcome.errorCode } : {}),
      ...(t.outcome.errorMessage !== undefined ? { errorMessage: t.outcome.errorMessage } : {}),
      text,
      toolCalls: t.toolCalls,
      assistantRecords: t.committedAssistant,
    };
  }

  private currentSessionId(): string {
    if (this.contextMeta && isSessionMeta(this.contextMeta)) {
      return this.contextMeta.payload.session_id;
    }
    const p = this.deps.trace?.currentPath?.();
    if (p) {
      const base = p.split(/[\\/]/).pop() ?? "";
      const m = /^(.+)_\d{3,}\.jsonl$/.exec(base);
      if (m?.[1]) return m[1];
    }
    return "session";
  }

  private currentShardIndex(): number {
    if (this.deps.trace?.currentIndex) {
      return this.deps.trace.currentIndex();
    }
    const p = this.deps.trace?.currentPath?.();
    if (p) {
      const base = p.split(/[\\/]/).pop() ?? "";
      const m = /^.+_(\d{3,})\.jsonl$/.exec(base);
      if (m?.[1]) return Number(m[1]);
    }
    return 1;
  }

  private currentShardFilename(): string {
    const p = this.deps.trace?.currentPath?.();
    if (p) {
      const base = p.split(/[\\/]/).pop();
      if (base) return base;
    }
    return `${this.currentSessionId()}_${String(this.currentShardIndex()).padStart(3, "0")}.jsonl`;
  }

  private currentWorkspaceDir(): string {
    if (this.deps.workspaceDir) return this.deps.workspaceDir;
    if (this.contextMeta && isSessionMeta(this.contextMeta)) {
      return this.contextMeta.payload.workspace;
    }
    return "";
  }

  private async currentTools(): Promise<ToolDefinition[]> {
    for (let i = this.contextRecords.length - 1; i >= 0; i--) {
      const rec = this.contextRecords[i]!;
      const p = rec.payload as { type?: string; tools?: ToolDefinition[] };
      if (p.type === "tool_list_ready" && Array.isArray(p.tools)) {
        return p.tools;
      }
    }
    return this.deps.environment.listTools();
  }

  private activeModelFromMeta(): { provider: string; modelId: string } | undefined {
    if (this.contextMeta && isSessionMeta(this.contextMeta)) {
      const m = this.contextMeta.payload;
      return { provider: m.provider, modelId: m.model_id };
    }
    return undefined;
  }

  private estimateBaseTokens(
    llm: LLMInterface,
    meta?: AmspRecord,
    records?: readonly AmspRecord[],
  ): number {
    if (typeof llm.baseInputTokens === "number" && llm.baseInputTokens > 0) {
      return llm.baseInputTokens;
    }
    const sp = meta && isSessionMeta(meta) ? meta.payload.system_prompt : "";
    let toolsTokens = 0;
    const sourceRecords = records && records.length > 0 ? records : this.contextRecords;
    for (const r of sourceRecords) {
      if (r.type === "event_msg") {
        const p = r.payload as { type?: string; tools?: unknown };
        if (p.type === "tool_list_ready" && Array.isArray(p.tools) && p.tools.length > 0) {
          toolsTokens = approximateTokens(JSON.stringify(p.tools));
          break;
        }
      }
    }
    return approximateTokens(sp) + toolsTokens;
  }

  private extractWirePriorOpening(traceOpening: AmspRecord | null): AmspRecord | null {
    if (!traceOpening) return null;
    const p = traceOpening.payload as { type?: string; text?: string; sender?: TextSender };
    if (p.type !== "text" || typeof p.text !== "string") return traceOpening;
    if (p.sender !== "harness") return traceOpening;
    const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(p.text);
    if (carriedItems.length === 0) return traceOpening;
    return openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;
  }

  private recordCommittedLocalTurn(
    attemptInput: readonly AmspRecord[],
    committedAssistant: readonly AmspRecord[],
    toolOutputs: readonly AmspRecord[],
  ): void {
    const isFirstTurnWithoutRetained =
      this.localTurns.length === 0 && this.retainedTurns.length === 0;
    const userInputs: AmspRecord[] = [];
    for (const item of attemptInput) {
      if (isFirstTurnWithoutRetained && item === this.activePriorOpening) {
        continue;
      }
      const p = item.payload as { type?: string; role?: string; text?: string };
      if (p.type === "tool_call_output") continue;
      if (
        p.type === "text" &&
        p.role === "user" &&
        typeof p.text === "string" &&
        unwrapSyntheticBlock(p.text) !== null
      ) {
        continue;
      }
      userInputs.push(item);
    }
    const ordinal = this.localTurns.length;
    const activeModel = this.activeModelFromMeta();
    this.localTurns.push({
      shardFilename: this.currentShardFilename(),
      ordinal,
      ...(activeModel !== undefined ? { model: activeModel } : {}),
      startsNewReadEpoch: ordinal === 0 || isHumanReadEpochBoundary(userInputs),
      userInputs,
      assistant: [...committedAssistant],
      toolOutputs: [...toolOutputs],
    });
  }

  private contextWindowFromCurrentMeta(): number | undefined {
    if (!this.contextMeta || !isSessionMeta(this.contextMeta)) return undefined;
    return typeof this.contextMeta.payload.model_context_window === "number"
      ? this.contextMeta.payload.model_context_window
      : undefined;
  }

  /**
   * Re-checks Turn-1 headroom when new user messages or hook records arrive while `pendingTraceRotation`
   * is armed (`_002.jsonl` not yet opened), running the iterative headroom trim ladder in memory
   * before publishing `_002.jsonl`'s header.
   */
  private retrimPendingTurnOneBeforeOpen(
    combinedPendingAndNew: readonly AmspRecord[],
  ): AmspRecord[] | null {
    const settings = this.compaction;
    if (!settings) return null;
    const limits = computeHeadroomLimits({
      contextWindow: this.contextWindowFromCurrentMeta(),
      effectiveThreshold: settings.maxContextLength,
      postTurnRatio: settings.postTurnRatio,
    });
    if (!Number.isFinite(limits.softLimit)) return null;
    const baseTokens = this.estimateBaseTokens(this.llm, this.contextMeta);
    const trimState =
      this.pendingTrimState ??
      reconstructTrimStateFromOpening({
        opening: this.openingSummary,
        retainedTail: this.retainedTurns,
        limits,
        targetBaseTokens: baseTokens,
        workspaceDir: this.currentWorkspaceDir(),
        sessionId: this.currentSessionId(),
        ...(this.deps.trace?.currentPath?.() !== undefined
          ? { tracePath: this.deps.trace.currentPath() }
          : {}),
      });
    if (!trimState || trimState.outcome === "discard") return null;

    const nonToolExtras: AmspRecord[] = [];
    for (const m of combinedPendingAndNew) {
      if (m === this.activePriorOpening || m === this.openingSummary) continue;
      const mp = m.payload as { type?: string };
      if (mp.type === "tool_call_output") continue;
      nonToolExtras.push(m);
    }
    const currentEst = estimateFirstRequestTotalTokens({
      targetBaseTokens: baseTokens,
      openingMessage: this.openingSummary,
      retainedTail: this.retainedTurns,
      extraPendingInputs: nonToolExtras,
    });
    if (currentEst <= limits.softLimit) return null;

    const hasTrimmableRestored =
      trimState.restoredState !== null &&
      (trimState.restoredState.fileCandidates.length > 0 ||
        trimState.restoredState.userMessages.length > 0 ||
        Boolean(trimState.restoredState.scratchpad?.planContent) ||
        (trimState.restoredState.scratchpad?.fileListing.length ?? 0) > 0 ||
        Boolean(trimState.restoredState.backgroundTasksSection));
    const hasOversizedBody =
      currentEst > limits.hardLimit &&
      ((trimState.summaryBody?.length ?? 0) > 400 ||
        (trimState.customHandoffTemplate?.length ?? 0) > 400 ||
        (trimState.focus?.length ?? 0) > 256);
    if (this.retainedTurns.length === 0 && !hasTrimmableRestored && !hasOversizedBody) {
      return null;
    }

    const trimRes = runIterativeHeadroomTrim({
      limits,
      targetBaseTokens: baseTokens,
      assembly: {
        outcome: trimState.outcome,
        ...(trimState.summaryBody !== undefined ? { summaryBody: trimState.summaryBody } : {}),
        ...(trimState.customHandoffTemplate !== undefined
          ? { customHandoffTemplate: trimState.customHandoffTemplate }
          : {}),
        ...(trimState.defaultZeroLlmTemplate !== undefined
          ? { defaultZeroLlmTemplate: trimState.defaultZeroLlmTemplate }
          : {}),
        ...(trimState.defaultErrorTemplate !== undefined
          ? { defaultErrorTemplate: trimState.defaultErrorTemplate }
          : {}),
        ...(trimState.errorCode !== undefined ? { errorCode: trimState.errorCode } : {}),
        ...(trimState.errorMessage !== undefined ? { errorMessage: trimState.errorMessage } : {}),
        evictedPrefix: [...trimState.evictedPrefix],
        retainedTail:
          typeof this.llm.setHistory === "function"
            ? projectTurnsForModel(this.retainedTurns, [], {
                ...(this.activeModelFromMeta() !== undefined
                  ? { targetModel: this.activeModelFromMeta()! }
                  : {}),
                targetVision: this.currentModelHasVision,
              }).turns
            : [],
        restoredState: trimState.restoredState,
        ...(trimState.focus !== undefined ? { focus: trimState.focus } : {}),
        carriedItems: trimState.carriedItems,
        ...(trimState.tracePath !== undefined ? { tracePath: trimState.tracePath } : {}),
        workspaceDir: this.currentWorkspaceDir(),
        ...(trimState.modelSwitchOrigin !== undefined
          ? { modelSwitchOrigin: trimState.modelSwitchOrigin }
          : {}),
      },
      summarizeRanOnEvicted: trimState.summarizeRanOnEvicted,
      extraPendingInputs: nonToolExtras,
    });

    this.pendingTrimState = {
      ...trimState,
      evictedPrefix: trimRes.evictedPrefix,
      retainedTail: trimRes.retainedTail,
      restoredState: trimRes.restoredState,
    };
    this.openingSummary = trimRes.openingMessage;
    this.activePriorOpening = this.extractWirePriorOpening(trimRes.openingMessage);
    this.retainedTurns = trimRes.retainedTail;

    if (trimRes.retainedTail.length > 0 && typeof this.llm.setHistory === "function") {
      const { history, carryOver } = assembleHistoryAndCarryOver({
        priorOpening: this.activePriorOpening,
        retainedTurns: trimRes.retainedTail,
        localTurns: [],
        pendingUserInputs: nonToolExtras,
      });
      this.llm.setHistory(history);
      return carryOver;
    }
    if (typeof this.llm.setHistory === "function") {
      this.llm.setHistory([]);
    }
    return [...(this.activePriorOpening ? [this.activePriorOpening] : []), ...nonToolExtras];
  }

  private exceedsActiveHardLimit(nextInput: readonly AmspRecord[]): boolean {
    const settings = this.compaction;
    if (!settings) return false;
    const limits = computeHeadroomLimits({
      contextWindow: this.contextWindowFromCurrentMeta(),
      effectiveThreshold: settings.maxContextLength,
      postTurnRatio: settings.postTurnRatio,
    });
    if (!Number.isFinite(limits.hardLimit)) return false;
    const baseTokens = this.estimateBaseTokens(this.llm, this.contextMeta);
    const nonTool = nextInput.filter(
      (m) => (m.payload as { type?: string }).type !== "tool_call_output",
    );
    const est = estimateFirstRequestTotalTokens({
      targetBaseTokens: baseTokens,
      openingMessage: this.activePriorOpening,
      retainedTail: this.retainedTurns,
      extraPendingInputs: nonTool,
    });
    return est > limits.hardLimit;
  }

  private checkPreDispatchWindowCeiling(nextInput: readonly AmspRecord[]): {
    exceeded: boolean;
    total: number;
    ceiling: number;
  } {
    const contextWindow = this.contextWindowFromCurrentMeta();
    const limits = computeHeadroomLimits({
      contextWindow,
      effectiveThreshold: this.compaction?.maxContextLength ?? 0,
      postTurnRatio: this.compaction?.postTurnRatio,
    });
    if (!Number.isFinite(limits.windowCeiling)) {
      return { exceeded: false, total: 0, ceiling: Number.POSITIVE_INFINITY };
    }
    const baseTokens = this.estimateBaseTokens(this.llm, this.contextMeta);
    const allTurns = [...this.retainedTurns, ...this.localTurns];
    const trailingToolOutputs = nextInput.filter(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    );
    const nonToolInputs = nextInput.filter(
      (m) => (m.payload as { type?: string }).type !== "tool_call_output",
    );
    const lastTurnOuts = allTurns.length > 0 ? allTurns[allTurns.length - 1]!.toolOutputs : [];
    const extraToolTokens =
      trailingToolOutputs.length > 0 && lastTurnOuts.length === 0
        ? approximateMessagesTokens(trailingToolOutputs)
        : 0;
    const historyTokens =
      allTurns.length > 0
        ? estimateFirstRequestTotalTokens({
            targetBaseTokens: baseTokens,
            openingMessage: this.activePriorOpening,
            retainedTail: allTurns,
            extraPendingInputs: nonToolInputs,
          }) + extraToolTokens
        : baseTokens + approximateMessagesTokens([...nextInput]);
    return {
      exceeded: historyTokens > limits.windowCeiling,
      total: historyTokens,
      ceiling: limits.windowCeiling,
    };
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

/** Transcribes the model's produced thinking/text and tool calls/results into tagged lines (shared by `[turn_aborted]`/`[turn_retried]`). */
function transcribeTurnLines(
  assistantSegments: AmspRecord[],
  toolCalls: AmspRecord<ToolCallPayload>[],
  toolOutputs: AmspRecord[],
): string[] {
  const lines: string[] = [];
  // The model's produced thinking/text (including partial segments finalized on interruption),
  // written in production order.
  for (const seg of assistantSegments) {
    const p = seg.payload as { type?: string };
    if (p.type === "thinking") {
      lines.push(transcribeThinking((seg.payload as ThinkingPayload).thinking));
    } else if (p.type === "text") {
      lines.push(transcribeText((seg.payload as TextPayload).text));
    }
  }
  for (const tc of toolCalls) {
    const p = tc.payload;
    lines.push(transcribeToolCall(p.name, p.tool_call_id, p.arguments));
  }
  for (const out of toolOutputs) {
    const p = out.payload as ToolCallOutputPayload;
    lines.push(transcribeToolCallOutput(p.tool_call_id, p.status ?? "completed", p.output));
  }
  return lines;
}
