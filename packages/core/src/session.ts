/**
 * Session — a continuous conversation context under the same Agent and Workspace.
 *
 * Human is the SDK's input/output boundary: there is no "Human
 * implementation/interface".
 *   - Input: the AmspRecord list (Prompt) passed to `run(newMessages, opts?)`, plus the abort
 *     signal `signal` and the per-call approval callback `approve` in `opts`;
 *   - Output: `run` streams records via an async generator.
 *
 * Approval is a **within-turn interaction**: as soon as a tool_call finishes streaming, `approve`
 * is requested immediately, and it executes if allowed. Approvals for multiple tools happen one
 * at a time, but execution doesn't block the generation/approval of subsequent tools (execution
 * can overlap). GenerativeModel maintains history across turns/Tasks. A Task ends when a turn no
 * longer produces a tool_call (final reply).
 *
 * Rendering tool calls is not Session/core's responsibility: the CLI / Web frontend renders it
 * from the streamed records on its own.
 * Docs: /docs/agent-loop; /docs/interfaces § "The Human boundary".
 */
import {
  abortEvent,
  mcpConnectEnd,
  sessionMeta,
  sessionUpdate,
  isTaskBegin,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/amsp/records";
import {
  buildBackgroundTaskDoneMessage,
  buildModelSwitchMessage,
  stripLeadingMarkerBlocks,
} from "@prismshadow/amsp/markers";
import type {
  AmspRecord,
  SessionMetaMessage,
  SessionMetaPayload,
  StopReason,
} from "@prismshadow/amsp/records";
import type { ModelRef } from "./state/project-config.js";
import { sameModelRef } from "./state/project-config.js";
import { imagesToScratchpadPaths } from "./internal/session-support.js";
import { audioToScratchpadPaths } from "./internal/audio-input.js";
import { subagentReuseHint } from "./internal/subagent-reuse-hint.js";
import { runStopHooks } from "./hooks/stop-hook.js";
import type { HookSubagentSpawner, SessionHooks, StopHook } from "./hooks/stop-hook.js";
import type { CompactionHook } from "./hooks/compaction-hook.js";
import { runPreToolUseHooks } from "./hooks/tool-hook.js";
import type { PreToolUseHook } from "./hooks/tool-hook.js";
import { runUserPromptHooks } from "./hooks/prompt-hook.js";
import type { UserPromptHook, UserPromptHookResult } from "./hooks/prompt-hook.js";
import { pumpOpener } from "./internal/merge-queue.js";
import { QuiescenceWait } from "./internal/quiescence-wait.js";
import type { QuiescenceOutcome } from "./internal/quiescence-wait.js";
import { abortCodeOf } from "./internal/server-lifecycle.js";
import type {
  ApproveFn,
  RunCutoff,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  SubagentMessageOptions,
  SubagentMessageOutcome,
  BackgroundTaskDoneEvent,
  EnvironmentInterface,
  LLMInterface,
  ThinkingLevelName,
  ToolCallListing,
  ToolDetachResult,
  ToolPermission,
} from "./interfaces/index.js";
import { vetoForToolCall, withCommandPolicy } from "./internal/command-policy.js";
import type { CommandPolicySource } from "./internal/command-policy.js";
import { generateTitleWithLLM } from "./internal/session-title.js";
import type { SessionTitleResult } from "./internal/session-title.js";
import { approximateMessagesTokens } from "./llm/context-limits.js";
import { readTraceTolerant } from "./trace/resume.js";
import { reportLabel, tailForReport } from "./environment/tools/background/limits.js";
import { buildCompactionHandoff } from "./engine/compaction-carry.js";
import { CompactionFocusError, validateCompactFocusInput } from "./engine/compaction/index.js";
import type {
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  RestorationPolicy,
} from "./engine/compaction/index.js";
import { compactAvailability, ContextEngine } from "./engine/context-engine.js";
import type {
  CompactAvailability,
  CompactionSettings,
  CompactionToolGate,
  EngineInitialState,
  OpenContextOptions,
  OpenedContext,
  RunOptions,
  TraceSink,
} from "./engine/context-engine.js";

/**
 * A context as the composition layer opens it for a Session: the engine's
 * {@link OpenedContext}, plus the hooks that context runs with. Hook packages are read when
 * a model context opens, like the rest of the Agent State, so a rotation brings its own
 * set; the engine never sees them. Nor does it see whether the context's model has vision:
 * the image fold is the Session's own.
 */
export interface SessionOpenedContext extends OpenedContext {
  /** The opened context's hooks, replacing the Session's whole set. Absent = the Session keeps the ones it has (an embedder that registered in-process hooks and rotates without re-reading any). */
  hooks?: SessionHooks;
  /** Whether the opened context's model accepts image input (see SessionConfig.modelHasVision). Absent = as before. */
  modelHasVision?: boolean;
  /** Whether the opened context's model accepts audio input (see SessionConfig.modelHasAudio). Absent = as before. */
  modelHasAudio?: boolean;
}

/**
 * What `SessionConfig.openNextContext` is called with: the engine's options, plus the model a
 * switch in flight opens the context on (see {@link Session.switchModel}) — absent for every
 * other rotation, which keeps the model the closing context ran on. The opener resolves the
 * reference against the Project config as it is on disk.
 */
export interface SessionOpenContextOptions extends OpenContextOptions {
  modelRef?: ModelRef;
}

export interface SessionConfig {
  /** Session metadata: the first context's runtime configuration (session_id / provider / model_id / model_context_window / system_prompt / agent_state / workspace / source) — a context a compaction or a model switch opens brings its own through `openNextContext`; the toolset travels separately as the first run's tool_list_ready event. */
  meta: SessionMetaPayload;
  /**
   * Opens the Session's FIRST context, lazily at the start of the first run: resolves the
   * toolset — the Environment's first listTools connects any configured MCP Servers — and
   * builds that context's LLM. The records it produces on the way — the
   * `mcp_connect_begin` / `mcp_connect_end` pair around a connect, then the
   * `tool_list_ready` carrying the toolset — are published through `opts.emit` and stream
   * live from `run`: the same shape as `openNextContext`, because opening the first context
   * and opening a later one are one procedure in the composition layer. Kept out of
   * Session construction so creating a Session is instant and the connect wait streams as
   * visible events instead. An aborted attempt is cancelled via `cancelBootstrap` — the
   * next run calls this again and reconnects from scratch.
   */
  bootstrap: (opts: OpenContextOptions) => Promise<{ llm: LLMInterface }>;
  /** Cancels an in-flight bootstrap on user abort (the composition layer wires Environment.cancelMcpConnect). */
  cancelBootstrap?: () => void;
  environment: EnvironmentInterface;
  trace?: TraceSink;
  /** Maximum LLM turns per Task in the first context; -1 removes the cap. Omitted means -1 too — the agent-config default and the SDK fallback agree (unlimited). A context `openNextContext` opens brings its own. */
  maxTurns?: number;
  /**
   * Opens a fresh model context after compaction (see ContextEngineDeps.openNextContext): the new
   * LLM object, with the session_meta and engine settings of the context it opened — the
   * composition layer assembles them from the Agent State as it is then — and the records it
   * produced while opening (its MCP connect pair and tool_list_ready, through `opts.emit`).
   * The Session adopts the meta as its current one (`metaMessage`); the engine yields the
   * records once the context is open, behind the `compaction_end`, writes meta and records at
   * the head of the rotated Trace file (streaming the meta as it writes it), and keeps the
   * Session's cumulative token counts itself. Context compaction is unavailable if not
   * provided. The hooks it answers with become the Session's (see
   * {@link SessionOpenedContext}).
   */
  openNextContext?: (
    opts: SessionOpenContextOptions,
  ) => SessionOpenedContext | Promise<SessionOpenedContext>;

  /**
   * Factory for the bare LLM used by out-of-band, one-off requests (same Model/credential as
   * the session; no tools, no system prompt, thinking off): used for meta-requests such as
   * `generateTitle`; if not provided, `generateTitle` returns null.
   */
  createBareLLM?: () => LLMInterface;
  /** The first context's compaction settings (defaults are filled in by the composition layer); only takes effect when provided together with `openNextContext`, and a context that one opens brings its own. */
  compaction?: CompactionSettings;
  /** Live compaction settings, re-read at every compaction checkpoint (see ContextEngineDeps.readCompaction): what lets a threshold, mode or prompt edited on disk reach the conversation that is running. Session-lifetime, so a rotation does not replace it. */
  readCompaction?: () => CompactionSettings | Promise<CompactionSettings>;
  /** Which tool calls a compaction's tool rounds may run (see ContextEngineDeps.compactionToolGate); absent, a compaction takes no round. */
  compactionToolGate?: CompactionToolGate;
  /** Session resume: `session_meta` is already in the original Trace file, so it isn't written again on the first run (avoids duplication). */
  metaAlreadyWritten?: boolean;
  /** Session resume: the engine's initial state derived from Trace replay (carry-over / accumulated stats, etc.). */
  initialEngineState?: EngineInitialState;
  /** Session resume: the full historical messages of the current context (for rendering, including interrupted turns and their markers), for frontend display. */
  resumedHistory?: AmspRecord[];
  /**
   * This Session's scratchpad directory: where every input image is saved, named in the user
   * text by an `[attached image: <path>]` line. The model reads it back with read_file, a
   * vision model's kept image record names it as `penguin-file:<name>`, and the Web turns the
   * path into a thumbnail again.
   */
  imagesDir: string;
  /**
   * Whether the first context's model accepts image input (from ModelEntry.vision). Prompts and
   * steering messages always fold their images into the scratchpad; while the running context's
   * model takes images the image records stay too, as references — a context `openNextContext`
   * opens brings its own answer (SessionOpenedContext.modelHasVision).
   */
  modelHasVision: boolean;
  /**
   * Whether the first context's model accepts audio input on its effective route. Prompts and
   * steering messages always fold their audio clips into the scratchpad; while the running
   * context's model takes audio the audio records stay too, as references (PRFC-0041). Absent =
   * no audio input.
   */
  modelHasAudio?: boolean;
  /**
   * The composition layer's half of an in-session model switch (see {@link Session.switchModel});
   * absent = the Session's model cannot be switched.
   */
  modelSwitch?: ModelSwitchSupport;
  /**
   * The first context's hooks — one list per hook point, and the spawner that honors a stop
   * hook's `subagent` answer (see hooks/stop-hook.ts). Absent = none. A context
   * `openNextContext` opens may bring its own.
   */
  hooks?: SessionHooks;
  /**
   * Project sandbox command policy (`[command_policy]` of `.project_config.toml`), as a
   * SOURCE answering with the running context's policy: command policy is strict-tier —
   * the composition layer reads it from disk once per context open, so an edit applies at
   * the next rotation. `run` wraps the injected approval callback with it — the refusal
   * happens at the approval boundary, above every approval mode and below no Human
   * implementation.
   * Only a policy that says `enabled: true` applies: absent, a source yielding nothing, or a
   * policy without the key applies no rule. Docs: /docs/configuration § "Command policy".
   */
  commandPolicy?: CommandPolicySource;
  /** Live confined restoration policy (`denyAll`, `maskPaths`, `protectedPaths`) for `restore_state`. */
  restorationPolicy?: () => RestorationPolicy | undefined;
  /** Optional isolated compaction client builder (`summarize_model` and `overflow_trim_head`). */
  createIsolatedCompactionClient?: (
    req: IsolatedCompactionClientRequest,
  ) => Promise<IsolatedCompactionClientHandle | null>;
}

/** `Session.run` options: the engine's per-call options. */
export type SessionRunOptions = RunOptions;

/**
 * Why a model switch was refused before its first event (see {@link ModelSwitchRefusedError}).
 * The refusals `switchModel` produces are about the target: a model the Session is on that
 * cannot be reached is no reason to refuse — the switch hands the history over by its Trace
 * path instead.
 */
export type ModelSwitchRefusal =
  /** The target pair names no entry in the Project config on disk. */
  | "model_not_configured"
  /** The target is configured but its client cannot be constructed (a missing credential foremost), or this Session cannot switch at all (no switch support, or no opener for a next context). */
  | "model_unavailable"
  /** Mandatory pending/opening payload exceeds the target model's finite context window ceiling. */
  | "context_exceeds_target"
  /**
   * No longer produced: a Session without compaction hands its history over by Trace path
   * instead of refusing. Kept so SDK callers that branch on it still compile; remove it at the
   * next breaking release (0.3.0), together with any host mapping of it.
   */
  | "compaction_not_configured";

/**
 * A model switch refused before anything was sent or recorded: no event was produced and the
 * Session is exactly where it was. `Session.switchModel` throws it for the refusals `reason`
 * enumerates, so a host maps each to its own code (the server's 409s) and treats anything
 * else a switch throws as a failure.
 */
export class ModelSwitchRefusedError extends Error {
  constructor(
    readonly reason: ModelSwitchRefusal,
    message: string,
  ) {
    super(message);
    this.name = "ModelSwitchRefusedError";
  }
}

/**
 * What the composition layer provides for {@link Session.switchModel}: the Session owns the
 * policy, the Agent owns the Project config, the credentials and the assembly.
 */
export interface ModelSwitchSupport {
  /**
   * Validates a switch target before anything is sent or recorded: resolves it against the
   * Project config as it is on disk and constructs its client, so a pair that is not
   * configured, or has no credential, is refused here (a {@link ModelSwitchRefusedError})
   * exactly where Session creation would have failed. The Session asks the same of the model
   * it is on: a refusal there means that model is sent nothing, and the switch hands the
   * history over by Trace path.
   */
  validate(ref: ModelRef): Promise<void>;
  /**
   * Re-assembles the Session's not-yet-opened first context on `ref` — the switch of a Session
   * that never ran, which has no context to close. The Environment is re-equipped for it, and
   * what comes back is what a rotation's opener returns minus the LLM, which the first run's
   * bootstrap builds as usual.
   */
  reassembleInitialContext(ref: ModelRef): Promise<Omit<SessionOpenedContext, "llm">>;
  /** Optional target window-ceiling headroom guard; throws `ModelSwitchRefusedError("context_exceeds_target", ...)` when `mandatoryPayloadTokens` cannot fit on `ref`. */
  checkTargetHeadroom?(ref: ModelRef, mandatoryPayloadTokens: number): Promise<void>;
  /** Rolls back `Agent` runtime context (`current` + `equip`) when an opened candidate context fails to commit closure. */
  rollbackOpenedContext?(): void;
  /**
   * The level a request at `level` applies as on `ref`, read from the Project config on disk:
   * what a switch re-pins the Session's level to, so the level it holds stays the one its
   * requests go out at. Absent = the level is kept as it is.
   */
  thinkingLevelOn?(ref: ModelRef, level: ThinkingLevelName): Promise<ThinkingLevelName>;
}

/** `Session.switchModel` options: the target's paired reference, and the abort signal for the compaction request. */
export interface ModelSwitchOptions {
  provider: string;
  modelId: string;
  signal?: AbortSignal;
  /** Approves the compaction's tool-round calls (see `compactionApprove`); absent denies them all. */
  approve?: ApproveFn;
}

/**
 * Awaits `work` unless `signal` aborts first — the abort side never cancels `work`
 * (deliberate: see the bootstrap single-flight). Settles immediately when the signal is
 * already aborted.
 */
function raceAbort<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<{ value: T } | "aborted"> {
  if (!signal) return work.then((value) => ({ value }));
  if (signal.aborted) return Promise.resolve("aborted");
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve("aborted");
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve({ value });
      },
      (err: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/**
 * Caps on captured title material (chars per side); accumulation stops once exceeded. The
 * assistant body is capped tighter: a title only needs the opening of the answer, and hosts
 * may start generating as soon as this much body text has streamed (see the Web server's
 * early trigger) — a long answer would otherwise overrun the material.
 */
const TITLE_USER_MATERIAL_LIMIT = 2000;
const TITLE_ASSISTANT_MATERIAL_LIMIT = 1000;

/**
 * A background-task completion event as the harness user message that reports it: the
 * `[background_task_done]` block carries the structured facts, the body the display text —
 * what settled, then the tail of its yet-undelivered output. `sender: "harness"` marks the
 * non-human origin in the Trace.
 *
 * Built at DELIVERY time, not queue time, because the message must record how it reached the
 * conversation and a queued event does not know that yet: the engine's mid-run drain stamps
 * `delivery: "steering"` (injected into an already-started Task — the render and stats layers
 * keep it inside that turn), while the host's idle take leaves the field off (the notice is
 * the new task's own starting input and keeps its independent turn). The two deliveries are
 * positionally identical in the Trace, so only this recorded stamp can tell them apart.
 */
function backgroundDoneNotice(event: BackgroundTaskDoneEvent, delivery?: "steering"): AmspRecord {
  const what = event.kind === "command" ? "Background command" : "Background subagent";
  const idField = event.kind === "command" ? "process_id" : "subagent_id";
  const verb =
    event.status === "completed" ? "finished" : event.status === "stopped" ? "stopped" : "failed";
  const detail = event.detail ? ` — ${event.detail}` : "";
  const head = `${what} ${verb}: \`${event.label}\` (${idField} ${event.id})${detail}`;
  const report = event.output.trim() ? `${head}\n\n${event.output}` : head;
  // A completed subagent round points at continuing that same session (see subagentReuseHint).
  const body =
    event.kind === "subagent" && event.status === "completed"
      ? `${report}\n\n${subagentReuseHint(event.id)}`
      : report;
  return userText(
    buildBackgroundTaskDoneMessage(
      {
        kind: event.kind,
        id: event.id,
        status: event.status,
        detail: event.detail,
        ...(delivery ? { delivery } : {}),
      },
      body,
    ),
    "harness",
  );
}

/**
 * Accumulates title material: the body text of complete text messages from the main session
 * (no origin) — thinking and tool calls naturally don't count — and stops once the cap is hit.
 */
function appendTitleText(
  base: string,
  msg: AmspRecord,
  role: "user" | "assistant",
  limit: number,
): string {
  if (base.length >= limit) return base;
  if (msg.origin && msg.origin.length > 0) return base;
  const p = msg.payload as { type?: string; role?: string; text?: string };
  if (msg.type !== "model_msg" || p.type !== "text" || p.role !== role || !p.text) return base;
  return base ? `${base}\n${p.text}` : p.text;
}

function recordLabel(record: AmspRecord): string {
  return (record.payload as { type: string }).type;
}

/** An abort the Session itself recorded (not a child's, which carries an origin). */
function isOwnAbort(record: AmspRecord): boolean {
  return (
    !record.origin?.length &&
    record.type === "event_msg" &&
    (record.payload as { type?: string }).type === "abort"
  );
}

export class Session {
  readonly sessionId: string;
  readonly workspaceDir: string;
  /** Session resume: the full historical messages of the current context (for rendering); undefined for a non-resumed Session. */
  readonly resumedHistory?: AmspRecord[];

  /** Built by the first run's bootstrap (`ensureReady`); null until then — the sync delegates below answer conservatively before it exists. */
  private engine: ContextEngine | null = null;
  /**
   * Inputs of a run aborted mid-bootstrap, carried into the next run: the engine did not
   * exist yet to deliver them — dropping them would silently lose the user's message.
   * Prepended on the next run so the model finally sees them.
   */
  private carryOverInput: AmspRecord[] = [];
  /**
   * Serialized envelopes of carried inputs the ABORT path already wrote to the Trace
   * (the aborted turn is recorded: input + connect pair + abort). The next run's engine
   * re-delivers those inputs but must not re-write them — consumed one-shot by the
   * skip-wrapper handed to the engine at construction.
   */
  private carryOverPersisted: string[] = [];
  /** The aborted attempt's yielded records (connect pair + abort event), stashed by ensureReady for the caller's Trace write. */
  private abortedBootstrapRecords: AmspRecord[] = [];
  private readonly bootstrap: SessionConfig["bootstrap"];
  private readonly cancelBootstrap: (() => void) | undefined;
  /**
   * Engine dependencies, kept so ensureReady can construct the engine late — minus what only
   * that moment knows: the LLM and its records (the bootstrap provides them), and the first
   * context's session_meta (the Session's own `meta` as it stands then).
   */
  private readonly engineDeps: Omit<
    ConstructorParameters<typeof ContextEngine>[0],
    "llm" | "toolList" | "bootstrapRecords" | "sessionMeta"
  >;
  private readonly environment: EnvironmentInterface;
  private readonly trace?: TraceSink;
  /** session_meta of the context that is running: the first context's at construction, re-stamped by each context `openNextContext` opens (see `metaMessage`); `provider` / `modelId` read from it. */
  private meta: SessionMetaMessage;
  private readonly createBareLLM?: () => LLMInterface;
  /** The Session's thinking level — buffered here until the engine exists, engine state afterwards (see the `thinkingLevel` accessors). */
  private level?: ThinkingLevelName;
  private readonly imagesDir: string;
  /** Whether the running context's model views images itself (see SessionConfig.modelHasVision); follows each context `openNextContext` opens. */
  private modelHasVision: boolean;
  /** Whether the running context's model hears audio itself (see SessionConfig.modelHasAudio); follows each context `openNextContext` opens. */
  private modelHasAudio: boolean;
  private readonly modelSwitch: ModelSwitchSupport | undefined;
  /** The model a switch in flight opens the next context on: what the opener is told (see `switchModel`). */
  private switchTarget: ModelRef | undefined;
  /** Snapshotted manual `/compact` settings validated upfront before starting execution. */
  private preparedCompactSnapshot:
    { focus: string | undefined; compaction: CompactionSettings | undefined } | undefined;
  /** True while `Session.run` owns an active Task (including first-Task bootstrap before `engine` exists). */
  private taskActive = false;
  /** True after a Task's engine turns have finished and stop hooks / post-hook compaction are running. */
  private inStopHooks = false;
  /** Queued compaction buffered before `engine.run` starts on the active Task. */
  private pendingQueuedCompact: { focus?: string } | null = null;
  /**
   * The hooks of the context that is running, and the spawner for a stop hook's subagent
   * answer: the first context's at construction, replaced whole by each context
   * `openNextContext` opens with a set of its own (see `adoptHooks`). Every consult reads
   * these fields when it happens, so a rotation in the middle of a `run` call hands the
   * rest of that call to the new context's hooks.
   */
  private stopHooks: readonly StopHook[] = [];
  private preToolUseHooks: readonly PreToolUseHook[] = [];
  private userPromptHooks: readonly UserPromptHook[] = [];
  private compactionHooks: readonly CompactionHook[] = [];
  private spawnSubagent: HookSubagentSpawner | undefined;
  private readonly commandPolicy?: CommandPolicySource;
  private metaWritten = false;
  /**
   * The image fold, bound to this Session's scratchpad — Session is the layer that knows both
   * the directory and the model's capability. Every input path runs it whatever the model: the
   * picture always lands in the scratchpad with an `[attached image: …]` line, and a model that
   * views images (`modelHasVision`, read at call time — it follows each context) keeps the image
   * record too, as a `penguin-file:` reference rather than the bytes. The body reads its fields
   * at call time, so field ordering in the constructor doesn't matter.
   */
  private readonly foldImages = async (messages: AmspRecord[]): Promise<AmspRecord[]> =>
    audioToScratchpadPaths(
      await imagesToScratchpadPaths(messages, this.imagesDir, this.modelHasVision),
      this.imagesDir,
      this.modelHasAudio,
    );
  /** Title material (used by `generateTitle` as the default): the user input and model body text of the first Task that contains user text. */
  private titleUserText = "";
  private titleAssistantText = "";
  /** Material-frozen flag: becomes true once the first Task containing user text finishes; subsequent runs stop accumulating. */
  private titleMaterialFrozen = false;
  /**
   * Background-task completion events not yet delivered. Single source of truth for
   * delivery: a running Task's engine drains it at every input-assembly boundary (yield +
   * Trace write + request input); an idle Session fires `noticeListener` so the host can
   * take the queue (`takeBackgroundNotices`) and submit it as an ordinary task — whichever
   * consumes first, each notice is delivered exactly once. With neither, the next run's
   * start drains it. The queue holds raw EVENTS: the harness user message is built by the
   * consuming path, which is when the delivery mode is known (see backgroundDoneNotice —
   * the engine drain stamps `delivery: steering`, the host take does not).
   */
  private pendingNotices: BackgroundTaskDoneEvent[] = [];
  /** Idle-arrival signal for the host (see `onBackgroundNotice`); null until a host subscribes. */
  private noticeListener: (() => void) | null = null;
  /** The host's background-state listener (see `onBackgroundState`); the Session owns the Environment's slot and fans out. */
  private backgroundStateListener: (() => void) | null = null;
  /** The wait between Tasks of a `runUntilQuiescent` call; null whenever no such call is waiting. */
  private quiescenceWait: QuiescenceWait | null = null;
  /** Live background-subagent message subscriber (see `onBackgroundMessage`); null until a host subscribes — messages are display copies and drop without one. */
  private bgMessageListener: ((msg: AmspRecord) => void) | null = null;

  constructor(config: SessionConfig) {
    this.sessionId = config.meta.session_id;
    this.workspaceDir = config.meta.workspace;
    this.environment = config.environment;
    this.trace = config.trace;
    this.meta = sessionMeta(config.meta);
    this.metaWritten = config.metaAlreadyWritten ?? false;
    if (config.resumedHistory) this.resumedHistory = config.resumedHistory;
    if (config.createBareLLM) this.createBareLLM = config.createBareLLM;

    this.imagesDir = config.imagesDir;
    this.modelHasVision = config.modelHasVision;
    this.modelHasAudio = config.modelHasAudio ?? false;
    this.modelSwitch = config.modelSwitch;
    if (config.hooks) this.adoptHooks(config.hooks);
    if (config.commandPolicy) this.commandPolicy = config.commandPolicy;
    this.bootstrap = config.bootstrap;
    this.cancelBootstrap = config.cancelBootstrap;
    // The engine itself is built by ensureReady() on the first run, once the bootstrap has
    // produced the LLM: everything else it needs is captured here.
    this.engineDeps = {
      environment: config.environment,
      ...(config.trace ? { trace: config.trace } : {}),
      ...(config.maxTurns !== undefined ? { maxTurns: config.maxTurns } : {}),
      // Context compaction: the new-context factory + resolved settings; the engine writes the
      // context's session_meta (and tool_list_ready) at the start of the new Trace file after
      // splitting, and streams the meta then. The factory is wrapped so the opener is told the model a switch in flight is
      // moving to, and the Session follows the opened context (see `adoptContext`).
      ...(config.openNextContext
        ? {
            openNextContext: async (opts: OpenContextOptions): Promise<OpenedContext> => {
              const { hooks, modelHasVision, modelHasAudio, onCommit, onAbort, ...opened } =
                await config.openNextContext!({
                  ...opts,
                  ...(this.switchTarget ? { modelRef: this.switchTarget } : {}),
                });
              let settled = false;
              return {
                ...opened,
                ...(modelHasVision !== undefined ? { modelHasVision } : {}),
                onCommit: () => {
                  if (settled) return;
                  settled = true;
                  onCommit?.();
                  this.adoptContext(opened.sessionMeta, { modelHasVision, modelHasAudio }, hooks);
                },
                onAbort: () => {
                  if (settled) return;
                  settled = true;
                  onAbort?.();
                },
              };
            },
          }
        : {}),
      ...(config.compaction ? { compaction: config.compaction } : {}),
      ...(config.readCompaction ? { readCompaction: config.readCompaction } : {}),
      ...(config.compactionToolGate ? { compactionToolGate: config.compactionToolGate } : {}),
      buildHandoff: (template, closing) => this.compactionHandoff(template, closing),
      ...(config.initialEngineState ? { initialState: config.initialEngineState } : {}),
      workspaceDir: config.meta.workspace,
      sessionScratchpadDir: config.imagesDir,
      ...(config.restorationPolicy !== undefined
        ? { restorationPolicy: config.restorationPolicy }
        : {}),
      ...(config.createIsolatedCompactionClient !== undefined
        ? { createIsolatedCompactionClient: config.createIsolatedCompactionClient }
        : {}),
      // The engine assembles one input of its own — a steering message with images — and folds
      // it through the same converter `runTask` uses, failures included: a scratchpad that
      // can't be written to ends the run rather than dropping the attachment and carrying on.
      // The picture usually arrives BECAUSE the run is going the wrong way, so continuing
      // without it spends the rest of the Task heading further that way. Whether the images
      // stay as references is read when the fold runs — the model can change with the context.
      foldInputImages: (messages) => this.foldImages(messages),
      // Background completion notices: the engine pulls from the Session's queue at every
      // input-assembly boundary (see pendingNotices for the exactly-once contract). This is
      // the steering delivery path — the notice joins a Task that already exists — so the
      // built message carries the `delivery: steering` stamp.
      backgroundNotices: {
        drain: () => this.pendingNotices.splice(0).map((e) => backgroundDoneNotice(e, "steering")),
        pending: () => this.pendingNotices.length,
      },
    };
    // Completion events of run_in_background launches flow from the Environment into the
    // notice queue (events fired before this attach are buffered by the Environment).
    config.environment.setBackgroundTaskListener?.((event) => this.handleBackgroundDone(event));
    // Background-state pings: the host's listener (onBackgroundState) and a waiting
    // runUntilQuiescent both hear them, so the Session holds the Environment's single slot.
    config.environment.setBackgroundStateListener?.(() => {
      this.backgroundStateListener?.();
      this.quiescenceWait?.poke();
    });
    // Live-forwarded background-subagent messages flow straight to the host's subscriber —
    // display copies only (the child's own Trace is the durable record), so with no
    // subscriber they are simply dropped.
    config.environment.setBackgroundMessageListener?.((msg) => this.bgMessageListener?.(msg));
  }

  /**
   * Runs the named package's host-triggered `user_prompt` hook (`trigger: "host"`) — hooks
   * run in core and nowhere else; the host calls this when it accepts a user prompt for the
   * flow the package owns (the server does for a goal start, with `extras: { budget }`).
   * The Session supplies its own id, Trace path and scratchpad directory; the answer's
   * `context` is the text the host sends right behind the user's message, stamped
   * `sender: "harness"`. Returns null when the package is not installed or names no such
   * command (the host's cue to refuse the flow); an empty answer is `{}`. No `hook` event
   * is recorded — the expansion message is the record.
   */
  async runUserPromptHook(
    name: string,
    prompt: string,
    extras?: Record<string, string | number | boolean>,
  ): Promise<UserPromptHookResult | null> {
    const hook = this.userPromptHooks.find((h) => h.name === name && h.trigger === "host");
    if (!hook) return null;
    const tracePath = this.trace?.currentPath?.();
    const result = await hook.run({
      sessionId: this.sessionId,
      ...(tracePath !== undefined ? { tracePath } : {}),
      scratchpadDir: this.imagesDir,
      prompt,
      ...(extras !== undefined ? { extras } : {}),
    });
    return result ?? {};
  }

  /** Takes a context's hooks as the Session's own, whole: a point the set does not list has none. */
  private adoptHooks(hooks: SessionHooks): void {
    this.stopHooks = hooks.stop ?? [];
    this.preToolUseHooks = hooks.preToolUse ?? [];
    this.userPromptHooks = hooks.userPrompt ?? [];
    this.compactionHooks = hooks.compaction ?? [];
    this.spawnSubagent = hooks.spawnSubagent;
  }

  /**
   * The user-prompt consult of one Prompt (the engine's `RunOptions.userPrompt` seam): runs
   * the hooks due on every Prompt against the text of the user's own in `input`, and
   * returns their records. Null — nothing to consult — when no such hook is installed or
   * the input carries no user text without a sender: an input the harness, the server or a
   * parent agent wrote is not a Prompt the user submitted.
   */
  private async consultUserPromptHooks(
    input: AmspRecord[],
    signal?: AbortSignal,
  ): Promise<{ records: AmspRecord[] } | null> {
    const hooks = this.userPromptHooks.filter((h) => h.trigger !== "host");
    if (hooks.length === 0) return null;
    const texts: string[] = [];
    for (const msg of input) {
      if (msg.type !== "model_msg" || (msg.origin && msg.origin.length > 0)) continue;
      const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
      if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") continue;
      if (p.sender !== undefined && p.sender !== "user") continue;
      texts.push(p.text);
    }
    if (texts.length === 0) return null;
    const text = texts.join("\n");
    const tracePath = this.trace?.currentPath?.();
    return runUserPromptHooks(hooks, {
      sessionId: this.sessionId,
      ...(tracePath !== undefined ? { tracePath } : {}),
      scratchpadDir: this.imagesDir,
      // The user's own words: a skill invocation or an origin note in front of them is the
      // host's framing, the same reading the goal start gives its objective.
      prompt: stripLeadingMarkerBlocks(text).trim() || text,
      ...(signal ? { signal } : {}),
    });
  }

  /**
   * Runs a Task to completion and streams out records. `newMessages` is this call's Prompt
   * (only the newly added input); `opts` carries the abort signal `signal` and the per-call
   * approval callback `approve` (the engine calls it once per tool_call within a turn).
   * On the first run, `session_meta` is written to the Trace first, and yielded first: the main
   * Session's every `session_meta` is on the stream exactly once, when it is written — this one,
   * and the one of a context a compaction or a model switch opened (behind the Task's
   * `task_begin`, when its first write opens the file).
   *
   * Every Task is bracketed by a `task_begin` / `task_end` pair (see TaskBeginPayload), written
   * to the Trace and yielded: `task_begin` comes before anything the Task writes — its input
   * included, so a host that echoes the input publishes it after this record — and `task_end`
   * after the Task's stop-hook `hook` records. The pair is written through the Session's own
   * Trace sink, never the engine's, so it never opens the next file a completed compaction left
   * pending. An aborted Task (a user stop, an abort mid-bootstrap) still ends with `task_end`,
   * and so does every other Task that began: one that throws writes an `abort` carrying the
   * error's message (unless it already recorded one) and `task_end` before the error
   * propagates, and one whose caller stops reading mid-Task writes them to the Trace alone. Only
   * a process exit leaves a `task_begin` open.
   *
   * A single `run` automatically drives the whole ReAct loop: consuming the LLM stream,
   * approving and executing tools one at a time, feeding results back for the next turn,
   * until a turn no longer produces a tool_call (Task ends) or it's aborted.
   * Docs: /docs/agent-loop § "The loop at a glance".
   *
   * A Prompt carrying text of the user's own is first put to the user-prompt hooks (see
   * hooks/prompt-hook.ts): each `context` they answer follows the Prompt as a user text
   * stamped `sender: "harness"` — yielded, since the host has not seen it, written to the
   * Trace and sent with the Prompt in the Task's first request.
   *
   * An empty `newMessages` is a Retry of a failed or interrupted run: the Task sends only what
   * that run left held (see `hasPendingInput`) — no input record of its own reaches the Trace,
   * and with no Prompt there is nothing to put to the user-prompt hooks.
   *
   * When the Task ends, the Session's stop hooks are consulted (see hooks/stop-hook.ts):
   * every answer is recorded as a `hook` event on the stream and in the Trace, and the first
   * `continue` drives another Task inside this same call, with a pair of its own — its input is
   * yielded right after that Task's `task_begin`, as a user text message, since a plain run
   * never yields its own input and hosts render the injected one from the stream. No
   * `continue`, a cutoff (abort, LLM failure, the max_turns cap) or an aborted signal ends the
   * call; the return value is the last Task's cutoff, exactly as for a single Task.
   */
  async *run(
    newMessages: AmspRecord[],
    opts?: SessionRunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    // The sandbox command policy is applied here, at the Human boundary itself: the
    // injected callback is wrapped so a `deny` hit is refused before the host is ever asked
    // and an `ask` hit reaches the host with a policy reason, which the host puts to a person
    // whatever its approval mode — which is what makes the policy outrank every approval
    // mode. Wrapped once for every Task of this call. A child Session wraps its own forwarded
    // callback again: that callback is this wrapper, so the child's `ask` hit arrives here
    // with its reason and is matched once more (see internal/command-policy.ts). With no
    // callback at all the engine denies everything anyway, so there is nothing to guard.
    if (opts?.approve) {
      opts = { ...opts, approve: withCommandPolicy(opts.approve, this.commandPolicy) };
    }
    // Pre-tool-use hooks ride the engine's consult seam (RunOptions.preToolUse): the
    // engine records their events in stream order and applies the first decision before
    // the approval callback. One rule is enforced here, where the command policy lives:
    // a hook `allow` never overrides the policy — hook packages sit in agent-writable
    // state, the policy is Project-owned security config — so an allow on a call either kind
    // of rule matches (`deny` or `ask`) is downgraded to no decision and the approval chain
    // (policy outermost) answers: refused, or put to a person.
    // The hooks are read at each consult rather than captured here: a compaction inside
    // this call opens a context with hooks of its own, and the calls after it are theirs.
    {
      const signal = opts?.signal;
      opts = {
        ...opts,
        preToolUse: async (tc) => {
          const hooks = this.preToolUseHooks;
          if (hooks.length === 0) return null;
          const p = tc.payload;
          const tracePath = this.trace?.currentPath?.();
          const outcome = await runPreToolUseHooks(hooks, {
            sessionId: this.sessionId,
            ...(tracePath !== undefined ? { tracePath } : {}),
            toolName: p.name,
            toolCallId: p.tool_call_id,
            argumentsJson: p.arguments,
            ...(signal ? { signal } : {}),
          });
          if (
            outcome.decision === "allow" &&
            vetoForToolCall(p.name, p.arguments, this.commandPolicy?.()) !== null
          ) {
            return { ...outcome, decision: null };
          }
          return outcome;
        },
      };
    }
    const isSubagentSession = this.meta.payload.source === "subagent";
    const approve = opts?.approve;
    // User-prompt hooks ride the engine's consult seam too (RunOptions.userPrompt), for the
    // call's own Prompt only: a Task a stop hook continues into starts from the hook's
    // input, which no user submitted. Child subagent Sessions run zero compaction/stop hooks.
    // The compaction hooks are read at each checkpoint, as the pre-tool-use hooks above are at
    // each consult: a compaction inside this call opens a context with hooks of its own.
    const taskOpts: RunOptions = {
      ...opts,
      compactionHooks: () => (isSubagentSession ? [] : this.compactionHooks),
    };
    let input = newMessages;
    /** Whether `input` is a stop hook's `continue`: yielded by the Session, since no host submitted it. */
    let continued = false;
    this.taskActive = true;
    try {
      for (;;) {
        // The Task's pair opens ahead of everything the Task writes, behind the session_meta
        // that heads the Session's first file. Written through the Session's own sink, never the
        // engine's: a Task record must not open the file a completed compaction left pending —
        // the summary is only in the old file until the next context's first message opens the
        // new one (see TaskBeginPayload).
        if (await this.ensureMetaWritten()) yield this.meta;
        // Every Task that begins is closed in the Trace, whatever happens: the Trace is the only
        // record of whether a Session runs (amsp taskRunState), so a pair left open would read as
        // running until the next restart. `closed` is set as the close is written — the normal
        // path's task_end or the failure close below — so it is written exactly once.
        let closed = false;
        let sawAbort = false;
        let cutoff: RunCutoff | null = null;
        let next: string | null = null;
        let it: AsyncGenerator<AmspRecord, RunCutoff | null> | null = null;
        try {
          yield* this.sessionRecord(taskBegin());
          if (continued) {
            // The continued Task's input is the first thing it writes: a context a compaction left
            // pending opens on it, so the new file's session_meta streams ahead of it, as on disk.
            if (this.engine) yield* this.engine.openPendingContext();
            yield input[0]!;
          }
          // Manual iteration (not for-await) so the engine's return value — how the Task ended —
          // is read: a cutoff means the model never finished, which no `continue` may override.
          it = this.runTask(input, {
            ...taskOpts,
            ...(continued
              ? {}
              : { userPrompt: (prompt, signal) => this.consultUserPromptHooks(prompt, signal) }),
          });
          for (;;) {
            const res = await it.next();
            if (res.done) {
              cutoff = res.value;
              break;
            }
            if (isOwnAbort(res.value)) sawAbort = true;
            yield res.value;
          }
          let stopCompact = false;
          let stopCompactFocus: string | undefined;
          this.inStopHooks = true;
          if (!isSubagentSession && this.stopHooks.length > 0) {
            const tracePath = this.trace?.currentPath?.();
            const metrics = this.engine?.compactionMetrics();
            const spawn = this.spawnSubagent;
            const outcome = await runStopHooks(
              this.stopHooks,
              {
                sessionId: this.sessionId,
                ...(tracePath !== undefined ? { tracePath } : {}),
                ...(this.engineDeps.sessionScratchpadDir !== undefined
                  ? { scratchpadDir: this.engineDeps.sessionScratchpadDir }
                  : {}),
                ...(metrics !== undefined
                  ? {
                      contextTokens: metrics.contextTokens,
                      compactionThreshold: metrics.compactionThreshold,
                      contextWindow: metrics.contextWindow,
                      sessionTurns: metrics.sessionTurns,
                    }
                  : {}),
                ...(opts?.signal ? { signal: opts.signal } : {}),
              },
              spawn ? (request) => spawn(request, approve) : undefined,
            );
            for (const ev of outcome.events) {
              await this.writeTrace(ev, "hook event");
              yield ev;
            }
            next = outcome.next;
            stopCompact = outcome.compact;
            stopCompactFocus = outcome.compactFocus;
          }
          // PRFC-0046: when a `stop` hook returns `compact: true` with `sessionTurns >= 1` and no
          // user abort/cutoff, compact AFTER recording stop hook events and BEFORE delivering any
          // winning `continue` prompt into the rotated context. If `discard` mode deferred because
          // background notices arrived while awaiting stop hooks, drain them in the current Task so
          // discard fires at the next eligible natural Task boundary.
          if (
            stopCompact &&
            cutoff === null &&
            !opts?.signal?.aborted &&
            this.engine !== null &&
            this.engine.compactionMetrics().sessionTurns >= 1
          ) {
            const hookStatus = yield* this.engine.compactForHook({
              ...(stopCompactFocus !== undefined ? { focus: stopCompactFocus } : {}),
              ...(opts?.signal ? { signal: opts.signal } : {}),
              ...(approve ? { approve: this.compactionApprove(approve) } : {}),
            });
            if (
              (hookStatus === undefined || hookStatus === "completed") &&
              this.pendingNotices.length > 0 &&
              !opts?.signal?.aborted
            ) {
              this.inStopHooks = false;
              it = this.runTask([], taskOpts);
              for (;;) {
                const res = await it.next();
                if (res.done) {
                  cutoff = res.value;
                  break;
                }
                if (isOwnAbort(res.value)) sawAbort = true;
                yield res.value;
              }
            }
          }
          // Reached when the Task returned, however it ended; a throw or an abandoned run closes
          // the pair below instead. A queued compaction the Task did not get to ends with it, so
          // an unexecuted `whenBusy` request never leaks into a stop hook's `continue` Task.
          this.dropQueuedCompact();
          closed = true;
          yield* this.sessionRecord(taskEnd());
        } catch (err) {
          // A throw from the Task or its hooks: the failure goes on the record (an abort naming
          // the cause, unless the Task already recorded one), then the Task's end — streamed
          // before the throw reaches the caller, so a live reader sees the Task end too.
          // Both records reach the Trace before either is yielded, so a reader that stops at the
          // abort cannot leave the pair open.
          if (!closed) {
            closed = true;
            const close = this.taskFailureClose(err, opts?.signal, sawAbort);
            for (const record of close) await this.writeTrace(record, recordLabel(record));
            for (const record of close) yield record;
          }
          throw err;
        } finally {
          // The caller stopped reading mid-Task (the generator was returned): the Task's own
          // generator is returned too, so the engine leaves its run, and since nothing reads a
          // yield any more, the close goes to the Trace alone. A request already in flight may
          // still land its last records behind the close; the pair stays closed.
          if (!closed) {
            closed = true;
            await it?.return(null).catch(() => {});
            for (const record of this.taskFailureClose(null, opts?.signal, sawAbort)) {
              await this.writeTrace(record, recordLabel(record));
            }
          }
        }
        // A user's interruption outranks every hook: after a cutoff, or with the signal
        // already aborted between Tasks, a `continue` is recorded but never run — an aborted
        // engine would only hold the injected input as carry-over and leak it into the
        // user's next message.
        if (next === null || cutoff !== null || opts?.signal?.aborted) return cutoff;
        input = [userText(next, "harness")];
        continued = true;
      }
    } finally {
      this.taskActive = false;
      this.dropQueuedCompact();
    }
  }

  /**
   * `run` for a caller that takes a single final answer: the call returns only once the
   * Session is quiescent (see hasOutstandingBackgroundWork). After a Task that ran to
   * completion, while background work that reports is outstanding, the call waits; the
   * completion notices that arrive — and any message `steer` hands it while no Task runs —
   * become the input of the next Task in this same call, as a host's idle-arrival Task would
   * take them. Each such Task's input is yielded right behind its `task_begin`, since no host
   * submitted it. A Task that was cut off ends the call there, as `run` does; an abort while
   * waiting ends it with an abort cutoff (nothing ran, so nothing is recorded). With nothing
   * outstanding it is exactly `run`.
   *
   * Only for a caller that owns the delivery of this Session's notices: a host listening with
   * `onBackgroundNotice` starts its own Task for them and would race the wait. The subagent
   * runner drives every child round through it, so a child's round reports a result, not a
   * status line about work still running.
   *
   * @internal Not SDK surface: core's own subagent runner is the only caller, and the method is
   * stripped from the published declarations.
   */
  async *runUntilQuiescent(
    newMessages: AmspRecord[],
    opts?: SessionRunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    let input = newMessages;
    let echo = false;
    for (;;) {
      const it = this.run(input, opts);
      let cutoff: RunCutoff | null;
      for (;;) {
        const res = await it.next();
        if (res.done) {
          cutoff = res.value;
          break;
        }
        yield res.value;
        if (echo && isTaskBegin(res.value) && !res.value.origin?.length) {
          echo = false;
          yield* input;
        }
      }
      if (cutoff !== null || opts?.signal?.aborted) return cutoff;
      const wait = new QuiescenceWait({
        takeNotices: () => this.takeBackgroundNotices(),
        outstanding: () => this.hasOutstandingBackgroundWork(),
      });
      this.quiescenceWait = wait;
      let outcome: QuiescenceOutcome;
      try {
        outcome = await wait.next(opts?.signal);
      } finally {
        this.quiescenceWait = null;
      }
      if (outcome === "quiet") return null;
      if (outcome === "aborted") return { kind: "abort", errorCode: "user_abort" };
      input = outcome.input;
      echo = true;
    }
  }

  /**
   * The records that close a Task that did not return: an abort with the cause, then the
   * Task's end. The abort names the run's abort code when its signal was aborted; otherwise it
   * carries no code and the thrown error's message (readers show an abort with no code as a
   * plain interruption with that message). Skipped when the Task already recorded its abort.
   */
  private taskFailureClose(
    err: unknown,
    signal: AbortSignal | undefined,
    sawAbort: boolean,
  ): AmspRecord[] {
    const out: AmspRecord[] = [];
    if (!sawAbort) {
      if (signal?.aborted) out.push(abortEvent(abortCodeOf(signal, "user_abort")));
      else {
        const message =
          err === null
            ? "the run stopped before the Task ended"
            : err instanceof Error
              ? err.message
              : String(err);
        const record = abortEvent();
        out.push({ ...record, payload: { type: "abort", error_message: message } });
      }
    }
    out.push(taskEnd());
    return out;
  }

  /**
   * Writes one record of the Session's own — a Task record (`task_begin` / `task_end`) or a
   * completed switch's `session_update` — to the Trace through the Session's sink, then yields
   * it. The Session's sink never rotates, so the record lands in the current file and never
   * opens the one a closed context left pending. Best-effort like every Session write: the
   * stream carries the record even when the write failed.
   */
  private async *sessionRecord(msg: AmspRecord): AsyncGenerator<AmspRecord, void> {
    await this.writeTrace(msg, (msg.payload as { type: string }).type);
    yield msg;
  }

  /**
   * The single-Task path: every Task of a `run` call — a hook-continued one included — runs one
   * of these, inside the `task_begin` / `task_end` pair `run` writes around it.
   */
  private async *runTask(
    newMessages: AmspRecord[],
    opts?: RunOptions,
  ): AsyncGenerator<AmspRecord, RunCutoff | null> {
    // Folded before Trace and title material, so the path lines and the references are what
    // gets recorded — never the bytes.
    newMessages = await this.foldImages(newMessages);
    // A previously aborted bootstrap dropped these before the engine existed: they lead
    // this run's input (already folded by their own run), so the model finally sees them
    // and the engine's run-start write persists them.
    if (this.carryOverInput.length > 0) {
      newMessages = [...this.carryOverInput, ...newMessages];
      this.carryOverInput = [];
    }
    const ready = yield* this.ensureReady(opts?.signal);
    if (!ready) {
      // Aborted mid-bootstrap: the attempt is cancelled (cancelBootstrap) and the next
      // run reconnects from scratch. The aborted turn still leaves a Trace — the input,
      // the aborted connect pair and the abort event — so the analysis page shows the
      // interruption and a reload (or restart) does not lose the message. The engine
      // doesn't exist, so the Session writes them itself; inputs already persisted by a
      // previous aborted attempt are skipped (repeat aborts record each exactly once),
      // and the next successful run's engine skips re-writing them (carryOverPersisted).
      for (const m of newMessages) {
        const serialized = JSON.stringify(m);
        if (this.carryOverPersisted.includes(serialized)) continue;
        if (await this.writeTrace(m, "aborted-run input")) {
          this.carryOverPersisted.push(serialized);
        }
      }
      for (const m of this.abortedBootstrapRecords) {
        await this.writeTrace(m, "aborted bootstrap record");
      }
      this.abortedBootstrapRecords = [];
      // Carry the merged list, so repeated aborts keep accumulating exactly once each.
      this.carryOverInput = newMessages;
      return { kind: "abort", errorCode: abortCodeOf(opts?.signal, "user_abort") };
    }
    // Self-captures title material (the title is derived from the first-turn
    // conversation text): while material isn't frozen yet, collect this call's user text and
    // the produced model text; freezes once the first Task containing user text finishes, so
    // the title reflects the start of the conversation.
    const capture = !this.titleMaterialFrozen;
    if (capture) {
      for (const m of newMessages) {
        this.titleUserText = appendTitleText(
          this.titleUserText,
          m,
          "user",
          TITLE_USER_MATERIAL_LIMIT,
        );
      }
    }
    // Forward any compaction queued during first-Task bootstrap before `engine.run` starts.
    if (this.pendingQueuedCompact !== null) {
      const queued = this.pendingQueuedCompact;
      this.pendingQueuedCompact = null;
      this.engine!.queueCompact(queued.focus);
    }
    // Manual iteration (not for-await) so the engine's return value — how the run ended —
    // propagates to this generator's own return.
    const it = this.engine!.run(newMessages, opts);
    let cutoff: RunCutoff | null = null;
    for (;;) {
      const res = await it.next();
      if (res.done) {
        cutoff = res.value;
        break;
      }
      const msg = res.value;
      if (capture) {
        this.titleAssistantText = appendTitleText(
          this.titleAssistantText,
          msg,
          "assistant",
          TITLE_ASSISTANT_MATERIAL_LIMIT,
        );
      }
      yield msg;
    }
    if (capture && this.titleUserText.trim()) this.titleMaterialFrozen = true;
    return cutoff;
  }

  /**
   * First-run bootstrap: writes and yields `session_meta` (a run has already done both, ahead
   * of its Task's `task_begin`; a compaction or a model switch on a Session whose meta is not
   * written yet gets here first), opens the first context and builds the
   * engine — streaming the phase as it happens. The bootstrap publishes its records
   * through `emit` — with MCP Servers configured, the `mcp_connect_begin` /
   * `mcp_connect_end` pair around the connect + discovery wait (overall status +
   * per-server outcomes; the wall time is the pair's timestamp difference), then the
   * `tool_list_ready` carrying the resolved toolset (split out of session_meta precisely
   * so the meta never has to wait for this phase) — and a merge queue turns them into
   * live yields here while it runs. Opening a later context is the same procedure, whose
   * records the engine holds until that context is open.
   *
   * The records are yielded live, but their Trace writes are DEFERRED to the engine
   * (ContextEngineDeps.bootstrapRecords / toolList): the engine writes them right after
   * this run's input, so the connect phase belongs to the new turn in the Trace — after
   * the user's message — instead of dangling before it (their earlier timestamps keep the
   * file chronological, since the input message was created before the connect began).
   *
   * Returns false when `signal` aborts mid-bootstrap: the attempt is CANCELLED
   * (`cancelBootstrap` → the provider aborts pending connects and resets — the next run
   * reconnects from scratch), a connect the abort cut short is closed with a
   * `status: "aborted"` end, and a standard abort event follows. The records are stashed
   * (abortedBootstrapRecords) for the caller, which writes the turn to the Trace itself —
   * input first, then the records — since no engine exists to do it; the input is also
   * carried (carryOverInput) so the next run delivers it to the model without re-writing
   * it. No-op returning true once the engine exists; a rejected bootstrap (unreadable
   * resume history, LLM construction) throws to the caller, and a later run retries with
   * a fresh attempt.
   */
  private async *ensureReady(signal?: AbortSignal): AsyncGenerator<AmspRecord, boolean> {
    if (await this.ensureMetaWritten()) yield this.meta;
    if (this.engine) return true;
    const records: AmspRecord[] = [];
    const { queue, result: work } = pumpOpener((emit) => this.bootstrap({ emit }));
    for (;;) {
      const res = await raceAbort(queue.next(), signal);
      if (res === "aborted") {
        this.cancelBootstrap?.();
        // The cancelled attempt settles on its own (rejection expected); anything it
        // publishes after this point is dropped, exactly as its return value is.
        work.catch(() => {});
        // Stashed (not written here) so the caller can put the run's INPUT first — the
        // Trace stays chronological: input, records, abort.
        this.abortedBootstrapRecords = [...records];
        // A connect the abort cut short never published its end: close the pair.
        const hasType = (t: string): boolean =>
          records.some((m) => (m.payload as { type?: string }).type === t);
        if (hasType("mcp_connect_begin") && !hasType("mcp_connect_end")) {
          const end = mcpConnectEnd({ status: "aborted", results: [] });
          yield end;
          this.abortedBootstrapRecords.push(end);
        }
        const aborted = abortEvent(abortCodeOf(signal, "user_abort"));
        yield aborted;
        this.abortedBootstrapRecords.push(aborted);
        return false;
      }
      if (res.value === null) break;
      records.push(res.value);
      yield res.value;
    }
    const { llm } = await work;
    // The opener's toolset record rides as the engine's `toolList` (first-run write +
    // rotation rewrite); the connect pair — everything else — as bootstrapRecords.
    const toolsMsg = records.findLast(
      (m) => (m.payload as { type?: string }).type === "tool_list_ready",
    );
    const connectRecords = records.filter((m) => m !== toolsMsg);
    // One-shot skip list: inputs carried from an aborted bootstrap were already written
    // to the Trace by the abort path — the engine re-delivers them (model context) but
    // must not re-write them. Exact-envelope match, each consumed once.
    const persisted = this.carryOverPersisted;
    this.carryOverPersisted = [];
    const baseTrace = this.engineDeps.trace;
    const trace: TraceSink | undefined =
      baseTrace && persisted.length > 0
        ? {
            write: async (msg) => {
              const at = persisted.indexOf(JSON.stringify(msg));
              if (at >= 0) {
                persisted.splice(at, 1);
                return;
              }
              await baseTrace.write(msg);
            },
            ...(baseTrace.rotate ? { rotate: () => baseTrace.rotate!() } : {}),
            ...(baseTrace.rotateWithHeader
              ? { rotateWithHeader: (hdrs) => baseTrace.rotateWithHeader!(hdrs) }
              : {}),
            ...(baseTrace.currentPath ? { currentPath: () => baseTrace.currentPath!() } : {}),
            ...(baseTrace.currentIndex ? { currentIndex: () => baseTrace.currentIndex!() } : {}),
            ...(baseTrace.tracesRootDir ? { tracesRootDir: () => baseTrace.tracesRootDir!() } : {}),
          }
        : baseTrace;
    // Input an aborted bootstrap left with the Session, unless a run has just taken it into its
    // own: a compaction or a switch closes the file it was written to, so it has to know of it.
    const held = this.carryOverInput;
    this.carryOverInput = [];
    const initial = this.engineDeps.initialState;
    this.engine = new ContextEngine({
      ...this.engineDeps,
      ...(held.length > 0
        ? { initialState: { ...initial, carryOver: [...(initial?.carryOver ?? []), ...held] } }
        : {}),
      ...(trace !== undefined ? { trace } : {}),
      llm,
      sessionMeta: this.meta,
      modelHasVision: this.modelHasVision,
      ...(toolsMsg !== undefined ? { toolList: toolsMsg } : {}),
      bootstrapRecords: connectRecords,
    });
    // A level assigned before the first run was buffered on the Session: hand it to the
    // engine now that it exists, ahead of the first turn request.
    if (this.level !== undefined) this.engine.setThinkingLevel(this.level);
    return true;
  }

  /**
   * Queues a steering message for the running Task: the engine delivers it between turns as
   * a standalone `[user_steering]` user message — sent with the next request input alongside
   * that turn's tool outputs, or alone as the continuation input when the turn produced no
   * tool calls — so the model sees it without the loop being interrupted. `input` is an
   * AmspRecord list, the same shape `run` takes a Prompt in: its user text becomes the
   * block's body, and its images are folded just as a Prompt's are: written to the scratchpad
   * and named by `[attached image: …]` path lines inside the block, and on a vision model also
   * sent behind that message as `penguin-file:` references (see the engine's
   * steeringMessages). Returns false when no Task is running — the host should
   * then submit the message as a normal task instead. Delivery is independent of approval
   * mode; anything still queued when the run exits (abort included) is discarded. A subagent
   * round waiting for its own background work between two Tasks also takes the message, as
   * the input of the round's next Task.
   */
  steer(input: AmspRecord[]): boolean {
    // No engine yet = no running Task to steer (the first run's bootstrap hasn't finished).
    if (this.engine?.steer(input)) return true;
    if (!this.quiescenceWait) return false;
    this.quiescenceWait.offer(input);
    return true;
  }

  /**
   * Withdraws a steering input queued via `steer` before the engine delivers it: `input` is
   * the exact list that was passed to `steer` (matched by identity). Returns false when it
   * is no longer queued — already delivered to the model, or the run exited — so the host
   * reports "already delivered" instead of silently pretending the recall worked.
   */
  unsteer(input: AmspRecord[]): boolean {
    return (
      (this.engine?.unsteer(input) ?? false) || (this.quiescenceWait?.withdraw(input) ?? false)
    );
  }

  /**
   * Skips the in-progress reconnect backoff and fires the next retry immediately (the
   * user's "retry now" on the reconnect countdown): the attempt counter is unchanged —
   * the skipped wait does not consume an extra attempt. Returns false (a benign no-op)
   * when no reconnect wait is in progress; idempotent under races with the timer/abort.
   * Mirrors `steer` as a mid-run nudge (no message of its own — the effect surfaces as
   * the next `request_begin` arriving early).
   */
  skipReconnectWait(): boolean {
    // No engine yet = no reconnect wait can be in progress.
    return this.engine?.skipReconnectWait() ?? false;
  }

  /** The running context's model: its provider group (paired with `modelId` to form the model reference). The first context's at construction; a model switch moves it. */
  get provider(): string {
    return this.meta.payload.provider;
  }

  /** The running context's model: its upstream model_id (the request id sent to MMSP). */
  get modelId(): string {
    return this.meta.payload.model_id;
  }

  /**
   * Follows a context the composition layer opened (or re-assembled): `metaMessage`,
   * `provider` and `modelId` answer from its session_meta, the Prompt fold from its vision
   * answer, and its hooks replace the Session's. What it did not bring stays as it was.
   */
  private adoptContext(
    meta: AmspRecord | undefined,
    inputs: { modelHasVision?: boolean | undefined; modelHasAudio?: boolean | undefined },
    hooks: SessionHooks | undefined,
  ): void {
    if (meta) this.meta = meta as SessionMetaMessage;
    if (inputs.modelHasVision !== undefined) this.modelHasVision = inputs.modelHasVision;
    if (inputs.modelHasAudio !== undefined) this.modelHasAudio = inputs.modelHasAudio;
    if (hooks) this.adoptHooks(hooks);
  }

  /** Validates the configured target without creating a context or sending a request. */
  async validateSwitchTarget(ref: { provider: string; modelId: string }): Promise<void> {
    if (!this.modelSwitch) {
      throw new ModelSwitchRefusedError(
        "model_unavailable",
        "Switching the model is not available for this Session.",
      );
    }
    await this.modelSwitch.validate({ provider: ref.provider, model_id: ref.modelId });
  }

  /**
   * Switches the model this Session runs on, in place: the running context is closed on the
   * model it ran on, and the next one opens on the target. A context with completed turns is
   * closed by a compaction — always **summarize**, whatever the Agent's `compaction.mode`
   * says, because the summary is what the new model continues from. That compaction is an
   * ordinary `manual` one: an ordinary request on the old model, extending the prefix the
   * provider has cached. A completed switch is recorded by a `session_update` naming the
   * target, written through the Session's own sink to the end of the file being left — what a
   * resume reads the model from — and yielded as the switch's last record (the handoff follows
   * it when that is what the next context opens with). The next context's file opens lazily,
   * with its first message, like any rotation's: its `session_meta` is written and streamed
   * then. Only callable at a Task boundary, like `compact()`. Not the `/model` handoff, which
   * opens a NEW Session.
   *
   * When the summary cannot be had — the model the Session is on can no longer be reached
   * (no longer configured, or its client cannot be built: it is then sent nothing), or the
   * compaction gets no summary — the switch hands the history over by Trace path instead: the
   * next context opens on the target with the `/model` block naming this Session (see
   * `switchHandoff`) where the summary would be.
   *
   * Before any event: the model the Session is already on is a no-op, and a target that
   * cannot be switched to is refused with a {@link ModelSwitchRefusedError} naming why
   * (anything else thrown is a failure). A Session that never ran has no context to close:
   * its first context is re-assembled on the target, silently, and the first run opens it.
   * One resumed after a restart builds its engine first, as `compact()` does. How the context
   * is then closed and the next one opened is `ContextEngine.switchContext` (with a summary) or
   * `handOverContext` (without); on which model, the opener is told here.
   *
   * Returns the terminal status: `completed` — the Session is on the target, and children
   * spawned from here inherit it; `aborted` — the switch was stopped, and the Session stays on
   * the model it was on; `fatal` — the target's context could not be opened after the
   * compaction (its `compaction_end` says why), and the Session stays on the model it was on.
   * Only `completed` writes the `session_update`; a Session that never ran writes none either:
   * it has no file, and its first run's `session_meta` records the model.
   */
  async *switchModel(opts: ModelSwitchOptions): AsyncGenerator<AmspRecord, StopReason> {
    const target: ModelRef = { provider: opts.provider, model_id: opts.modelId };
    const from: ModelRef = { provider: this.provider, model_id: this.modelId };
    if (sameModelRef(target, from)) return "completed";
    const unavailable = (): ModelSwitchRefusedError =>
      new ModelSwitchRefusedError(
        "model_unavailable",
        "Switching the model is not available for this Session.",
      );
    if (!this.modelSwitch) throw unavailable();
    await this.modelSwitch.validate(target);
    const bootstrapCarryTokens = approximateMessagesTokens(
      this.carryOverInput.filter((m) => (m.payload as { type?: string }).type === "text"),
    );
    const engineCarryTokens = this.engine
      ? this.engine.pendingHumanInputTokens()
      : approximateMessagesTokens(
          (this.engineDeps.initialState?.carryOver ?? []).filter(
            (m) => (m.payload as { type?: string }).type === "text",
          ),
        );
    const minimalOpeningTokens =
      this.engine || this.metaWritten ? approximateMessagesTokens([this.switchHandoff(from)]) : 0;
    if (this.modelSwitch.checkTargetHeadroom) {
      await this.modelSwitch.checkTargetHeadroom(
        target,
        bootstrapCarryTokens + engineCarryTokens + minimalOpeningTokens,
      );
    }
    if (!this.engine && !this.metaWritten) {
      // Never ran: no context to close and nothing recorded — the first context is simply
      // assembled again, on the target, and the first run writes that context's meta.
      const { hooks, modelHasVision, modelHasAudio, ...first } =
        await this.modelSwitch.reassembleInitialContext(target);
      this.adoptContext(first.sessionMeta, { modelHasVision, modelHasAudio }, hooks);
      if (first.compaction) this.engineDeps.compaction = first.compaction;
      if (first.maxTurns !== undefined) this.engineDeps.maxTurns = first.maxTurns;
      await this.repinThinkingLevel(target);
      return "completed";
    }
    // A context to close needs a next one to open.
    if (!this.engineDeps.openNextContext) throw unavailable();
    // The model the Session is on, asked the target's question: one that is no longer
    // configured, or whose client cannot be built, is sent nothing.
    const reachable = await this.modelSwitch.validate(from).then(
      () => true,
      (err: unknown) => {
        if (err instanceof ModelSwitchRefusedError) return false;
        throw err;
      },
    );
    // Written now, while the Trace still points at the file of the context being left.
    const handoff = this.switchHandoff(from);
    if (!(yield* this.ensureEngine(opts.signal))) return "aborted";
    const prevMeta = this.meta;
    const prevVision = this.modelHasVision;
    const prevAudio = this.modelHasAudio;
    const prevStop = this.stopHooks;
    const prevPreTool = this.preToolUseHooks;
    const prevUserPrompt = this.userPromptHooks;
    const prevCompaction = this.compactionHooks;
    const prevSpawn = this.spawnSubagent;
    let switchCommitted = false;
    this.switchTarget = target;
    try {
      await this.engine!.refreshCompactionPolicy();
      const upd = sessionUpdate({ provider: target.provider, model_id: target.model_id });
      // The switch's record goes to the end of the file being left before the next context is
      // adopted: one that cannot be written leaves the Session on the model it was on.
      const persistSessionUpdate = async (): Promise<void> => {
        await this.trace?.write(upd);
      };
      // Summary first, the handoff as the compaction's last rung; an unreachable model, at once.
      const status = reachable
        ? yield* this.engine!.switchContext(
            opts.signal,
            handoff,
            this.compactionApprove(opts.approve),
            { beforeCommit: persistSessionUpdate },
          )
        : yield* this.engine!.handOverContext(handoff, {
            signal: opts.signal,
            beforeCommit: persistSessionUpdate,
          });
      if (status === "completed") {
        this.engine!.notifyModelUpdated();
        switchCommitted = true;
        // Re-pinned before the switch's record goes out, so a host that books the new model
        // on that record reads the level the next request sends.
        await this.repinThinkingLevel(target);
        yield upd;
        // Streamed with the context it opens; written at that context's file head.
        if (this.engine!.opensWith(handoff)) yield handoff;
      }
      return status;
    } finally {
      this.switchTarget = undefined;
      if (!switchCommitted) {
        this.meta = prevMeta;
        this.modelHasVision = prevVision;
        this.modelHasAudio = prevAudio;
        this.stopHooks = prevStop;
        this.preToolUseHooks = prevPreTool;
        this.userPromptHooks = prevUserPrompt;
        this.compactionHooks = prevCompaction;
        this.spawnSubagent = prevSpawn;
        this.modelSwitch?.rollbackOpenedContext?.();
      }
    }
  }

  /**
   * After a switch, the Session's level as it applies on the model switched to (a level the
   * target does not list becomes the one it runs as), so what the host stores and shows is what
   * the next request sends. A Session without a level keeps none, and a config that cannot be
   * read keeps the level as it was — the switch itself has already happened.
   */
  private async repinThinkingLevel(target: ModelRef): Promise<void> {
    if (this.level === undefined || !this.modelSwitch?.thinkingLevelOn) return;
    const level = await this.modelSwitch.thinkingLevelOn(target, this.level).catch(() => undefined);
    if (level !== undefined && level !== this.level) this.thinkingLevel = level;
  }

  /**
   * The handoff a model switch opens the next context with when it cannot summarize: the
   * `/model` origin block, word for word, naming this Session, the Trace file of the context
   * being left (the running file, on the machine the Session runs on), the Workspace and the
   * model left behind. A Session without a Trace sink has no file to name.
   */
  private switchHandoff(from: ModelRef): AmspRecord {
    const tracePath = this.trace?.currentPath?.();
    return userText(
      buildModelSwitchMessage({
        sessionId: this.sessionId,
        ...(tracePath !== undefined ? { tracePath } : {}),
        workspace: this.workspaceDir,
        prevProvider: from.provider,
        prevModelId: from.model_id,
      }),
      "harness",
    );
  }

  /**
   * The hand-off note (see ContextEngineDeps.buildHandoff), built from the running Trace file —
   * the one being closed, since the rotation comes after it — with `closing`, the
   * `compaction_end` the engine writes next, behind its records: the note reads the file as a
   * restart will find it. An unreadable file gives the note without its digest.
   */
  private async compactionHandoff(
    template: string | undefined,
    closing: AmspRecord,
  ): Promise<AmspRecord> {
    const tracePath = this.trace?.currentPath?.();
    const written =
      tracePath !== undefined ? await readTraceTolerant(tracePath).catch(() => []) : [];
    return userText(
      buildCompactionHandoff([...written, closing], {
        ...(tracePath !== undefined ? { tracePath } : {}),
        ...(template !== undefined ? { template } : {}),
      }),
      "harness",
    );
  }

  /**
   * The host's approval for a compaction's tool rounds, wrapped by the command policy as `run`
   * wraps its own: the policy never fires there (no round runs a command tool), but every
   * approval the Session forwards follows one rule.
   */
  private compactionApprove(approve: ApproveFn | undefined): ApproveFn | undefined {
    return approve ? withCommandPolicy(approve, this.commandPolicy) : undefined;
  }

  /** Validates manual `/compact` options (including live-reloaded `mode === "discard"` rejection) and snapshots the pipeline for the upcoming `compact()` call. */
  async validateCompact(opts?: { focus?: string }): Promise<void> {
    const normalizedFocus = validateCompactFocusInput(opts?.focus);
    if (this.engine) {
      const snap = await this.engine.validateCompact(opts);
      this.preparedCompactSnapshot = { focus: normalizedFocus, compaction: snap };
      return;
    }
    if (this.engineDeps.compaction && this.engineDeps.readCompaction) {
      try {
        this.engineDeps.compaction = await this.engineDeps.readCompaction();
      } catch {
        // Keep cached compaction settings in force when live re-read throws.
      }
    }
    if (normalizedFocus !== undefined && this.engineDeps.compaction?.mode === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    this.preparedCompactSnapshot = {
      focus: normalizedFocus,
      compaction: this.engineDeps.compaction,
    };
  }

  /**
   * User-initiated request to compact context (e.g. a CLI command): reuses the automatic
   * compaction flow but skips the threshold check (reason=manual). Only callable at Task
   * boundaries (between runs); streams out paired `compaction` events. The summarize digest
   * becomes the prefix of the next `run`'s input (merged with the next user Prompt). A no-op
   * if compaction isn't configured.
   * `approve` answers its tool-round calls (see `compactionApprove`); absent, each is denied.
   * `focus` tells the summary what to concentrate on; one that cannot be used throws at once.
   * Docs: /docs/agent-loop § "Compaction".
   */
  compact(opts?: {
    signal?: AbortSignal;
    approve?: ApproveFn;
    focus?: string;
  }): AsyncGenerator<AmspRecord> {
    const normalizedFocus = validateCompactFocusInput(opts?.focus);
    const takenSnapshot =
      this.preparedCompactSnapshot && this.preparedCompactSnapshot.focus === normalizedFocus
        ? this.preparedCompactSnapshot
        : undefined;
    this.preparedCompactSnapshot = undefined;

    const syncMode = takenSnapshot
      ? takenSnapshot.compaction?.mode
      : this.engine
        ? this.engine.currentCompactionMode()
        : !this.engineDeps.readCompaction
          ? this.engineDeps.compaction?.mode
          : undefined;
    if (normalizedFocus !== undefined && syncMode === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    return this.compactSessionGenerator(opts, normalizedFocus, takenSnapshot?.compaction);
  }

  private async *compactSessionGenerator(
    opts: { signal?: AbortSignal; approve?: ApproveFn; focus?: string } | undefined,
    normalizedFocus: string | undefined,
    pinnedCompaction: CompactionSettings | undefined,
  ): AsyncGenerator<AmspRecord> {
    let effectiveCompaction = pinnedCompaction;
    if (effectiveCompaction === undefined && !this.engine) {
      if (this.engineDeps.compaction && this.engineDeps.readCompaction) {
        try {
          this.engineDeps.compaction = await this.engineDeps.readCompaction();
        } catch {
          // Keep cached compaction settings in force when live re-read throws.
        }
      }
      effectiveCompaction = this.engineDeps.compaction;
    }
    if (normalizedFocus !== undefined && !this.engine && effectiveCompaction?.mode === "discard") {
      throw new CompactionFocusError(
        "Compaction focus is not supported when compaction mode is discard.",
      );
    }
    // Nothing compactable and no engine: stay a strict no-op, without bootstrapping — a
    // session that never ran must not leave trace records (meta / tool_list_ready) behind,
    // or an untouched session would look resumable.
    if (!this.engine && this.compactability() !== "ok") return;
    if (!(yield* this.ensureEngine(opts?.signal))) return;
    yield* this.engine!.compact({
      ...(opts?.signal ? { signal: opts.signal } : {}),
      approve: this.compactionApprove(opts?.approve),
      ...(normalizedFocus !== undefined ? { focus: normalizedFocus } : {}),
      ...(effectiveCompaction !== undefined ? { pinnedCompaction: effectiveCompaction } : {}),
    });
  }

  /** Queues an on-demand compaction for the next turn checkpoint on a running Task (PRFC-0046). */
  queueCompact(focus?: string): boolean {
    if (!this.taskActive) return false;
    const normalized = validateCompactFocusInput(focus);
    if (this.engine?.isTaskRunning) {
      this.engine.queueCompact(normalized);
      return true;
    }
    // Once the active Task's turns have finished and stop hooks are running, no further turn
    // checkpoints remain in this Task — reject instead of acknowledging a request that would drop
    // or leak into a later stop-hook `continue` Task.
    if (this.inStopHooks) return false;
    // Buffer for the active Task before `engine.run` starts (both first-Task bootstrap and
    // between `task_begin` and `runTask` on subsequent Tasks); consumed at `runTask` entry and
    // cleared at every `task_end`.
    this.pendingQueuedCompact = normalized !== undefined ? { focus: normalized } : {};
    return true;
  }

  /** Ends the running Task's claim on queued compactions: no checkpoint of it is left. */
  private dropQueuedCompact(): void {
    this.inStopHooks = false;
    this.cancelQueuedCompact();
  }

  /** Cancels any queued compaction on the running Task. */
  cancelQueuedCompact(): void {
    this.pendingQueuedCompact = null;
    this.engine?.cancelQueuedCompact();
  }

  /** Live checkpoint/queue/steering/notice snapshot for resident dry-run preview consistency. */
  liveCompactionCheckpointState(): {
    taskRunning: boolean;
    hasQueuedCompact: boolean;
    queuedCompactReason?: "manual" | "hook";
    queuedCompactFocus?: string;
    hasSteering: boolean;
    hasPendingNotices: boolean;
  } {
    if (this.engine) {
      const state = this.engine.liveCheckpointState();
      if (!state.hasQueuedCompact && this.pendingQueuedCompact !== null) {
        return {
          ...state,
          taskRunning: state.taskRunning || this.taskActive,
          hasQueuedCompact: true,
          queuedCompactReason: "manual",
          ...(this.pendingQueuedCompact.focus !== undefined
            ? { queuedCompactFocus: this.pendingQueuedCompact.focus }
            : {}),
        };
      }
      return state;
    }
    return {
      taskRunning: this.taskActive,
      hasQueuedCompact: this.pendingQueuedCompact !== null,
      ...(this.pendingQueuedCompact !== null ? { queuedCompactReason: "manual" as const } : {}),
      ...(this.pendingQueuedCompact?.focus !== undefined
        ? { queuedCompactFocus: this.pendingQueuedCompact.focus }
        : {}),
      hasSteering: false,
      hasPendingNotices: this.pendingNotices.length > 0,
    };
  }

  /** Live dual circuit-breaker runtime state, when the engine is constructed. */
  compactionRuntimeState() {
    return this.engine?.getCompactionRuntimeState();
  }

  /**
   * Builds the engine outside a run, for a compaction or a model switch. A Session resumed
   * after a restart is the case: its history is real and already on disk, and the engine
   * simply has not been built yet (that happens on the first run). The bootstrap injects the
   * replayed history into the LLM, so the compaction request folds the actual conversation —
   * rather than the call silently doing nothing and leaving the user waiting for a banner that
   * never arrives. A no-op returning true once the engine exists.
   *
   * Returns false when `signal` aborted the bootstrap: no engine exists to write the attempt's
   * records, so the Session writes them itself (as runTask does), keeping the interruption
   * visible in the Trace.
   */
  private async *ensureEngine(signal?: AbortSignal): AsyncGenerator<AmspRecord, boolean> {
    if (yield* this.ensureReady(signal)) return true;
    for (const m of this.abortedBootstrapRecords) {
      await this.writeTrace(m, "aborted bootstrap record");
    }
    this.abortedBootstrapRecords = [];
    return false;
  }

  /**
   * Whether compaction is possible, and why not if not (see ContextEngine.compactability).
   * When the result isn't `ok`, `compact()` is a no-op and yields no messages — callers should
   * give feedback based on this rather than triggering a silent, fruitless compaction.
   */
  compactability(): CompactAvailability {
    if (this.engine) return this.engine.compactability();
    // No engine yet: it is built by the first run's bootstrap (ensureReady). For a Session
    // created in this process that genuinely means an empty context, but a Session **resumed**
    // after a process restart already carries what the Trace replay recovered — answer from
    // that, or a user who just restarted the client is told their whole conversation has
    // nothing to compact (the server renders this reason as a 409 `nothing_to_compact`).
    const init = this.engineDeps.initialState;
    return compactAvailability({
      configured: Boolean(this.engineDeps.compaction && this.engineDeps.openNextContext),
      sessionTurns: init?.sessionTurns ?? 0,
      fromCompaction: init?.fromCompaction ?? false,
    });
  }

  /**
   * Whether a run with no input of its own would send anything — what a host's Retry of a
   * failed or interrupted run checks first, since `run([])` resends exactly what is held: the
   * engine's carry-over and pending compaction summary (see ContextEngine.hasPendingInput), and
   * the input an aborted bootstrap left with the Session. No engine yet: like `compactability`, a
   * Session resumed after a restart answers from what its Trace replay recovered — the state
   * the first run's engine starts from — or a held turn would look already sent.
   */
  hasPendingInput(): boolean {
    if (this.carryOverInput.length > 0) return true;
    if (this.engine) return this.engine.hasPendingInput();
    const init = this.engineDeps.initialState;
    return (init?.carryOver?.length ?? 0) > 0 || init?.pendingSummary !== undefined;
  }

  /**
   * Whether the next Task opens a new Trace file: a compaction (in this process, or the one a
   * resumed Trace ended on) left the next context's file to its first write. That Task's stream
   * then carries the new file's `session_meta` right behind its `task_begin` and ahead of its
   * input — the order the Trace has them — so a host that echoes the input waits for it.
   */
  contextOpenPending(): boolean {
    if (this.engine) return this.engine.contextOpenPending();
    return this.trace !== undefined && this.engineDeps.initialState?.pendingTraceRotation === true;
  }

  /**
   * Writes `session_meta` to the Trace before the first run/compaction; best-effort — failure
   * doesn't interrupt the run. True when this call was the write (attempted, whatever its
   * outcome): the caller then yields the meta, so the main Session's `session_meta` is on the
   * stream exactly once, at the moment it is written.
   */
  private async ensureMetaWritten(): Promise<boolean> {
    if (this.metaWritten) return false;
    await this.writeTrace(this.meta, "session_meta");
    this.metaWritten = true;
    return true;
  }

  /** Best-effort `session_meta` Trace write (warn-and-continue stance): a failure logs and never interrupts the run. */
  private async writeTrace(msg: AmspRecord, label: string): Promise<boolean> {
    if (!this.trace) return false;
    try {
      await this.trace.write(msg);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[trace] ${label} write failed: ${message}\n`);
      return false;
    }
  }

  /**
   * Out-of-band, one-off request that generates a short title from the first-turn conversation
   * text: sends one request using the bare LLM for the session's Model (no
   * tools, no system prompt, thinking off), **without writing history or Trace**. Material
   * defaults to the first Task text self-captured by the Session (user input and model body
   * text collected during run; thinking and tool calls don't count), so callers don't need to
   * supply it; `material` can override this (e.g. when a host generates a title for a
   * sub-session — the material is that sub-session's own conversation). `title` is null if the
   * material is empty, the request fails, or the composition layer didn't supply a bare LLM
   * factory. Token consumption is returned via `usage` for the host to account for.
   * Docs: /docs/agent-loop § "Side channels".
   */
  async generateTitle(args?: {
    /** Material override; defaults to the Session's self-captured material. */
    material?: { userText: string; assistantText: string };
    signal?: AbortSignal;
  }): Promise<SessionTitleResult> {
    if (!this.createBareLLM) return { title: null, usage: null };
    const material = args?.material ?? {
      userText: this.titleUserText,
      assistantText: this.titleAssistantText,
    };
    return generateTitleWithLLM(this.createBareLLM(), {
      ...material,
      ...(args?.signal ? { signal: args.signal } : {}),
    });
  }

  /**
   * The Session's thinking level — the SOFT-limited runtime parameter as plain state: an
   * assignment rides the very next LLM request (mid-context, even mid-Task), unlike the
   * prompt, toolset and model, which never change between a context's open and its close —
   * and `session_meta` does not record it (each request's `request_begin` records the level
   * that request went out at). The live value is engine state
   * (`ContextEngine.setThinkingLevel`), buffered on the Session until the engine exists;
   * contexts keep their opening base (the creation option, else the Agent config) for
   * compaction requests and as the fallback while nothing was ever assigned. The cost of
   * the softness is the provider's cached context — changing the level invalidates the
   * cached messages — so a host lets the user know at the picker that compacting first is
   * recommended (the Web menu note, the CLI `/thinking` reply).
   * Callers: the Web App's in-chat picker (PATCH), the CLI's `--thinking` / `/thinking`.
   */
  get thinkingLevel(): ThinkingLevelName | undefined {
    return this.level;
  }
  set thinkingLevel(level: ThinkingLevelName) {
    this.level = level;
    this.engine?.setThinkingLevel(level);
  }

  /**
   * A tool's permission level (what the read-only approval mode auto-approves by);
   * undefined for unknown tools. Strict-tier: answers from the running context's toolset —
   * rebuilt at every rotation — so a permission edit applies when the next context opens.
   */
  toolPermission(name: string): ToolPermission | undefined {
    return this.environment.toolPermission(name);
  }

  /** The running context's session_meta message — the first context's until a compaction opens another (used e.g. by host tools to forward nested-session metadata to a parent session). */
  get metaMessage(): AmspRecord {
    return this.meta;
  }

  /**
   * Background command processes owned by this Session's Environment (exec_commands
   * promoted past their yield window): the host UI's process list. Empty for
   * environments that don't track any.
   */
  listBackgroundCommands(): BackgroundCommandInfo[] {
    return this.environment.listBackgroundCommands?.() ?? [];
  }

  /** Refreshes the listen-port probes behind `BackgroundCommandInfo.serviceUrl` (see EnvironmentInterface.probeBackgroundCommandServices). No-op for environments without it. */
  async probeBackgroundCommandServices(): Promise<void> {
    await this.environment.probeBackgroundCommandServices?.();
  }

  /** Kills one of this Session's background command processes (whole process group); false when the id is unknown. */
  killBackgroundCommand(processId: string): boolean {
    return this.environment.killBackgroundCommand?.(processId) ?? false;
  }

  /**
   * Asks one of this Session's EXECUTING tool calls to continue as a background task, so the
   * turn can close (see EnvironmentInterface.detachToolCall). Not an abort: the call ends
   * `completed` with a registry handle and its work keeps running. An environment without the
   * method has no call to detach.
   */
  detachToolCall(toolCallId: string): ToolDetachResult {
    return this.environment.detachToolCall?.(toolCallId) ?? "not_running";
  }

  /** End child work before the parent Task finishes its own interrupt cleanup. */
  disposeSubagents(reason?: unknown): Promise<void> {
    if (this.environment.disposeSubagents) return this.environment.disposeSubagents(reason);
    for (const child of this.listBackgroundSubagents())
      this.abortBackgroundSubagentRun(child.sessionId);
    return Promise.resolve();
  }

  /** The calls currently executing (EnvironmentInterface.listToolCalls): what a task monitor reads. */
  listToolCalls(): ToolCallListing[] {
    return this.environment.listToolCalls?.() ?? [];
  }

  /** Executing tool calls of one live subagent child session. */
  listSubagentToolCalls(childSessionId: string): ToolCallListing[] {
    return this.environment.listSubagentToolCalls?.(childSessionId) ?? [];
  }

  /** Background command processes owned by one live subagent child session. */
  listSubagentBackgroundCommands(childSessionId: string): BackgroundCommandInfo[] {
    return this.environment.listSubagentBackgroundCommands?.(childSessionId) ?? [];
  }

  /** Kills one background command process of one live subagent child session. */
  killSubagentBackgroundCommand(childSessionId: string, processId: string): boolean {
    return this.environment.killSubagentBackgroundCommand?.(childSessionId, processId) ?? false;
  }

  /** Detaches one executing tool call of one live subagent child session. */
  detachSubagentToolCall(childSessionId: string, toolCallId: string): ToolDetachResult {
    return this.environment.detachSubagentToolCall?.(childSessionId, toolCallId) ?? "not_running";
  }

  /** Whether a background subagent of this Session is mid-round (see EnvironmentInterface.hasRunningBackgroundSubagents). */
  hasRunningBackgroundSubagents(): boolean {
    return this.environment.hasRunningBackgroundSubagents?.() ?? false;
  }

  setSubagentResolver(resolve: import("./interfaces/index.js").SubagentResolver): void {
    this.environment.setSubagentResolver?.(resolve);
  }

  /** All live subagent child sessions of this Session's Environment, for a host UI's subagents panel (see EnvironmentInterface.listBackgroundSubagents). */
  listBackgroundSubagents(): BackgroundSubagentInfo[] {
    return this.environment.listBackgroundSubagents?.() ?? [];
  }

  /**
   * Host-initiated message to one child session by its Session id — the user's input on the
   * child, whatever its state: steering while it runs, a follow-up run while it is idle, a
   * revival when it is no longer live (see EnvironmentInterface.sendToBackgroundSubagent).
   * The human (panel) and the model (input_subagent) converge on the same channel.
   */
  async sendToBackgroundSubagent(
    childSessionId: string,
    messages: AmspRecord[],
    opts?: SubagentMessageOptions,
  ): Promise<SubagentMessageOutcome> {
    return (
      (await this.environment.sendToBackgroundSubagent?.(childSessionId, messages, opts)) ?? "gone"
    );
  }

  /** Host-initiated abort of one child session's current run — the session survives for follow-ups (see EnvironmentInterface.abortBackgroundSubagentRun). */
  abortBackgroundSubagentRun(childSessionId: string): boolean {
    return this.environment.abortBackgroundSubagentRun?.(childSessionId) ?? false;
  }

  /** Host-initiated pin of one live child session's thinking level — the child's own `thinkingLevel`, applied from its next LLM request (see EnvironmentInterface.setBackgroundSubagentThinkingLevel); false when the child is not live. */
  setBackgroundSubagentThinkingLevel(childSessionId: string, level: ThinkingLevelName): boolean {
    return this.environment.setBackgroundSubagentThinkingLevel?.(childSessionId, level) ?? false;
  }

  /**
   * Attaches the host's session-lifetime fallback approval sink for child sessions (see
   * EnvironmentInterface.setSubagentApprovalFallback), wrapped with this Session's command
   * policy as `run` wraps its callback: a child's call can reach this sink with no parent run
   * whose wrapper would match it, and the host's callback alone would let allow-all wave an
   * `ask` hit through: wrapped, that hit reaches the host's callback with its policy reason.
   */
  setSubagentApprovalFallback(approve: ApproveFn): void {
    this.environment.setSubagentApprovalFallback?.(withCommandPolicy(approve, this.commandPolicy));
  }

  /** Attaches the single listener for subagent run-state changes; the host re-reads `listBackgroundSubagents` on each ping (see EnvironmentInterface.setSubagentStateListener). */
  onSubagentState(listener: () => void): void {
    this.environment.setSubagentStateListener?.(listener);
  }

  /** Attaches the single listener for background-task state changes; the host re-reads `listBackgroundCommands` / `listBackgroundSubagents` on each ping (see EnvironmentInterface.setBackgroundStateListener). */
  onBackgroundState(listener: () => void): void {
    this.backgroundStateListener = listener;
  }

  /** Queues a background completion event; a running Task delivers it at the next boundary, otherwise the host is signaled (see pendingNotices). */
  private handleBackgroundDone(event: BackgroundTaskDoneEvent): void {
    this.pendingNotices.push(event);
    if (!(this.engine?.isTaskRunning ?? false)) this.noticeListener?.();
    this.quiescenceWait?.poke();
  }

  /**
   * Queues completion reports a host rebuilt from Traces: reports a background subagent owed
   * this Session but that lived only in the memory of a runtime that is gone (a server
   * restart, a replaced runtime). They join the same queue as live reports — a running Task
   * delivers them at its next boundary, an idle Session signals the host — and are written to
   * the Trace at delivery like any notice, so the parent's next load no longer finds them owed.
   * Label and output are capped here, as the live producer caps them.
   */
  recoverBackgroundNotices(events: readonly BackgroundTaskDoneEvent[]): void {
    if (events.length === 0) return;
    for (const event of events) {
      this.pendingNotices.push({
        ...event,
        label: reportLabel(event.label),
        output: tailForReport(event.output),
      });
    }
    if (!(this.engine?.isTaskRunning ?? false)) this.noticeListener?.();
    this.quiescenceWait?.poke();
  }

  /**
   * Subscribes the host's idle-arrival signal for background completion notices: called
   * (without payload) whenever a notice is queued while no Task is running. The host then
   * takes the queue with `takeBackgroundNotices` and submits it as an ordinary task — a host
   * that never subscribes still gets delivery on the next run's start. One listener; a later
   * call replaces the earlier one.
   */
  onBackgroundNotice(listener: () => void): void {
    this.noticeListener = listener;
  }

  /**
   * Takes the queued background completion notices (harness user messages) for submission as
   * a task's input — the notices become that task's starting input, so they carry no
   * `delivery` stamp and keep their independent turn in every render layer. Empties the
   * queue — the caller owns delivery of what it took; anything queued after this call is
   * signaled/drained separately.
   */
  takeBackgroundNotices(): AmspRecord[] {
    return this.pendingNotices.splice(0).map((e) => backgroundDoneNotice(e));
  }

  /** Whether completion notices are still queued (hosts use it to keep a Session's runtime entry alive until they are delivered). */
  hasPendingBackgroundNotices(): boolean {
    return this.pendingNotices.length > 0;
  }

  /**
   * Whether this Session is still owed background results: a completion notice not yet
   * delivered, or a command or subagent round still running whose completion will be reported
   * (see EnvironmentInterface.hasReportingBackgroundWork). False means quiescent once no Task
   * runs: a caller that takes a single final answer has it. Work that never reports — a
   * command promoted at its yield deadline (a dev server), a round the host started — does
   * not count. Hosts re-read it on every background-state ping and at every Task's end.
   *
   * @internal Not SDK surface: the platform's session manager reads it through its own runtime
   * port (`RuntimeSession.hasOutstandingBackgroundWork`), and the method is stripped from the
   * published declarations.
   */
  hasOutstandingBackgroundWork(): boolean {
    return (
      this.pendingNotices.length > 0 || (this.environment.hasReportingBackgroundWork?.() ?? false)
    );
  }

  /**
   * Subscribes the host to live-forwarded background-subagent messages (origin-tagged, the
   * same stream a foreground collect window would relay): the server publishes them to the
   * session's event channel so the frontend sees a background child working in real time.
   * One listener; a later call replaces the earlier one.
   */
  onBackgroundMessage(listener: (msg: AmspRecord) => void): void {
    this.bgMessageListener = listener;
  }

  /**
   * Releases runtime resources held by the Session: kills long-running command sessions
   * managed by the Environment. The host calls this when the Session ends (CLI exit, Web
   * session close) to avoid leaking background processes into the host process's lifetime.
   * Idempotent. Await the result before deleting the Session's files: background children
   * may still be writing their cancellation records after receiving the abort signal.
   */
  dispose(): void | Promise<void> {
    return this.environment.dispose?.();
  }
}
