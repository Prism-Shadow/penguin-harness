/**
 * The contract between `context_engine` and the layer that composes it (the Session, or an
 * embedder): what the engine is given, what it is asked, and what it answers. Types only —
 * the algorithm that uses them is `context-engine.ts`.
 */
import type {
  AmspRecord,
  CompactionEndPayload,
  CompactionMode,
  TokenCounts,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  EnvironmentInterface,
  LLMInterface,
  PreToolUseFn,
  UserPromptFn,
} from "../interfaces/index.js";
import type { CompactionHook } from "../hooks/compaction-hook.js";
import type {
  ResolvedCompactionPolicy,
  ResolvedPruneToolOutputs,
  ResolvedRestoreState,
} from "../state/compaction-config.js";
import type { ModelRef } from "../state/project-config.js";
import type {
  CanonicalTurn,
  CompactionRuntimeState,
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  RestorationPolicy,
} from "./compaction/types.js";

/** Trace sink: `write` a complete/event/meta message; `rotate` starts a new file (compaction splits files). */
export interface TraceSink {
  write(msg: AmspRecord): Promise<void>;
  /** Optional: start a new Trace file (index+1), used to record the new model context after compaction. */
  rotate?(): Promise<void>;
  /** Optional: atomically start a new Trace file with its complete head (`session_meta`, opener records, opening, carried turns). */
  rotateWithHeader?(headerRecords: readonly AmspRecord[]): Promise<void>;
  /** Optional: absolute path of the file the next `write` lands in (what stop hooks read the conversation from). */
  currentPath?(): string;
  /** Optional: current 1-based shard index. */
  currentIndex?(): number;
  /** Optional: root `traces/` directory owning this Session's shards. */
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
  /** Whether this context's model accepts image inputs (`false` strips images from the turns carried over). */
  modelHasVision?: boolean;
  /** Maximum LLM turns per Task in this context; -1 removes the cap. */
  maxTurns?: number;
  /** Compaction settings of this context (thresholds, mode, Prompt). */
  compaction?: CompactionSettings;
  /** Commits the staged resources of the opened context (toolset, hooks, meta) once the old one is durably closed. */
  onCommit?: () => void;
  /** Discards the staged resources when the compaction aborts or fails before the old context is closed. */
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
  /** Compaction trigger hooks consulted at the turn and Task checkpoints when no built-in trigger fired (PRFC-0046). Read once at each checkpoint: a compaction inside the run opens a context with hooks of its own. */
  compactionHooks?: () => readonly CompactionHook[];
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
  /** Turns the closed context handed over verbatim, recovered from the head of the shard. */
  retainedTurns?: CanonicalTurn[];
  /** Turns committed on the open shard. */
  localTurns?: CanonicalTurn[];
  /** The shard's opening as the model got it, without its `[Carried user request]` items. */
  priorOpening?: AmspRecord | null;
  /** The circuit breaker's state, recovered from the Trace. */
  compactionState?: CompactionRuntimeState;
  /** Whether the resumed context's model accepts image inputs (`true` unless explicitly `false`). */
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
   * possibly async and possibly slow; the engine holds the emitted records until the context
   * is open and yields them behind the `compaction_end`. Session token continuity is the
   * engine's own bookkeeping — it stamps every `token_usage` with the Session series itself.
   * Context compaction is unavailable if this is not provided.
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
   * filling `template` (CompactionSettings.handoffNote) when one is given. `closing` is the
   * `compaction_end` the engine writes right after — its error pair set, its `handoff` not yet,
   * since the note is what fills it — so a note that quotes the end reads it from here, not
   * from the file. Absent or throwing, the engine writes a bare note of its own.
   */
  buildHandoff?: (
    template: string | undefined,
    closing: AmspRecord<CompactionEndPayload>,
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
   * Input adapter for images: puts each image message's picture on disk and names it by an
   * `[attached image: …]` line appended to the input's user text; an image record it keeps
   * (for a model that views images) must be a reference, never inline bytes. Absent = images
   * reach the model as they were given. `run`'s Prompt is folded by the caller before it
   * reaches the engine; this hook exists for the one input the engine assembles itself —
   * steering (see `steeringMessages`). A `null` answer leaves the input as it is too.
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
  /** Workspace root directory, for the file-read dedup of `prune_tool_outputs` and for `restore_state`. */
  workspaceDir?: string;
  /** The Session's scratchpad directory (`<agentDir>/scratchpad/<sessionId>`), for `restore_state.scratchpad_plan`. */
  sessionScratchpadDir?: string;
  /** The Session's confined restoration policy as it is now (`denyAll`, `maskPaths`, `protectedPaths`). */
  restorationPolicy?: () => RestorationPolicy | undefined;
  /** Builds the client of an isolated compaction request (`summarize_model`, and the retry on a trimmed head). */
  createIsolatedCompactionClient?: (
    req: IsolatedCompactionClientRequest,
  ) => Promise<IsolatedCompactionClientHandle | null>;
  /** Whether the first context's model accepts image inputs (`false` strips images from the turns carried over). */
  modelHasVision?: boolean;
}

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
