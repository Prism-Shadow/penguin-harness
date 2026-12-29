/**
 * Active Session runtime.
 *
 * Responsibilities:
 *   - get-or-resume-or-heal: use it directly on an active-table hit; with a Trace,
 *     recover via `agent.resumeSession`; a Session that was created but never run and has
 *     lost its runtime object since (a process restart, an idle eviction) has no Trace and
 *     **self-heals** — recreated via createSession from the index row's workspace and model,
 *     under the row's own session_id, so everything keyed by that id (a messaging binding, a
 *     terminal, the client's route) stays attached to it; the Task response body returns the
 *     id the Session runs under;
 *   - Credential effectiveness: a Project's models/credentials change bumps every affected
 *     Agent's config generation (invalidateProjectRuntimes); runtimes built earlier are
 *     discarded on their next idle access and re-resumed, so the next Task runs with the
 *     new api_key / base_url. Agent State changes (vault, AGENTS.md, tools, …) take no
 *     such shortcut: core assembles them into the next model context — at the Session's
 *     next compaction — exactly as the CLI does, so a running context never changes;
 *   - Per-Session mutual exclusion: only one Task/compaction/model switch may be in
 *     progress at a time;
 *   - run/compact/switch drive: consumes the output stream in the background, publishing
 *     each message to the SSE channel and handing it to usage-recorder for persistence;
 *     on completion (including errors) resets to idle and pushes a `task_state` server
 *     event. A model switch (startSwitch) is a compaction whose next context opens on
 *     another model: the entry's (provider, modelId) — the pair usage is attributed to —
 *     and the index row follow the runtime, moving as the new context's session_meta passes
 *     through the drive;
 *   - Approval registration and interrupt convergence: each approval decision re-reads
 *     approval_mode from the DB (takes effect immediately); an interrupt first
 *     converges pending approvals to deny, then aborts. An organization's sessions have
 *     nobody to ask, so a call their mode would hand to a person is denied at once
 *     (see entryApprove).
 *
 * The underlying implementation of get-or-resume-or-heal is injected via
 * `SessionLoader`: production uses the core SDK (createCoreSessionLoader), tests inject
 * a fake Session (issuing no real LLM requests).
 */
import type {
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  AgentState,
  SessionIndex,
  SessionOrigins,
  PendingSteeringEntry,
  QueuedFollowUp,
  OwedRow,
  QueuedMessage,
  QueuedMessages,
  RecallStore,
  RecallableFile,
  RunOpts,
  RuntimeEntry,
  RuntimeSession,
  SessionBackgroundTasks,
  SessionUnsaved,
  SwitchModelOpts,
  SessionSandbox,
  ShownPermission,
  ApprovalMode,
  SessionInfo,
  SessionServerEvent,
} from "@prismshadow/penguin-library-session";
import type {
  Access,
  ProjectConfigStore,
  ProjectEvents,
} from "@prismshadow/penguin-library-project";
import { unreadableConfig } from "@prismshadow/penguin-library-project/config-fault";
import type {
  UsageContext,
  Errors,
  UsageRecording,
} from "@prismshadow/penguin-library-observability";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  agentDir,
  assertValidId,
  assertWorkspace,
  ensureDataRootLayout,
  findLatestTraceFile,
  isHookContinue,
  isHookInput,
  isInvalidAgentConfigError,
  isModelNotConfiguredError,
  isProjectConfigReadError,
  isSessionMeta,
  isUserAudioRecord,
  loadProjectConfig,
  ModelSwitchRefusedError,
  normalizeSessionSource,
  parseInPlaceModelSwitch,
  parseUserSteeringText,
  ProjectConfigSyntaxError,
  projectConfigFromTable,
  serverShutdownAbortReason,
  settleTrace,
  tracesDirFrom,
  updatedModel,
  userText,
} from "@prismshadow/penguin-core";
import type {
  WorkspaceMissingError,
  ApproveFn,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  HostedRoundEnd,
  HostedSubagentAccess,
  CompactAvailability,
  ControlEnvContext,
  AgentAssembly,
  AmspRecord,
  ProjectConfig,
  ProxyEnvPolicy,
  SpawnConfiner,
  SessionMetaPayload,
  SessionTitleResult,
  StopReason,
  SubagentMessageOptions,
  SubagentMessageOutcome,
  ThinkingLevelName,
  ToolCallListing,
  ToolDetachResult,
} from "@prismshadow/penguin-core";
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import { agentNoProxy, cliShimDir } from "./agent-env.js";
import { HostedRound } from "./hosted-round.js";
import {
  HttpError,
  isMissingCredential,
  modelCredentialMissing,
  refusedByDisk,
} from "@prismshadow/penguin-library-http/errors";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { stricterMode } from "@prismshadow/penguin-library-session/approval-order";
import {
  ApprovalRegistry,
  makeApprove,
} from "@prismshadow/penguin-library-session/runtime/approvals";
import {
  goalOutcomeOf,
  goalProgressOf,
} from "@prismshadow/penguin-library-session/runtime/goal-events";
import { InputEcho } from "@prismshadow/penguin-library-session/runtime/input-echo";
import type {
  SessionActivity,
  WorkInProgress,
} from "@prismshadow/penguin-library-session/runtime/session-activity";
import {
  goalPluginNotInstalled,
  hasGoalHookPackage,
} from "@prismshadow/penguin-library-session/runtime/goal-plugin";
import { withPromptHooks } from "@prismshadow/penguin-library-session/runtime/prompt-hooks";
import type {
  Approvals,
  PendingApproval,
} from "@prismshadow/penguin-library-session/runtime/approvals";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ErrorSink } from "@prismshadow/penguin-library-http/observability-ports";
import { AgentStateStore } from "@prismshadow/penguin-library-session/runtime/agent-state";
import { QuiescenceWatchers } from "./quiescence-watchers.js";
import type { QuiescenceEvent } from "./quiescence-watchers.js";

export type { QuiescenceEvent } from "./quiescence-watchers.js";
import type { LiveRun, LiveTail } from "@prismshadow/penguin-library-session/runtime/live-tail";
import { unrunSource } from "@prismshadow/penguin-library-session/listing";
import { StreamErrorWatcher } from "@prismshadow/penguin-library-session/runtime/stream-error-watcher";
import { decodeCursor } from "@prismshadow/penguin-library-trace/message-window";
import type { TitleNotifier } from "@prismshadow/penguin-library-session/runtime/title-generator";
import {
  Bind,
  Component,
  Interface,
  Module,
  Provide,
  Use,
  type ClassCtx,
  type Json,
  type Opaque,
} from "@prismshadow/penguin-core/kernel";
import type { Sandbox, SandboxService } from "@prismshadow/penguin-library-sandbox/service";
import { enforceable } from "@prismshadow/penguin-library-sandbox/dimensions";
import { agentWritableRoots } from "@prismshadow/penguin-library-http/data-dirs";
import {
  SANDBOX_GROUP,
  sandboxEnabledOf,
  sandboxPresetsOf,
  sandboxStartOf,
} from "@prismshadow/penguin-library-sandbox/policy";
import type { PluginConfig } from "@prismshadow/penguin-library-plugin/config";
import { resolveTable } from "@prismshadow/penguin-library-plugin/config-table";
import {
  AgentOpener,
  isAgentNotFoundError,
  type AgentSessions,
} from "@prismshadow/penguin-library-session/agent";
import {
  SessionService,
  invalidAgentConfigError,
  type ArchivedRow,
  type SessionListOrder,
  type SessionListPaging,
  type SessionService as SessionServiceImpl,
} from "@prismshadow/penguin-library-session/session-service";
import type { ModelScopeAuth } from "@prismshadow/penguin-library-model/modelscope-auth-service";
import { TitleGenerator } from "@prismshadow/penguin-library-session/runtime/title-generator";
import { loopbackHostRoles } from "./preview-token.js";
import type { SandboxSettings } from "@prismshadow/penguin-core/plugin";
import type { SessionSource } from "@prismshadow/amsp";
import type { ListingView } from "@prismshadow/penguin-library-trace/listing";
import type { AuthState } from "./ports.js";
import type {
  Channels,
  Config,
  StreamControlEvent,
} from "@prismshadow/penguin-library-http/host-ports";
import type { Log } from "@prismshadow/penguin-library-log";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type {
  SessionCategory,
  SessionCategoryCounts,
  MessageCursor,
  MessagesPageResult,
  TraceIndex,
  TraceIndexStore,
  Traces,
} from "@prismshadow/penguin-library-trace";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import type { OrgCache } from "@prismshadow/penguin-library-organization";
import { enabledMessagingChannel } from "@prismshadow/penguin-library-messaging/enabled-channel";
import { supportsChatAudio } from "@prismshadow/penguin-library-model/model-modalities";
import { MODELSCOPE_PROVIDER_ID } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type { AppInitializerFn } from "./app-initializers.js";

/**
 * 409 for when there's nothing to compact: give the specific reason rather than a
 * one-size-fits-none message.
 *
 * Each reason carries its **own code**, not just its own message. Clients localize by code
 * (the Web's `apiErrorText` looks the code up in a table and falls back to the raw English
 * message), so one shared code leaves exactly two bad options: flatten three unrelated
 * explanations into one vague sentence, or let English prose reach a non-English UI. One code
 * per sub-reason is how the rest of this API splits a refusal — `dir_not_absolute` /
 * `dir_not_found` / `not_a_dir` are three codes for three ways of rejecting one directory.
 */
function compactUnavailable(why: Exclude<CompactAvailability, "ok">): HttpError {
  const reasons: Record<typeof why, { code: string; message: string }> = {
    unsupported: {
      code: "compaction_not_configured",
      message: "This Agent does not have context compaction configured.",
    },
    empty: {
      code: "nothing_to_compact",
      message: "The current context has nothing to compact (no completed conversation turns yet).",
    },
    just_compacted: {
      code: "already_compacted",
      message:
        "The context was just compacted and there is no new conversation since; no need to compact again.",
    },
  };
  const { code, message } = reasons[why];
  return new HttpError(409, code, message);
}

/**
 * Core's refusal of a model switch — a typed `ModelSwitchRefusedError`, thrown before its
 * first event (see `Session.switchModel`) — as the 409 the HTTP contract names for it: each
 * reason is its own code (see `SessionSwitchModelRequest`). A missing credential reads as the
 * remedy the Web App can act on rather than the loader's own wording. Anything else core
 * throws is not a refusal but a failure — an Agent State that no longer parses, a bootstrap
 * that broke — and is rethrown, so it reaches the 500 path and its logging instead of being
 * dressed up as a target problem.
 */
function switchRefusal(err: unknown, ref: ModelRefDto): HttpError {
  // `instanceof` matches this bundle's own class; the tagged name matches a Session object
  // built by another core instance (a hot-pushed platform's injected copy, e.g. reached
  // through the session package's published entry): the class is per-bundle, the name is one.
  const refusal =
    err instanceof ModelSwitchRefusedError
      ? err
      : err instanceof Error && err.name === "ModelSwitchRefusedError"
        ? (err as ModelSwitchRefusedError)
        : null;
  if (!refusal) throw err;
  const message =
    refusal.reason === "model_unavailable" && isMissingCredential(refusal)
      ? `Model ${ref.modelId} has no API key yet. Configure it on the Models page first.`
      : refusal.message;
  return new HttpError(409, refusal.reason, message);
}

/** Finish the accepted switch's stream and retain its outcome before the driver announces idle. */
async function* resumeSwitch(
  head: AmspRecord,
  rest: AsyncGenerator<AmspRecord, StopReason>,
  failed: () => void,
): AsyncGenerator<AmspRecord> {
  yield head;
  try {
    if ((yield* rest) === "fatal") failed();
  } catch (error) {
    failed();
    throw error;
  }
}

// The runtime-state shapes moved to @prismshadow/penguin-library-session (the AgentState
// closed shape reaches them); re-exported here for the existing import paths.
export type {
  PendingSteeringEntry,
  QueuedFollowUp,
  RecallStore,
  RecallableFile,
  RunOpts,
  RuntimeEntry,
  RuntimeSession,
  SessionBackgroundTasks,
  SessionUnsaved,
  SwitchModelOpts,
};

/** The model a runtime Session reports itself on, or null for one that reports none (test fakes). */
function runtimeModelOf(session: RuntimeSession): ModelRefDto | null {
  const { provider, modelId } = session;
  if (provider === undefined || modelId === undefined) return null;
  return { provider, modelId };
}

/** `RuntimeEntry.generation` of a runtime that the next access replaces, whatever the current one is. */
const OUTDATED = -1;

/**
 * Refuses work on a runtime loaded for a model switch alone while it is still on the model it
 * cannot reach (see `RuntimeEntry.stranded`), with the ordinary load's own refusal.
 */
function assertNotStranded(entry: RuntimeEntry): void {
  if (!entry.stranded) return;
  const { status, code, message } = entry.stranded;
  throw new HttpError(status, code, message);
}
/** The underlying loader behind get-or-resume-or-heal. */
export interface SessionLoader {
  /**
   * Load a runtime Session from an index row: recover (with a Trace) or self-heal
   * rebuild (no Trace, under the row's session_id). Throws HttpError(409) for unrecoverable
   * cases such as a missing Workspace.
   *
   * `switchTo`: the ordinary load refused this Session, and this one is for a model switch to
   * that model alone (see `SessionManager.startSwitch`). A Session whose model can no longer be
   * reached recovers anyway — the switch sends that model nothing and hands the history over
   * by Trace path — and one that left no Trace is rebuilt on the target directly, which is all
   * a never-run Session's switch is; the target's own refusals are then the switch's 409s.
   */
  load(row: SessionRow, opts?: { switchTo?: ModelRefDto }): Promise<RuntimeSession>;
}

/** Optional host resolver shared between Agent opening and cold-restore Trace lookup. */
export interface CoreSessionLoaderOptions {
  resolveAgentDir?: (projectId: string, agentId: string) => string;
}

/**
 * Production loader: resumes or rebuilds a Session via `openAgent` (bound to the injected
 * `AgentOpener` capability). `sources` (when given) lets the no-Trace self-heal
 * rebuild re-record a known origin into the fresh `session_meta`.
 */
export function createCoreSessionLoader(
  root: string,
  openAgent: (projectId: string, agentId: string) => Promise<AgentSessions>,
  sources?: SessionOrigins,
  opts?: CoreSessionLoaderOptions,
): SessionLoader {
  const resolveAgentDir =
    opts?.resolveAgentDir ??
    ((projectId: string, agentId: string): string => agentDir(root, projectId, agentId));
  return {
    async load(row: SessionRow, loadOpts = {}): Promise<RuntimeSession> {
      const { switchTo } = loadOpts;
      let agent: AgentSessions;
      try {
        agent = await openAgent(row.projectId, row.agentId);
      } catch (err) {
        if (isAgentNotFoundError(err)) {
          throw new HttpError(
            404,
            "agent_not_found",
            `Agent does not exist: ${row.projectId}/${row.agentId}.`,
          );
        }
        if (isInvalidAgentConfigError(err)) {
          throw invalidAgentConfigError(row.projectId, row.agentId);
        }
        throw err;
      }
      const traces = tracesDirFrom(resolveAgentDir(row.projectId, row.agentId));
      // The disk may have refused the very record that says whether there is a Trace, and it may
      // still be in memory. While it goes on refusing, resumeSession says so.
      const settled = await settleTrace(traces, row.sessionId);
      if (!settled || (await findLatestTraceFile(traces, row.sessionId)) !== null) {
        // With a Trace: rebuild via "Session Recovery" (history injected via setHistory,
        // carrying over any residual state).
        // core's recognizable recovery failures (Workspace deleted / Model removed from
        // config / Trace missing session_meta, etc.) are converged to 409, preserving
        // the original message rather than bubbling up as 500.
        try {
          const session = await agent.resumeSession({
            sessionId: row.sessionId,
            ...(switchTo ? { allowUnreachableModel: true } : {}),
          });
          // The row's stored level — the knob position the user last chose — restored onto
          // the runtime as a plain assignment: it rides the resumed Session's requests.
          if (row.thinkingLevel) session.thinkingLevel = row.thinkingLevel;
          return session;
        } catch (err) {
          if (isProjectConfigReadError(err)) throw err;
          if (isInvalidAgentConfigError(err)) {
            throw invalidAgentConfigError(row.projectId, row.agentId);
          }
          // The credential key was deleted after the Session was created: only caught
          // here at recovery time; give the same actionable message.
          if (isMissingCredential(err)) throw modelCredentialMissing(row.modelId);
          throw toUnrecoverableError(err);
        }
      }
      if (sources?.get(row.sessionId) === "subagent") {
        throw new HttpError(
          409,
          "session_unrecoverable",
          "The subagent's original Trace is missing.",
        );
      }
      // No Trace (created but never run, and the runtime object is gone since): self-heal
      // rebuild under the row's own id — a new one would leave behind everything keyed by the
      // old (a messaging binding whose replies would never go out, a terminal, the client's
      // route). A Workspace that isn't there → 409.
      await assertWorkspace(row.workspace).catch((err: unknown) => {
        throw toUnrecoverableError(err, "workspace_missing");
      });
      // The source this process recorded at creation, else the one the row stands for: the
      // organization runtime's are `company`, the Agent API's `api` (unrunSource), the list's
      // reading of the same row.
      const knownSource = sources?.get(row.sessionId) ?? unrunSource(row.client);
      // A switch rebuilds it on the target: the model the row names could not be loaded, and a
      // Session that never ran has no context on it to close.
      const model = switchTo ?? { provider: row.provider, modelId: row.modelId };
      try {
        return await agent.createSession({
          sessionId: row.sessionId,
          workspaceDir: row.workspace,
          modelId: model.modelId,
          provider: model.provider,
          // The rebuilt Session records that source in its fresh session_meta (an unknown one
          // is core's default, `user`), and starts its first context at the row's pinned level.
          ...(knownSource !== undefined ? { source: knownSource } : {}),
          ...(row.thinkingLevel ? { thinkingLevel: row.thinkingLevel } : {}),
        });
      } catch (err) {
        if (isProjectConfigReadError(err)) throw err;
        if (isInvalidAgentConfigError(err)) {
          throw invalidAgentConfigError(row.projectId, row.agentId);
        }
        if (switchTo && isModelNotConfiguredError(err)) {
          throw switchRefusal(
            new ModelSwitchRefusedError(
              "model_not_configured",
              `Model is not in the Project config: ${switchTo.provider}/${switchTo.modelId}.`,
            ),
            switchTo,
          );
        }
        if (switchTo && isMissingCredential(err)) {
          throw switchRefusal(
            new ModelSwitchRefusedError("model_unavailable", String(err)),
            switchTo,
          );
        }
        if (isMissingCredential(err)) throw modelCredentialMissing(model.modelId);
        throw toUnrecoverableError(err);
      }
    },
  };
}

/** Canonical model-config fingerprint shared by snapshot and raw-table edit detection. */
function modelConfigFingerprint(cfg: ProjectConfig): string {
  return JSON.stringify([
    cfg.models,
    cfg.providers ?? null,
    cfg.default_model ?? null,
    cfg.vision_model ?? null,
  ]);
}

/** A plain Error thrown by core recovery/self-heal rebuild → 409 (preserving the original, actionable message). */
function toUnrecoverableError(err: unknown, code = "session_unrecoverable"): HttpError {
  if (err instanceof HttpError) return err;
  return new HttpError(
    409,
    code,
    err instanceof Error ? err.message : String(err),
    undefined,
    // By name: a hot reload may leave the error and this module on two copies of core.
    err instanceof Error && err.name === "WorkspaceMissingError"
      ? { workspaceTrouble: (err as WorkspaceMissingError).trouble }
      : undefined,
  );
}

export interface UsageRecorderLike {
  record(ctx: UsageContext, msg: AmspRecord): Promise<void>;
}

export interface SessionManagerDeps {
  traces?: Pick<Traces, "ownedSubagents"> &
    Partial<
      Pick<Traces, "readMessagesPage" | "spawnerOf" | "unsettledSubagents" | "sealInterruptedTasks">
    >;
  access?: Pick<Access, "canAccess">;
  /** Read a child origin from its actual registered Trace when this process has not seen it. */
  recordedChild?: (row: SessionRow) => Promise<boolean>;
  /** The in-memory state this manager works on (see agent-state.ts). Optional: a manager built without one — unit tests — gets an empty state of its own. */
  state?: AgentStateStore;
  sessions: SessionIndex;
  /** What a stopped server leaves of the queues (see QueuedMessages). Optional: without it, as in unit tests, they live in memory only. */
  queuedMessages?: QueuedMessages;
  channels: ChannelHub;
  loader: SessionLoader;
  /** Session-origin registry (session_meta is the single source of truth; subagent registration records the forwarded meta's source here). */
  sources: SessionOrigins;
  recorder: UsageRecorderLike;
  /**
   * The data root, for what is read off an Agent's state on disk before a Session is loaded
   * (startGoal's goal-plugin check). Optional: a manager built without one — unit tests on a
   * fake loader — skips those reads, and the loaded Session's own answer decides.
   */
  root?: string;
  /** Automatic Session title generation (optional: not injected in tests or when disabled). */
  titles?: TitleNotifier;
  /** Error persistence (optional: without it, only logs — same as before this was wired up). */
  errors?: ErrorSink;
  /** Provider auth refresh (optional for tests that do not exercise external model credentials). */
  modelScopeAuth?: ModelScopeAuth;
  /** The Project config's mtime-gated reads, for noticing edits made outside this server (optional like `modelScopeAuth`). */
  projectConfig?: Pick<ProjectConfigStore, "readRaw">;
  log?: (line: string) => void;
  /** Goal run-state persistence (optional like `titles`: without it, goals run but leave no restorable record). */
  /**
   * Publishes a Session-scoped event on the user-level channel of everyone who can see the
   * Project. The audience lookup (owner + members) and the `user:<id>` channel binding stay in
   * the app layer, the same split the scheduler's `notify` uses — this class holds no Project
   * membership repos. Optional: without it only the per-Session channel is served, which is
   * what unit tests that don't wire it get.
   */
  notifyProjectUsers?: (projectId: string, event: SessionServerEvent) => void;
  /**
   * Clock for persisted timestamps (last_active_at). Injected like the other services' so a
   * stubbed clock moves this and `usage_records.ts` together — the pairing the legacy
   * backfill assumes when it reads MAX(ts) as a session's last activity.
   */
  clock?: Clock;
  /**
   * Called when a Task starts (or is queued) from a PERSON's input — a message typed in the
   * Web App, the CLI or a bound messaging bot, as opposed to one the harness injected
   * (`sender: "server"` / `"harness"`). Company mode uses it to reset the desk's @-chain
   * accounting: a person's message opens a fresh chain (hop 0), whatever mention last woke
   * the desk. Optional; unit tests that do not wire it get nothing.
   */
  onHumanInput?: (sessionId: string) => void;
}

/**
 * Whether a Task's input came from a person: every text payload either carries no sender or
 * `sender: "user"`. A harness-injected turn (`"server"`, `"harness"`, `"parent_agent"`) on any
 * message makes the whole input non-human — the org scheduler's trigger and a subagent's
 * prompt both arrive that way.
 */
export function isHumanInput(input: readonly AmspRecord[]): boolean {
  return input.every((m) => {
    const p = m.payload as { sender?: string };
    return p.sender === undefined || p.sender === "user";
  });
}

function hasBackgroundWork(runtime: RuntimeSession): boolean {
  return !!(
    runtime.hasRunningBackgroundSubagents?.() ||
    runtime.listBackgroundCommands?.().some((command) => command.running)
  );
}

/** Active-table idle eviction: same convention as the SSE channel (an idle entry with no activity for 30 minutes releases its memory). */
const ENTRY_IDLE_MS = 30 * 60 * 1000;
const ENTRY_SWEEP_INTERVAL_MS = 60 * 1000;
/** How long a returned message is the page's that read it last: a page asks again every minute. */
const TAKING_MS = 3 * 60 * 1000;
/** How long after a look into the Trace that failed the next one follows ({@link SessionManager.lookAgain}). */
const LOOK_AGAIN_MS = 3000;
/** How often the rows of subagents that the database's disk refused are written again. */
const REFUSED_ROWS_RETRY_MS = 3000;

/**
 * Queue depth cap per session. Every queued follow-up is a full model run waiting to
 * happen, and the queue has no other brake: org triggers always ask to queue
 * (queueIfBusy), so a mention storm or an @all fan-out against a busy desk would grow it
 * without bound and then replay every entry as a model call. The cap refuses the overflow
 * loudly instead (429 queue_full): the org trigger path records org_dispatch_failed, and
 * the HTTP caller sees the refusal directly.
 */
export const FOLLOW_UP_QUEUE_LIMIT = 16;

/** Composite Agent key (used as a Set key, avoiding projectId/agentId concatenation ambiguity). */
function agentKey(projectId: string, agentId: string): string {
  return `${projectId}\0${agentId}`;
}

/**
 * The runtime's background-task counts, read live from its registries: command sessions
 * whose process is still running (exited rows stay listed until removed and do not count),
 * and subagent sessions that hold a `subagent_id` — promoted to the background by a yield
 * window expiring or a `run_in_background` launch — and are mid-round. A child still inside
 * a foreground collect window has no id yet and is the running Task's own work, not
 * background work.
 */
function backgroundTaskCounts(session: RuntimeSession): SessionBackgroundTasks {
  const processes = session.listBackgroundCommands?.().filter((p) => p.running).length ?? 0;
  const subagents =
    session.listBackgroundSubagents?.().filter((s) => s.running && s.subagentId !== null).length ??
    0;
  return { processes, subagents };
}

/**
 * A loaded Session doing something: a Task, a compaction, queued input, or background work. A
 * subagent counts whether or not it has a handle: one a person woke from the panel may have none.
 */
function entryInUse(entry: RuntimeEntry): boolean {
  if (entry.status !== "idle" || entry.queuedModel || entry.followUps.length > 0) return true;
  return (
    backgroundTaskCounts(entry.session).processes > 0 ||
    entry.session.listBackgroundSubagents?.().some((child) => child.running) === true
  );
}

function matchesModel(a: ModelRefDto, b: ModelRefDto): boolean {
  return a.provider === b.provider && a.modelId === b.modelId;
}

/** The `task_state` display info of one waiting message: its handle and what it carries. */
function waitingInfo(id: string, recall: RecallStore): PendingSteeringInfo {
  return {
    id,
    text: recall.text,
    images: recall.images.length,
    ...(recall.audio?.length ? { audio: recall.audio.length } : {}),
    files: recall.files.length,
  };
}

/** The messages a loaded Session has in its queues, has handed back or has given to its run. */
function idsWith(entry: RuntimeEntry): Set<string> {
  return new Set([
    ...entry.followUps.map((f) => f.id),
    ...[...entry.pendingSteering, ...entry.returnedSteering].map((p) => p.info.id),
    ...entry.takenMessages,
  ]);
}

/** Whether `by` may take a message back that no run delivered: its sender, or anybody when it has none. */
function belongsTo(message: PendingSteeringEntry, by: string | undefined): boolean {
  return message.sender === null || message.sender === by;
}

/** The `task_state` display info of one queued follow-up (see PendingFollowUpInfo). */
function followUpInfo(f: QueuedFollowUp): PendingFollowUpInfo {
  return {
    ...waitingInfo(f.id, f.recall),
    ...(f.interrupt ? { interrupt: true as const } : {}),
  };
}

/**
 * The recall store derived from an input's plain user text and inline images (services+http+
 * cli restack S8): it moved to @prismshadow/penguin-library-messaging's recall module,
 * which builds on it when a caller wrote file attachments. Re-exported so the session
 * runtime's callers keep their spelling.
 */
import {
  isPlainText,
  recallStoreOf as _recallStoreOf,
} from "@prismshadow/penguin-library-messaging/recall";
export const recallStoreOf = _recallStoreOf;

/** If msg is a run_subagent tool call carrying a `prompt`, return its id and prompt (for use as the subagent's title); otherwise null. */
/** Whether this main-stream message is a delivered `[user_steering]` user text (one per queued steering entry, see core's steeringMessages). */
function isDeliveredSteering(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: string };
  if (msg.type !== "model_msg" || p.type !== "text" || p.role !== "user") return false;
  return typeof p.text === "string" && parseUserSteeringText(p.text) !== null;
}

/** Whether this main-stream message is an in-session switch's Trace handoff: a whole `[model_switch_from]` block naming `sessionId` itself. */
function isInPlaceHandoff(msg: AmspRecord, sessionId: string): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: string };
  if (msg.type !== "model_msg" || p.type !== "text" || p.role !== "user") return false;
  return typeof p.text === "string" && parseInPlaceModelSwitch(p.text, sessionId) !== null;
}

/**
 * `takenAt` of steering its run has not delivered yet: that run may record it at any moment. No
 * time compares with it, so a server that does not know it offers the message again.
 */
const WAITS_AS_STEERING = "steering";

/**
 * Whether these main-session records hold a message a run was given (see QueuedMessage). A Task's
 * input keeps the record it was sent as, timestamp included. Steering is recorded as a new text
 * around the same words when it is delivered, and so is a message of attachments alone, as the
 * paths they were stored under: those two are known by the time the run was given them.
 *
 * Steering can be delivered on a full disk, and its row then still says WAITS_AS_STEERING. Such a
 * one is known by its exact words, before the lines of its attachments. Each record of steering
 * stands for one message (`claimed`): the same words sent twice and recorded once leave one waiting.
 * A follow-up that waits is never looked up by its words: somebody else may have said the same.
 * `until`: a time by which that run was over. What was recorded later is of another message.
 */
function recordsMessage(
  records: readonly AmspRecord[],
  message: QueuedMessage,
  claimed: Set<AmspRecord>,
  until?: string,
): boolean {
  const { sentAt, takenAt, recall } = message;
  return records.some((m) => {
    const p = m.payload as { type?: string; role?: string; text?: string };
    if (m.type !== "model_msg" || p.role !== "user") return false;
    if (m.timestamp === sentAt) return true;
    if (p.type !== "text" || takenAt === null) return false;
    if (until !== undefined && m.timestamp > until) return false;
    const waits = takenAt === WAITS_AS_STEERING;
    if (m.timestamp < (waits ? sentAt : takenAt)) return false;
    const words = parseUserSteeringText(p.text ?? "");
    if (!waits && recall.text === "") {
      if (words !== null) claimed.add(m);
      return true;
    }
    if (words === null || claimed.has(m)) return false;
    const same = waits
      ? words.split(/\n*^\[attached (?:file|image): /m)[0]!.trim() === recall.text.trim()
      : words.includes(recall.text);
    if (same) claimed.add(m);
    return same;
  });
}

function isUserMessage(msg: AmspRecord): boolean {
  return msg.type === "model_msg" && (msg.payload as { role?: string }).role === "user";
}

function runSubagentCall(msg: AmspRecord): { toolCallId: string; prompt: string } | null {
  const p = msg.payload as {
    type?: string;
    name?: string;
    arguments?: string;
    tool_call_id?: string;
  };
  if (msg.type !== "model_msg" || p.type !== "tool_call" || p.name !== "run_subagent") return null;
  if (typeof p.arguments !== "string" || typeof p.tool_call_id !== "string") return null;
  try {
    const args = JSON.parse(p.arguments) as { prompt?: unknown };
    if (typeof args.prompt !== "string" || !args.prompt.trim()) return null;
    return { toolCallId: p.tool_call_id, prompt: args.prompt };
  } catch {
    return null; // Arguments were truncated/malformed: this call is doomed, no subagent will result
  }
}

/** The denied tool_call_id (approval_decision with decision ≠ allow); otherwise null. */
function deniedToolCallId(msg: AmspRecord): string | null {
  const p = msg.payload as { type?: string; decision?: string; tool_call_id?: string };
  if (msg.type !== "event_msg" || p.type !== "approval_decision") return null;
  if (p.decision === "allow" || typeof p.tool_call_id !== "string") return null;
  return p.tool_call_id;
}

/** The tool_call_id of a parent-level tool call that has settled (a complete tool_call_output); otherwise null. */
function settledToolCallId(msg: AmspRecord): string | null {
  const p = msg.payload as { type?: string; tool_call_id?: string };
  if (msg.type !== "model_msg" || p.type !== "tool_call_output") return null;
  return typeof p.tool_call_id === "string" ? p.tool_call_id : null;
}

/** A subagent registered during this run, plus its title material. */
interface ChildSession {
  sessionId: string;
  agentId: string;
  /** The prompt of the run_subagent call that spawned it (user material for title generation, and the fallback title). */
  prompt: string;
}

/**
 * Live state of a subagent child hosted inside a parent RuntimeEntry, so `/chat/:childSessionId`
 * sees the child's own `statusOf`, `task_state`, `liveFragments`, and pre-request held inputs.
 */
interface HostedChildState {
  parentSessionId: string;
  publishedStatus: SessionStatus;
  contextWindow?: SessionMetaPayload["model_context_window"];
  taskOpen: boolean;
  awaitingFirstRequest: boolean;
  compacting: boolean;
  pendingInputs: AmspRecord[];
  pendingBootstrap: AmspRecord[];
}

/** A runtime being disposed after the table let go of it, and whose Session it served. */
interface ReleasingRuntime {
  sessionId: string;
  projectId: string;
  agentId: string;
  done: Promise<void>;
}

/** Strips the outermost child session hop from an origin-tagged record. */
function stripChildOrigin(msg: AmspRecord): { childSessionId: string; record: AmspRecord } | null {
  if (!msg.origin || msg.origin.length === 0) return null;
  const [childSessionId, ...restOrigin] = msg.origin;
  if (!childSessionId) return null;
  const { origin: _dropped, ...withoutOrigin } = msg;
  return {
    childSessionId,
    record: restOrigin.length > 0 ? { ...withoutOrigin, origin: restOrigin } : withoutOrigin,
  };
}

/** Strips the outermost child session hop from a pending approval request. */
function stripApprovalOrigin(
  pending: PendingApproval,
): { childSessionId: string; pending: PendingApproval } | null {
  const origin = pending.origin ?? pending.toolCall.origin;
  if (!origin || origin.length === 0) return null;
  const [childSessionId, ...restOrigin] = origin;
  if (!childSessionId) return null;
  const { origin: _dropped, ...toolCallWithoutOrigin } = pending.toolCall;
  const toolCall =
    restOrigin.length > 0
      ? { ...toolCallWithoutOrigin, origin: restOrigin }
      : toolCallWithoutOrigin;
  return {
    childSessionId,
    pending: {
      id: pending.id,
      toolCall,
      ...(restOrigin.length > 0 ? { origin: restOrigin } : {}),
      ...(pending.reason !== undefined ? { reason: pending.reason } : {}),
      ...(pending.outside !== undefined ? { outside: pending.outside } : {}),
    },
  };
}

export class SessionManager {
  // The state fields below are the AgentState component's (see agent-state.ts): this
  // class keeps its logic and its names, the component keeps the memory.
  private readonly state: AgentStateStore;
  private readonly entries: Map<string, RuntimeEntry>;
  /**
   * Each registered subagent Session's ROOT Session: a subagent runs under its root's
   * sandbox policy, as it runs under its root's approval mode, so a change the person makes
   * in the composer reaches the children already running.
   */
  private readonly childRoots: Map<string, string>;

  /** The Session whose policy governs `sessionId`: its root for a subagent, else itself. */
  rootSessionOf(sessionId: string): string {
    return this.childRoots.get(sessionId) ?? sessionId;
  }

  /**
   * The conversation a Session belongs to: itself, or for a subagent the one it was spawned in,
   * also when it runs on its own and this process never saw the parent.
   */
  private chatOf(sessionId: string): string {
    let chat = this.rootSessionOf(sessionId);
    for (let hops = 0; hops < 8; hops++) {
      const parent = this.deps.sessions.findById(chat)?.parentSessionId;
      if (!parent || parent === chat) break;
      chat = parent;
    }
    return chat;
  }
  /** Per-Session mutex (serializes get-or-load and status flips); auto-cleaned once the chain drains. */
  private readonly locks: Map<string, Promise<unknown>>;
  private readonly log: (line: string) => void;
  /** Graceful-shutdown flag: once set, new Tasks/compactions are rejected (503). */
  private closed = false;
  /** Agents currently being deleted (key = agentKey): new Tasks/compactions are always rejected with 409 during this window. */
  private readonly deletingAgents: Set<string>;
  /** Sessions currently being deleted (guards against the entry/Trace file being rebuilt and reviving it inside the deletion race window). */
  private readonly deletingSessions: Set<string>;
  /** Sessions whose runtime entry idle eviction leaves alone (see keepLoaded). */
  private readonly keptLoaded = new Set<string>();
  /** Per-Agent config generation (key = agentKey), bumped by invalidateAgentRuntimes when a Project's credentials change. */
  private readonly agentGenerations: Map<string, number>;
  /** Changes to kept messages' rows that are still to be written ({@link updateQueued}). */
  private readonly owedRows: Map<string, OwedRow>;
  /** Ephemeral feedback dies with the Session's event channel, including for a stranded runtime. */
  private readonly modelSwitchFailures = new WeakMap<
    ReturnType<ChannelHub["get"]>,
    ModelRefDto & { id: string }
  >();
  /** Each Project's model config as last seen (see noticeModelConfigEdit). */
  private readonly modelConfigSeen = new Map<string, { table: unknown; models: string }>();
  /**
   * Messages this process has the word on: it took them, or has looked them up in the Trace. What
   * becomes of them from here on is on their rows ({@link settleTaken}).
   */
  private readonly settled = new Set<string>();
  /** Messages the Trace could not be asked about so far, and when that was first tried. */
  private readonly undecided = new Map<string, string>();
  /** The next look for each Session that has such messages ({@link lookAgain}). */
  private readonly looks = new Map<string, NodeJS.Timeout>();
  /** Which page is taking a returned message, and until when no other one may ({@link returnedMessage}). */
  private readonly takers = new Map<string, { page: string; until: number }>();
  /** Hosted subagent children tracked while their parent entry is loaded. */
  private readonly hostedChildren = new Map<string, HostedChildState>();
  /** Rounds sent to a subagent that another runtime drives and not over yet (accessHostedSubagent). */
  private readonly hostedRounds = new Set<HostedRound>();
  /** The last lookup of a subagent's parent; the next one waits for it (withParent). */
  private parentLookup: Promise<void> = Promise.resolve();
  /** Runtimes the table let go of without a deletion, still being disposed (see release). */
  private readonly releasing = new Set<ReleasingRuntime>();
  /** Open streaming fragments and the current run's records (fed by drive, served to GET /messages; see live-tail.ts). */
  private readonly liveTail: LiveTail;
  /** One-shot callers waiting for a Session to become quiescent (see watchQuiescence). */
  private readonly quiescence = new QuiescenceWatchers();
  /**
   * The `quiescent` value each entry's last idle `task_state` carried (absent once a non-idle
   * state was published): a background change re-reads it and publishes a fresh idle state
   * only when the answer moved (see recheckQuiescence).
   */
  private readonly idleQuiescent = new WeakMap<RuntimeEntry, boolean>();
  private readonly sweepTimer: NodeJS.Timeout;
  /** Subagents whose row the database's disk refused, by Session (see writeChildRow). */
  private readonly refusedRows = new Map<
    string,
    { parentId: string; write: () => void; after?: () => void }
  >();
  private refusedRowsTimer: NodeJS.Timeout | undefined;
  /** Clock for persisted timestamps (see SessionManagerDeps.clock); wall clock unless injected. */
  private readonly clock: Clock;

  constructor(private readonly deps: SessionManagerDeps) {
    const state: AgentStateStore = deps.state ?? new AgentStateStore();
    this.state = state;
    // This generation works on the state from here on: whatever a run that is still going
    // under an earlier generation starts when it ends, it starts through this one.
    state.current = {
      startQueuedFollowUp: (sessionId: string) => this.startQueuedFollowUp(sessionId),
      startBackgroundNoticeTask: (sessionId: string) => this.startBackgroundNoticeTask(sessionId),
    };
    this.entries = state.entries;
    this.childRoots = state.childRoots;
    this.locks = state.locks;
    this.deletingAgents = state.deletingAgents;
    this.deletingSessions = state.deletingSessions;
    this.agentGenerations = state.agentGenerations;
    this.owedRows = state.owedRows;
    this.liveTail = state.liveTail;
    this.log = deps.log ?? ((line) => console.error(line));
    this.clock = deps.clock ?? systemClock;
    this.sweepTimer = setInterval(() => this.sweepIdle(), ENTRY_SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  private now(): Date {
    return this.clock.now();
  }

  // —— Query surface (used by Session listing / Agent active-count / SSE subscription replay) ——

  /** Resolves the active root RuntimeEntry that currently hosts `sessionId` as a subagent child. */
  private rootEntryForChild(sessionId: string): RuntimeEntry | undefined {
    const root = this.childRoots.get(sessionId);
    if (root !== undefined && root !== sessionId) {
      const entry = this.entries.get(root);
      if (entry) return entry;
    }
    for (const entry of this.entries.values()) {
      if (entry.sessionId === sessionId) continue;
      if (entry.session.listBackgroundSubagents?.().some((sub) => sub.sessionId === sessionId)) {
        return entry;
      }
    }
    return undefined;
  }

  private entryStatusOf(sessionId: string): SessionStatus {
    return this.entries.get(sessionId)?.status ?? "idle";
  }

  private runningChildOwner(
    childSessionId: string,
  ): { entry: RuntimeEntry; runtime: RuntimeSession } | undefined {
    for (const entry of this.entries.values()) {
      for (const old of entry.retired?.keys() ?? []) {
        if (
          old
            .listBackgroundSubagents?.()
            .some((child) => child.sessionId === childSessionId && child.running)
        ) {
          return { entry, runtime: old };
        }
      }
      if (
        entry.session
          .listBackgroundSubagents?.()
          .some((child) => child.sessionId === childSessionId && child.running)
      ) {
        return { entry, runtime: entry.session };
      }
    }
    return undefined;
  }

  private isHostedChildRunning(sessionId: string): boolean {
    if (this.runningChildOwner(sessionId) !== undefined) return true;
    const hosted = this.hostedChildren.get(sessionId);
    if (hosted?.taskOpen && this.entryStatusOf(hosted.parentSessionId) !== "idle") {
      return true;
    }
    return false;
  }

  statusOf(sessionId: string): SessionStatus {
    const direct = this.entryStatusOf(sessionId);
    if (direct !== "idle") return direct;
    return this.isHostedChildRunning(sessionId) ? "running" : "idle";
  }

  pendingApprovalCount(sessionId: string): number {
    const direct = this.entries.get(sessionId)?.approvals.size ?? 0;
    if (direct > 0) return direct;
    return this.pendingApprovals(sessionId).length;
  }

  pendingApprovals(sessionId: string): PendingApproval[] {
    const direct = this.entries.get(sessionId)?.approvals.list() ?? [];
    if (direct.length > 0) return direct;
    return this.questionsOf(sessionId).map(({ pending }) => pending);
  }

  pendingModel(sessionId: string): ModelRefDto | undefined {
    const entry = this.entries.get(sessionId);
    return entry?.queuedModel?.target ?? entry?.switchingModel;
  }

  modelSwitchFailure(sessionId: string): (ModelRefDto & { id: string }) | undefined {
    const channel = this.deps.channels.peek(sessionId);
    return channel && this.modelSwitchFailures.get(channel);
  }

  private clearModelSwitchFailure(sessionId: string): void {
    const channel = this.deps.channels.peek(sessionId);
    if (channel) this.modelSwitchFailures.delete(channel);
  }

  private recordModelSwitchFailure(entry: RuntimeEntry, target: ModelRefDto): void {
    if (entry.queuedModel) return; // A newer accepted choice already superseded this switch.
    this.modelSwitchFailures.set(this.deps.channels.get(entry.sessionId), {
      ...target,
      id: randomUUID(),
    });
  }

  /** Number of queued follow-up tasks (`queueIfBusy`) awaiting auto-start. */
  pendingFollowUpCount(sessionId: string): number {
    return this.entries.get(sessionId)?.followUps.length ?? 0;
  }

  /**
   * Background-task counts of a LOADED session, read live (see SessionInfo.backgroundTasks);
   * undefined when the session is not in the active table or nothing is running — the list
   * row and the single GET omit the field in both cases.
   */
  backgroundTasksOf(sessionId: string): SessionBackgroundTasks | undefined {
    const entry = this.entries.get(sessionId);
    if (!entry) return undefined;
    const counts = backgroundTaskCounts(entry.session);
    return counts.processes > 0 || counts.subagents > 0 ? counts : undefined;
  }

  /**
   * Why part of a LOADED session is not on disk, and since when (see
   * SessionInfo.unsaved); undefined when all of it is, or the session is not loaded.
   */
  unsavedOf(sessionId: string): SessionUnsaved | undefined {
    const held = this.entries.get(sessionId)?.session.unsavedTrace?.();
    return held ? { reason: held.reason, since: held.since } : undefined;
  }

  /**
   * Whether a Session is quiescent: no Task running, and no background results still owed —
   * no completion notice queued and no reporting command or subagent round still running (core
   * `Session.hasOutstandingBackgroundWork`). A caller that takes a single final answer returns
   * only then. A Session that is not loaded owes nothing: its notices left with its runtime.
   */
  isQuiescent(sessionId: string): boolean {
    if (this.statusOf(sessionId) !== "idle") return false;
    const entry = this.entries.get(sessionId);
    return entry === undefined || this.quiescentNow(entry);
  }

  /**
   * Subscribes to a Session's quiescence pings: `listener` runs (on a later microtask) after
   * every change that can move `isQuiescent` — a state flip, a background-state change, a
   * notice arriving — and re-reads it. Returns the unsubscribe.
   */
  watchQuiescence(sessionId: string, listener: (event: QuiescenceEvent) => void): () => void {
    return this.quiescence.watch(sessionId, listener);
  }

  /**
   * Ends the waits of the one-shot callers watching an idle Session (an Agent API caller's
   * abort while its run waits for owed reports): each ends at once with the answer it has.
   * The background work is not stopped; its report still starts a Task later. False when the
   * Session is not idle — a running Task is stopped by abortTask instead — or nobody waits.
   */
  endQuiescenceWaits(sessionId: string): boolean {
    if (this.statusOf(sessionId) !== "idle") return false;
    return this.quiescence.end(sessionId);
  }

  /** Whether the entry's Session owes no background report right now (see isQuiescent), nor a runtime it replaced. */
  private quiescentNow(entry: RuntimeEntry): boolean {
    return ![entry.session, ...(entry.retired?.keys() ?? [])].some(
      (runtime) => runtime.hasOutstandingBackgroundWork?.() ?? false,
    );
  }

  /**
   * After a background change, on a later microtask (the change has finished by then; see
   * QuiescenceWatchers): an idle entry whose quiescence moved since its last idle `task_state`
   * publishes a fresh one, so a watcher waiting on `quiescent: true` hears the last owed
   * report settle without a Task of its own (stopped, or never reporting).
   */
  private recheckQuiescence(sessionId: string): void {
    queueMicrotask(() => {
      const entry = this.entries.get(sessionId);
      if (!entry || entry.status !== "idle") return;
      const now = this.quiescentNow(entry);
      if (this.idleQuiescent.get(entry) === now) return;
      this.publishState(entry, "idle", now);
    });
  }

  /** Steering messages queued but not yet delivered to the model (display mirror; see RuntimeEntry.pendingSteering). */
  pendingSteeringOf(sessionId: string): PendingSteeringInfo[] {
    return (this.entries.get(sessionId)?.pendingSteering ?? []).map((p) => p.info);
  }

  /**
   * Messages no run is going to deliver any more, waiting for the composer to take them back (see
   * RuntimeEntry.returnedSteering). A Session that is not loaded answers with what its queues left
   * behind; settle those first ({@link settleQueued}). Only what `by`, the signed-in person who
   * asks, may take back: nobody else is shown it.
   */
  returnedSteeringOf(sessionId: string, by: string | undefined): PendingSteeringInfo[] {
    const entry = this.entries.get(sessionId);
    return (entry?.returnedSteering ?? this.leftBehind(sessionId))
      .filter((p) => belongsTo(p, by))
      .map((p) => p.info);
  }

  /**
   * Decides about the messages a Session's last run was given and is not known to have recorded:
   * the process ended in between. The Trace has the last word. A message it holds was sent, and
   * its row goes; one it does not hold waits again, for the composer to take back. Never both, so
   * nothing is sent twice. For a loaded Session that is what no look into the Trace could decide
   * before; what is in its queues, or given to its run, is not in question.
   */
  async settleQueued(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    await this.settleTaken(sessionId, [], entry && idsWith(entry));
    const now = this.entries.get(sessionId);
    if (now) this.takeInLeftBehind(now);
  }

  /**
   * Whether this server holds the message `id` stands for (`messageId` of startTask and steer),
   * and no run has recorded it yet: how a sender whose answer got lost with the server before
   * this one hears that the message arrived.
   */
  async holdsMessage(sessionId: string, id: string): Promise<boolean> {
    await this.settleQueued(sessionId);
    return this.queuedRows(sessionId).some((m) => m.id === id);
  }

  /** Hands back what a loaded Session does not have yet of the messages its rows hold; answers which. */
  private takeInLeftBehind(entry: RuntimeEntry): PendingSteeringEntry[] {
    const known = idsWith(entry);
    const back = this.leftBehind(entry.sessionId).filter((p) => !known.has(p.info.id));
    if (back.length > 0) entry.returnedSteering = [...entry.returnedSteering, ...back];
    return back;
  }

  /**
   * After a look into the Trace that failed: tries again until one succeeds, for as long as the
   * Session is loaded or a page may have it open, and tells the pages what comes back by it. Once
   * neither is so, the next page to open the Session asks.
   */
  private lookAgain(sessionId: string): void {
    if (this.closed || this.looks.has(sessionId)) return;
    const look = async (): Promise<void> => {
      this.looks.delete(sessionId);
      if (!this.entries.has(sessionId) && !this.deps.channels.peek(sessionId)) return;
      await this.settleQueued(sessionId);
      if (this.closed || this.looks.has(sessionId)) return;
      const entry = this.entries.get(sessionId);
      if (entry) return this.publishState(entry, entry.status, this.idleQuiescent.get(entry));
      const back = this.leftBehind(sessionId).map((p) => p.info);
      if (back.length === 0) return;
      const state = this.statusOf(sessionId);
      this.deps.channels.peek(sessionId)?.publish(
        {
          type: "task_state",
          state,
          ...(state === "idle" ? { quiescent: this.isQuiescent(sessionId) } : {}),
          queued: 0,
          returnedSteering: back,
        } satisfies SessionServerEvent,
        "server_event",
      );
    };
    const timer = setTimeout(() => {
      look().catch((err: unknown) => {
        this.log(
          `[session] messages of ${sessionId} not looked up again: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }, LOOK_AGAIN_MS);
    timer.unref?.();
    this.looks.set(sessionId, timer);
  }

  private stopLooks(): void {
    for (const timer of this.looks.values()) clearTimeout(timer);
    this.looks.clear();
  }

  /**
   * `held`: records of this Session that wait for the disk. The messages among them stay as they
   * are, and so do those in `known`, which the caller answers for.
   */
  private async settleTaken(
    sessionId: string,
    held: readonly AmspRecord[] = [],
    known?: ReadonlySet<string>,
  ): Promise<void> {
    this.writeOwed();
    const claimed = new Set<AmspRecord>();
    // One left waiting by an earlier process is looked up as well: that one may have ended before
    // it could write that a run had been given the message.
    const kept = this.queuedRows(sessionId).filter(
      (m) =>
        (m.takenAt !== null || !this.settled.has(m.id)) &&
        !known?.has(m.id) &&
        !recordsMessage(held, m, claimed),
    );
    const row = kept.length > 0 ? this.deps.sessions.findById(sessionId) : null;
    if (row === null) return;
    // Back to the time the oldest of them was sent: a run stopped before its first request has its
    // input in the Trace and its row still here, and any number of such runs can follow each other.
    const since = kept.reduce((first, m) => (m.sentAt < first ? m.sentAt : first), kept[0]!.sentAt);
    let open = kept;
    const began = new Date().toISOString();
    try {
      let cursor: MessageCursor | null = null;
      // Each step reads its whole file again, so it goes back four times as far as the one before.
      let limit = 2;
      do {
        const page: MessagesPageResult | undefined = await this.deps.traces?.readMessagesPage?.(
          row.projectId,
          row.agentId,
          sessionId,
          cursor ? { kind: "before", cursor, limit } : { kind: "tail", limit },
        );
        limit *= 4;
        const records: AmspRecord[] = (page?.messages ?? []).filter((m) => !m.origin?.length);
        open = open.filter((m) => !recordsMessage(records, m, claimed, this.undecided.get(m.id)));
        // What the run wrote itself has the time it was written; an input has the time it was sent,
        // which says nothing about its place.
        const older = records.some((m) => m.timestamp < since && !isUserMessage(m));
        cursor = open.length > 0 && !older && page?.before ? decodeCursor(page.before) : null;
      } while (cursor);
    } catch (err) {
      // Undecided until the Trace can be read: neither shown (see leftBehind) nor forgotten.
      if (kept.some((m) => !this.undecided.has(m.id))) {
        this.log(
          `[session] messages of ${sessionId} not settled: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      for (const { id } of kept) if (!this.undecided.has(id)) this.undecided.set(id, began);
      this.lookAgain(sessionId);
      return;
    }
    for (const message of kept) {
      if (!open.includes(message)) this.updateQueued(message.id, "gone");
      else if (message.takenAt !== null) this.updateQueued(message.id, { takenAt: null });
      this.settled.add(message.id);
      this.undecided.delete(message.id);
    }
  }

  /**
   * After a run that threw. It may have ended before it recorded what it was given (a picture that
   * could not be saved, a context that could not be opened), and core holds none of that for the
   * next run. A message that is neither in the Trace nor waiting for the disk goes back to its
   * sender, and out of what the conversation shows of `input`, the run's own. One the Trace could
   * not be asked about keeps its row, for a later look to decide. Answers whether any went back.
   */
  private async returnUnrecorded(
    entry: RuntimeEntry,
    input: readonly AmspRecord[],
  ): Promise<boolean> {
    // The next server finds the rows as they are (see settleTaken).
    if (this.closed || entry.takenMessages.length === 0) return false;
    try {
      // Before the files are read: a record written in between is then in both, not in neither.
      const held = entry.session.unsavedRecords?.() ?? [];
      // Steering the run did not deliver is still in this process's hands (see drive).
      const waiting = new Set(entry.pendingSteering.map((p) => p.info.id));
      const given = this.queuedRows(entry.sessionId).filter(
        (m) => m.takenAt !== null && !waiting.has(m.id),
      );
      await this.settleTaken(entry.sessionId, held, waiting);
      const claimed = new Set<AmspRecord>();
      entry.takenMessages = given.filter((m) => recordsMessage(held, m, claimed)).map((m) => m.id);
      const sentAt = new Map(given.map((m) => [m.id, m.sentAt]));
      const back = this.takeInLeftBehind(entry);
      if (back.some((p) => input.some((m) => m.timestamp === sentAt.get(p.info.id))))
        entry.pendingInputs = entry.pendingInputs.filter((m) => !input.includes(m));
      return back.length > 0;
    } catch (err) {
      this.log(
        `[session] messages of ${entry.sessionId} not handed back: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  /**
   * What an earlier runtime's queues left behind for this Session, oldest first (see
   * QueuedMessages). Without what the Trace has not been asked about: it may hold the message.
   */
  private leftBehind(sessionId: string): PendingSteeringEntry[] {
    return this.queuedRows(sessionId)
      .filter((m) => m.takenAt === null && this.settled.has(m.id))
      .map(({ id, recall, sender }) => ({
        info: waitingInfo(id, recall),
        input: [],
        recall,
        sender,
      }));
  }

  /**
   * Writes a message down before it joins a queue or starts a run: the sender hears that it was
   * taken only about a message that outlives this process. A person's alone; what the harness
   * sends for itself (a schedule, an organization's trigger, a workbench) is not somebody's to
   * take back into a composer. `sender` is the person, where one is signed in: it is theirs only.
   *
   * One sent again after a server that stopped replaces what that server left of it.
   *
   * `taken` is for a message that starts a run at once: the row says so from the beginning. A
   * second write would copy the whole row again, and with it every picture the message carries.
   */
  private keepQueued(
    entry: RuntimeEntry,
    message: { id: string; input: readonly AmspRecord[]; recall: RecallStore },
    sender: string | undefined,
    taken: "now" | typeof WAITS_AS_STEERING | null = null,
  ): void {
    const { id, input, recall } = message;
    if (this.deps.queuedMessages === undefined || !isHumanInput(input)) return;
    const own = input.find(isPlainText("user")) ?? input[0];
    entry.returnedSteering = entry.returnedSteering.filter((p) => p.info.id !== id);
    this.writeOwed();
    const now = this.now().toISOString();
    this.deps.queuedMessages.add({
      id,
      sessionId: entry.sessionId,
      sender: sender ?? null,
      recall,
      sentAt: own?.timestamp ?? now,
      takenAt: taken === "now" ? now : taken,
    });
    if (taken === "now") entry.takenMessages.push(id);
    this.settled.add(id);
    // The row is new: what was still to be done to one of the same message is not for it.
    this.undecided.delete(id);
    this.owedRows.delete(id);
  }

  /** Marks a waiting message as given to the entry's run, from `at` on, until the run has recorded it. */
  private giveToRun(entry: RuntimeEntry, id: string, at: string): void {
    entry.takenMessages.push(id);
    this.updateQueued(id, { takenAt: at });
  }

  /**
   * The run has recorded what it was given: those messages are the Trace's now. While the disk
   * refuses some of the Trace, one of them may be in this process's memory alone, so their rows
   * stay: until a later request finds all of it saved, or the Trace is asked (see settleQueued).
   */
  private forgetTaken(entry: RuntimeEntry): void {
    const taken = entry.takenMessages;
    if (taken.length === 0 || entry.session.unsavedTrace?.()) return;
    entry.takenMessages = [];
    for (const id of taken) this.updateQueued(id, "gone");
  }

  /**
   * Changes the row of a message whose queue has already moved. A write that fails (a full disk)
   * must not stop a run, and must not bring back a message that was sent: what the row should be is
   * remembered, and counts from now on. It is written with the next change that succeeds.
   */
  private updateQueued(id: string, row: OwedRow): void {
    if (this.deps.queuedMessages === undefined) return;
    this.owedRows.set(id, row);
    this.writeOwed();
  }

  private writeOwed(): void {
    const queued = this.deps.queuedMessages;
    if (queued === undefined || this.owedRows.size === 0) return;
    try {
      for (const [id, row] of this.owedRows) {
        if (row === "gone") {
          queued.remove(id);
          this.settled.delete(id);
        } else queued.setTaken(id, row.takenAt);
        this.owedRows.delete(id);
      }
    } catch (err) {
      this.log(
        `[session] queued messages not updated, ${this.owedRows.size} to be written later: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** The Session's kept messages, oldest first, as their rows should be (see {@link updateQueued}). */
  private queuedRows(sessionId: string): QueuedMessage[] {
    return (this.deps.queuedMessages?.listBySession(sessionId) ?? []).flatMap((message) => {
      const owed = this.owedRows.get(message.id);
      if (owed === undefined) return [message];
      return owed === "gone" ? [] : [{ ...message, takenAt: owed.takenAt }];
    });
  }

  /**
   * Live subagent children of an ACTIVE runtime entry (empty when the session is not loaded
   * — after a restart there is no in-process child left to report, so empty is the truth).
   * Rides `task_state` events and the SSE subscribe snapshot; the panel renders child
   * running marks from this instead of parsing tool-output text.
   */
  subagentsOf(sessionId: string): BackgroundSubagentInfo[] {
    const entry = this.entries.get(sessionId);
    if (!entry) return [];
    const children = entry.session.listBackgroundSubagents?.() ?? [];
    for (const old of entry.retired?.keys() ?? []) {
      for (const child of old.listBackgroundSubagents?.() ?? []) {
        if (child.running && !children.some((item) => item.sessionId === child.sessionId)) {
          children.push(child);
        }
      }
    }
    return children;
  }

  private childOwner(entry: RuntimeEntry, childId: string): RuntimeSession | undefined {
    for (const old of entry.retired?.keys() ?? []) {
      if (
        old
          .listBackgroundSubagents?.()
          .some((child) => child.sessionId === childId && child.running)
      )
        return old;
    }
    if (entry.session.listBackgroundSubagents?.().some((child) => child.sessionId === childId))
      return entry.session;
    return undefined;
  }

  /**
   * Host message to one child session — a user input on the child, whatever its state:
   * steering while it runs, a follow-up run while it is idle, a revival (resume-session
   * semantics) when it is no longer live (core `Session.sendToBackgroundSubagent`). The
   * parent runtime itself is loaded on demand (ensureEntry — the same get-or-resume path a
   * task uses), so messaging a child of a long-idle conversation works after a restart too;
   * the resume fallback names the child's owning Agent from its own session row, which must
   * belong to the parent's project.
   */
  async sendToSubagent(
    sessionId: string,
    childSessionId: string,
    messages: AmspRecord[],
    sender?: string,
  ): Promise<SubagentMessageOutcome> {
    const parent = this.deps.sessions.findById(sessionId);
    // The conversation is used from here on, before the child runs and after.
    if (parent) this.touchUsed(parent);
    // Loaded under the lock every other load takes: two concurrent loads would leave two
    // runtimes, and the one dropped from the table would escape the Session's deletion.
    const entry = await this.withLock(sessionId, () => this.ensureEntry(sessionId));
    entry.lastActivityMs = Date.now();
    let resume: { agentId: string; subagentId?: string } | undefined;
    const managed = this.childOwner(entry, childSessionId);
    if (managed && this.entryStatusOf(childSessionId) === "idle")
      return (await managed.sendToBackgroundSubagent?.(childSessionId, messages)) ?? "gone";
    if (parent && this.entries.has(childSessionId)) {
      const owned = await this.deps.traces?.ownedSubagents(parent);
      if (owned?.some((child) => child.sessionId === childSessionId)) {
        const delivered = await this.startTask(childSessionId, messages, {
          steerIfBusy: true,
          ...(sender !== undefined ? { sender } : {}),
        });
        return delivered.steered ? "steered" : "started";
      }
    }
    if (
      parent &&
      !entry.session.listBackgroundSubagents?.().some((child) => child.sessionId === childSessionId)
    ) {
      const owned = await this.deps.traces?.ownedSubagents(parent);
      const child = owned?.find((row) => row.sessionId === childSessionId);
      if (child?.agentId)
        resume = { agentId: child.agentId, ...(child.alias ? { subagentId: child.alias } : {}) };
    }
    return (
      (await entry.session.sendToBackgroundSubagent?.(childSessionId, messages, {
        ...(resume ? { resume } : {}),
      })) ?? "gone"
    );
  }

  /**
   * Sets a Session's thinking level on its loaded runtime (core `Session.thinkingLevel`,
   * plain state): the row's value is what the loader applies at load, so this only needs to
   * reach a runtime that is already in the active table — or a live child session, which
   * has an index row and a panel picker of its own but runs inside its parent's runtime.
   * The level is soft-limited: it applies from the Session's very next LLM request
   * (mid-context — the UI advises compacting first, since the change invalidates the
   * provider's cached context). No-op when nothing is loaded.
   */
  setThinkingLevel(sessionId: string, level: ThinkingLevelName): void {
    const session = this.entries.get(sessionId)?.session;
    if (session) {
      session.thinkingLevel = level;
      return;
    }
    for (const entry of this.entries.values()) {
      if (entry.session.setBackgroundSubagentThinkingLevel?.(sessionId, level)) return;
    }
  }

  /** Only a verified direct child can be stopped from its parent's panel. */
  async abortSubagentRun(sessionId: string, childSessionId: string): Promise<boolean> {
    const entry = this.entries.get(sessionId);
    if (
      entry &&
      this.childOwner(entry, childSessionId)?.abortBackgroundSubagentRun?.(childSessionId)
    ) {
      return true;
    }
    if (this.entryStatusOf(childSessionId) === "idle") return false;
    const parent = this.deps.sessions.findById(sessionId);
    if (
      !parent ||
      !(await this.deps.traces?.ownedSubagents(parent))?.some(
        (child) => child.sessionId === childSessionId,
      )
    )
      return false;
    return this.abortTask(childSessionId);
  }

  /** Queued follow-up tasks awaiting auto-start, as their display/recall info (id + content summary). */
  pendingFollowUpsOf(sessionId: string): PendingFollowUpInfo[] {
    return (this.entries.get(sessionId)?.followUps ?? []).map(followUpInfo);
  }

  /**
   * Live tail of a running session: one synthetic `partial_* start` AmspRecord per open
   * streaming fragment, carrying the full accumulated content so far (see live-tail.ts).
   * Empty when idle or when nothing is streaming. GET /messages attaches this (with a
   * channel cursor) so a client joining mid-stream can render the in-progress message.
   */
  liveFragments(sessionId: string): AmspRecord[] {
    return this.liveTail.fragments(sessionId);
  }

  /**
   * The current run's records (one drive: a Task, a goal loop, a compaction or a model switch)
   * in publish order, each streamed fragment's deltas folded into its start, with the records
   * the run starts at; null when no run is under way (see live-tail.ts). The run form of
   * GET /messages attaches the records and cuts its history read before the run.
   */
  liveRun(sessionId: string): LiveRun | null {
    return this.liveTail.run(sessionId);
  }

  /**
   * The running Task's input messages as published at launch; empty when idle. The engine
   * writes these exact envelopes to the Trace only after the first run's bootstrap (MCP
   * connect + discovery), so GET /messages appends whichever of them the Trace read has
   * not caught up to yet — without this, a client rebuilding history during the connect
   * (the draft flow subscribes only after the input publish) loses the user's own message.
   */
  pendingInputs(sessionId: string): AmspRecord[] {
    return (
      this.entries.get(sessionId)?.pendingInputs ??
      this.hostedChildren.get(sessionId)?.pendingInputs ??
      []
    );
  }

  /** The running Task's streamed bootstrap records (see RuntimeEntry.pendingBootstrap); empty when idle. */
  pendingBootstrap(sessionId: string): AmspRecord[] {
    return (
      this.entries.get(sessionId)?.pendingBootstrap ??
      this.hostedChildren.get(sessionId)?.pendingBootstrap ??
      []
    );
  }

  /** Number of Sessions for this Agent that are currently running / compacting. */
  activeCountForAgent(projectId: string, agentId: string): number {
    let n = 0;
    for (const e of this.entries.values()) {
      if (e.projectId === projectId && e.agentId === agentId && e.status !== "idle") n++;
    }
    return n;
  }

  /**
   * Whether anything may be touching a Session's files right now: a Task or a compaction under
   * way, input queued behind one, a background process or subagent still running, or the Session
   * being deleted. A subagent child runs inside its root's runtime, so it is in use while its
   * root is. A Task starts through the Session's lock, and one waiting there or loading the
   * Session counts already: the message is taken, whatever has yet to run. A Session with neither
   * is not in use — so a caller that asks this and acts in the same synchronous step (a removal's
   * check-then-rename, SessionActivity) cannot be overtaken by a Task.
   */
  sessionInUse(sessionId: string): boolean {
    if (this.deletingSessions.has(sessionId) || this.locks.has(sessionId)) return true;
    for (const released of this.releasing) {
      if (released.sessionId === sessionId) return true;
    }
    const entry = this.entries.get(sessionId);
    if (entry !== undefined && entryInUse(entry)) return true;
    const root = this.childRoots.get(sessionId);
    if (root === undefined || root === sessionId) return false;
    if (this.deletingSessions.has(root)) return true;
    const rootEntry = this.entries.get(root);
    return rootEntry !== undefined && entryInUse(rootEntry);
  }

  /**
   * Whether input waits for a Session: a message being taken (its lock is held), or something
   * queued behind a run. A run itself stamps the row as it starts, so a caller that has the time a
   * row was read at sees it there; input that waits is seen here alone.
   */
  inputWaiting(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    return (
      this.locks.has(sessionId) ||
      (entry !== undefined && (entry.queuedModel !== undefined || entry.followUps.length > 0))
    );
  }

  /**
   * Whether any Session of the Agent is in use ({@link sessionInUse}) — one of its own, or a
   * subagent child of another Agent's Session that runs as this Agent — or the Agent is being
   * deleted. What the Agent's shared folders (its tool environments) wait on.
   */
  agentInUse(projectId: string, agentId: string): boolean {
    if (this.deletingAgents.has(agentKey(projectId, agentId))) return true;
    for (const released of this.releasing) {
      if (released.projectId === projectId && released.agentId === agentId) return true;
    }
    for (const entry of this.entries.values()) {
      if (entry.projectId === projectId && entry.agentId === agentId && entryInUse(entry)) {
        return true;
      }
    }
    for (const [child, root] of this.childRoots) {
      if (child === root || !this.sessionInUse(child)) continue;
      const row = this.deps.sessions.findById(child);
      if (row !== null && row.projectId === projectId && row.agentId === agentId) return true;
    }
    return false;
  }

  /** Add a newly created Session to the active table (status idle), avoiding a redundant load on the next Task. */
  adopt(row: SessionRow, session: RuntimeSession): void {
    const entry: RuntimeEntry = {
      sessionId: row.sessionId,
      projectId: row.projectId,
      agentId: row.agentId,
      provider: row.provider,
      modelId: row.modelId,
      session,
      status: "idle",
      approvals: this.newApprovals(row.projectId, row.sessionId),
      abort: null,
      running: null,
      generation: this.generationOf(row.projectId, row.agentId),
      followUps: [],
      pendingInputs: [],
      pendingBootstrap: [],
      pendingSteering: [],
      returnedSteering: this.leftBehind(row.sessionId),
      takenMessages: [],
      lastActivityMs: Date.now(),
      backgroundTasks: backgroundTaskCounts(session),
    };
    this.entries.set(row.sessionId, entry);
    // Same wiring as ensureEntry: adopt IS the entry path for a session created in this
    // process (POST /sessions), and a listener registered only on the loader path left
    // freshly created sessions unable to deliver idle-arrival completion reports.
    this.registerNoticeListener(row.sessionId, session);
  }

  /**
   * Subscribes the background hooks on a runtime Session entering the active table — every
   * insertion path must call it (ensureEntry's loads, adopt's fresh creations):
   * - the idle-arrival signal for completion notices (mid-run arrivals are delivered inside
   *   the run by core; this signal is the only trigger left when the session sits idle);
   * - live-forwarded background-subagent messages, published to the session channel (the
   *   same feed SSE relays) and recorded for usage — a background child streams to the
   *   frontend in real time past the launching turn's end, until its terminal state;
   * - subagent run-state changes, republished as `task_state` so the panel's running
   *   marks track child rounds structurally instead of parsing tool-output text;
   * - background-task state changes (a command promoted or exited, a subagent promoted,
   *   settling or released), re-counted and published as `session_background` on the user
   *   channel so every Session list shows which rows still own background work;
   * - the disk refusing the Session's Trace, and taking it again (`session_unsaved`).
   */
  private registerNoticeListener(sessionId: string, session: RuntimeSession): void {
    session.setSubagentResolver?.((address) => this.resolveSubagent(sessionId, address));
    session.onBackgroundNotice?.(() => {
      this.quiescence.ping(sessionId);
      void this.state.current?.startBackgroundNoticeTask(sessionId);
    });
    session.onBackgroundMessage?.((msg) => this.forwardBackgroundMessage(sessionId, msg));
    session.onSubagentState?.(() => {
      const entry = this.entries.get(sessionId);
      // A round that starts or ends while the Session's own run does not go on: that run would
      // stamp the row when it ends.
      if (entry?.status === "idle") this.touchUsed(entry);
      // A child round settling signals its state before its report is queued, in the same
      // synchronous step: the idle state republished here keeps the quiescence it last
      // carried, and the re-read waits for the step to finish.
      if (entry) this.publishState(entry, entry.status, this.idleQuiescent.get(entry) ?? false);
      this.recheckQuiescence(sessionId);
    });
    session.onBackgroundState?.(() => {
      this.publishBackgroundTasks(sessionId);
      this.quiescence.ping(sessionId);
      this.recheckQuiescence(sessionId);
    });
    session.onUnsavedTrace?.((filled) => this.publishUnsaved(sessionId, filled));
    // The entry-lifetime approve doubles as the children's fallback approval sink: a child
    // approval with no window and no background-launch standing sink escalates to the user
    // (SSE approval_request) instead of parking until the model's next poll — the parent
    // session idle included. Core wraps the sink with the command policy, so a child's `ask`
    // hit routed there arrives with its policy reason and still reaches a person.
    const entry = this.entries.get(sessionId);
    if (entry) {
      session.setSubagentApprovalFallback?.(this.entryApprove(entry));
      for (const child of this.subagentsOf(sessionId)) {
        if (!this.hostedChildren.has(child.sessionId)) {
          this.hostedChildren.set(child.sessionId, {
            parentSessionId: sessionId,
            publishedStatus: child.running ? "running" : "idle",
            taskOpen: false,
            awaitingFirstRequest: false,
            compacting: false,
            pendingInputs: [],
            pendingBootstrap: [],
          });
        }
        if (child.running && this.liveTail.run(child.sessionId) === null) {
          this.liveTail.begin(child.sessionId);
        }
      }
    }
  }

  /**
   * `row`, once it is known whose subagent it is. compat(1.0): a subagent's row from before
   * `parentSessionId` stores `allow-all`, which nobody chose, and no parent. The parent is the
   * Session whose Trace records the spawn, looked up once, when something opens, copies or changes
   * this one Session, and written down; the stored mode is left as it is. With no such Session left
   * it stores an empty parent, and the Session asks, as it is listed until then
   * (SessionService.toInfo). Remove it, and the callers' use of it, once no supported data root can
   * hold a subagent's row without a parent.
   *
   * A disk that takes no writes fails it: the row alone would let the Session run unasked.
   *
   * One lookup at a time: many Sessions opened at once still read one Trace at a time, and the
   * second to ask about a Session finds the answer written.
   */
  async withParent(row: SessionRow): Promise<SessionRow> {
    const { sessions, sources, traces } = this.deps;
    if ((row.parentSessionId ?? null) !== null) return row;
    const source = sources.get(row.sessionId);
    if (source !== "subagent" && (source !== undefined || !(await this.deps.recordedChild?.(row))))
      return row;
    const unknown = () => (sessions.findById(row.sessionId)?.parentSessionId ?? null) === null;
    const lookup = this.parentLookup.then(async () => {
      if (!unknown()) return;
      const parent = await traces?.spawnerOf?.(row, sessions.possibleParents(row));
      // Its parent may have run it meanwhile, and said so.
      if (unknown()) sessions.updateParent(row.sessionId, parent ?? "");
    });
    this.parentLookup = lookup.catch(() => {});
    await lookup;
    return sessions.findById(row.sessionId) ?? row;
  }

  private async resolveSubagent(callerId: string, address: string) {
    const caller = this.deps.sessions.findById(callerId);
    if (!caller) throw new Error("The calling Session is no longer available.");
    const driver = this.entries.get(callerId)?.runDriver;
    const allowed = () => Boolean(driver && this.deps.access?.canAccess(driver, caller.projectId));
    if (driver && this.deps.access && !allowed()) throw new Error("Session access is unavailable.");
    const suffix = address.replace(/^subagent-/, "");
    // A non-user drive has no Project-wide authority. It can continue its own verified children.
    if (!allowed() || address.startsWith("subagent-")) {
      const own = (await this.deps.traces?.ownedSubagents(caller)) ?? [];
      // A recorded handle is an exact identity; otherwise `subagent-` is dropped and the rest
      // resolves as a handle, a full Session ID or a suffix.
      const exact = own.filter((child) => child.alias === address);
      const matching =
        exact.length === 1
          ? exact
          : own.filter(
              (child) =>
                child.alias === suffix ||
                child.sessionId === suffix ||
                (suffix.length >= 8 && child.sessionId.endsWith(suffix)),
            );
      if (matching.length > 1)
        throw new Error("Ambiguous Session suffix. Supply more characters or the full Session ID.");
      const child = matching[0];
      return child
        ? {
            sessionId: child.sessionId,
            agentId: child.agentId,
            alias: child.alias ?? child.sessionId,
          }
        : null;
    }
    const direct = this.deps.sessions.findById(suffix);
    const rows = direct
      ? direct.projectId === caller.projectId
        ? [direct]
        : []
      : suffix.length >= 8
        ? this.deps.sessions.findBySuffix(caller.projectId, suffix)
        : [];
    const targets: SessionRow[] = [];
    for (const row of rows) {
      const known = this.deps.sources.get(row.sessionId);
      if (known === "subagent" || (known === undefined && (await this.deps.recordedChild?.(row)))) {
        this.deps.sources.set(row.sessionId, "subagent");
        targets.push(row);
      }
    }
    if (targets.length > 1)
      throw new Error("Ambiguous Session suffix. Supply more characters or the full Session ID.");
    const target = targets[0];
    if (!target)
      throw new Error(
        `unknown subagent_id ${address} (no accessible subagent Session has this ID or suffix)`,
      );
    const callerEntry = this.entries.get(callerId);
    const local = callerEntry && this.childOwner(callerEntry, target.sessionId);
    const own =
      !local &&
      (await this.deps.traces?.ownedSubagents(caller))?.some(
        (child) => child.sessionId === target.sessionId,
      );
    const result = {
      sessionId: target.sessionId,
      agentId: target.agentId,
      alias: target.sessionId.slice(-8),
    };
    if (
      (!local || local === callerEntry?.session) &&
      (local || own) &&
      !this.entries.has(target.sessionId)
    )
      return result;
    if (!allowed() || target.sessionId === callerId)
      throw new Error("No accessible subagent Session matches this address.");
    const hosted: HostedSubagentAccess = {
      access: async (options) => {
        if (!allowed() || !this.deps.sessions.findById(target.sessionId))
          throw new Error("The subagent Session is unavailable.");
        return this.accessHostedSubagent(callerId, target, options, driver!);
      },
    };
    return { ...result, hosted };
  }

  /**
   * Operate through the current owner. A cold child runs under its own indexed Agent and Trace, so
   * its calls ask on its own Session (or its owner's), never on the caller's: the wait ends there,
   * and the caller is told, since the answer is not the caller's to wait for. A round it started
   * that goes on past this access is followed to its end for it (`ended`).
   */
  private async accessHostedSubagent(
    callerId: string,
    target: SessionRow,
    options: Parameters<HostedSubagentAccess["access"]>[0],
    driver: string,
  ): ReturnType<HostedSubagentAccess["access"]> {
    const id = target.sessionId;
    this.assertSessionNotDeleting(id);
    let ownerId: string | undefined;
    let managed: RuntimeSession | undefined;
    for (const entry of this.entries.values()) {
      if (entry.projectId !== target.projectId) continue;
      managed = this.childOwner(entry, id);
      if (managed) {
        ownerId = entry.sessionId;
        break;
      }
    }
    let round: HostedRound | undefined;
    const atWork = () =>
      this.entryStatusOf(id) !== "idle" ||
      managed
        ?.listBackgroundSubagents?.()
        .some((child) => child.sessionId === id && child.running) === true;
    // A prompt that waits its turn there is work too, though the Session rests in between.
    const running = () => round?.open === true || atWork();
    const channel = this.deps.channels.get(
      this.entryStatusOf(id) !== "idle" ? id : (ownerId ?? id),
    );
    const asking = () => running() && this.pendingApprovalCount(id) > 0;
    const wait = (timeout: number, until: () => boolean = () => !running()) =>
      new Promise<void>((resolve) => {
        const done = () => {
          if (until() || options.signal?.aborted) finish();
        };
        const unsubscribe = channel.subscribe(done);
        const timer = setTimeout(finish, timeout);
        function finish() {
          clearTimeout(timer);
          unsubscribe();
          options.signal?.removeEventListener("abort", finish);
          resolve();
        }
        options.signal?.addEventListener("abort", finish, { once: true });
        void round?.ended.then(finish);
        done();
      });
    let action: string | undefined;
    if (options.abort) {
      for (const sent of this.hostedRounds)
        if (sent.what.senderId === callerId && sent.what.sessionId === id) sent.stopping();
      const stopped =
        (this.entryStatusOf(id) !== "idle" && this.abortTask(id)) ||
        managed?.abortBackgroundSubagentRun?.(id);
      action = stopped
        ? "[subagent current run aborted]"
        : "[subagent was already idle; nothing to abort]";
      if (stopped && options.prompt.trim()) await wait(options.yieldMs);
    }
    if (options.prompt.trim() && !options.signal?.aborted) {
      if (options.abort && running())
        throw new Error("The original run is still stopping. Send the follow-up after it settles.");
      const input = [userText(options.prompt, "parent_agent")];
      // By its input: "send now" puts a new item for the same message into the queue.
      const sending = new HostedRound(
        { senderId: callerId, sessionId: id, input },
        this.deps.channels.get(id),
        () => this.entries.get(id)?.followUps.some((item) => item.input === input) === true,
      );
      this.hostedRounds.add(sending);
      void sending.ended.then(() => this.hostedRounds.delete(sending));
      try {
        let steered: boolean;
        if (managed && this.entryStatusOf(id) === "idle") {
          const sent = await managed.sendToBackgroundSubagent?.(id, input);
          if (sent !== "started" && sent !== "steered")
            throw new Error("The subagent cannot accept input right now.");
          steered = sent === "steered";
        } else {
          const sent = await this.startTask(id, input, { steerIfBusy: true, driver });
          steered = sent.steered === true;
        }
        // A message to a round already under way starts none: that one is somebody's own.
        if (steered) sending.drop();
        else {
          sending.sent(atWork());
          round = sending;
        }
      } catch (err) {
        sending.drop();
        throw err;
      }
    }
    if (running() && !options.signal?.aborted)
      await wait(options.yieldMs, () => !running() || asking());
    const say = (line: string) => {
      action = action === undefined ? line : `${action}\n${line}`;
    };
    if (asking())
      say(
        `[subagent held: a tool call of Session ${id} waits for a person to approve it in the Web App; it goes no further until then]`,
      );
    // Over within this access, and no report follows: an answer is read below, anything else said.
    const end = round?.end;
    if (end?.status === "stopped") say("[this prompt's round was stopped before it finished]");
    else if (end?.status === "failed") say(end.detail);
    // From here on the end is the report's to tell: what is read below may be from before it.
    const ended = round?.open ? this.followRound(round, target, driver) : undefined;
    let text: string | undefined;
    try {
      text = await this.latestAnswerOf(target, driver, options.signal);
    } catch (err) {
      round?.drop();
      throw err;
    }
    // Stopped meanwhile, the caller hands the end on to nobody.
    if (options.signal?.aborted) round?.drop();
    return {
      running: ended !== undefined || running(),
      ...(action ? { action } : {}),
      ...(text ? { text } : {}),
      ...(ended ? { ended } : {}),
    };
  }

  /** What a Session last said, read from its Trace for `driver`. */
  private async latestAnswerOf(
    target: SessionRow,
    driver: string,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    let cursor: MessageCursor | null = null;
    let text: string | undefined;
    do {
      if (signal?.aborted) break;
      if (
        !this.deps.access?.canAccess(driver, target.projectId) ||
        !this.deps.sessions.findById(target.sessionId)
      )
        throw new Error("The subagent Session is unavailable.");
      const page: MessagesPageResult | undefined = await this.deps.traces?.readMessagesPage?.(
        target.projectId,
        target.agentId,
        target.sessionId,
        cursor ? { kind: "before", cursor, limit: 4 } : { kind: "tail", limit: 1 },
      );
      const answer = page?.messages.findLast(
        (record) =>
          record.type === "model_msg" &&
          !record.origin?.length &&
          "type" in record.payload &&
          record.payload.type === "text" &&
          record.payload.role === "assistant",
      );
      if (answer && "type" in answer.payload && answer.payload.type === "text")
        text = answer.payload.text;
      cursor = page?.before ? decodeCursor(page.before) : null;
    } while (text === undefined && cursor);
    return text;
  }

  /** The end of a round that outlives the access that started it. */
  private followRound(
    round: HostedRound,
    target: SessionRow,
    driver: string,
  ): Promise<HostedRoundEnd | null> {
    // Whose access has ended meanwhile reads nothing of that Project any more.
    return round.ended.then((end) =>
      this.deps.access?.canAccess(driver, target.projectId) ? end : null,
    );
  }

  /**
   * The entry-lifetime approval callback: the registry, the per-decision approval-mode
   * re-read, and the SSE escalation are all entry-scoped, so one instance serves every run
   * of the entry and the children's session-lifetime fallback sink alike.
   *
   * This is also where the one cross-cutting approval override lives — wrapping the callback
   * handed to `Session.run` rather than teaching the engine anything: an organization's
   * sessions run with nobody watching, so a call their approval mode would hand to a person
   * is denied here instead of waiting for an answer that is never coming (see `unattended`
   * in approvals.ts). The marker is the row's durable `client = "org"` stamp — desk, ticket
   * and the sub-sessions that inherit it — read per decision, so a row the reconcile pass
   * stamps later is covered from its next decision on. The same holds for an `ask` hit, so
   * an organization's Session never gets a `gh pr merge` through: nobody can say yes.
   */
  private entryApprove(entry: RuntimeEntry): ApproveFn {
    return makeApprove({
      // Re-reads approval_mode from the DB on every decision (a PATCH takes effect immediately).
      getMode: ({ origin }) => {
        const mode = this.deps.sessions.findById(entry.sessionId)?.approvalMode ?? "always-ask";
        // A subagent made stricter than the Session it works for is that inside its run too.
        const child = origin?.length ? this.deps.sessions.findById(origin.at(-1)!) : null;
        return child === null ? mode : stricterMode(mode, child.approvalMode);
      },
      toolPermission: (name) => entry.session.toolPermission(name),
      registry: entry.approvals,
      unattended: () => this.deps.sessions.findById(entry.sessionId)?.client === "org",
      workspace: () => this.deps.sessions.findById(entry.sessionId)?.workspace,
      publishRequest: (pending) =>
        this.publishQuestion(entry.sessionId, "approval_request", pending),
    });
  }

  /**
   * The list of a Session's open questions. It outlives the runtime it was made for (see
   * ensureEntry), so it holds the Session's ids and no entry, which would keep that runtime.
   */
  private newApprovals(projectId: string, sessionId: string): ApprovalRegistry {
    const approvals: ApprovalRegistry = new ApprovalRegistry(
      () => this.publishApprovals(projectId, sessionId, approvals.size),
      (question) => this.publishQuestion(sessionId, "approval_closed", question),
    );
    return approvals;
  }

  /**
   * Tells the Session's pages that a call waits for a person, or that a question ended without
   * an answer. A subagent's goes to its own page too, where it is the Session's own call.
   */
  private publishQuestion(
    sessionId: string,
    type: "approval_request" | "approval_closed",
    question: PendingApproval,
  ): void {
    const event = ({
      id,
      toolCall,
      origin,
      reason,
      outside,
    }: PendingApproval): SessionServerEvent =>
      type === "approval_request"
        ? {
            type,
            id,
            toolCall,
            ...(origin !== undefined ? { origin } : {}),
            ...(reason !== undefined ? { reason } : {}),
            ...(outside !== undefined ? { outside } : {}),
          }
        : {
            type,
            id,
            toolCallId: toolCall.payload.tool_call_id,
            ...(origin !== undefined ? { origin } : {}),
          };
    this.deps.channels.get(sessionId).publish(event(question), "server_event");
    const child = stripApprovalOrigin(question);
    if (child) {
      this.deps.channels.get(child.childSessionId).publish(event(child.pending), "server_event");
    }
  }

  /** Publishes one live background-subagent message and records its usage (fire-and-forget; the child's own Trace is the durable record). */
  private forwardBackgroundMessage(sessionId: string, msg: AmspRecord): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    // A child producing messages IS session activity: without this stamp the idle sweep
    // measures only the launching task, and a long background run ages into eviction.
    entry.lastActivityMs = Date.now();
    this.deps.channels.get(entry.sessionId).publish(msg);
    this.publishChildStreamMessage(entry, msg);
    const ctx: UsageContext = {
      projectId: entry.projectId,
      agentId: entry.agentId,
      sessionId: entry.sessionId,
      provider: entry.provider,
      modelId: entry.modelId,
    };
    void this.deps.recorder.record(ctx, msg).catch((err: unknown) => {
      this.log(`[usage] Insert failed: ${err instanceof Error ? err.message : String(err)}`);
      this.deps.errors?.record({ source: "usage", err, ctx, code: "usage_insert_failed" });
    });
  }

  /**
   * Bumps one Agent's config generation so every runtime built before it is discarded on
   * its next idle access and re-resumed via the loader (history is preserved through the
   * Trace). What warrants it is a Session-fixed fact changing under the runtime — the
   * Project's credentials (see invalidateProjectRuntimes). Agent State changes never do:
   * core reads them into the next model context itself. A Task already in flight is neither
   * aborted nor hot-swapped: it keeps the values it started with, and its entry is rebuilt
   * on the first access after it returns to idle (see ensureEntry).
   */
  invalidateAgentRuntimes(projectId: string, agentId: string): void {
    const key = agentKey(projectId, agentId);
    this.agentGenerations.set(key, this.generationOf(projectId, agentId) + 1);
  }

  /**
   * After a Project's models/credentials change: invalidate every cached runtime in this
   * Project, so the next Task re-resumes with the new api_key / base_url. Same
   * effective-value semantics as invalidateAgentRuntimes — no hot swap into a Task already
   * in flight. Iterating the active table is complete here, not a shortcut: the generation
   * map only matters for runtimes that are already cached, and an Agent with no cached
   * entry builds fresh through the loader anyway.
   */
  invalidateProjectRuntimes(projectId: string): void {
    const agentIds = new Set<string>();
    for (const e of this.entries.values()) {
      if (e.projectId === projectId) agentIds.add(e.agentId);
    }
    for (const agentId of agentIds) this.invalidateAgentRuntimes(projectId, agentId);
  }

  /**
   * The same invalidation for a model change written to the Project config file by anyone
   * else — the CLI, a hand edit, another process on this data root. Called before a runtime
   * is built or reused; one stat while the file is unchanged. Only the model keys are
   * compared, by content: a rename or a chat-defaults edit must not rebuild runtimes, and a
   * fresh mtime re-reads the file without meaning it changed. A Project's first look only
   * records — there is nothing to compare it with.
   */
  async noticeModelConfigEdit(projectId: string): Promise<void> {
    // An unreadable file is the load's to report.
    const table = await this.deps.projectConfig?.readRaw(projectId).catch(() => undefined);
    const seen = this.modelConfigSeen.get(projectId);
    if (table === undefined || table === seen?.table) return;
    let cfg: ProjectConfig;
    try {
      cfg = projectConfigFromTable(projectId, table);
    } catch {
      return;
    }
    const models = modelConfigFingerprint(cfg);
    this.modelConfigSeen.set(projectId, { table, models });
    if (seen !== undefined && seen.models !== models) this.invalidateProjectRuntimes(projectId);
  }

  /**
   * Records a Project config snapshot already read during Session create/restore and invalidates
   * live runtimes if model settings changed, without performing a second disk read.
   */
  noticeModelConfigSnapshot(projectId: string, cfg: ProjectConfig): void {
    const models = modelConfigFingerprint(cfg);
    const seen = this.modelConfigSeen.get(projectId);
    if (seen !== undefined && seen.models === models) return;
    this.modelConfigSeen.set(projectId, { table: undefined, models });
    if (seen !== undefined) this.invalidateProjectRuntimes(projectId);
  }

  // —— Task / compaction drive ——

  /**
   * Cheap, lock-free rehearsal of the 409/503 conditions startTask checks, throwing exactly the
   * same HttpErrors. **Advisory only**: it neither takes the Session lock nor loads an entry, so
   * a session that isn't in the active table reads as acceptable and a status change racing this
   * call is not caught — the authoritative check is still the one inside startTask.
   *
   * It exists so a caller that has irreversible work to do first (POST /tasks writes the
   * message's file attachments to disk) can find out about the ordinary "a Task is already
   * running" rejection before doing it, instead of undoing it afterwards.
   */
  assertCanAcceptTask(
    sessionId: string,
    opts?: { queueIfBusy?: boolean; interrupt?: boolean; steerIfBusy?: boolean },
  ): void {
    this.assertOpen();
    this.assertAgentNotDeleting(sessionId);
    this.assertSessionNotDeleting(sessionId);
    const entry = this.entries.get(sessionId);
    if (!opts?.queueIfBusy && !opts?.interrupt && !opts?.steerIfBusy) {
      if (entry) {
        this.assertIdle(entry);
      } else if (this.isHostedChildRunning(sessionId)) {
        throw new HttpError(
          409,
          "task_in_progress",
          "This Session already has a Task in progress.",
        );
      }
    }
  }

  /**
   * Run a metadata operation at an idle Session boundary under the same mutex as Task and
   * compaction starts. Session fork uses this to snapshot an append-only Trace without a Task
   * beginning between its status check and final read. An uncached Session is idle by definition;
   * unlike startTask this path deliberately does not load a heavyweight runtime.
   */
  async atIdleBoundary<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      const entry = this.entries.get(sessionId);
      if (entry) this.assertIdle(entry);
      else if (this.isHostedChildRunning(sessionId)) {
        throw new HttpError(
          409,
          "task_in_progress",
          "This Session already has a Task in progress.",
        );
      }
      return operation();
    });
  }

  /**
   * Start a Task: get-or-load → 409
   * mutual-exclusion check → publish the input messages first → drive run in the
   * background. Returns the current actual session_id (the new id after self-heal).
   * With `queueIfBusy`, a busy session (running/compacting) enqueues the input as a
   * follow-up instead of 409: it auto-starts as an ordinary next task once the session
   * returns to idle (`queued: true` in the result; see startQueuedFollowUp).
   * `opts.recall` is that queued message's original
   * content — optional, because only the HTTP route knows the parts of it the input does
   * not carry (the pre-attachment text and where each file landed on disk); every other
   * caller's store is read off the input, so a queued follow-up is recallable and shows
   * its content whichever path queued it.
   *
   * With `interrupt`, a busy session aborts its run and the input waits at the head of the
   * queue instead (see enqueueInterrupt). So does an idle one whose queue has not drained yet,
   * so that the interrupt cannot overtake an earlier one still waiting to start.
   *
   * With `steerIfBusy`, a running Task takes the input as steering, exactly as `steer` gives it
   * (`steered: true`; `recall` is then the steering message's content). A compaction has no
   * Task to steer, and a run already settling no longer takes steering (core refuses it): both
   * queue the input as `queueIfBusy` does. Decided here, under the lock, so one request does
   * whatever the Session's state calls for.
   *
   * `promptHooks` names the composer's switches (prompt-hooks.ts): their contexts join the input
   * behind the user's message once it is known to start, queue or interrupt — a steered input
   * takes none, as steering consults no `user_prompt` hook. `recall` stays the user's own.
   */
  async startTask(
    sessionId: string,
    input: AmspRecord[],
    opts?: {
      queueIfBusy?: boolean;
      interrupt?: boolean;
      steerIfBusy?: boolean;
      recall?: RecallStore;
      promptHooks?: readonly string[];
      /** Whose message it is, where that person drives no run by it: a message to a subagent. */
      sender?: string;
      /**
       * The signed-in person sending it: the driver of the run it starts — now, or when it leaves
       * the queue (RuntimeEntry.runDriver). Absent for everything nobody signed in sent: the local
       * API token, schedules without a creator, the Agent API, company mode, the bridge.
       */
      driver?: string;
      /** The message's own name, the same when it is sent again: its recall handle (see holdsMessage). */
      messageId?: string;
    },
    /**
     * Throws once the sender has given the message up (http/given-up.ts). Asked under the lock,
     * right before the input is taken: waiting for the lock, loading the Session and the
     * switches' hooks can each take longer than the sender waited. Not one of `opts`: those are
     * data, which the interfaces that read this method compare.
     */
    assertWanted?: () => void,
  ): Promise<{ sessionId: string; queued: boolean; steered?: boolean }> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      assertWanted?.();
      const hostedOwner = !this.entries.has(sessionId)
        ? this.runningChildOwner(sessionId)
        : undefined;
      if (hostedOwner) {
        if (opts?.steerIfBusy) {
          const outcome = await hostedOwner.runtime.sendToBackgroundSubagent?.(sessionId, input);
          if (outcome === "steered" || outcome === "started") {
            hostedOwner.entry.lastActivityMs = Date.now();
            return {
              sessionId,
              queued: false,
              ...(outcome === "steered" ? { steered: true } : {}),
            };
          }
        }
        if (!opts?.queueIfBusy && !opts?.interrupt && !opts?.steerIfBusy) {
          throw new HttpError(
            409,
            "task_in_progress",
            "This Session already has a Task in progress.",
          );
        }
      }
      const entry = await this.ensureEntry(sessionId);
      // Neither started nor queued on a runtime stranded on a model it cannot reach.
      assertNotStranded(entry);
      assertWanted?.();
      // The original content goes with the message, so a recall can hand it back, and so the
      // queued line shows what is waiting (see recallFollowUp). Callers that know more than the
      // input carries pass their own; the rest get it read off the input.
      const message = {
        id: opts?.messageId ?? randomUUID(),
        input,
        recall: opts?.recall ?? recallStoreOf(input),
      };
      const sender = opts?.sender ?? opts?.driver;
      if (
        opts?.steerIfBusy &&
        entry.status === "running" &&
        this.steerRunning(entry, message, opts.driver, sender)
      ) {
        return { sessionId: entry.sessionId, queued: false, steered: true };
      }
      // A person's message opens a fresh chain for company mode's hop accounting, whether the
      // Task starts now or waits in the queue (see SessionManagerDeps.onHumanInput).
      if (isHumanInput(input)) this.deps.onHumanInput?.(sessionId);
      // Each branch below adds the switches' contexts once it is known to take the input;
      // without a switch nothing is awaited, so a plain Task starts exactly as it always did.
      const hooks = opts?.promptHooks ?? [];
      const stillWanted = (full: AmspRecord[]): AmspRecord[] => {
        assertWanted?.();
        return full;
      };
      const hostedRunning = this.isHostedChildRunning(entry.sessionId);
      if (
        opts?.interrupt &&
        (entry.status !== "idle" || hostedRunning || entry.followUps.length > 0)
      ) {
        this.assertQueueRoom(entry);
        const withHooks = stillWanted(
          hooks.length > 0 ? await withPromptHooks(entry.session, input, hooks) : input,
        );
        this.keepQueued(entry, message, sender);
        this.enqueueInterrupt(entry, {
          ...message,
          input: withHooks,
          ...(opts.driver !== undefined ? { driver: opts.driver } : {}),
        });
        return { sessionId: entry.sessionId, queued: true };
      }
      if (
        (entry.status !== "idle" || hostedRunning || entry.queuedModel) &&
        (opts?.queueIfBusy || opts?.steerIfBusy)
      ) {
        this.assertQueueRoom(entry);
        const withHooks = stillWanted(
          hooks.length > 0 ? await withPromptHooks(entry.session, input, hooks) : input,
        );
        this.keepQueued(entry, message, sender);
        entry.followUps.push({
          ...message,
          input: withHooks,
          // Who queued it drives the run it becomes, not the run in progress now.
          ...(opts.driver !== undefined ? { driver: opts.driver } : {}),
        });
        entry.lastActivityMs = Date.now();
        // Re-publish the current state so subscribers pick up the new queued count (the
        // input itself is published when the follow-up actually starts).
        this.publishState(entry, this.statusOf(entry.sessionId));
        return { sessionId: entry.sessionId, queued: true };
      }
      this.assertIdle(entry);
      const withHooks = stillWanted(
        hooks.length > 0 ? await withPromptHooks(entry.session, input, hooks) : input,
      );
      // A run can take its time until its first request (an MCP server that is slow to connect).
      // Until it has recorded the message, the row is all that a server that dies leaves of it.
      this.keepQueued(entry, message, sender, "now");
      this.launchTask(entry, withHooks, opts?.driver ?? null);
      return { sessionId: entry.sessionId, queued: false };
    });
  }

  /**
   * Retry a failed or stopped run (`POST /retry`): a Task started with EMPTY input, so core
   * sends the input of the turn that did not finish — held as carry-over since the run ended
   * `fatal`, gave up reconnecting or was stopped by the user, with whatever the model had
   * already written — and nothing else. No user message is published or recorded, and with no
   * Prompt there is no user_prompt consult. Gated like startTask (busy is the same 409) but
   * never queued, and refused with 409 `nothing_to_retry` when nothing is held — the user's
   * next message already resent that input, or no run was cut short — since the run would end
   * at once and the client would watch a Task start and stop with nothing sent. Not a person's
   * input for company mode's hop accounting: the turn it resends was counted, or not, when
   * it was first sent.
   */
  async retryTask(sessionId: string, driver?: string): Promise<{ sessionId: string }> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      const entry = await this.ensureEntry(sessionId);
      this.assertIdle(entry);
      if (!entry.session.hasPendingInput?.()) {
        throw new HttpError(
          409,
          "nothing_to_retry",
          "There is nothing to retry: the unfinished turn's input has already been sent.",
        );
      }
      this.launchTask(entry, [], driver ?? null);
      return { sessionId: entry.sessionId };
    });
  }

  /**
   * Start a goal run: like startTask, but the goal plugin composes the input and its stop
   * hook drives every later round inside this one `session.run` call — so the Session
   * stays `running` for the whole goal (every round), the existing abort endpoint
   * interrupts the entire loop and schedules queue behind it as usual. The plugin's
   * `user_prompt` hook (hooks run in core and nowhere else — `Session.runUserPromptHook`)
   * writes the Session's goal file and answers the round-1 protocol message; it runs under
   * the session lock AFTER the idle check, since it overwrites the goal file a running goal
   * is reading. An Agent without the goal plugin's hook package is refused with the route's
   * 409 before the Session is even loaded (goal-plugin.ts); a loaded Session whose hook
   * answers null is the same 409, and an empty answer a 500. Round inputs
   * are yielded by core and published like any streamed message; progress additionally goes
   * out as goal_* server events (the run state itself is the goal file the plugin maintains).
   */
  async startGoal(
    sessionId: string,
    args: {
      /** The user's own message(s) exactly as submitted — text and images, no wrapping. */
      messages: AmspRecord[];
      /** The user's own objective text (leading marker blocks stripped): what the plugin records, the goal_started event and the title material. */
      objective: string;
      budget: number;
      /** The signed-in person who set it. The goal itself runs for nobody. */
      sender?: string;
      /** See startTask. */
      messageId?: string;
    },
    /** As startTask's; asked before the start hook runs and after it. */
    assertWanted?: () => void,
    /**
     * Removes the goal file of a start hook that ran for nothing: the stop hook would take the
     * Session's next Task for a round of that goal.
     */
    takeBack?: () => Promise<void>,
  ): Promise<{ sessionId: string }> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      await this.assertGoalPluginInstalled(sessionId);
      const entry = await this.ensureEntry(sessionId);
      assertNotStranded(entry);
      this.assertIdle(entry);
      assertWanted?.();
      const objective = args.objective;
      // A start hook that fails (its script errs or times out, or the sandbox refuses to run
      // it) is a refusal naming its reason, with no Task submitted — not an internal error.
      const started = await entry.session
        .runUserPromptHook?.("goal", objective, { budget: args.budget })
        .catch((err: unknown) => {
          if (err instanceof HttpError) throw err;
          const reason = err instanceof Error ? err.message : String(err);
          throw new HttpError(
            409,
            "goal_start_failed",
            `Goal mode could not start: the goal plugin's start hook failed (${reason}).`,
          );
        });
      if (!started) throw goalPluginNotInstalled();
      if (!started.context) {
        throw new HttpError(
          500,
          "goal_start_failed",
          "The goal plugin's user_prompt hook gave no round-1 context.",
        );
      }
      const messages = await this.withSavedAudio(entry, args.messages);
      try {
        assertWanted?.();
      } catch (err) {
        await takeBack?.();
        throw err;
      }
      // Round 1 is the user's own message(s) followed by the hook's expansion context stamped
      // as harness-injected (the protocol text points back at the user message as the
      // objective). Later rounds are the stop hook's continues, which core stamps the same way.
      const input = [...messages, userText(started.context, "harness")];
      // As in startTask. It comes back as the words it was written in, not as a goal.
      const message = {
        id: args.messageId ?? randomUUID(),
        input: args.messages,
        recall: { ...recallStoreOf(args.messages), text: args.objective },
      };
      this.keepQueued(entry, message, args.sender, "now");
      const ac = new AbortController();
      // A goal drives itself round after round: it runs for nobody (RuntimeEntry.runDriver).
      entry.runDriver = null;
      entry.status = "running";
      entry.abort = ac;
      entry.lastActivityMs = Date.now();
      // Round-1 input: same echo + pendingInputs hold as launchTask. Core never yields
      // a run's own initial input (only the stop hook's later injections), so without the
      // echo the round-1 messages reach only the Trace — a page already subscribed (a
      // second goal on the session) would not see the user's message or the protocol
      // message until a reload. Append + bootstrap reset for the same abort-mid-bootstrap
      // reasons as launchTask.
      entry.pendingInputs = [...entry.pendingInputs, ...input];
      entry.pendingBootstrap = [];
      this.publishState(entry, "running");
      const approve = this.entryApprove(entry);
      this.publishEvent(entry, {
        type: "goal_started",
        sessionId: entry.sessionId,
        objective,
        budget: args.budget,
      });
      const gen = this.goalStream(entry, {
        input,
        budget: args.budget,
        approve,
        signal: ac.signal,
      });
      // The objective doubles as the title material (same role as a task's input text).
      entry.running = this.drive(entry, gen, { userExcerpt: objective, echo: () => input });
      return { sessionId: entry.sessionId };
    });
  }

  /**
   * Taps a goal run's stream for `drive`: round boundaries become goal_round events —
   * round 1 from the seeded input (core never yields a run's initial input, so it is
   * counted here, from what startGoal echoes), later rounds from the stop-hook continues
   * core yields, each announced by the hook's `continue` event; a harness-stamped input
   * nothing announced is another package's user_prompt context riding behind the
   * objective, not a round — and the goal hook's `stop` event becomes the
   * goal_finished server event. `used` is what the hook last recorded in its event's
   * `output` — the same number its budget check used — so the UI never shows a different
   * figure. A stream that ends without the hook's terminal event (a cut-off run, an
   * infrastructure failure) closes as `aborted`.
   */
  private async *goalStream(
    entry: RuntimeEntry,
    args: {
      input: AmspRecord[];
      budget: number;
      approve: ApproveFn;
      signal: AbortSignal;
    },
  ): AsyncGenerator<AmspRecord> {
    const gen = entry.session.run(args.input, {
      approve: args.approve,
      signal: args.signal,
    });
    let round = 0;
    let used = 0;
    let finished = false;
    // Round 1's boundary is the seeded input itself: it never comes back out of `gen`.
    for (const msg of args.input) {
      if (isHookInput(msg)) {
        round++;
        this.publishEvent(entry, {
          type: "goal_round",
          sessionId: entry.sessionId,
          round,
          used,
          budget: args.budget,
        });
      }
    }
    // Set by a stop hook's `continue` event, spent by the input that follows it.
    let continued = false;
    try {
      for await (const msg of gen) {
        if (isHookContinue(msg)) continued = true;
        if (continued && isHookInput(msg)) {
          continued = false;
          round++;
          this.publishEvent(entry, {
            type: "goal_round",
            sessionId: entry.sessionId,
            round,
            used,
            budget: args.budget,
          });
        }
        const progress = goalProgressOf(msg);
        if (progress) used = progress.tokensUsed;
        const outcome = goalOutcomeOf(msg);
        if (outcome) {
          finished = true;
          this.publishEvent(entry, {
            type: "goal_finished",
            sessionId: entry.sessionId,
            outcome: outcome.outcome,
            rounds: outcome.rounds,
            used: outcome.tokensUsed,
          });
        }
        yield msg;
      }
      if (!finished) this.finishAborted(entry, round, used);
    } catch (err) {
      // Core throws only on infrastructure failures: close the goal
      // as aborted, then let drive's defensive catch record the error. Guarded on
      // `finished`: a throw after the terminal event must not publish a contradicting event.
      if (!finished) this.finishAborted(entry, round, used);
      throw err;
    }
  }

  /** Closes a goal as aborted for the UI (stream cut off / infrastructure failure). */
  private finishAborted(entry: RuntimeEntry, round: number, used: number): void {
    this.publishEvent(entry, {
      type: "goal_finished",
      sessionId: entry.sessionId,
      outcome: "aborted",
      rounds: round,
      used,
    });
  }

  /**
   * Shared task launch (fresh tasks, auto-started follow-ups and retries): flips to running
   * and drives the run, which echoes the input. Caller holds the session lock and has verified
   * idle. A retry's input is empty: nothing is echoed or held, and drive gets no title
   * material — the turn it resends already offered its text when it was first sent.
   *
   * `driver` is the signed-in person who started this run, null for a run nobody started; it
   * holds until the run ends (drive's finally) or someone else steers it (steerRunning).
   */
  private launchTask(entry: RuntimeEntry, input: AmspRecord[], driver: string | null = null): void {
    // Every Task starts here — a retry, a queued follow-up, a background notice's delivery.
    assertNotStranded(entry);
    const ac = new AbortController();
    entry.runDriver = driver;
    entry.status = "running";
    entry.abort = ac;
    entry.lastActivityMs = Date.now();
    // The input messages are echoed by drive, right behind the run's first task_begin (see
    // InputEcho; the Trace is persisted by the SDK, in that order). The same envelopes are
    // held as pendingInputs so GET /messages can serve them before the engine's Trace write
    // catches up (delayed by the first run's MCP connect). APPEND, don't replace: inputs
    // of a run aborted mid-bootstrap are still held (nothing reached the Trace; core
    // carries them into this run) and must stay served until this run persists them.
    // The previous attempt's bootstrap records are dropped instead — this run streams
    // its own connect phase, and a stale aborted pair would render as an extra row.
    entry.pendingInputs = [...entry.pendingInputs, ...input];
    entry.pendingBootstrap = [];
    this.publishState(entry, "running");

    const approve = this.entryApprove(entry);
    const opts = { approve, signal: ac.signal };
    let echo = input;
    const gen = input.some(isUserAudioRecord)
      ? this.runWithSavedAudio(entry, input, opts, (saved) => (echo = saved))
      : entry.session.run(input, opts);
    // This call's input user text is the whole title source: drive persists its first
    // words as the immediate fallback and hands it to the LLM as the generation material
    // (user input only — generation never waits for model output; a switch's context from
    // prompt-hooks.ts is the harness's text, not the user's).
    const userExcerpt = input
      .filter(isPlainText("user"))
      .filter((m) => m.payload.sender !== "harness")
      .map((m) => m.payload.text)
      .join("\n");
    entry.running = this.drive(entry, gen, { userExcerpt, echo: () => echo });
  }

  /**
   * The input with its audio clips saved to the scratchpad ahead of the run, so that the echo and
   * the held input are the message as the Trace will have it — a text that names the saved files,
   * which is what the Web App draws — and carry no bytes. When they cannot be saved the run gets
   * the input as it came, and reports the failure itself.
   */
  private async withSavedAudio(entry: RuntimeEntry, input: AmspRecord[]): Promise<AmspRecord[]> {
    if (!input.some(isUserAudioRecord)) return input;
    try {
      return (await entry.session.saveAudioInput?.(input)) ?? input;
    } catch (err) {
      this.log(`[audio] ${entry.sessionId} not saved ahead of its run: ${String(err)}`);
      return input;
    }
  }

  /** A run whose input carries audio clips (see withSavedAudio); `saved` hears what is echoed. */
  private async *runWithSavedAudio(
    entry: RuntimeEntry,
    input: AmspRecord[],
    opts: { approve: ApproveFn; signal: AbortSignal },
    saved: (input: AmspRecord[]) => void,
  ): AsyncGenerator<AmspRecord> {
    const recorded = await this.withSavedAudio(entry, input);
    if (recorded !== input) {
      const own = new Set(input);
      entry.pendingInputs = [...entry.pendingInputs.filter((m) => !own.has(m)), ...recorded];
      saved(recorded);
    }
    yield* entry.session.run(recorded, opts);
  }

  /**
   * Auto-start of queued follow-ups: called from drive's finally whenever a Task or
   * compaction finishes (abort included — follow-ups are future tasks the user queued, so
   * an abort of the current run does not discard them). Re-validates everything under the
   * session lock (another task may have snuck in, the server may be shutting down, the
   * session may be getting deleted) and launches exactly one queued input — the next
   * finish picks up the one after, keeping order and one-at-a-time semantics.
   */
  private async startQueuedFollowUp(sessionId: string): Promise<void> {
    try {
      await this.withLock(sessionId, async () => {
        if (this.closed || this.deletingSessions.has(sessionId)) return;
        const row = this.deps.sessions.findById(sessionId);
        if (row && this.deletingAgents.has(agentKey(row.projectId, row.agentId))) return;
        const entry = this.entries.get(sessionId);
        if (!entry || entry.status !== "idle") return;
        const waiting = entry.queuedModel;
        const first = entry.followUps[0];
        if (waiting && !first?.interrupt && (!first || !waiting.after.has(first.id))) {
          delete entry.queuedModel;
          try {
            const result = await this.switchUnderLock(entry, waiting.target);
            if (!result.switched) return; // The handoff will resume this same drain.
          } catch (err) {
            this.recordModelSwitchFailure(entry, waiting.target);
            this.deps.errors?.record({
              source: "session",
              code: "session_switch_failed",
              err,
              ctx: {
                projectId: entry.projectId,
                agentId: entry.agentId,
                sessionId,
              },
            });
            this.log(
              `[session] Deferred model switch failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
          this.publishState(entry, "idle");
        }
        const next = entry.followUps.shift();
        if (next) {
          this.giveToRun(entry, next.id, this.now().toISOString());
          this.launchTask(entry, next.input, next.driver ?? null);
        } else void this.state.current?.startBackgroundNoticeTask(sessionId);
      });
    } catch (err) {
      this.log(`[followup] auto-start failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Manually compact the context: 409 if already running; compaction output also flows into the SSE channel. */
  async startCompact(sessionId: string): Promise<{ sessionId: string }> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      const entry = await this.ensureEntry(sessionId);
      assertNotStranded(entry);
      this.assertIdle(entry);
      // When there's nothing to compact, core's compact() yields no messages at all: we
      // can't just return 202 and walk away, or the frontend would wait forever for a
      // compaction banner that never comes (this is exactly the "/compact does nothing
      // after an interrupt" complaint). Reject explicitly, and **say why** clearly —
      // "just compacted" and "haven't talked yet" share the same internal state
      // (sessionTurns === 0), but are two completely different messages to the user:
      // telling someone who just compacted that there's "no completed conversation turn
      // yet" tells them nothing.
      const why = entry.session.compactability();
      if (why !== "ok") throw compactUnavailable(why);
      const ac = new AbortController();
      entry.status = "compacting";
      entry.abort = ac;
      entry.lastActivityMs = Date.now();
      this.publishState(entry, "compacting");
      // The compaction's tool rounds are approved like a Task's calls: under always-ask a
      // hand-off file write waits for the user's click, as any write would.
      const gen = entry.session.compact({ approve: this.entryApprove(entry), signal: ac.signal });
      entry.running = this.drive(entry, gen);
      return { sessionId: entry.sessionId };
    });
  }

  /**
   * Switches the Session's model in place (`POST /switch-model`) — core `Session.switchModel`,
   * gated like a compaction (open, not deleting, idle). Core decides everything before its
   * first event, so the head of its stream is pulled here, under the lock, and tells the three
   * outcomes apart:
   *
   * - it throws — a refusal, answered 409 with the code of its reason (see `switchRefusal`);
   * - it is already done — a Session that never ran has no context to close: core re-assembled
   *   its first context on the target, nothing streams, and the row carries the new pair by
   *   the time this returns (`switched: true`; the route answers with the fresh DTO);
   * - it yields — a driven run like a compaction (`switched: false`): status `compacting`,
   *   idle when it ends. The head is a compaction's begin, the first record of a bootstrap (a
   *   Session loaded from its Trace opens its context first), or — for a context with no
   *   completed turn, which streams no pair — the opener's first record.
   *
   * The switch is the entry's run from that pull on — it can be stopped, and a deletion or a
   * shutdown waits for it — while the entry only reads `compacting` once there is something
   * to stream, so a refusal never flickers a state.
   *
   * The entry and the row follow the runtime as the new context's `session_meta` passes
   * through the drive (see `drive`); a switch that does not complete streams no meta and
   * leaves them where they were. Usage: a drive bills to the model it started on, so the
   * switch's compaction request goes to the model that served it and the next run to the new
   * one.
   *
   * A Session not in memory is loaded the ordinary way first, so a refusal of the target is
   * core's, as for any loaded Session. Only one the ordinary load refuses — its model can no
   * longer be reached — is loaded for this switch alone (`SessionLoader.load`'s `switchTo`):
   * with a Trace it is resumed anyway, since core then hands its history over by Trace path
   * rather than ask that model for a summary; without one it is rebuilt on the target, and the
   * load is the whole switch (200, or the target's 409). Such a runtime runs nothing on the
   * model it cannot reach (`RuntimeEntry.stranded`), and one the switch did not move is not
   * kept: the next access loads it the ordinary way and meets the ordinary refusal.
   */
  async startSwitch(
    sessionId: string,
    ref: ModelRefDto,
    whenIdle = false,
  ): Promise<{ sessionId: string; switched: boolean }> {
    return this.withLock(sessionId, async () => {
      this.assertOpen();
      this.assertAgentNotDeleting(sessionId);
      this.assertSessionNotDeleting(sessionId);
      const active = this.entries.get(sessionId);
      if (whenIdle && active && (active.status !== "idle" || active.queuedModel)) {
        const nextModel = active.switchingModel ?? active;
        if (matchesModel(nextModel, ref)) {
          // An issued handoff runs to completion. Cancel only the choice waiting behind it.
          delete active.queuedModel;
        } else {
          if (!active.session.switchModel) {
            throw new HttpError(
              409,
              "model_unavailable",
              "Switching the model is not available for this Session.",
            );
          }
          try {
            await active.session.validateSwitchTarget?.(ref);
          } catch (err) {
            throw switchRefusal(err, ref);
          }
          active.queuedModel = {
            target: ref,
            after: active.queuedModel?.after ?? new Set(active.followUps.map((item) => item.id)),
          };
        }
        this.clearModelSwitchFailure(sessionId);
        this.publishState(active, active.status);
        // The active run can finish while the target's credentials are being checked.
        if (active.status === "idle" && active.queuedModel) {
          void this.state.current?.startQueuedFollowUp(sessionId);
        }
        return { sessionId, switched: !this.pendingModel(sessionId) };
      }
      const held = active ?? this.deps.sessions.findById(sessionId);
      if (held && matchesModel(held, ref)) {
        if (whenIdle) {
          this.clearModelSwitchFailure(sessionId);
          return { sessionId, switched: true };
        }
        throw new HttpError(
          409,
          "same_model",
          `This Session already runs on ${ref.provider} / ${ref.modelId}.`,
        );
      }
      const entry = await this.ensureEntry(sessionId, { switchTo: ref });
      this.assertIdle(entry);
      return this.switchUnderLock(entry, ref);
    });
  }

  private async switchUnderLock(
    entry: RuntimeEntry,
    ref: ModelRefDto,
  ): Promise<{ sessionId: string; switched: boolean }> {
    const from = { provider: entry.provider, modelId: entry.modelId };
    if (from.provider === ref.provider && from.modelId === ref.modelId) {
      // The load rebuilt a Session that left no Trace on the target: switched already.
      this.clearModelSwitchFailure(entry.sessionId);
      return { sessionId: entry.sessionId, switched: true };
    }
    if (!entry.session.switchModel) {
      throw new HttpError(
        409,
        "model_unavailable",
        "Switching the model is not available for this Session.",
      );
    }
    // A runtime loaded for this switch alone that the switch did not move is dropped once
    // nothing holds it: the next access loads it the ordinary way. One it replaced that still
    // works or has a report nobody has read is the Session's own again, as before the switch.
    const dropUnmoved = (): void => {
      if (!entry.stranded || this.entries.get(entry.sessionId) !== entry) return;
      if (entry.status !== "idle" || entry.running !== null || entry.followUps.length > 0) return;
      const unmoved = entry.session;
      const before = [...(entry.retired ?? [])].findLast(([, cleanup]) => cleanup === null)?.[0];
      if (before) {
        entry.retired?.delete(before);
        entry.session = before;
        entry.generation = OUTDATED;
        delete entry.stranded;
        this.publishBackgroundTasks(entry.sessionId);
        void this.state.current?.startBackgroundNoticeTask(entry.sessionId);
      } else this.entries.delete(entry.sessionId);
      this.release(entry, unmoved);
    };
    const ac = new AbortController();
    const gen = entry.session.switchModel({
      ...ref,
      approve: this.entryApprove(entry),
      signal: ac.signal,
    });
    const head = gen.next();
    const settled = (): void => {
      delete entry.switchingModel;
      entry.abort = null;
      entry.running = null;
    };
    // One promise for the whole switch — the pull, then the drive behind it — so whoever
    // waits for this entry's run to end waits for both.
    entry.abort = ac;
    entry.switchingModel = ref;
    entry.running = head.then((first) => {
      this.clearModelSwitchFailure(entry.sessionId);
      if (first.done) return settled();
      entry.status = "compacting";
      this.publishState(entry, "compacting");
      const stream = resumeSwitch(first.value, gen, () => {
        if (!ac.signal.aborted && !matchesModel(entry, ref)) {
          this.recordModelSwitchFailure(entry, ref);
        }
      });
      return this.drive(entry, stream).then(dropUnmoved);
    }, settled);
    let first: IteratorResult<AmspRecord, StopReason>;
    try {
      first = await head;
    } catch (err) {
      settled();
      dropUnmoved();
      throw switchRefusal(err, ref);
    }
    entry.lastActivityMs = Date.now();
    if (!first.done) return { sessionId: entry.sessionId, switched: false };
    this.syncEntryModel(entry);
    return { sessionId: entry.sessionId, switched: true };
  }

  /** Who is told when a Session's model moves (see `onModelChanged`). */
  private readonly modelListeners = new Set<(sessionId: string, model: ModelRefDto) => void>();

  /**
   * Subscribes to a Session's model moving: an in-session switch completing, or a row brought
   * back in step with its Trace when the Session loads. The listener runs once the entry and
   * the row carry the new pair. Returns the unsubscribe. Company mode listens: an employee's
   * model is its desk Session's.
   */
  onModelChanged(listener: (sessionId: string, model: ModelRefDto) => void): () => void {
    this.modelListeners.add(listener);
    return () => void this.modelListeners.delete(listener);
  }

  /**
   * Moves the entry — and the row it caches into — to the model the runtime reports itself on,
   * when that differs: the pair the next drive attributes usage to, and the one
   * `GET /sessions/:id` describes. A runtime that reports none (test fakes) leaves the entry
   * alone. The row write is guarded like the other bookkeeping writes (see `touchRow`): a
   * switch must not be stranded mid-drive by a closed DB handle, and the entry is right either
   * way. The same holds for whoever listens: a listener that throws is recorded, not rethrown.
   */
  private syncEntryModel(entry: RuntimeEntry): void {
    const model = runtimeModelOf(entry.session);
    if (!model) return;
    if (entry.provider === model.provider && entry.modelId === model.modelId) return;
    entry.provider = model.provider;
    entry.modelId = model.modelId;
    // Off the model it could not reach, a runtime loaded for a switch alone is an ordinary one.
    delete entry.stranded;
    const ctx = { projectId: entry.projectId, agentId: entry.agentId, sessionId: entry.sessionId };
    try {
      this.deps.sessions.updateModel(entry.sessionId, model.provider, model.modelId);
      // A switch re-pins a level the new model does not list to the one it runs as (core
      // Session.switchModel); the row follows, so the picker shows what is sent. A row that
      // never held a level keeps none.
      const level = entry.session.thinkingLevel;
      const stored = this.deps.sessions.findById(entry.sessionId)?.thinkingLevel;
      if (stored && level !== undefined && level !== stored) {
        this.deps.sessions.updateThinkingLevel(entry.sessionId, level);
      }
    } catch (err) {
      this.log(
        `[session] model bookkeeping failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.deps.errors?.record({
        source: "session",
        err,
        ctx,
        code: "session_model_update_failed",
      });
    }
    for (const listener of this.modelListeners) {
      try {
        listener(entry.sessionId, model);
      } catch (err) {
        this.deps.errors?.record({
          source: "session",
          err,
          ctx,
          code: "session_model_listener_failed",
        });
      }
    }
  }

  /**
   * Submit an approval decision; returns false if the pending approval doesn't exist (already
   * decided/unknown). `id` names the question. An answer without it is taken only while one single
   * question was ever asked under this `tool_call_id`, else refused (409): its giver may have
   * seen the other question, and an answer must not run a call that nobody allowed.
   */
  decideApproval(
    sessionId: string,
    toolCallId: string,
    decision: "allow" | "deny",
    id?: string,
  ): boolean {
    const open = this.questionsOf(sessionId).filter(
      ({ pending }) => pending.toolCall.payload.tool_call_id === toolCallId,
    );
    if (open.length === 0) return false;
    if (id === undefined && this.timesAsked(sessionId, toolCallId) > 1) {
      throw new HttpError(
        409,
        "approval_ambiguous",
        `Nothing was decided, and the question stays open: there was more than one question under "${toolCallId}", and this answer does not say which one it means. Reload the page, or update penguin, and answer again. A program sends the question's \`id\`, as the approvals list gives it.`,
      );
    }
    const question = open.find(({ pending }) => id === undefined || pending.id === id);
    return question?.registry.decide(toolCallId, decision, question.origin) ?? false;
  }

  /** How many questions one Session's page has seen under this `tool_call_id`, the ones that ended included. */
  private timesAsked(sessionId: string, toolCallId: string): number {
    return [...this.entries.values()].flatMap((entry) =>
      entry.approvals
        .askedUnder(toolCallId)
        .filter((origin) => entry.sessionId === sessionId || origin[0] === sessionId),
    ).length;
  }

  /**
   * The open questions of one Session, as its own page sees them (`pending`), each with where it
   * waits: its own runtime's registry, or its parent's when it runs as a subagent there.
   */
  private questionsOf(
    sessionId: string,
  ): { pending: PendingApproval; registry: Approvals; origin: string[] | undefined }[] {
    const own = this.entries.get(sessionId)?.approvals;
    const questions = (own?.list() ?? []).map((pending) => ({
      pending,
      registry: own!,
      origin: pending.origin,
    }));
    for (const { approvals } of this.entries.values()) {
      for (const pending of approvals.list()) {
        if (pending.origin?.[0] !== sessionId) continue;
        const stripped = stripApprovalOrigin(pending);
        if (stripped)
          questions.push({
            pending: stripped.pending,
            registry: approvals,
            origin: pending.origin,
          });
      }
    }
    return questions;
  }

  /**
   * Mid-run steering: forward the message to the running Session (core delivers it between
   * turns as a standalone `[user_steering]` user message followed by its images — no SSE
   * event of its own; the messages arrive through the stream the drive loop already
   * publishes). 409 when the Session isn't running a Task (idle / compacting / not loaded)
   * or the run finished in the race window — the caller falls back to submitting a normal
   * task, which carries the same text and images.
   *
   * `recall` is the queued message's original content: its summary (with a fresh id) is
   * mirrored on the entry and broadcast via `task_state` (and the SSE subscribe snapshot)
   * until the delivered `[user_steering]` message is observed on the stream — that is what
   * keeps the composer's "steering queued" hint, content included, alive across reloads —
   * and the content itself is what a recall (recallSteering) hands back to the composer.
   */
  steer(
    sessionId: string,
    input: AmspRecord[],
    recall: RecallStore,
    driver?: string,
    messageId?: string,
  ): void {
    const entry = this.entries.get(sessionId);
    const message = { id: messageId ?? randomUUID(), input, recall };
    if (entry && this.steerRunning(entry, message, driver)) {
      return;
    }
    const hostedOwner = this.runningChildOwner(sessionId);
    if (hostedOwner) {
      void hostedOwner.runtime.sendToBackgroundSubagent?.(sessionId, input);
      hostedOwner.entry.lastActivityMs = Date.now();
      return;
    }
    throw new HttpError(
      409,
      "not_running",
      "This Session has no Task in progress; send the message as a new task instead.",
    );
  }

  /**
   * Hands a message to the entry's running Task as steering and mirrors it (see `steer`); false,
   * with nothing changed, when there is no Task to take it — the Session is not running one, or
   * core refuses (no engine yet, or the run is settling).
   *
   * Steering never makes anyone the run's driver; a message from anyone but its driver (`driver`
   * is the signed-in sender, absent for the local token) leaves the run with no driver at all.
   */
  private steerRunning(
    entry: RuntimeEntry,
    message: { id: string; input: AmspRecord[]; recall: RecallStore },
    driver?: string,
    sender = driver,
  ): boolean {
    if (entry.status !== "running") return false;
    const { id, input, recall } = message;
    // Written down before core holds it: a write that fails refuses a message nobody has yet.
    this.keepQueued(entry, message, sender, WAITS_AS_STEERING);
    if (!entry.session.steer(input)) {
      this.updateQueued(id, "gone");
      return false;
    }
    if ((driver ?? null) !== (entry.runDriver ?? null)) entry.runDriver = null;
    entry.pendingSteering.push({
      info: waitingInfo(id, recall),
      input,
      recall,
      sender: sender ?? null,
    });
    entry.lastActivityMs = Date.now();
    this.publishState(entry, entry.status);
    return true;
  }

  /**
   * Recall an undelivered steering message (#287): withdraw it from core's queue and the
   * display mirror, re-broadcast state, and hand back its original content for the composer
   * to restore. 409 `not_pending` when the entry is no longer queued — already delivered to
   * the model (core's `unsteer` says so authoritatively; the mirror can lag behind delivery
   * until the `[user_steering]` message is observed on the stream), the run exited, or the
   * id is unknown — all the same outcome for the caller: nothing left to take back.
   *
   * A message its run never delivered is handed back the same way, whether that run ended in this
   * process or in one before it (see `returnedSteeringOf`), and to its sender only: for `by`,
   * anybody else, it is not there. Nothing else holds it from then on, so a composer reads it with
   * `returnedMessage` first.
   */
  recallSteering(sessionId: string, steerId: string, by?: string): RecallStore {
    const entry = this.entries.get(sessionId);
    if (entry) {
      const queued = entry.pendingSteering.findIndex((p) => p.info.id === steerId);
      if (queued >= 0) {
        const pending = entry.pendingSteering[queued]!;
        // Still queued on a live run: core decides, since the mirror can lag a delivery that
        // has not reached the stream yet.
        if (entry.session.unsteer?.(pending.input) ?? false) {
          entry.pendingSteering.splice(queued, 1);
          this.updateQueued(steerId, "gone");
          entry.lastActivityMs = Date.now();
          this.publishState(entry, entry.status);
          return pending.recall;
        }
      }
      // Handed back when the run exited without delivering it: core's queue is gone, so there
      // is nothing to unsteer and the mirror is the only authority left — it holds exactly
      // what the drained stream never showed as delivered (see RuntimeEntry.returnedSteering).
      const returned = entry.returnedSteering.findIndex(
        (p) => p.info.id === steerId && belongsTo(p, by),
      );
      if (returned >= 0) {
        const [taken] = entry.returnedSteering.splice(returned, 1);
        this.updateQueued(steerId, "gone");
        this.takers.delete(steerId);
        entry.lastActivityMs = Date.now();
        this.publishState(entry, entry.status);
        return taken!.recall;
      }
    } else {
      const left = this.leftBehind(sessionId).find(
        (p) => p.info.id === steerId && belongsTo(p, by),
      );
      if (left) {
        this.updateQueued(steerId, "gone");
        this.takers.delete(steerId);
        return left.recall;
      }
    }
    this.assertDecided(sessionId, steerId, by);
    throw new HttpError(
      409,
      "not_pending",
      "This steering message was already delivered to the model and can no longer be recalled.",
    );
  }

  /** Not "gone", which a page believes for good, of a message that the Trace could not be asked about: 503. */
  private assertDecided(sessionId: string, id: string, by: string | undefined): void {
    if (!this.undecided.has(id)) return;
    const row = this.queuedRows(sessionId).find((m) => m.id === id);
    if (row !== undefined && (row.sender === null || row.sender === by))
      throw new HttpError(503, "not_settled", "The conversation can't be read now. Try again.");
  }

  /**
   * What a message no run delivered says (`returnedSteeringOf`), left where it is; 409
   * `not_pending` when it is not there to be taken back by `by`, the signed-in person who asks.
   *
   * The same person may have the conversation open on several devices, and each of them asks. The
   * first `page` to do so has three minutes to put the message into its box and have it deleted, or
   * to read it again; to the others it answers 409 `being_taken`.
   */
  returnedMessage(sessionId: string, id: string, by?: string, page = ""): RecallStore {
    const returned = this.entries.get(sessionId)?.returnedSteering ?? this.leftBehind(sessionId);
    const message = returned.find((p) => p.info.id === id && belongsTo(p, by));
    if (message === undefined) {
      this.assertDecided(sessionId, id, by);
      throw new HttpError(409, "not_pending", "This message is no longer here to be taken back.");
    }
    const taker = this.takers.get(id);
    if (taker !== undefined && taker.page !== page && taker.until > Date.now())
      throw new HttpError(409, "being_taken", "Another page is taking this message back.");
    this.takers.set(id, { page, until: Date.now() + TAKING_MS });
    return message.recall;
  }

  /**
   * Recall a queued follow-up task (#287): remove it from the queue before it auto-starts,
   * re-broadcast state, and hand back its original content (plus the thinking level it was
   * queued with). Being in the queue is the whole condition — every queued entry carries a
   * recall store (see QueuedFollowUp.recall), so no queued message is ever refused. 409
   * `follow_up_started` when the id is not in the queue: it already auto-started, or the
   * runtime was released and took the queue with it. Its own code, distinct from steering's
   * `not_pending`, because the two mean different things to the user — a follow-up became a
   * task of its own, a steering message reached the model mid-run.
   */
  recallFollowUp(sessionId: string, followUpId: string): { recall: RecallStore } {
    const entry = this.entries.get(sessionId);
    const i = entry?.followUps.findIndex((f) => f.id === followUpId) ?? -1;
    const queued = i >= 0 ? entry!.followUps[i]! : undefined;
    if (!entry || !queued) {
      throw new HttpError(
        409,
        "follow_up_started",
        "This follow-up message already started and can no longer be recalled.",
      );
    }
    entry.followUps.splice(i, 1);
    this.updateQueued(followUpId, "gone");
    // Whoever sent it as a round is told.
    for (const round of this.hostedRounds) if (round.what.input === queued.input) round.cutShort();
    entry.lastActivityMs = Date.now();
    this.publishState(entry, entry.status);
    return { recall: queued.recall };
  }

  /**
   * Send one waiting message now (POST /interrupt): the queued follow-up `followUpId` names,
   * or the undelivered steering message `steerId` names, becomes an interrupt (see
   * enqueueInterrupt). A follow-up keeps its id, so it stays recallable by it; one that is an
   * interrupt already is left where it is. 409 `follow_up_started` when the follow-up is no
   * longer queued, 409 `not_pending` when the steering message already reached the model.
   */
  interruptQueued(sessionId: string, target: { followUpId: string } | { steerId: string }): void {
    const entry = this.entries.get(sessionId);
    if ("followUpId" in target) {
      const i = entry?.followUps.findIndex((f) => f.id === target.followUpId) ?? -1;
      if (!entry || i < 0) {
        throw new HttpError(
          409,
          "follow_up_started",
          "This follow-up message already started; there is nothing left to interrupt with.",
        );
      }
      if (entry.followUps[i]!.interrupt) return;
      const [queued] = entry.followUps.splice(i, 1);
      this.enqueueInterrupt(entry, queued!);
      return;
    }
    const i = entry?.pendingSteering.findIndex((p) => p.info.id === target.steerId) ?? -1;
    const pending = i >= 0 ? entry!.pendingSteering[i]! : undefined;
    if (entry && pending) this.assertQueueRoom(entry); // before core lets go of the message
    // Core decides, as for a recall: the mirror can lag a delivery the stream has not shown.
    if (!entry || !pending || !(entry.session.unsteer?.(pending.input) ?? false)) {
      throw new HttpError(
        409,
        "not_pending",
        "This steering message was already delivered to the model.",
      );
    }
    entry.pendingSteering.splice(i, 1);
    this.updateQueued(pending.info.id, { takenAt: null });
    this.enqueueInterrupt(entry, {
      id: pending.info.id,
      input: pending.input,
      recall: pending.recall,
    });
  }

  /**
   * The shared half of every interrupt: puts `item` at the head of the follow-up queue, behind
   * earlier interrupts and ahead of every ordinary follow-up, then aborts the run the way
   * POST /abort does. The drive's finally starts the head of the queue, and core sends the
   * abort's carry-over ahead of it, so the message lands right after the turn it cut. Steering
   * still undelivered meets the abort as it would meet a Stop: it goes back to the composer.
   */
  private enqueueInterrupt(entry: RuntimeEntry, item: QueuedFollowUp): void {
    const head = entry.followUps.findIndex((f) => !f.interrupt);
    entry.followUps.splice(head < 0 ? entry.followUps.length : head, 0, {
      ...item,
      interrupt: true,
    });
    entry.lastActivityMs = Date.now();
    this.publishState(entry, this.statusOf(entry.sessionId));
    if (entry.abort) {
      entry.approvals.denyMain();
      entry.abort.abort();
      return;
    }
    this.runningChildOwner(entry.sessionId)?.runtime.abortBackgroundSubagentRun?.(entry.sessionId);
  }

  /**
   * One cap for everything waiting in the queue, interrupts included (429 queue_full): see
   * FOLLOW_UP_QUEUE_LIMIT.
   */
  private assertQueueRoom(entry: RuntimeEntry): void {
    if (entry.followUps.length >= FOLLOW_UP_QUEUE_LIMIT) {
      throw new HttpError(
        429,
        "queue_full",
        `Session ${entry.sessionId} already has ${entry.followUps.length} queued follow-ups (cap ${FOLLOW_UP_QUEUE_LIMIT}); wait for the session to drain.`,
      );
    }
  }

  /**
   * "Retry now" on the reconnect countdown: skip the in-progress backoff wait and fire
   * the next retry immediately (the attempt counter is unchanged — the skipped wait does
   * not consume an extra attempt). Returns false as a benign no-op when the session has
   * no active runtime or no reconnect wait is in progress — timing races (the wait
   * elapsed right before the click) must not surface as errors. Mirrors the steer seam:
   * manager → RuntimeSession → core Session → engine.
   */
  retryNow(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    // Both running Tasks and compactions can be parked in a reconnect backoff.
    if (!entry || entry.status === "idle") return false;
    const skipped = entry.session.skipReconnectWait();
    if (skipped) entry.lastActivityMs = Date.now();
    return skipped;
  }

  /**
   * Interrupt the current Task/compaction: pending approvals converge to deny first,
   * then the AbortSignal fires. Returns false if nothing is in progress (the route
   * treats this as a 204 no-op).
   */
  abortTask(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    if (entry?.abort) {
      // Deny only the MAIN session's pending approvals: an approval blocks the run the user is
      // stopping. A subagent in the background survives the parent's stop, and so does its
      // question; one the run waits for is stopped with it and withdraws its own.
      entry.approvals.denyMain();
      entry.abort.abort();
      return true;
    }
    const hostedOwner = this.runningChildOwner(sessionId);
    return hostedOwner?.runtime.abortBackgroundSubagentRun?.(sessionId) ?? false;
  }

  /**
   * Background command processes of a LOADED session (empty when the entry is not in
   * the active table — a resumed entry starts with a fresh environment and can only
   * ever report an empty list, so nothing is resurrected just to answer a poll).
   */
  listProcesses(sessionId: string): BackgroundCommandInfo[] {
    const entry = this.entries.get(sessionId);
    if (entry) return entry.session.listBackgroundCommands?.() ?? [];
    const rootEntry = this.rootEntryForChild(sessionId);
    return rootEntry?.session.listSubagentBackgroundCommands?.(sessionId) ?? [];
  }

  /**
   * Refreshes the listen-port probes behind the process list's `serviceUrl` (core
   * `Session.probeBackgroundCommandServices`): called by the processes route before
   * listing, so the first fetch already carries probed URLs. Bounded by core's own probe
   * timeout and TTL; a session that isn't loaded has no processes to probe.
   */
  async probeProcessServices(sessionId: string): Promise<void> {
    await this.entries.get(sessionId)?.session.probeBackgroundCommandServices?.();
  }

  /**
   * Hands one EXECUTING tool call of a loaded session back as a background task (core
   * `Session.detachToolCall`): the call closes with a registry handle, its work keeps
   * running, and the turn carries on. An unloaded session has nothing executing, so it
   * answers "not_running" like an unknown id.
   */
  detachToolCall(sessionId: string, toolCallId: string): ToolDetachResult {
    const entry = this.entries.get(sessionId);
    if (entry) {
      const result = entry.session.detachToolCall?.(toolCallId) ?? "not_running";
      if (result === "detached") entry.lastActivityMs = Date.now();
      return result;
    }
    const rootEntry = this.rootEntryForChild(sessionId);
    if (!rootEntry) return "not_running";
    const result =
      rootEntry.session.detachSubagentToolCall?.(sessionId, toolCallId) ?? "not_running";
    if (result === "detached") rootEntry.lastActivityMs = Date.now();
    return result;
  }

  /**
   * The tool calls a LOADED session is executing right now (core `Session.listToolCalls`), for a
   * task monitor: what the Session is doing this instant. An unloaded session has nothing
   * executing — a resumed entry answers like an unknown id.
   */
  listToolCalls(sessionId: string): ToolCallListing[] {
    const entry = this.entries.get(sessionId);
    if (entry) return entry.session.listToolCalls?.() ?? [];
    const rootEntry = this.rootEntryForChild(sessionId);
    return rootEntry?.session.listSubagentToolCalls?.(sessionId) ?? [];
  }

  /** Kills one background command process of a loaded session; false when the session isn't loaded or the id is unknown. */
  killProcess(sessionId: string, processId: string): boolean {
    const entry = this.entries.get(sessionId);
    if (entry) {
      const killed = entry.session.killBackgroundCommand?.(processId) ?? false;
      if (killed) entry.lastActivityMs = Date.now();
      return killed;
    }
    const rootEntry = this.rootEntryForChild(sessionId);
    if (!rootEntry) return false;
    const killed = rootEntry.session.killSubagentBackgroundCommand?.(sessionId, processId) ?? false;
    if (killed) rootEntry.lastActivityMs = Date.now();
    return killed;
  }

  /**
   * Removes one EXITED background command entry from a loaded session's process list.
   * A running process is refused ("running") — stopping is killProcess's job, and a
   * bare removal must never surprise-signal a live process group. "not_found" covers
   * an unloaded session and an unknown id alike: the entry is gone either way. The
   * removal itself reuses the kill path — core's registry removal signals the (dead)
   * group defensively and drops the row, exactly like input_command's post-exit reap.
   * The only race, an entry observed running that exits before a retry, is benign:
   * the caller gets "running", refreshes, and sees the row exited on the next look.
   *
   * Note what leaves with the row: the registry entry owns the ManagedSession holding
   * that process's captured output, so after a removal input_command on the same
   * process_id answers "unknown process_id". Removal is a deliberate discard, not just
   * a list tidy-up — the Web App says so at the button and in the docs.
   */
  removeProcess(sessionId: string, processId: string): "removed" | "running" | "not_found" {
    const entry = this.entries.get(sessionId);
    if (entry) {
      const info = entry.session.listBackgroundCommands?.().find((p) => p.processId === processId);
      if (!info) return "not_found";
      if (info.running) return "running";
      const removed = entry.session.killBackgroundCommand?.(processId) ?? false;
      if (!removed) return "not_found";
      entry.lastActivityMs = Date.now();
      return "removed";
    }
    const rootEntry = this.rootEntryForChild(sessionId);
    if (!rootEntry) return "not_found";
    const info = rootEntry.session
      .listSubagentBackgroundCommands?.(sessionId)
      .find((p) => p.processId === processId);
    if (!info) return "not_found";
    if (info.running) return "running";
    const removed =
      rootEntry.session.killSubagentBackgroundCommand?.(sessionId, processId) ?? false;
    if (!removed) return "not_found";
    rootEntry.lastActivityMs = Date.now();
    return "removed";
  }

  /**
   * Disposes a just-removed entry's runtime — after its in-flight drive (if any)
   * settles, so interrupt cleanup never races a dying environment. Deleting a Session /
   * Agent / Project is the one intent that must also end the background processes the
   * conversation started (a dev server surviving its deleted conversation is
   * unreachable from every UI, running forever). Subagent children are not the drive's:
   * their rounds stop at once, or they go on sending requests while it settles. Resolves
   * once the drive and the children's cancellation writes are done.
   */
  private disposeRemoved(entry: RuntimeEntry, reason?: unknown): Promise<void> {
    // The rounds sent here, or to a subagent that only this runtime drives.
    for (const round of this.hostedRounds) {
      const to = round.what.sessionId;
      const held = () =>
        !round.queued() && this.entryStatusOf(to) === "idle" && this.childOwner(entry, to);
      if (to === entry.sessionId || held()) round.cutShort();
    }
    const runtimes = [entry.session, ...(entry.retired?.keys() ?? [])];
    const pending: Promise<void>[] = [];
    for (const runtime of runtimes) {
      const cleanup = entry.retired?.get(runtime);
      if (cleanup) {
        pending.push(cleanup);
        continue;
      }
      pending.push(
        ...this.endRuntime(runtime, runtime === entry.session ? entry.running : null, reason),
      );
    }
    return Promise.allSettled(pending).then((results) => {
      for (const [childSessionId, state] of [...this.hostedChildren]) {
        if (state.parentSessionId !== entry.sessionId) continue;
        this.liveTail.clear(childSessionId);
        if (state.publishedStatus !== "idle" && this.entryStatusOf(childSessionId) === "idle") {
          state.publishedStatus = "idle";
          this.publishHostedChildState(childSessionId, state, "idle");
        }
        this.hostedChildren.delete(childSessionId);
      }
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    });
  }

  /**
   * Ends one runtime: its subagent children's rounds stop at once, and its environment (MCP
   * server processes, the sandbox helper, background processes) is disposed once `drive`, an
   * in-flight run of it, settles. Returns the pending work, one Promise per step.
   */
  private endRuntime(
    runtime: RuntimeSession,
    drive: Promise<void> | null,
    reason?: unknown,
  ): Promise<void>[] {
    const pending: Promise<void>[] = [];
    if (runtime.disposeSubagents) {
      pending.push(runtime.disposeSubagents(reason));
    } else {
      for (const child of runtime.listBackgroundSubagents?.() ?? []) {
        runtime.abortBackgroundSubagentRun?.(child.sessionId);
      }
    }
    const dispose = () => runtime.dispose?.();
    pending.push(drive ? drive.then(dispose, dispose) : Promise.resolve(dispose()));
    return pending;
  }

  /**
   * Disposes a runtime the table let go of for a reason other than a deletion: idle eviction,
   * a reload that replaced it, a switch that did not move it, a load a deletion overtook.
   * Nobody waits on it, so a failure is logged; until it settles it is listed in `releasing`,
   * so a deletion or shutdown that begins meanwhile waits for it (see releasedFor) and the
   * Session counts as in use.
   */
  private release(
    owner: { sessionId: string; projectId: string; agentId: string },
    runtime: RuntimeSession,
  ): void {
    const released: ReleasingRuntime = {
      sessionId: owner.sessionId,
      projectId: owner.projectId,
      agentId: owner.agentId,
      done: Promise.resolve(),
    };
    released.done = Promise.resolve()
      .then(() => Promise.allSettled(this.endRuntime(runtime, null)))
      .then((results) => {
        for (const result of results) {
          if (result.status === "rejected") this.log(`Session cleanup failed: ${result.reason}`);
        }
      })
      .catch((error) => this.log(`Session cleanup failed: ${error}`))
      .finally(() => this.releasing.delete(released));
    this.releasing.add(released);
  }

  /** The disposals still running for released runtimes that `match` picks (see release). */
  private releasedFor(match: (released: ReleasingRuntime) => boolean): Promise<void>[] {
    return [...this.releasing].filter(match).map((released) => released.done);
  }

  /**
   * Before deleting a Project, converge all its active runs and clear them out of the
   * active table. Returns the drive and background-cleanup Promises of the affected entries: the
   * caller (deleteProject) should await them before removing the directory, so that
   * interrupt-cleanup Trace writes don't recreate the directory after deletion.
   */
  abortProject(projectId: string): Promise<void>[] {
    const runnings = this.releasedFor((released) => released.projectId === projectId);
    for (const [key, entry] of [...this.entries]) {
      if (entry.projectId !== projectId) continue;
      entry.approvals.denyAll();
      entry.abort?.abort();
      this.entries.delete(key);
      runnings.push(this.disposeRemoved(entry));
    }
    return runnings;
  }

  /**
   * Before deleting an Agent, converge all its active runs and clear them out of the
   * active table (same semantics as abortProject). Also marks this Agent as "being
   * deleted": new Tasks/compactions entering during the deletion process are always
   * rejected with 409 (assertAgentNotDeleting), closing the race window where a new
   * task recreates the directory and revives an already-deleted Agent between the
   * abortAgent snapshot and the directory removal. The caller must call
   * endAgentDeletion once deletion finishes (success or failure).
   */
  beginAgentDeletion(projectId: string, agentId: string): Promise<void>[] {
    this.deletingAgents.add(agentKey(projectId, agentId));
    const runnings = this.releasedFor(
      (released) => released.projectId === projectId && released.agentId === agentId,
    );
    for (const [key, entry] of [...this.entries]) {
      if (entry.projectId !== projectId || entry.agentId !== agentId) continue;
      entry.approvals.denyAll();
      entry.abort?.abort();
      this.entries.delete(key);
      runnings.push(this.disposeRemoved(entry));
    }
    return runnings;
  }

  endAgentDeletion(projectId: string, agentId: string): void {
    this.deletingAgents.delete(agentKey(projectId, agentId));
  }

  /**
   * Before deleting a single Session, converge its active run and clear it out of the
   * active table (same semantics as beginAgentDeletion). Also marks this Session as
   * "being deleted": new Tasks/compactions entering during the deletion process are
   * always rejected with 409 (assertSessionNotDeleting), closing the race window where
   * a new task recreates the entry and Trace file, reviving an already-deleted Session
   * between the abort snapshot and the file removal. The caller must call
   * endSessionDeletion once deletion finishes (success or failure). Returns the
   * drive and background-cleanup Promise: the caller should await it before deleting the Trace file,
   * so cleanup writes don't recreate the file.
   */
  beginSessionDeletion(sessionId: string): Promise<void>[] {
    this.deletingSessions.add(sessionId);
    const runnings = this.releasedFor((released) => released.sessionId === sessionId);
    const entry = this.entries.get(sessionId);
    if (!entry) return runnings;
    entry.approvals.denyAll();
    entry.abort?.abort();
    this.entries.delete(sessionId);
    return [...runnings, this.disposeRemoved(entry)];
  }

  endSessionDeletion(sessionId: string): void {
    this.deletingSessions.delete(sessionId);
  }

  /**
   * The hand-over's half of a swap: this generation stops working on the state and leaves
   * everything in it as it is — running Tasks keep running, pending approvals keep waiting —
   * for the next generation to take over (PRFC-0015). Only what is this instance's own stops:
   * the idle sweep, and the rows it still had to write, which the next generation reads from the
   * Traces. `shutdown` is the other ending, for a state nobody takes over.
   */
  detach(): void {
    clearInterval(this.sweepTimer);
    this.stopLooks();
    clearTimeout(this.refusedRowsTimer);
  }

  /** What a stop of this server would cut off right now (SessionActivity.workInProgress). */
  workInProgress(): WorkInProgress {
    const work: WorkInProgress = { chats: 0, messages: 0, commands: 0 };
    for (const entry of this.entries.values()) {
      const background = backgroundTaskCounts(entry.session);
      if (entry.status !== "idle" || background.subagents > 0) work.chats += 1;
      // Only a person's are kept for the composer (keepQueued). What switches add to one stands
      // behind the person's own record, so the first record tells whose it is.
      work.messages += [...entry.followUps, ...entry.pendingSteering].filter((m) =>
        isHumanInput(m.input.slice(0, 1)),
      ).length;
      work.commands += background.processes;
    }
    return work;
  }

  /** The Sessions with a Task in flight right now — what a swap parks, so that a successor that cannot take the state over knows which ones to start again. */
  runningSessionIds(): string[] {
    return [...this.entries.values()].filter((e) => e.status === "running").map((e) => e.sessionId);
  }

  /** Graceful shutdown: reject new tasks (503), interrupt all active runs, and wait for them to finish (default ≤5s). */
  async shutdown(timeoutMs = 5000): Promise<void> {
    this.closed = true;
    clearInterval(this.sweepTimer);
    this.stopLooks();
    this.writeOwed();
    clearTimeout(this.refusedRowsTimer);
    // A shutdown is no person's stop, and the senders end with it.
    for (const round of this.hostedRounds) round.drop();
    const pending = this.releasedFor(() => true);
    for (const entry of this.entries.values()) {
      entry.approvals.denyAll();
      // Every run stopped here stops for the shutdown, and its Trace says so
      // (`server_shutdown`). The children go first: a foreground child's call would
      // otherwise end it as the parent's abort lands, before the shutdown reason reaches it.
      const reason = serverShutdownAbortReason();
      // Suspend means the environment too: dispose kills the Session's remaining
      // background processes (a dev server the conversation started, etc.). Without
      // this, a hot swap orphans them — the OS process keeps running while the next
      // App's freshly resumed Session starts with an empty process list, so the stop
      // control has gone blind. Sequenced after the in-flight drive settles, the same
      // ordering disposeRemoved uses.
      pending.push(this.disposeRemoved(entry, reason));
      entry.abort?.abort(reason);
    }
    this.entries.clear();
    if (pending.length === 0) return;
    await Promise.race([
      Promise.allSettled(pending).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs).unref?.()),
    ]);
  }

  /**
   * Active-table idle eviction: removes entries that are idle (idle status, no pending
   * approvals, no in-flight drive) and have been inactive past the timeout, releasing
   * the core Session's full in-memory history. This is purely memory reclamation: the
   * next access re-resumes via the loader, so correctness is unaffected. Lock-table
   * entries are auto-cleaned by withLock once their chain drains (including leftover
   * entries under the old id after self-heal). `now` / `idleMs` are injectable for
   * tests and timers.
   */
  sweepIdle(now: number = Date.now(), idleMs: number = ENTRY_IDLE_MS): void {
    this.writeOwed();
    for (const [key, entry] of this.entries) {
      const retired = entry.retired;
      if (retired?.size) {
        for (const [runtime, cleanup] of retired) {
          if (
            cleanup ||
            hasBackgroundWork(runtime) ||
            runtime.hasPendingBackgroundNotices?.() ||
            runtime.unsavedTrace?.()
          )
            continue;
          // Keep the cleanup reachable by a deletion racing this sweep.
          retired.set(
            runtime,
            Promise.resolve()
              .then(() => runtime.dispose?.())
              .catch((error) => this.log(`Session cleanup failed: ${error}`))
              .finally(() => retired.delete(runtime)),
          );
        }
        continue;
      }
      if (entry.status !== "idle" || entry.approvals.size !== 0 || entry.running !== null) continue;
      if (entry.queuedModel || entry.followUps.length > 0) continue; // queued follow-ups must not be evicted with the entry
      // A live background process (e.g. a dev server the conversation started) pins the
      // entry: eviction would strand the process — a resumed entry starts with a fresh
      // environment, so the process list and its stop control would go blind while the
      // OS process kept running. Exited-but-listed processes don't pin anything.
      if (entry.session.listBackgroundCommands?.().some((p) => p.running)) continue;
      // A background subagent still working pins it for the same reason: a run_in_background
      // child outlives the call that launched it, and its completion report and live messages
      // are delivered through the very Session object eviction would drop.
      if (entry.session.hasRunningBackgroundSubagents?.()) continue;
      // Undelivered background completion notices pin the entry too: they live in the core
      // Session object, so evicting it would silently drop them.
      if (entry.session.hasPendingBackgroundNotices?.()) continue;
      // So does a Trace the disk refuses: the turns it lacks are in this runtime alone.
      if (entry.session.unsavedTrace?.()) continue;
      // An enabled messaging connection pins it for latency rather than correctness: the
      // Session is where a bot lives on this server, and the next chat message after a quiet
      // half hour would otherwise wait for a resume from the Trace (see keepLoaded).
      if (this.keptLoaded.has(key)) continue;
      if (now - entry.lastActivityMs <= idleMs) continue;
      for (const [childSessionId, state] of [...this.hostedChildren]) {
        if (state.parentSessionId !== entry.sessionId) continue;
        this.liveTail.clear(childSessionId);
        this.hostedChildren.delete(childSessionId);
      }
      this.entries.delete(key);
      // Its environment goes with it: the MCP server processes and the sandbox helper it
      // started would otherwise outlive it, and a resume starts its own.
      this.release(entry, entry.session);
    }
  }

  /**
   * Pins (`on`) or releases a Session's runtime entry against idle eviction (see sweepIdle).
   * The messaging bridge holds the pin for as long as a binding's connection is enabled: that
   * Session is where the bot lives on this server, and evicting it after half an hour of quiet
   * makes the next chat message wait for a resume from the Trace before anything else happens.
   *
   * It pins only what is loaded and loads nothing itself (preload does). A stale id pins
   * nothing: an entry a delete removed is gone from the table whatever this set says, and the
   * bridge releases the id when its connection goes.
   */
  keepLoaded(sessionId: string, on: boolean): void {
    if (on) this.keptLoaded.add(sessionId);
    else this.keptLoaded.delete(sessionId);
  }

  /**
   * Loads a Session's runtime into the active table ahead of its first Task, through the same
   * get-or-resume path that Task would take, so the first message after a messaging connection
   * comes up — an enable, a server restart — does not pay for a resume from the Trace on top of
   * everything else. Only the load: no run starts, and the core bootstrap (session metadata,
   * MCP connections) still happens on the first run. Under the Session lock, like startTask, so
   * a Task arriving mid-load waits for this load instead of starting a second one.
   *
   * A Session that is gone or being deleted, alone or with its Agent, resolves quietly: there is
   * nothing to warm and the caller has nothing to do about it. One that never ran is rebuilt
   * under its own id (see createCoreSessionLoader), so the binding that asked keeps its Session.
   * Any other load failure rejects; the first Task meets the same failure and reports it where a
   * person will see it.
   */
  async preload(sessionId: string): Promise<void> {
    await this.withLock(sessionId, async () => {
      if (this.closed || this.deletingSessions.has(sessionId)) return;
      const row = this.deps.sessions.findById(sessionId);
      if (!row || this.deletingAgents.has(agentKey(row.projectId, row.agentId))) return;
      try {
        await this.ensureEntry(sessionId);
      } catch (err) {
        // A delete that began while the runtime was loading: ensureEntry re-checks after it.
        if (
          err instanceof HttpError &&
          ["session_not_found", "session_deleting", "agent_deleting"].includes(err.code)
        ) {
          return;
        }
        throw err;
      }
    });
  }

  // —— Internal ——

  private assertOpen(): void {
    if (this.closed) {
      throw new HttpError(
        503,
        "shutting_down",
        "Server is shutting down; not accepting new Tasks.",
      );
    }
  }

  /** The Agent owning this Session is being deleted → 409 (guards against directory recreation inside the deletion race window). */
  private assertAgentNotDeleting(sessionId: string): void {
    const row = this.deps.sessions.findById(sessionId);
    if (row && this.deletingAgents.has(agentKey(row.projectId, row.agentId))) {
      throw new HttpError(
        409,
        "agent_deleting",
        "This Agent is being deleted; not accepting new Tasks.",
      );
    }
  }

  /** This Session is being deleted → 409 (guards against the entry/Trace being rebuilt and reviving it inside the deletion race window). */
  private assertSessionNotDeleting(sessionId: string): void {
    if (this.deletingSessions.has(sessionId)) {
      throw new HttpError(
        409,
        "session_deleting",
        "This Session is being deleted; not accepting new Tasks.",
      );
    }
  }

  private assertIdle(entry: RuntimeEntry): void {
    if (entry.status === "running" || this.isHostedChildRunning(entry.sessionId)) {
      throw new HttpError(409, "task_in_progress", "This Session already has a Task in progress.");
    }
    if (entry.status === "compacting" || entry.queuedModel) {
      throw new HttpError(
        409,
        "compacting",
        "This Session is compacting its context; not accepting new input.",
      );
    }
  }

  private generationOf(projectId: string, agentId: string): number {
    return this.agentGenerations.get(agentKey(projectId, agentId)) ?? 0;
  }

  private async refreshProviderCredentialIfNeeded(row: {
    projectId: string;
    agentId: string;
    provider: string;
  }): Promise<void> {
    const refreshed = await this.deps.modelScopeAuth?.ensureFresh({
      projectId: row.projectId,
      provider: row.provider,
    });
    if (refreshed?.changed) this.invalidateProjectRuntimes(row.projectId);
    // After the refresh: what it wrote to the file is then already this look's.
    await this.noticeModelConfigEdit(row.projectId);
  }

  /** startGoal's check before the load (goal-plugin.ts); an unknown id is left to ensureEntry's 404. */
  private async assertGoalPluginInstalled(sessionId: string): Promise<void> {
    const root = this.deps.root;
    if (root === undefined) return;
    const row = this.deps.sessions.findById(sessionId);
    if (row === null) return;
    if (!(await hasGoalHookPackage(root, row.projectId, row.agentId))) {
      throw goalPluginNotInstalled();
    }
  }

  /** get-or-resume-or-heal: use directly on an active-table hit; otherwise load via the loader, updating the index's primary key when it answers another id. */
  private async ensureEntry(
    sessionId: string,
    loadOpts?: { switchTo?: ModelRefDto },
  ): Promise<RuntimeEntry> {
    const existing = this.entries.get(sessionId);
    /** Background-task counts the discarded runtime last reported (see the publish below). */
    let discardedBackgroundTasks: SessionBackgroundTasks | undefined;
    if (existing) {
      await this.refreshProviderCredentialIfNeeded(existing);
      if (existing.generation === this.generationOf(existing.projectId, existing.agentId)) {
        return existing;
      }
      // Built before the last credential change: discard once idle and fall through to a
      // fresh load (resume re-reads the Project config). A busy entry is returned as-is — the
      // in-flight run keeps its values and assertIdle rejects the new Task anyway;
      // it is rebuilt on the first access after it finishes.
      if (
        existing.status !== "idle" ||
        existing.running !== null ||
        existing.queuedModel ||
        // What the disk refuses of it is in this runtime's memory alone.
        existing.session.unsavedTrace?.()
      ) {
        return existing;
      }
      // Keep the old runtime reachable if loading fails or deletion begins during the load.
      discardedBackgroundTasks = existing.backgroundTasks;
    }
    const notFound = (): HttpError =>
      new HttpError(404, "session_not_found", "Session does not exist or you do not have access.");
    const row = this.deps.sessions.findById(sessionId);
    if (!row) throw notFound();
    await this.withParent(row);
    await this.refreshProviderCredentialIfNeeded(row);
    // Captured before the (awaited) load: an invalidation racing with the load leaves
    // this entry stale, so the access after next rebuilds it with the new values.
    const generation = this.generationOf(row.projectId, row.agentId);
    // A switch first loads the Session the ordinary way; only a Session the ordinary load
    // refuses is loaded for the switch alone, and stays stranded on its model until it moves.
    const switchTo = loadOpts?.switchTo;
    // A Task a process exit left open in this Session's Trace, or in a child's, is closed before
    // the runtime resumes on it: the Trace then says the Task ended, so its running state, its
    // transcript and a recovered report all read it as interrupted (TraceService
    // .sealInterruptedTasks). Best-effort: a Trace that cannot be written still loads.
    await this.deps.traces?.sealInterruptedTasks?.(row).catch((err: unknown) => {
      this.log(
        `[session] open Tasks of ${row.sessionId} not closed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
    // Before anything runs on it: what the Trace holds from here on is this runtime's.
    await this.settleTaken(row.sessionId);
    let session: RuntimeSession;
    let refusal: HttpError | undefined;
    try {
      session = await this.deps.loader.load(row);
    } catch (err) {
      if (
        switchTo === undefined ||
        !(err instanceof HttpError) ||
        err.code === "agent_not_found" ||
        err.code === "invalid_agent_config"
      ) {
        throw err;
      }
      session = await this.deps.loader.load(row, { switchTo });
      refusal = err;
    }
    // The Session/Agent was marked for deletion while loading: discard the load result,
    // don't rebuild the entry (avoids reviving an orphaned Trace). A deletion can also begin
    // and end within one load: the row is the last word. Either way the runtime just loaded
    // belongs to nobody, so it is disposed before the refusal goes out.
    try {
      this.assertSessionNotDeleting(row.sessionId);
      this.assertAgentNotDeleting(row.sessionId);
    } catch (err) {
      this.release(row, session);
      throw err;
    }
    const current = this.deps.sessions.findById(row.sessionId);
    if (current === null) {
      this.release(row, session);
      throw notFound();
    }
    // A thinking-level PATCH that landed during the (awaited) load updated the row but found
    // no entry to assign, and the loader applied the snapshot's level: re-read the pin.
    const pin = current.thinkingLevel;
    if (pin && pin !== row.thinkingLevel) session.thinkingLevel = pin;
    let currentId = row.sessionId;
    if (session.sessionId !== row.sessionId) {
      // A loader that answers another session_id (the production loader keeps the row's,
      // see createCoreSessionLoader): update the index's primary key; the SSE channel and
      // pending state are naturally empty for it.
      this.deps.sessions.replaceId(row.sessionId, session.sessionId);
      currentId = session.sessionId;
    }
    const retired = existing?.retired ?? new Map<RuntimeSession, Promise<void> | null>();
    // The runtime this load replaces: kept while background work it owns still runs or has a
    // report nobody has read (see sweepIdle), disposed now otherwise. One idle eviction already
    // let go of is its own.
    if (
      existing &&
      (hasBackgroundWork(existing.session) || existing.session.hasPendingBackgroundNotices?.())
    )
      retired.set(existing.session, null);
    else if (existing && this.entries.get(sessionId) === existing) {
      this.release(existing, existing.session);
    }
    const entry: RuntimeEntry = {
      sessionId: currentId,
      ...(retired.size ? { retired } : {}),
      projectId: row.projectId,
      agentId: row.agentId,
      provider: row.provider,
      modelId: row.modelId,
      session,
      status: "idle",
      // The one a replaced runtime's subagents ask on: they may still work, and a question there
      // is the Session's to show and to answer.
      approvals: existing?.approvals ?? this.newApprovals(row.projectId, currentId),
      abort: null,
      running: null,
      generation,
      followUps: [],
      pendingInputs: [],
      pendingBootstrap: [],
      pendingSteering: [],
      returnedSteering: this.leftBehind(currentId),
      takenMessages: [],
      lastActivityMs: Date.now(),
      // Baselined on the DISCARDED runtime's counts when there was one: the replacement
      // resumes with empty registries, so a client that saw the old counts would keep its
      // background-task mark with no ping left to clear it. Publishing against that baseline
      // below reports whatever the fresh runtime actually owns — nothing, in every case the
      // discard path produces today.
      backgroundTasks: discardedBackgroundTasks ?? backgroundTaskCounts(session),
    };
    // The runtime's model is the truth the row caches: a Session that switched models and
    // crashed between the Trace write and the row update resumes (from the Trace) on the new
    // model, and the row is brought back in step here.
    this.syncEntryModel(entry);
    // Loaded for the switch alone and not on the target by now: stranded until it moves off.
    const onTarget = entry.provider === switchTo?.provider && entry.modelId === switchTo?.modelId;
    if (refusal && !onTarget) {
      entry.stranded = { status: refusal.status, code: refusal.code, message: refusal.message };
    }
    if (currentId !== sessionId) this.entries.delete(sessionId);
    this.entries.set(currentId, entry);
    this.registerNoticeListener(currentId, session);
    if (discardedBackgroundTasks !== undefined) this.publishBackgroundTasks(currentId);
    await this.recoverSubagentReports(entry, {
      projectId: row.projectId,
      agentId: row.agentId,
      sessionId: currentId,
      createdAt: current.createdAt,
    });
    return entry;
  }

  /**
   * Recovers the completion reports a freshly loaded runtime's background subagents owed it.
   * A report lives in runtime memory until it is delivered (and so written to the Trace): a
   * restart, or a runtime replaced while its queue was not yet drained, loses it, and the
   * parent would wait forever for a child that is no longer running. The parent's Trace says
   * which children it still believes running (TraceService.unsettledSubagents); the ones not
   * running anywhere in this process report how their last round ended by their own Traces,
   * through the ordinary notice queue. Delivery writes the notice, so a later load finds
   * nothing owed; a restart before delivery recomputes the same reports.
   */
  private async recoverSubagentReports(
    entry: RuntimeEntry,
    parent: { projectId: string; agentId: string; sessionId: string; createdAt: string },
  ): Promise<void> {
    if (!entry.session.recoverBackgroundNotices || !this.deps.traces?.unsettledSubagents) return;
    let unsettled: Awaited<ReturnType<Traces["unsettledSubagents"]>>;
    try {
      unsettled = await this.deps.traces.unsettledSubagents(parent);
    } catch (err) {
      this.log(
        `[background] subagent reports of ${parent.sessionId} not recovered: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
    if (unsettled.length === 0) return;
    // A child some runtime of this entry still holds — running, or settled with its report
    // still queued there — reports the ordinary way; so does one running in its own entry.
    const live = new Set(this.subagentsOf(entry.sessionId).map((child) => child.sessionId));
    for (const old of entry.retired?.keys() ?? []) {
      for (const child of old.listBackgroundSubagents?.() ?? []) live.add(child.sessionId);
    }
    const events = unsettled
      .filter(
        (child) => !live.has(child.sessionId) && this.entryStatusOf(child.sessionId) === "idle",
      )
      .map((child) => ({
        kind: "subagent" as const,
        id: child.handle,
        label: child.prompt,
        status: child.status,
        detail: child.detail,
        output: child.lastText,
      }));
    entry.session.recoverBackgroundNotices(events);
  }

  /**
   * Auto-start of queued background completion notices: called when core signals an
   * idle-session arrival, and from drive's finally for notices that raced a run's exit.
   * Revalidates under the session lock; only an idle entry launches, and only when the
   * queue is non-empty — a busy entry skips, because the running/queued task's engine
   * drains the same queue at its own boundaries (each notice is delivered exactly once).
   */
  private async startBackgroundNoticeTask(sessionId: string): Promise<void> {
    try {
      await this.withLock(sessionId, async () => {
        if (this.closed || this.deletingSessions.has(sessionId)) return;
        const row = this.deps.sessions.findById(sessionId);
        if (row && this.deletingAgents.has(agentKey(row.projectId, row.agentId))) return;
        const entry = this.entries.get(sessionId);
        if (!entry) {
          // The runtime entry left the active table between the signal and this lock —
          // the queued notices left with the released Session object. Say so instead of
          // dropping the report invisibly (the sweep pins entries with pending notices,
          // so this is a genuine anomaly worth a trace in the log).
          this.log(`[background] notice for ${sessionId} dropped: runtime entry not loaded`);
          return;
        }
        // Busy or queued-behind: not a loss — the running/next run's engine drains the
        // same notice queue at its own input-assembly boundaries. Nor on a runtime that runs
        // nothing: the switch it was loaded for asks again when it is over (dropUnmoved).
        if (entry.status !== "idle" || entry.queuedModel || entry.followUps.length > 0) return;
        if (entry.stranded) return;
        // A runtime a reload replaced keeps its own queue, which no engine drains any more.
        const input = [entry.session, ...(entry.retired?.keys() ?? [])].flatMap(
          (runtime) => runtime.takeBackgroundNotices?.() ?? [],
        );
        if (input.length === 0) return;
        this.launchTask(entry, input);
      });
    } catch (err) {
      this.log(
        `[background] notice task start failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Drive the output stream in the background: publish each message + persist usage +
   * persist LLM/tool errors; on completion (including errors) resets to idle and pushes
   * the status. `titleSource` is passed only for Task runs (compaction doesn't generate
   * a title): its user text drives automatic title generation at run start, and its `echo`
   * is the run's input, published right behind the run's first `task_begin` (see InputEcho).
   */
  private async drive(
    entry: RuntimeEntry,
    gen: AsyncGenerator<AmspRecord>,
    titleSource?: { userExcerpt: string; echo?: () => readonly AmspRecord[] },
  ): Promise<void> {
    // The run's log opens before anything of it is published: the input echo included, which
    // is the run's as much as what the generator yields. Every caller flips the status in the
    // same synchronous tick, so a history capture that reads the Session busy finds this log.
    this.liveTail.begin(entry.sessionId);
    const ctx: UsageContext = {
      projectId: entry.projectId,
      agentId: entry.agentId,
      sessionId: entry.sessionId,
      provider: entry.provider,
      modelId: entry.modelId,
    };
    // Title policy fires at run start, from the user input alone: the generator persists
    // the input's first words as an immediate fallback and issues the LLM replacement
    // request without waiting for any model output (maybeGenerate self-guards: manual
    // renames are final, one generation in flight per session).
    if (titleSource?.userExcerpt.trim()) {
      this.deps.titles?.maybeGenerate(ctx, entry.session, {
        fallbackText: titleSource.userExcerpt,
        material: { userText: titleSource.userExcerpt, assistantText: "" },
      });
    }
    // Every driven run (a Task, a compaction, or a whole goal loop — startGoal hands all of
    // its rounds to ONE drive) writes Trace lines: flip the row's has_trace cache here, the
    // single choke point, so listing can serve it from the DB without a directory walk (see
    // SessionService.listSessions). The same statement stamps last_active_at, so a run costs
    // one row write here and one more when it ends (see the finally) — never one per streamed
    // message; activity during the run (steering, approvals, queued follow-ups) rides on the
    // run-end stamp. Guarded: this runs BEFORE the try below, so an unexpected DB failure
    // (a closed handle after shutdown) would otherwise reject drive() with no finally to
    // reach — leaving the entry pinned "running" and every later Task 409ing for the
    // process's lifetime.
    this.touchRow(ctx, (repo, at) => {
      repo.markDriven(ctx.sessionId, at);
      this.touchChat(ctx.sessionId, at);
    });
    // LLM request failures and tool execution failures aren't expressed via throw (core
    // converges them into the message stream), so the try/catch below can't catch them:
    // the watcher inspects messages one by one and fishes them out for persistence
    // (subagent failures flow through this same stream too; see stream-error-watcher).
    const watcher = this.deps.errors
      ? new StreamErrorWatcher(this.deps.errors, {
          projectId: entry.projectId,
          agentId: entry.agentId,
          sessionId: entry.sessionId,
        })
      : null;
    // Subagent (origin) registration: as soon as session_meta arrives, the child Session
    // is persisted so it appears immediately in the sidebar (the frontend picks it up
    // when it refreshes the list at task completion). The title material is "the prompt
    // of the run_subagent call that spawned this subagent" — the subagent's user input
    // is never replayed onto the parent stream (ContextEngine writes the Trace but never
    // yields it), so we can't rely on the subagent's first user message; instead we use
    // the run_subagent tool_call arguments immediately preceding it on the parent stream
    // (depth limited to 1, spawned in order, so taking the most recent one suffices).
    /** Subagents registered during this run (keyed by session id); each gets its title generated at registration, from its spawning prompt alone. */
    const children = new Map<string, ChildSession>();
    // Unclaimed run_subagent prompts, queued in call order: a single round may spawn
    // multiple subagents in parallel, and a subagent's session_meta only carries the
    // session id (no tool_call_id), so pairing can only be approximated via FIFO (when
    // spawned in parallel and session_meta arrives out of order, two subagents' titles
    // may end up swapped — this only affects the displayed title). A call that will
    // never produce a subagent must be dequeued, or its prompt would be mismatched onto
    // the next subagent: this covers denied calls (approval_decision ≠ allow), and calls
    // that were approved but failed before spawning the subagent (e.g. agent_id doesn't
    // exist) — the latter is cleaned up when the parent-level tool_call_output settles;
    // if the call is still in the queue at that point, it never produced a session_meta.
    const subagentPrompts = new Map<string, string>();
    // Re-fetches the channel per publish, like the loop below (see the comment there), and
    // logs the echo in the run's records in the same tick. Read before the run's first step:
    // the generator has not started, so this is the state the run opens on.
    const echo = new InputEcho(
      titleSource?.echo ?? (() => []),
      (m) => {
        const published = this.deps.channels.get(entry.sessionId).publish(m);
        this.liveTail.observe(entry.sessionId, m, published);
      },
      entry.session.contextOpenPending?.() === true,
    );
    // Inside a main-session compaction span: its requests are not the run's first request (the
    // engine writes no run input ahead of them).
    let compacting = false;
    // A main-session session_update passed: the switch's Trace handoff that follows it is
    // streamed now but written only when the next context's file opens (see pendingBootstrap).
    let switched = false;
    let handedBack = false;
    try {
      for await (const msg of gen) {
        echo.before(msg);
        // A parent-level (no origin) run_subagent call: record its prompt for the child
        // session_meta that arrives later to use as its title.
        if (!msg.origin || msg.origin.length === 0) {
          const call = runSubagentCall(msg);
          if (call) subagentPrompts.set(call.toolCallId, call.prompt);
          const denied = deniedToolCallId(msg);
          if (denied) subagentPrompts.delete(denied);
          const settled = settledToolCallId(msg);
          if (settled) subagentPrompts.delete(settled);
          // Steering delivery: core emits exactly one `[user_steering]` user text per queued
          // entry, in queue order — shift the display mirror and re-broadcast so the
          // composer's "steering queued" hint retires the moment the message is on stream.
          if (entry.pendingSteering.length > 0 && isDeliveredSteering(msg)) {
            const delivered = entry.pendingSteering.shift()!;
            // Core writes the record to the Trace after this step, so until then the Trace
            // decides whether the message counts as sent (see settleQueued).
            this.giveToRun(entry, delivered.info.id, msg.timestamp);
            this.publishState(entry, entry.status);
          }
          // The main session's own session_meta is streamed whenever it is written: a Session's
          // first message, and the new context of a compaction or a model switch (when its file
          // opens, with the next message). The runtime is on that context's model by then: the
          // entry and the row follow it here, ahead of the publish below, so a client that
          // re-reads the Session on this record already finds the new model (a switch's moved
          // them already, at its session_update, and nothing moves again). The context's file is open too, its
          // records on it — so what the bootstrap held for GET /messages is in the Trace — and
          // what the context it replaced still held pending went with it.
          if (isSessionMeta(msg)) {
            this.syncEntryModel(entry);
            entry.pendingBootstrap = [];
          }
          // A completed model switch's record: the runtime is on the target by then, so the
          // entry and the row follow it here, at switch time — the next context's session_meta
          // comes only with the next message, written when its file opens.
          if (updatedModel(msg) !== undefined) {
            this.syncEntryModel(entry);
            switched = true;
          }
        } else if (isSessionMeta(msg)) {
          // Subagent registration is only a "side effect" — it must never interrupt the
          // main run flow on error: wrap the whole thing in a defensive try/catch.
          try {
            const child = this.registerChildSession(entry, msg, children);
            // Only a **direct** subagent (origin length 1) claims a queued parent-level
            // run_subagent prompt; deeper sessions are spawned by their own parent and
            // shouldn't consume from this queue.
            if (child && msg.origin!.length === 1) {
              const [pendingId] = subagentPrompts.keys();
              if (pendingId !== undefined) {
                child.prompt = subagentPrompts.get(pendingId) ?? "";
                subagentPrompts.delete(pendingId); // Consumed by this session_meta
              }
              // The subagent's title is generated right here at registration, from the
              // spawning prompt alone (its "user input") — never waiting for the
              // subagent's own output. It piggybacks a one-shot request on the parent
              // Session's bare LLM (the child Session object never leaves the SDK):
              // Session/Agent record the subagent (the title belongs to it), but the
              // model reference keeps ctx's parent-Session (provider, modelId) pair —
              // a subagent may switch models via run_subagent's model_id.
              if (child.prompt.trim()) {
                const title = () =>
                  this.deps.titles?.maybeGenerate(
                    { ...ctx, agentId: child.agentId, sessionId: child.sessionId },
                    entry.session,
                    {
                      fallbackText: child.prompt,
                      material: { userText: child.prompt, assistantText: "" },
                      notifyOn: entry.sessionId, // Notify the frontend via the parent Session's SSE channel
                    },
                  );
                // The title goes into the row, so it waits for it.
                const refused = this.refusedRows.get(child.sessionId);
                if (refused === undefined) title();
                else refused.after = title;
              }
            }
          } catch (err) {
            this.log(
              `[subagent] Failed to register child session: ${err instanceof Error ? err.message : String(err)}`,
            );
            this.deps.errors?.record({
              source: "subagent",
              err,
              ctx,
              code: "subagent_register_failed",
            });
          }
        }
        // Bootstrap records (first-run MCP connect + toolset): held for GET /messages
        // until the engine's deferred Trace write catches up (see pendingBootstrap).
        if (!msg.origin || msg.origin.length === 0) {
          const bt = (msg.payload as { type?: string }).type;
          if (bt === "mcp_connect_begin" || bt === "mcp_connect_end" || bt === "tool_list_ready") {
            entry.pendingBootstrap.push(msg);
          }
          // The handoff a switch opens the next context with lands in the Trace at that
          // file's head, with its first message: held until then like the opener's records, so
          // a reload before that message still folds it into the switch's marker.
          if (switched && bt === "text" && isInPlaceHandoff(msg, entry.sessionId)) {
            entry.pendingBootstrap.push(msg);
          }
          if (bt === "compaction_begin") compacting = true;
          else if (bt === "compaction_end") compacting = false;
          // First request of the run: the engine writes input → bootstrap records → tool
          // list to the Trace BEFORE issuing the request, so both holds are persisted by
          // now — end them here rather than at idle. Holding for the whole run would
          // outlive the messages endpoint's tail-window dedup: once the Task appends
          // more records than the window, the input would be judged "not yet in the
          // Trace" and served a second time at the end of history.
          if (bt === "request_begin" && !compacting) {
            entry.pendingInputs = [];
            entry.pendingBootstrap = [];
            this.forgetTaken(entry);
          }
        }
        // Re-fetch the channel before every publish (matches publishEvent): the channel
        // may have been recycled and recreated during a long wait on approval, and
        // holding a stale reference would send output to an orphaned, detached channel.
        const published = this.deps.channels.get(entry.sessionId).publish(msg);
        // Live-tail bookkeeping in the same synchronous tick as the publish: the messages
        // endpoint captures "channel cursor + open fragments + the run's records" between
        // two publishes, so the capture is always a consistent snapshot (see live-tail.ts).
        this.liveTail.observe(entry.sessionId, msg, published);
        if (msg.origin?.length) {
          this.publishChildStreamMessage(entry, msg);
        }
        echo.after(msg);
        watcher?.observe(msg);
        try {
          await this.deps.recorder.record(ctx, msg);
        } catch (err) {
          this.log(`[usage] Insert failed: ${err instanceof Error ? err.message : String(err)}`);
          this.deps.errors?.record({ source: "usage", err, ctx, code: "usage_insert_failed" });
        }
      }
    } catch (err) {
      // The SDK doesn't normally throw (errors are converged into the message stream);
      // this is a defensive record here to avoid crashing the runtime.
      this.log(
        `[session] Run failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      );
      this.deps.errors?.record({ source: "session", err, ctx, code: "session_run_failed" });
      handedBack = await this.returnUnrecorded(entry, titleSource?.echo?.() ?? []);
    } finally {
      // A stream that yielded nothing still echoes its input, ahead of the idle flip.
      echo.flush();
      // Wrap-up: persist any still-pending LLM failure and clear the tool-name cache (the watcher's state doesn't carry across runs).
      watcher?.close();
      // The run is over: no fragment will ever continue, so drop the live tail — the run's
      // log with it — before the idle flip (GET /messages stops attaching the open fragments,
      // and the run form's records read empty, the moment status reads idle).
      this.liveTail.clear(entry.sessionId);
      // The pending holds are NOT cleared here: a run aborted mid-bootstrap wrote nothing
      // to the Trace, so its held input (and the aborted connect pair) are the only copy
      // a reload can show until the next run carries the input forward and persists it.
      // Runs that issued a request already cleared them at their first request_begin.
      // Main approvals only: an origin-tagged approval belongs to a subagent child that
      // outlives this task — it stays pending for the user (see ApprovalRegistry.denyMain).
      entry.approvals.denyMain();
      entry.status = "idle";
      entry.abort = null;
      entry.running = null;
      entry.runDriver = null;
      delete entry.switchingModel;
      // The run is over, so core has discarded any undelivered steering (see ContextEngine's
      // steeringQueue). What is still in the mirror was therefore never delivered — entries
      // are shifted out as their `[user_steering]` message appears on the stream, and this
      // runs after that stream is drained — so hand it back to the user rather than dropping
      // it: the composer recalls it into its draft. Interrupting while a tool runs is the
      // ordinary way to get here, and the typed message must survive it. A server that is closing
      // hands nothing back: it would be some of what waits, to a page that is losing its line. The
      // next one finds all of it on the disk, in the order it was sent.
      for (const { info } of entry.pendingSteering) this.updateQueued(info.id, { takenAt: null });
      if (entry.pendingSteering.length > 0 && !this.closed) {
        entry.returnedSteering = [...entry.returnedSteering, ...entry.pendingSteering];
        entry.pendingSteering = [];
      }
      entry.lastActivityMs = Date.now();
      // Run-end stamp (see the run-start counterpart at the top of drive). Guarded like
      // every other write in this finally: what follows — the idle broadcast and the
      // auto-start of queued follow-ups (this is its only call site) — must not be
      // skippable by a DB failure, or SSE clients would sit on "running" forever with
      // their queue stranded. A no-op UPDATE when the row is already gone: deletion
      // normally awaits the drive first, so that only happens once its 5s wait times out.
      this.touchUsed(ctx);
      this.publishState(entry, "idle");
      // An open page was shown the message as sent: it reads the conversation again without it.
      if (handedBack) this.publishEvent(entry, { type: "resync_required", filled: true });
      // Queued follow-ups: whenever a run finishes (Task or compaction, abort included),
      // the next queued input auto-starts as an ordinary task. Fire-and-forget — it
      // revalidates under the session lock.
      if (entry.queuedModel || entry.followUps.length > 0)
        void this.state.current?.startQueuedFollowUp(entry.sessionId);
      // Background completion notices that raced this run's exit (arrived after its last
      // input-assembly boundary): start their delivery task now. No-op when a follow-up
      // just launched — that run's engine drains the same queue.
      else void this.state.current?.startBackgroundNoticeTask(entry.sessionId);
    }
  }

  /**
   * Register a subagent: persisted only when the origin message is session_meta
   * (agentId is derived from the agent_state path: `<…>/<agentId>/agent_state`).
   * **The title is left blank here** — the registration site in drive generates it
   * right away from the spawning prompt (fallback first words + LLM replacement), so
   * it never waits for the subagent's own output. Idempotent (children dedup +
   * insertOrIgnore); a subagent has its own Trace, so it's visible in both the list
   * and the trace view. On successful registration, the entry is put into `children`
   * and returned; a duplicate session_meta returns null.
   */
  private registerChildSession(
    entry: RuntimeEntry,
    msg: AmspRecord,
    children: Map<string, ChildSession>,
  ): ChildSession | null {
    if (!isSessionMeta(msg)) return null;
    const childSid = msg.origin![msg.origin!.length - 1]!;
    if (children.has(childSid)) return null;
    const p = msg.payload as SessionMetaPayload;
    const agentId = path.basename(path.dirname(p.agent_state));
    if (!agentId || agentId === "." || agentId === "..") return null;
    // The forwarded session_meta records the source where it is decided (core's spawn site
    // writes `subagent`); it is narrowed like any meta read back, so the registry holds what
    // the child's Trace head will answer after a restart. It goes into the in-process registry
    // only — the index row deliberately stores no source column.
    const source = normalizeSessionSource(p.source);
    this.deps.sources.set(childSid, source);
    const root = this.rootSessionOf(entry.sessionId);
    this.childRoots.set(childSid, root);
    const createdAt = this.now().toISOString();
    // A sub-session of an organization's Session is company mode's own as much as the desk
    // or ticket session that spawned it: it inherits the durable "org" stamp, which is the
    // only mark it can carry — the organization caches name desks and ticket sessions, never
    // what those spawn — and the one development mode's list leaves out. Every other parent
    // leaves the marker blank (read as web): the child was spawned by this server's run, not
    // opened through the CLI, whatever opened its parent.
    const parentClient = this.deps.sessions.findById(entry.sessionId)?.client;
    const parentSessionId = msg.origin!.at(-2) ?? entry.sessionId;
    // One its parent resumed, from before rows named the parent: known without a search.
    const known = this.deps.sessions.findById(childSid);
    const row: SessionRow = {
      sessionId: childSid,
      projectId: entry.projectId,
      agentId,
      provider: p.provider,
      modelId: p.model_id,
      workspace: p.workspace,
      // No mode of its own: it runs under its parent's (SessionRow.approvalMode), also when it
      // is resumed directly, copied, or asked what a Session it starts should run under.
      approvalMode: "allow-all",
      parentSessionId,
      // The root's policy at registration, so the child row stands on its own if it is ever
      // resumed directly; while registered it follows the root (see rootSessionOf).
      sandbox: this.deps.sessions.findById(root)?.sandbox ?? null,
      title: null,
      ...(parentClient === "org" ? { client: "org" as const } : {}),
      // Its Trace exists by construction.
      hasTrace: true,
      // A subagent's own runs are driven through the PARENT entry's drive, so nothing ever
      // stamps this row: it stays at its registration time (see SessionRow.lastActiveAt).
      lastActiveAt: createdAt,
      createdAt,
    };
    this.writeChildRow(childSid, entry.sessionId, () => {
      if (known && !known.parentSessionId)
        this.deps.sessions.updateParent(childSid, parentSessionId);
      this.deps.sessions.insertOrIgnore(row);
    });
    // Announce the child on the parent Session's channel. No list shows a subagent Session
    // (its parent's Agent panel opens it), so the Web App reads nothing from this; it stays
    // for any other reader of that channel.
    this.publishEvent(entry, {
      type: "session_created",
      projectId: entry.projectId,
      agentId,
      sessionId: childSid,
      source,
    });
    const child: ChildSession = {
      sessionId: childSid,
      agentId,
      prompt: "",
    };
    children.set(childSid, child);
    return child;
  }

  /**
   * Writes a subagent's row. What the database's disk refuses is written once it takes it: without
   * the row nobody could open the subagent or go on with it, though its Trace is complete.
   */
  private writeChildRow(childId: string, parentId: string, write: () => void): void {
    try {
      write();
    } catch (err) {
      if (!refusedByDisk(err)) throw err;
      this.log(`[subagent] ${childId} is registered once the disk takes it: ${String(err)}`);
      this.refusedRows.set(childId, { parentId, write });
      this.retryRefusedRows();
    }
  }

  private retryRefusedRows(): void {
    clearTimeout(this.refusedRowsTimer);
    if (this.closed || this.refusedRows.size === 0) return;
    this.refusedRowsTimer = setTimeout(() => {
      for (const [childId, { parentId, write, after }] of this.refusedRows) {
        // A parent on its way out takes its subagents along; one that stays after all is asked again.
        if (this.deletingSessions.has(parentId)) continue;
        try {
          if (this.deps.sessions.findById(parentId) !== null) {
            write();
            after?.();
          }
        } catch (err) {
          if (refusedByDisk(err)) continue;
          this.log(`[subagent] ${childId} was not registered: ${String(err)}`);
        }
        this.refusedRows.delete(childId);
      }
      this.retryRefusedRows();
    }, REFUSED_ROWS_RETRY_MS);
    this.refusedRowsTimer.unref?.();
  }

  /**
   * Stamps a Session as used now, and with a subagent the conversation it belongs to: what a
   * person does in either is activity of that conversation.
   */
  private touchUsed({ projectId, agentId, sessionId, provider, modelId }: UsageContext): void {
    this.touchRow({ projectId, agentId, sessionId, provider, modelId }, (repo, at) => {
      repo.touchLastActive(sessionId, at);
      this.touchChat(sessionId, at);
    });
  }

  private touchChat(sessionId: string, at: string): void {
    const chat = this.chatOf(sessionId);
    if (chat !== sessionId) this.deps.sessions.touchLastActive(chat, at);
  }

  /**
   * Runs one `sessions` row write for a driven run's bookkeeping (has_trace /
   * last_active_at), swallowing failures the same way the per-message `recorder.record`
   * call does: bookkeeping must never take down a run's lifecycle. The two call sites both
   * sit outside a covering try — the run-start write precedes drive's try block, the
   * run-end one lives in its finally — and the realistic failure (the DatabaseSync handle
   * closed by shutdown while a run outlived its drain window) throws ERR_INVALID_STATE.
   */
  private touchRow(ctx: UsageContext, write: (repo: SessionIndex, at: string) => void): void {
    try {
      write(this.deps.sessions, this.now().toISOString());
    } catch (err) {
      this.log(
        `[session] last-active bookkeeping failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.deps.errors?.record({ source: "session", err, ctx, code: "session_touch_failed" });
    }
  }

  private publishState(entry: RuntimeEntry, state: SessionStatus, quiescentAs?: boolean): void {
    // Every state flip also reports the queued follow-up count, the undelivered steering
    // mirror, and the live subagent children, so subscribers can render all three hints
    // without a dedicated event type. An idle flip also says whether the Session is
    // quiescent; `quiescentAs` stands in for the live read where it would see a change
    // half done (see the onSubagentState subscription).
    const subagents = this.subagentsOf(entry.sessionId);
    const meta = entry.session.metaMessage;
    const quiescent = state === "idle" ? (quiescentAs ?? this.quiescentNow(entry)) : undefined;
    if (quiescent === undefined) this.idleQuiescent.delete(entry);
    else this.idleQuiescent.set(entry, quiescent);
    this.quiescence.ping(entry.sessionId);
    this.publishEvent(entry, {
      type: "task_state",
      ...(meta && isSessionMeta(meta) ? { contextWindow: meta.payload.model_context_window } : {}),
      state,
      ...(quiescent !== undefined ? { quiescent } : {}),
      queued: entry.followUps.length,
      ...(entry.pendingSteering.length > 0
        ? { pendingSteering: entry.pendingSteering.map((p) => p.info) }
        : {}),
      ...(entry.returnedSteering.length > 0
        ? { returnedSteering: entry.returnedSteering.map((p) => p.info) }
        : {}),
      ...(entry.followUps.length > 0
        ? { pendingFollowUps: entry.followUps.map(followUpInfo) }
        : {}),
      ...(subagents.length > 0 ? { subagents } : {}),
    });
    this.syncHostedChildrenState(entry);
    // The same flip again, this time on the user channel and carrying the Session id: a tab
    // subscribes to the ONE conversation it has open, so the event above can never move any
    // other row's badge. Only the queued/steering hints stay session-scoped — they belong to
    // the composer of the conversation being watched, not to a list row.
    const notify = this.deps.notifyProjectUsers;
    if (!notify) return;
    let lastActiveAt: string;
    let hasTrace: boolean;
    try {
      // Read the stamp back rather than reconstruct it: the run-end flip is published right
      // after the write that stamps it (touchLastActive in drive's finally), so this is what a
      // list fetch would return right now and no clock of ours has to agree with the one that
      // wrote it.
      const row = this.deps.sessions.findById(entry.sessionId);
      if (!row) return; // Row already deleted: no list row left to light up.
      lastActiveAt = row.lastActiveAt;
      // A running Session has by definition started a Task, whatever the row cache says yet:
      // markDriven (which sets has_trace) runs inside drive(), and startTask has already
      // published the first "running" by then. Reporting the raw flag there would tell a client
      // the Session has never run at the exact moment it visibly is running — and a client that
      // believed it would draw the hourglass, then nothing at all once the run settled.
      hasTrace = row.hasTrace === true || state !== "idle";
    } catch {
      // Same failure touchRow guards against (DB handle closed by shutdown while a run
      // outlives its drain window). A list badge is never worth breaking a run's finally over.
      return;
    }
    notify(entry.projectId, {
      type: "session_state",
      sessionId: entry.sessionId,
      projectId: entry.projectId,
      state,
      lastActiveAt,
      hasTrace,
    });
  }

  private publishChildStreamMessage(entry: RuntimeEntry, msg: AmspRecord): void {
    const stripped = stripChildOrigin(msg);
    if (!stripped) return;
    const { childSessionId, record } = stripped;
    let state = this.hostedChildren.get(childSessionId);
    if (!state) {
      const running =
        this.runningChildOwner(childSessionId) !== undefined ||
        ((!record.origin || record.origin.length === 0) &&
          (record.payload as { type?: string }).type !== "task_end");
      state = {
        parentSessionId: entry.sessionId,
        publishedStatus: running ? "running" : "idle",
        taskOpen: false,
        awaitingFirstRequest: false,
        compacting: false,
        pendingInputs: [],
        pendingBootstrap: [],
      };
      this.hostedChildren.set(childSessionId, state);
      if (running && this.liveTail.run(childSessionId) === null) {
        this.liveTail.begin(childSessionId);
      }
    } else {
      state.parentSessionId = entry.sessionId;
    }

    if (!record.origin || record.origin.length === 0) {
      const pt = (record.payload as { type?: string }).type;
      if (isSessionMeta(record)) {
        state.contextWindow = record.payload.model_context_window;
      }
      if (pt === "task_begin") {
        state.taskOpen = true;
        state.awaitingFirstRequest = true;
        state.compacting = false;
        state.pendingBootstrap = [];
        if (this.liveTail.run(childSessionId) === null) {
          this.liveTail.begin(childSessionId);
        }
        if (state.publishedStatus !== "running" && this.entryStatusOf(childSessionId) === "idle") {
          state.publishedStatus = "running";
          this.publishHostedChildState(childSessionId, state, "running");
        }
      } else if (pt === "task_end") {
        state.taskOpen = false;
        state.awaitingFirstRequest = false;
        state.compacting = false;
      } else {
        if (
          state.awaitingFirstRequest &&
          record.type === "model_msg" &&
          (pt === "text" || pt === "image") &&
          (record.payload as { role?: string }).role === "user"
        ) {
          state.pendingInputs.push(record);
        }
        if (pt === "mcp_connect_begin" || pt === "mcp_connect_end" || pt === "tool_list_ready") {
          state.pendingBootstrap.push(record);
        }
        if (pt === "compaction_begin") state.compacting = true;
        else if (pt === "compaction_end") state.compacting = false;
        if (pt === "request_begin" && !state.compacting) {
          state.awaitingFirstRequest = false;
          state.pendingInputs = [];
          state.pendingBootstrap = [];
        }
      }
    }

    if (
      state.publishedStatus === "running" &&
      this.liveTail.run(childSessionId) === null &&
      ((record.origin && record.origin.length > 0) ||
        (record.payload as { type?: string }).type !== "task_end")
    ) {
      this.liveTail.begin(childSessionId);
    }

    const published = this.deps.channels.get(childSessionId).publish(record);
    this.liveTail.observe(childSessionId, record, published);

    if (
      (!record.origin || record.origin.length === 0) &&
      (record.payload as { type?: string }).type === "task_end"
    ) {
      if (!this.isHostedChildRunning(childSessionId)) {
        this.liveTail.clear(childSessionId);
        if (state.publishedStatus !== "idle" && this.entryStatusOf(childSessionId) === "idle") {
          state.publishedStatus = "idle";
          this.publishHostedChildState(childSessionId, state, "idle");
        }
        const childEntry = this.entries.get(childSessionId);
        if (childEntry && (childEntry.queuedModel || childEntry.followUps.length > 0)) {
          void this.state.current?.startQueuedFollowUp(childSessionId);
        }
      }
    }
  }

  private syncHostedChildrenState(entry: RuntimeEntry): void {
    for (const child of this.subagentsOf(entry.sessionId)) {
      let state = this.hostedChildren.get(child.sessionId);
      if (!state) {
        state = {
          parentSessionId: entry.sessionId,
          publishedStatus: "idle",
          taskOpen: false,
          awaitingFirstRequest: false,
          compacting: false,
          pendingInputs: [],
          pendingBootstrap: [],
        };
        this.hostedChildren.set(child.sessionId, state);
      } else {
        state.parentSessionId = entry.sessionId;
      }
    }
    for (const [childSessionId, state] of this.hostedChildren) {
      if (state.parentSessionId !== entry.sessionId) continue;
      if (entry.status === "idle" && this.runningChildOwner(childSessionId) === undefined) {
        state.taskOpen = false;
        state.awaitingFirstRequest = false;
        state.compacting = false;
      }
      if (this.entryStatusOf(childSessionId) !== "idle") continue;
      const running = this.isHostedChildRunning(childSessionId);
      if (running) {
        if (this.liveTail.run(childSessionId) === null) {
          this.liveTail.begin(childSessionId);
        }
        if (state.publishedStatus !== "running") {
          state.publishedStatus = "running";
          this.publishHostedChildState(childSessionId, state, "running");
        }
      } else {
        this.liveTail.clear(childSessionId);
        if (state.publishedStatus !== "idle") {
          state.publishedStatus = "idle";
          this.publishHostedChildState(childSessionId, state, "idle");
          const childEntry = this.entries.get(childSessionId);
          if (childEntry && (childEntry.queuedModel || childEntry.followUps.length > 0)) {
            void this.state.current?.startQueuedFollowUp(childSessionId);
          }
        }
      }
    }
  }

  private publishHostedChildState(
    childSessionId: string,
    state: HostedChildState,
    status: SessionStatus,
  ): void {
    const childEntry = this.entries.get(childSessionId);
    const subagents = this.subagentsOf(childSessionId);
    this.deps.channels.get(childSessionId).publish(
      {
        type: "task_state",
        ...(state.contextWindow !== undefined ? { contextWindow: state.contextWindow } : {}),
        state: status,
        queued: childEntry?.followUps.length ?? 0,
        ...(childEntry && childEntry.pendingSteering.length > 0
          ? { pendingSteering: childEntry.pendingSteering.map((p) => p.info) }
          : {}),
        ...(childEntry && childEntry.returnedSteering.length > 0
          ? { returnedSteering: childEntry.returnedSteering.map((p) => p.info) }
          : {}),
        ...(childEntry && childEntry.followUps.length > 0
          ? { pendingFollowUps: childEntry.followUps.map(followUpInfo) }
          : {}),
        ...(subagents.length > 0 ? { subagents } : {}),
      },
      "server_event",
    );
  }

  private publishEvent(entry: RuntimeEntry, event: SessionServerEvent | StreamControlEvent): void {
    this.deps.channels.get(entry.sessionId).publish(event, "server_event");
  }

  /**
   * Re-counts a loaded session's background tasks and, when the counts moved, publishes
   * `session_background` on the user channel (the list's mark is a user-channel affair like
   * `session_state`; the open conversation reads the same row). A change is Session
   * activity for the idle sweep: the entry stays loaded for the usual idle window after its
   * last background task ends, so the finished process list can still be read. An entry
   * that already left the table (a delete disposing its runtime) publishes nothing — its
   * row is gone as well.
   */
  private publishBackgroundTasks(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    const counts = backgroundTaskCounts(entry.session);
    const last = entry.backgroundTasks;
    if (counts.processes === last.processes && counts.subagents === last.subagents) return;
    entry.backgroundTasks = counts;
    entry.lastActivityMs = Date.now();
    this.deps.notifyProjectUsers?.(entry.projectId, {
      type: "session_background",
      sessionId: entry.sessionId,
      processes: counts.processes,
      subagents: counts.subagents,
    });
  }

  /**
   * Publishes `session_unsaved` on the user channel: the disk began to refuse part of this
   * Session's Trace, refuses it for another reason, or took some or all of it (`filled`). A
   * client whose transcript was read before that lacks those records, so the Session's own
   * channel is told to read the history again.
   */
  private publishUnsaved(sessionId: string, filled: boolean): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    const unsaved = this.unsavedOf(sessionId) ?? null;
    try {
      this.deps.notifyProjectUsers?.(entry.projectId, {
        type: "session_unsaved",
        sessionId,
        unsaved,
      });
    } catch (err) {
      // As for publishApprovals: a notice is never worth breaking the write it reports on.
      this.log(
        `[session] unsaved notice failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (filled) this.publishEvent(entry, { type: "resync_required", filled: true });
  }

  /**
   * Publishes `session_approvals` on the user channel: how many tool calls of this Session wait
   * for a person now. The Session's own stream carries the calls; this is what lets a list, or
   * a host watching every Session of a Project, see which one waits without subscribing to each.
   * Sent for an entry that is being disposed too, so a mark it had is cleared.
   */
  private publishApprovals(projectId: string, sessionId: string, count: number): void {
    try {
      this.deps.notifyProjectUsers?.(projectId, { type: "session_approvals", sessionId, count });
    } catch (err) {
      // The notifier reads the Project's audience from the database, which shutdown can close
      // while a run outlives its drain window (the failure publishState guards too). A list
      // mark is never worth throwing out of an approval's wait, answer or interrupt.
      this.log(
        `[session] approvals notice failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Serialize (mutually exclude) execution by sessionId; cleans up the lock-table entry once its chain drains (avoids unbounded growth). */
  private async withLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    // What's stored in the chain is the already-caught version (used only for
    // sequencing, never propagates errors); the caller gets the original result from `next`.
    const prev = this.locks.get(sessionId) ?? Promise.resolve();
    const next = prev.then(fn);
    const settled: Promise<void> = next
      .then(
        () => undefined,
        () => undefined,
      )
      .then(() => {
        // Only delete if still the tail of the chain (no later waiter): preserves mutual-exclusion semantics.
        if (this.locks.get(sessionId) === settled) this.locks.delete(sessionId);
      });
    this.locks.set(sessionId, settled);
    return next;
  }
}

/** The session runtime: one entry per live Session, task mutex, approvals, streaming. */
@Interface()
export abstract class Sessions {
  // —— Query surface (used by Session listing / Agent active-count / SSE subscription replay) ——
  /** The row, with the parent of a subagent's row from before rows named it looked up. */
  abstract withParent(row: SessionRow): Promise<SessionRow>;
  abstract statusOf(sessionId: string): SessionStatus;
  /** Idle with no background results still owed: when a caller that takes a single final answer has it (05 「一次性调用方等到静默」). */
  abstract isQuiescent(sessionId: string): boolean;
  /** Pings `listener` after every change that can move `isQuiescent`, and tells it when its wait is ended; returns the unsubscribe. */
  abstract watchQuiescence(
    sessionId: string,
    listener: (event: QuiescenceEvent) => void,
  ): () => void;
  /** Ends the waits of the one-shot callers watching an idle Session (an abort while a run waits for owed reports). */
  abstract endQuiescenceWaits(sessionId: string): boolean;
  abstract pendingApprovalCount(sessionId: string): number;
  abstract pendingApprovals(sessionId: string): PendingApproval[];
  /** Number of queued follow-up tasks (`queueIfBusy`) awaiting auto-start. */
  abstract pendingFollowUpCount(sessionId: string): number;
  /** Steering messages queued but not yet delivered to the model (display mirror; see RuntimeEntry.pendingSteering). */
  abstract pendingSteeringOf(sessionId: string): PendingSteeringInfo[];
  /**
   * Live subagent children of an ACTIVE runtime entry (empty when the session is not loaded
   * — after a restart there is no in-process child left to report, so empty is the truth).
   * Rides `task_state` events and the SSE subscribe snapshot; the panel renders child
   * running marks from this instead of parsing tool-output text.
   */
  abstract subagentsOf(sessionId: string): BackgroundSubagentInfo[];
  /**
   * Host message to one child session — a user input on the child, whatever its state:
   * steering while it runs, a follow-up run while it is idle, a revival (resume-session
   * semantics) when it is no longer live (core `Session.sendToBackgroundSubagent`). The
   * parent runtime itself is loaded on demand (ensureEntry — the same get-or-resume path a
   * task uses), so messaging a child of a long-idle conversation works after a restart too;
   * the resume fallback names the child's owning Agent from its own session row, which must
   * belong to the parent's project.
   */
  abstract sendToSubagent(
    sessionId: string,
    childSessionId: string,
    messages: AmspRecord[],
    sender?: string,
  ): Promise<SubagentMessageOutcome>;
  /** Host abort of one child session's current run (core `Session.abortBackgroundSubagentRun`); false when the parent runtime is not loaded, the child is unknown, or it is idle. */
  abstract abortSubagentRun(sessionId: string, childSessionId: string): Promise<boolean>;
  /** Queued follow-up tasks awaiting auto-start, as their display/recall info (id + content summary). */
  abstract pendingFollowUpsOf(sessionId: string): PendingFollowUpInfo[];
  /**
   * Live tail of a running session: one synthetic `partial_* start` AmspRecord per open
   * streaming fragment, carrying the full accumulated content so far (see live-tail.ts).
   * Empty when idle or when nothing is streaming. GET /messages attaches this (with a
   * channel cursor) so a client joining mid-stream can render the in-progress message.
   */
  abstract liveFragments(sessionId: string): AmspRecord[];
  /**
   * The current run's records (one drive: a Task, a goal loop, a compaction or a model switch)
   * in publish order, each streamed fragment's deltas folded into its start, with the records
   * the run starts at; null when no run is under way (see live-tail.ts). The run form of
   * GET /messages attaches the records and cuts its history read before the run.
   */
  abstract liveRun(sessionId: string): LiveRun | null;
  /**
   * The running Task's input messages as published at launch; empty when idle. The engine
   * writes these exact envelopes to the Trace only after the first run's bootstrap (MCP
   * connect + discovery), so GET /messages appends whichever of them the Trace read has
   * not caught up to yet — without this, a client rebuilding history during the connect
   * (the draft flow subscribes only after the input publish) loses the user's own message.
   */
  abstract pendingInputs(sessionId: string): AmspRecord[];
  /** The running Task's streamed bootstrap records (see RuntimeEntry.pendingBootstrap); empty when idle. */
  abstract pendingBootstrap(sessionId: string): AmspRecord[];
  /** Number of Sessions for this Agent that are currently running / compacting. */
  abstract activeCountForAgent(projectId: string, agentId: string): number;
  /**
   * Bumps one Agent's config generation so every runtime built before it is discarded on
   * its next idle access and re-resumed via the loader (history is preserved through the
   * Trace). What warrants it is a Session-fixed fact changing under the runtime — the
   * Project's credentials (see invalidateProjectRuntimes). Agent State changes never do:
   * core reads them into the next model context itself. A Task already in flight is neither
   * aborted nor hot-swapped: it keeps the values it started with, and its entry is rebuilt
   * on the first access after it returns to idle (see ensureEntry).
   */
  abstract invalidateAgentRuntimes(projectId: string, agentId: string): void;
  /**
   * After a Project's models/credentials change: invalidate every cached runtime in this
   * Project, so the next Task re-resumes with the new api_key / base_url. Same
   * effective-value semantics as invalidateAgentRuntimes — no hot swap into a Task already
   * in flight. Iterating the active table is complete here, not a shortcut: the generation
   * map only matters for runtimes that are already cached, and an Agent with no cached
   * entry builds fresh through the loader anyway.
   */
  abstract invalidateProjectRuntimes(projectId: string): void;
  // —— Task / compaction drive ——
  /**
   * Cheap, lock-free rehearsal of the 409/503 conditions startTask checks, throwing exactly the
   * same HttpErrors. **Advisory only**: it neither takes the Session lock nor loads an entry, so
   * a session that isn't in the active table reads as acceptable and a status change racing this
   * call is not caught — the authoritative check is still the one inside startTask.
   *
   * It exists so a caller that has irreversible work to do first (POST /tasks writes the
   * message's file attachments to disk) can find out about the ordinary "a Task is already
   * running" rejection before doing it, instead of undoing it afterwards.
   */
  abstract assertCanAcceptTask(
    sessionId: string,
    opts?: {
      queueIfBusy?: boolean;
      interrupt?: boolean;
      steerIfBusy?: boolean;
    },
  ): void;
  /**
   * Start a Task: get-or-load → 409
   * mutual-exclusion check → publish the input messages first → drive run in the
   * background. Returns the current actual session_id (the new id after self-heal).
   * With `queueIfBusy`, a busy session (running/compacting) enqueues the input as a
   * follow-up instead of 409: it auto-starts as an ordinary next task once the session
   * returns to idle (`queued: true` in the result; see startQueuedFollowUp).
   * `opts.recall` is that queued message's original
   * content — optional, because only the HTTP route knows the parts of it the input does
   * not carry (the pre-attachment text and where each file landed on disk); every other
   * caller's store is read off the input, so a queued follow-up is recallable and shows
   * its content whichever path queued it.
   *
   * With `interrupt`, a busy session aborts its run and the input waits at the head of the
   * queue instead (see enqueueInterrupt). So does an idle one whose queue has not drained yet,
   * so that the interrupt cannot overtake an earlier one still waiting to start.
   *
   * With `steerIfBusy`, a running Task takes the input as steering, exactly as `steer` gives it
   * (`steered: true`; `recall` is then the steering message's content). A compaction has no
   * Task to steer, and a run already settling no longer takes steering (core refuses it): both
   * queue the input as `queueIfBusy` does. Decided here, under the lock, so one request does
   * whatever the Session's state calls for.
   *
   * `promptHooks` names the composer's switches (prompt-hooks.ts): their contexts join the input
   * behind the user's message once it is known to start, queue or interrupt — a steered input
   * takes none, as steering consults no `user_prompt` hook. `recall` stays the user's own.
   */
  abstract startTask(
    sessionId: string,
    input: AmspRecord[],
    opts?: {
      queueIfBusy?: boolean;
      interrupt?: boolean;
      steerIfBusy?: boolean;
      recall?: RecallStore;
      promptHooks?: readonly string[];
      /** Whose message it is, where that person drives no run by it: a message to a subagent. */
      sender?: string;
      /**
       * The signed-in person sending it: the driver of the run it starts — now, or when it leaves
       * the queue (RuntimeEntry.runDriver). Absent for everything nobody signed in sent: the local
       * API token, schedules without a creator, the Agent API, company mode, the bridge.
       */
      driver?: string;
      /** The message's own name, the same when it is sent again: its recall handle (see holdsMessage). */
      messageId?: string;
    },
    /**
     * Throws once the sender has given the message up (http/given-up.ts). Asked under the lock,
     * right before the input is taken: waiting for the lock, loading the Session and the
     * switches' hooks can each take longer than the sender waited. Not one of `opts`: those are
     * data, which the interfaces that read this method compare.
     */
    assertWanted?: () => void,
  ): Promise<{ sessionId: string; queued: boolean; steered?: boolean }>;
  /**
   * Retry a failed or stopped run (`POST /retry`): a Task started with EMPTY input, so core
   * sends the input of the turn that did not finish — held as carry-over since the run ended
   * `fatal`, gave up reconnecting or was stopped by the user, with whatever the model had
   * already written — and nothing else. No user message is published or recorded, and with no
   * Prompt there is no user_prompt consult. Gated like startTask (busy is the same 409) but
   * never queued, and refused with 409 `nothing_to_retry` when nothing is held — the user's
   * next message already resent that input, or no run was cut short — since the run would end
   * at once and the client would watch a Task start and stop with nothing sent. Not a person's
   * input for company mode's hop accounting: the turn it resends was counted, or not, when
   * it was first sent.
   */
  abstract retryTask(sessionId: string, driver?: string): Promise<{ sessionId: string }>;
  /**
   * Start a goal run: like startTask, but the goal plugin composes the input and its stop
   * hook drives every later round inside this one `session.run` call — so the Session
   * stays `running` for the whole goal (every round), the existing abort endpoint
   * interrupts the entire loop and schedules queue behind it as usual. The plugin's
   * `user_prompt` hook (hooks run in core and nowhere else — `Session.runUserPromptHook`)
   * writes the Session's goal file and answers the round-1 protocol message; it runs under
   * the session lock AFTER the idle check, since it overwrites the goal file a running goal
   * is reading. An Agent without the goal plugin's hook package is refused with the route's
   * 409 before the Session is even loaded (goal-plugin.ts); a loaded Session whose hook
   * answers null is the same 409, and an empty answer a 500. Round inputs
   * are yielded by core and published like any streamed message; progress additionally goes
   * out as goal_* server events (the run state itself is the goal file the plugin maintains).
   */
  abstract startGoal(
    sessionId: string,
    args: {
      /** The user's own message(s) exactly as submitted — text and images, no wrapping. */
      messages: AmspRecord[];
      /** The user's own objective text (leading marker blocks stripped): what the plugin records, the goal_started event and the title material. */
      objective: string;
      budget: number;
      /** The signed-in person who set it. The goal itself runs for nobody. */
      sender?: string;
      /** See startTask. */
      messageId?: string;
    },
    /** As startTask's; asked before the start hook runs and after it. */
    assertWanted?: () => void,
    /**
     * Removes the goal file of a start hook that ran for nothing: the stop hook would take the
     * Session's next Task for a round of that goal.
     */
    takeBack?: () => Promise<void>,
  ): Promise<{ sessionId: string }>;
  /** Manually compact the context: 409 if already running; compaction output also flows into the SSE channel. */
  abstract startCompact(sessionId: string): Promise<{ sessionId: string }>;
  /**
   * Switches the Session's model in place (`POST /switch-model`) — core `Session.switchModel`,
   * gated like a compaction (open, not deleting, idle). Core decides everything before its
   * first event, so the head of its stream is pulled here, under the lock, and tells the three
   * outcomes apart:
   *
   * - it throws — a refusal, answered 409 with the code of its reason (see `switchRefusal`);
   * - it is already done — a Session that never ran has no context to close: core re-assembled
   *   its first context on the target, nothing streams, and the row carries the new pair by
   *   the time this returns (`switched: true`; the route answers with the fresh DTO);
   * - it yields — a driven run like a compaction (`switched: false`): status `compacting`,
   *   idle when it ends. The head is a compaction's begin, the first record of a bootstrap (a
   *   Session loaded from its Trace opens its context first), or — for a context with no
   *   completed turn, which streams no pair — the opener's first record.
   *
   * The switch is the entry's run from that pull on — it can be stopped, and a deletion or a
   * shutdown waits for it — while the entry only reads `compacting` once there is something
   * to stream, so a refusal never flickers a state.
   *
   * The entry and the row follow the runtime as the new context's `session_meta` passes
   * through the drive (see `drive`); a switch that does not complete streams no meta and
   * leaves them where they were. Usage: a drive bills to the model it started on, so the
   * switch's compaction request goes to the model that served it and the next run to the new
   * one.
   *
   * A Session not in memory is loaded the ordinary way first, so a refusal of the target is
   * core's, as for any loaded Session. Only one the ordinary load refuses — its model can no
   * longer be reached — is loaded for this switch alone (`SessionLoader.load`'s `switchTo`):
   * with a Trace it is resumed anyway, since core then hands its history over by Trace path
   * rather than ask that model for a summary; without one it is rebuilt on the target, and the
   * load is the whole switch (200, or the target's 409). Such a runtime runs nothing on the
   * model it cannot reach (`RuntimeEntry.stranded`), and one the switch did not move is not
   * kept: the next access loads it the ordinary way and meets the ordinary refusal.
   */
  abstract startSwitch(
    sessionId: string,
    ref: ModelRefDto,
    whenIdle?: boolean,
  ): Promise<{ sessionId: string; switched: boolean }>;
  /**
   * Subscribes to a Session's model moving: an in-session switch completing, or a row brought
   * back in step with its Trace when the Session loads. The listener runs once the entry and
   * the row carry the new pair. Returns the unsubscribe. Company mode listens: an employee's
   * model is its desk Session's.
   */
  abstract onModelChanged(listener: (sessionId: string, model: ModelRefDto) => void): () => void;
  /**
   * Submit an approval decision; returns false if the pending approval doesn't exist (already
   * decided/unknown). `id` names the question; left out where more than one was asked under this
   * `tool_call_id`, the answer is refused (409 `approval_ambiguous`).
   */
  abstract decideApproval(
    sessionId: string,
    toolCallId: string,
    decision: "allow" | "deny",
    id?: string,
  ): boolean;
  /**
   * Mid-run steering: forward the message to the running Session (core delivers it between
   * turns as a standalone `[user_steering]` user message followed by its images — no SSE
   * event of its own; the messages arrive through the stream the drive loop already
   * publishes). 409 when the Session isn't running a Task (idle / compacting / not loaded)
   * or the run finished in the race window — the caller falls back to submitting a normal
   * task, which carries the same text and images.
   *
   * `recall` is the queued message's original content: its summary (with a fresh id) is
   * mirrored on the entry and broadcast via `task_state` (and the SSE subscribe snapshot)
   * until the delivered `[user_steering]` message is observed on the stream — that is what
   * keeps the composer's "steering queued" hint, content included, alive across reloads —
   * and the content itself is what a recall (recallSteering) hands back to the composer.
   */
  abstract steer(
    sessionId: string,
    input: AmspRecord[],
    recall: RecallStore,
    driver?: string,
    messageId?: string,
  ): void;
  /**
   * Recall an undelivered steering message (#287): withdraw it from core's queue and the
   * display mirror, re-broadcast state, and hand back its original content for the composer
   * to restore. 409 `not_pending` when the entry is no longer queued — already delivered to
   * the model (core's `unsteer` says so authoritatively; the mirror can lag behind delivery
   * until the `[user_steering]` message is observed on the stream), the run exited, or the
   * id is unknown — all the same outcome for the caller: nothing left to take back.
   */
  abstract recallSteering(sessionId: string, steerId: string, by?: string): RecallStore;
  /**
   * What a message no run delivered says (`returnedSteeringOf`), left where it is; 409
   * `not_pending` when it is not there to be taken back by `by`, the signed-in person who asks.
   */
  abstract returnedMessage(sessionId: string, id: string, by?: string, page?: string): RecallStore;
  /**
   * Recall a queued follow-up task (#287): remove it from the queue before it auto-starts,
   * re-broadcast state, and hand back its original content (plus the thinking level it was
   * queued with). Being in the queue is the whole condition — every queued entry carries a
   * recall store (see QueuedFollowUp.recall), so no queued message is ever refused. 409
   * `follow_up_started` when the id is not in the queue: it already auto-started, or the
   * runtime was released and took the queue with it. Its own code, distinct from steering's
   * `not_pending`, because the two mean different things to the user — a follow-up became a
   * task of its own, a steering message reached the model mid-run.
   */
  abstract recallFollowUp(sessionId: string, followUpId: string): { recall: RecallStore };
  /**
   * Send one waiting message now (POST /interrupt): the queued follow-up `followUpId` names,
   * or the undelivered steering message `steerId` names, becomes an interrupt (see
   * enqueueInterrupt). A follow-up keeps its id, so it stays recallable by it; one that is an
   * interrupt already is left where it is. 409 `follow_up_started` when the follow-up is no
   * longer queued, 409 `not_pending` when the steering message already reached the model.
   */
  abstract interruptQueued(
    sessionId: string,
    target:
      | {
          followUpId: string;
        }
      | {
          steerId: string;
        },
  ): void;
  /**
   * "Retry now" on the reconnect countdown: skip the in-progress backoff wait and fire
   * the next retry immediately (the attempt counter is unchanged — the skipped wait does
   * not consume an extra attempt). Returns false as a benign no-op when the session has
   * no active runtime or no reconnect wait is in progress — timing races (the wait
   * elapsed right before the click) must not surface as errors. Mirrors the steer seam:
   * manager → RuntimeSession → core Session → engine.
   */
  abstract retryNow(sessionId: string): boolean;
  /**
   * Interrupt the current Task/compaction: pending approvals converge to deny first,
   * then the AbortSignal fires. Returns false if nothing is in progress (the route
   * treats this as a 204 no-op).
   */
  abstract abortTask(sessionId: string): boolean;
  /**
   * Background command processes of a LOADED session (empty when the entry is not in
   * the active table — a resumed entry starts with a fresh environment and can only
   * ever report an empty list, so nothing is resurrected just to answer a poll).
   */
  abstract listProcesses(sessionId: string): BackgroundCommandInfo[];
  /** Executing tool calls of a loaded session (or hosted subagent child). */
  abstract listToolCalls(sessionId: string): ToolCallListing[];
  /**
   * Refreshes the listen-port probes behind the process list's `serviceUrl` (core
   * `Session.probeBackgroundCommandServices`): called by the processes route before
   * listing, so the first fetch already carries probed URLs. Bounded by core's own probe
   * timeout and TTL; a session that isn't loaded has no processes to probe.
   */
  abstract probeProcessServices(sessionId: string): Promise<void>;
  /** Kills one background command process of a loaded session; false when the session isn't loaded or the id is unknown. */
  abstract killProcess(sessionId: string, processId: string): boolean;
  /**
   * Removes one EXITED background command entry from a loaded session's process list.
   * A running process is refused ("running") — stopping is killProcess's job, and a
   * bare removal must never surprise-signal a live process group. "not_found" covers
   * an unloaded session and an unknown id alike: the entry is gone either way. The
   * removal itself reuses the kill path — core's registry removal signals the (dead)
   * group defensively and drops the row, exactly like input_command's post-exit reap.
   * The only race, an entry observed running that exits before a retry, is benign:
   * the caller gets "running", refreshes, and sees the row exited on the next look.
   *
   * Note what leaves with the row: the registry entry owns the ManagedSession holding
   * that process's captured output, so after a removal input_command on the same
   * process_id answers "unknown process_id". Removal is a deliberate discard, not just
   * a list tidy-up — the Web App says so at the button and in the docs.
   */
  abstract removeProcess(sessionId: string, processId: string): "removed" | "running" | "not_found";
  /**
   * Before deleting a Project, converge all its active runs and clear them out of the
   * active table. Returns the drive and background-cleanup Promises of the affected entries: the
   * caller (deleteProject) should await them before removing the directory, so that
   * interrupt-cleanup Trace writes don't recreate the directory after deletion.
   */
  abstract abortProject(projectId: string): Promise<void>[];
  /**
   * Before deleting an Agent, converge all its active runs and clear them out of the
   * active table (same semantics as abortProject). Also marks this Agent as "being
   * deleted": new Tasks/compactions entering during the deletion process are always
   * rejected with 409 (assertAgentNotDeleting), closing the race window where a new
   * task recreates the directory and revives an already-deleted Agent between the
   * abortAgent snapshot and the directory removal. The caller must call
   * endAgentDeletion once deletion finishes (success or failure).
   */
  abstract beginAgentDeletion(projectId: string, agentId: string): Promise<void>[];
  abstract endAgentDeletion(projectId: string, agentId: string): void;
  /**
   * Before deleting a single Session, converge its active run and clear it out of the
   * active table (same semantics as beginAgentDeletion). Also marks this Session as
   * "being deleted": new Tasks/compactions entering during the deletion process are
   * always rejected with 409 (assertSessionNotDeleting), closing the race window where
   * a new task recreates the entry and Trace file, reviving an already-deleted Session
   * between the abort snapshot and the file removal. The caller must call
   * endSessionDeletion once deletion finishes (success or failure). Returns the
   * drive and background-cleanup Promise: the caller should await it before deleting the Trace file,
   * so cleanup writes don't recreate the file.
   */
  abstract beginSessionDeletion(sessionId: string): Promise<void>[];
  abstract endSessionDeletion(sessionId: string): void;
  /**
   * Run a metadata operation at an idle Session boundary under the same mutex as Task and
   * compaction starts. Session fork uses this to snapshot an append-only Trace without a Task
   * beginning between its status check and final read. An uncached Session is idle by definition;
   * unlike startTask this path deliberately does not load a heavyweight runtime.
   */
  abstract atIdleBoundary<T>(sessionId: string, operation: () => Promise<T>): Promise<T>;
  /** Graceful shutdown: reject new tasks (503), interrupt all active runs, and wait for them to finish (default ≤5s). */
  abstract shutdown(timeoutMs?: number): Promise<void>;
  /**
   * The hand-over's half of a swap: this generation stops working on the state and leaves
   * everything in it as it is — running Tasks keep running, pending approvals keep waiting —
   * for the next generation to take over (PRFC-0015). Only what is this instance's own stops:
   * the idle sweep. `shutdown` is the other ending, for a state nobody takes over.
   */
  abstract detach(): void;
  /** What a stop of this server would cut off right now (SessionActivity.workInProgress). */
  abstract workInProgress(): WorkInProgress;
  /** The Sessions with a Task in flight right now — what a swap parks, so that a successor that cannot take the state over knows which ones to start again. */
  abstract runningSessionIds(): string[];
  /**
   * Active-table idle eviction: removes entries that are idle (idle status, no pending
   * approvals, no in-flight drive) and have been inactive past the timeout, releasing
   * the core Session's full in-memory history. This is purely memory reclamation: the
   * next access re-resumes via the loader, so correctness is unaffected. Lock-table
   * entries are auto-cleaned by withLock once their chain drains (including leftover
   * entries under the old id after self-heal). `now` / `idleMs` are injectable for
   * tests and timers.
   */
  abstract sweepIdle(now?: number, idleMs?: number): void;
  /**
   * Pins (`on`) or releases a Session's runtime entry against idle eviction (see sweepIdle).
   * The messaging bridge holds the pin for as long as a binding's connection is enabled: that
   * Session is where the bot lives on this server, and evicting it after half an hour of quiet
   * makes the next chat message wait for a resume from the Trace before anything else happens.
   *
   * It pins only what is loaded and loads nothing itself (preload does). A stale id pins
   * nothing: an entry a delete removed is gone from the table whatever this set says, and the
   * bridge releases the id when its connection goes.
   */
  abstract keepLoaded(sessionId: string, on: boolean): void;
  /**
   * Loads a Session's runtime into the active table ahead of its first Task, through the same
   * get-or-resume path that Task would take, so the first message after a messaging connection
   * comes up — an enable, a server restart — does not pay for a resume from the Trace on top of
   * everything else. Only the load: no run starts, and the core bootstrap (session metadata,
   * MCP connections) still happens on the first run. Under the Session lock, like startTask, so
   * a Task arriving mid-load waits for this load instead of starting a second one.
   *
   * A Session that is gone or being deleted, alone or with its Agent, resolves quietly: there is
   * nothing to warm and the caller has nothing to do about it. One that never ran is rebuilt
   * under its own id (see createCoreSessionLoader), so the binding that asked keeps its Session.
   * Any other load failure rejects; the first Task meets the same failure and reports it where a
   * person will see it.
   */
  abstract preload(sessionId: string): Promise<void>;
}

@Interface()
export abstract class SessionServiceIface {
  /**
   * DB row -> SessionInfo (run status and pending approval count come from session-manager).
   * Async because `source` is derived from session_meta: a registry miss (Session predating
   * this process) falls back to reading the Trace head once (see sourceOf). `traces` is the
   * list flow's one-walk discovery result; without it a miss locates the shard itself.
   * `archived` is the listing rule's answer (listCategory), not the bare mark: a background
   * Session the user never kept reads archived, and a subagent with a stray mark does not.
   *
   * `orgIds` is the list flow's one-query organization map (see listSessions); without it the
   * organization is a point lookup, which is what the single-Session paths want. `view` is who
   * is reading (sourceSeenBy): a server that adopted this one sees its earlier Sessions as CLI
   * tasks, in `source` and `archived` alike.
   */
  abstract toInfo(
    row: SessionRow,
    hasTrace: boolean,
    orgIds?: ReadonlyMap<string, string>,
    view?: ListingView,
  ): Promise<SessionInfo>;
  /** Whether this Session already has a Trace record (a Task has been run): answered by the index (reconciled first). */
  abstract hasTrace(row: SessionRow): Promise<boolean>;
  /**
   * Where one row is listed, for a caller holding just the row (a PATCH, the archive page's
   * batches). A row the registry already classified costs nothing; any other is looked up
   * through the trace index once (hasTrace reconciles the Agent), so a subagent Session is
   * known for one even before any list has walked it.
   */
  abstract listingOf(row: SessionRow, view?: ListingView): Promise<SessionCategory | null>;
  /**
   * List, sorted by createdAt descending — or, with `order: "activity"`, by lastActiveAt
   * descending (ties by sessionId, see {@link compareActivityDesc}). Every row is served
   * **straight from the DB**, whichever client created it, with no Trace directory scanning —
   * the answer to many-session sidebar reloads re-walking the filesystem on every request (#139).
   * Sessions living only in the Trace directory were adopted into the index by the
   * boot-time sweep (`adoptUnmanagedTraceSessions`), so listing never discovers. One
   * lazy discovery walk still runs for a list call that contains rows this process has
   * not classified yet (no in-process source entry): it supplies the Trace locations for
   * the one-time head reads and backfills the `has_trace` cache; once every row is
   * classified, list calls touch only the DB.
   *
   * Optional `paging` returns just that slice (the sidebar pages with limit+1 to detect
   * "has more"); slicing happens before toInfo, so per-request source derivation (lazy
   * Trace-head reads) stays bounded by the page size.
   *
   * The `before` form pages the activity order by cursor: only rows strictly below it are
   * walked and served. An offset cannot page that order, because a row below the offset that
   * becomes active moves above it and the next page would skip a row; a cursor stays put — the
   * moved row is simply not served again (the client learns of it from `session_state`). The
   * offset form keeps serving the `created` order exactly as before.
   *
   * `category` filters to one list (the sidebar's `active`, the archive page's `archived`)
   * **before** paging, so offset/limit page within the category. Filtering needs each walked
   * row's category (a possible Trace-head read per row, cached in the sources registry);
   * without `withCounts` the walk stops as soon as the requested page is complete.
   * `withCounts` classifies every row, a cursor or not, and returns per-category totals over
   * the whole list — plus the same totals broken down by Workspace path, the `createdAt` of each
   * path's newest Session of any category (`workspaceLatest`, the Workspace picker's "recently
   * used") and the last activity of its active ones (`workspaceLatestActive`) — so the sidebar
   * can list every Workspace that holds active Sessions (not only the ones its loaded pages
   * happen to touch) and place the groups by when they were last worked in, all without loading
   * them. It also returns the user's own archived conversations with a run going on
   * (`archivedAtWork`): archiving stops no work, and what they ask has to reach the person.
   *
   * `workspaceGroup` filters the same way, to one Workspace group (see workspace-group.ts),
   * so a sidebar grouped by Workspace pages each group down its OWN stream instead of
   * sharing one per-Agent cursor — without it, one group's "load more" consumes the page
   * its siblings were about to read, and their rows move on screen untouched. The two
   * filters compose; the returned counts stay whole-Agent either way.
   *
   * A `subagent` or `company` Session — a child its parent's Agent panel opens, company mode's
   * desk and ticket Sessions — belongs to no category (listCategory), whatever its marks: every
   * classified form of the list (`category`, `workspaceGroup` or `withCounts`) leaves it out of
   * the page, the totals, the Workspace breakdown and its stamps alike. The plain form, which
   * classifies nothing, still serves every row.
   *
   * `excludeOrg` drops the rows an organization owns (its desk and ticket sessions, and the
   * sub-sessions they spawned) from the stream BEFORE anything else looks at it — the page,
   * `counts`, `workspaceCounts`, both Workspace stamps and the limit+1 "has more" all describe the
   * same own-rows stream. It is what development mode's list asks for: that list draws the
   * user's own conversations, and a total or a stamp that still counted a desk or a ticket
   * session would make its Workspace appear as a group the list can never fill. The rule above
   * does not replace it: a person's conversation attached to a ticket is stamped `org` but
   * stays `user`, and a row the organization caches name before the reconcile pass stamps it
   * reads as `user`. Without the flag every row is served, whichever client created it, but
   * for that rule.
   *
   * `view` is who reads the list (sourceSeenBy): every row is classified and served as that
   * reader sees it.
   */
  abstract listSessions(
    projectId: string,
    agentId: string,
    opts?: {
      paging?: SessionListPaging;
      order?: SessionListOrder;
      category?: SessionCategory;
      workspaceGroup?: string;
      withCounts?: boolean;
      excludeOrg?: boolean;
      view?: ListingView;
    },
  ): Promise<{
    sessions: SessionInfo[];
    counts?: SessionCategoryCounts;
    workspaceCounts?: Record<string, SessionCategoryCounts>;
    workspaceLatest?: Record<string, string>;
    workspaceLatestActive?: Record<string, string>;
    archivedAtWork?: SessionInfo[];
  }>;
  /**
   * The archive page's walk (services/archived-sessions-service.ts): every row of the Agent the
   * listing rule files as archived — the rows `listSessions` serves with `category: "archived"`
   * and `excludeOrg`, classified the same way — with the source each was classified by and
   * whether it has a Trace. It builds no SessionInfo: the page makes one (toInfo) only for the
   * rows a response carries, so a request costs a classification per archived row, not a full
   * row view per archived row. `view` is who reads it, as for listSessions.
   */
  abstract archivedRows(
    projectId: string,
    agentId: string,
    view?: ListingView,
  ): Promise<ArchivedRow[]>;
  /**
   * The sidebar's share of the Agent (services/workspace-archive.ts, the "delete workspace"
   * route): every row the listing rule files as active — the rows `listSessions` serves with
   * `category: "active"` and `excludeOrg`, classified the same way, loaded or not. `view` is
   * who reads it, as for listSessions.
   */
  abstract activeRows(
    projectId: string,
    agentId: string,
    view?: ListingView,
  ): Promise<SessionRow[]>;
  /**
   * Session stats (Agents list card): total count = size of the union of DB index
   * ∪ Trace directory discovery; activity = number of active Sessions per day over
   * the last `days` days (deduplicated count of Sessions created that day or with a
   * Trace record that day; index 0 = earliest, last index = today). Counts only —
   * does not backfill index rows.
   */
  abstract sessionStats(
    projectId: string,
    agentId: string,
    days: number,
  ): Promise<{ sessionCount: number; activity: number[] }>;
  /**
   * Startup adoption sweep: walks the whole trace tree once per boot and adopts every
   * unmanaged Session (a Trace with no index row — legacy CLI-direct runs) as a
   * `client: "cli"` row, so lists stay pure-SQLite afterwards. Enumerates
   * `<root>/<project>/agents/<agent>/` directories directly — legacy Traces can live
   * under Projects the DB has never seen — and reuses the existing discovery/adoption
   * path per Agent (mtime-gated TraceIndexService reconcile, then registration-time
   * facts; adoption reads no file itself). Idempotent (insertOrIgnore), so re-running —
   * e.g. after a hot swap re-assembles the business surface — only costs the gated
   * reconcile. Returns the number of rows adopted.
   */
  abstract adoptUnmanagedTraceSessions(): Promise<number>;
  /**
   * Create a Session: the model reference is a complete `(provider, modelId)` pair.
   * Half a reference is a client error, never something to resolve — the missing half
   * is never guessed, since a guessed provider would send an entry's credential to a
   * vendor nobody named. Omitting both falls back to the Project's default reference
   * (400 prompting to configure a model first if there is none). `workspace` is already
   * validated by the route guard. The new Session is added to the active table
   * (idle).
   */
  abstract createSession(args: {
    projectId: string;
    agentId: string;
    /** Upstream id of the session's model; always paired with provider. Omit both for the Project's default reference. */
    modelId?: string;
    /** The provider group for `modelId`; always paired with modelId, never inferred. */
    provider?: string;
    workspace?: string;
    thinkingLevel?: ThinkingLevelName;
    approvalMode?: ApprovalMode;
    /** The composer's sandbox picks; omitted halves take the server's settings. */
    sandbox?: Partial<SessionSandbox>;
    /** Whether the creator is an administrator (may loosen past the settings). Default false. */
    isAdmin?: boolean;
    /**
     * What kind of conversation this is, recorded in the Session's session_meta: `schedule`
     * from the scheduler, `company` from the organization runtime, `cli` from `penguin run`
     * (the only source a request may name), `api` from an Agent API run; absent means `user`,
     * a person's conversation.
     */
    source?: SessionSource;
    /**
     * Creating-client hint stored on the index row (`POST .../sessions` body `client`):
     * "cli" from the CLI, defaulting to "web". "org" and "api" are not accepted over HTTP —
     * the organization runtime and the Agent API's run handler call this method directly and
     * are the only callers that pass them, so no request can claim either provenance for
     * itself ("api" is what lets the Agent API continue a Session).
     */
    client?: "web" | "cli" | "org" | "api" | "workbench";
  }): Promise<SessionInfo>;
  /** The policy a new Session starts with: the server's Sandbox settings. */
  abstract defaultSandbox(): SandboxSettings;
  /**
   * The policy a pick would give one Session, checked — the non-admin ceiling and what this
   * server can enforce — and not written: a PATCH checks every field before it writes any.
   */
  abstract pickSandbox(
    row: SessionRow,
    pick: Partial<SessionSandbox>,
    isAdmin: boolean,
  ): SandboxSettings;
  /** Stores one Session's policy (`pickSandbox`'s): its next command runs under it. */
  abstract updateSandbox(sessionId: string, policy: SandboxSettings): void;
  /** Makes a Session as strict as the page that sends to it showed it; it never loosens one. */
  abstract holdToShown(sessionId: string, shown: ShownPermission | undefined): void;
  /**
   * Absolute path of a Session's **latest** Trace file (the current context shard);
   * undefined when no Trace exists. Costs a directory walk, so only the single-session
   * GET includes it in the DTO (see SessionInfo.tracePath) — the web's `/model` switch
   * hands it to the new session's `[model_switch_from]` block so the model can read the
   * source history itself when it needs it.
   */
  abstract latestTracePath(row: SessionRow): Promise<string | undefined>;
}

/** The per-spawn policies every Session's command environment is built with. */
@Interface()
export abstract class SessionEnv {
  abstract proxyEnv(): ProxyEnvPolicy | null;
  abstract controlEnv(ctx: ControlEnvContext): Record<string, string>;
  /** The directories at the FRONT of every command's PATH: the harness's own CLI shim (see CreateAgentOptions.pathPrepend). */
  abstract pathPrepend(): string[];
  abstract confineSpawn(ctx: ControlEnvContext): SpawnConfiner | null;
}

@Module({
  context: {
    version: 1,
    schema: {
      "running?": "string[]",
    },
  },
  contributes: {
    "AppInitializersModule.ready": [{ id: "sessions.adopt-traces" }],
  },
})
export class SessionsModule {
  @Use() private readonly config!: Config;
  @Use() private readonly channels!: Channels;
  @Use() private readonly authState!: AuthState;
  @Use() private readonly clock!: Clock;
  @Use() private readonly agentOpener!: AgentOpener;
  @Use() private readonly sessionLoaders!: SessionLoaders;
  @Use() private readonly titleGenerators!: TitleGenerators;
  @Use() private readonly log!: Log;
  @Use() private readonly settings!: Settings;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly queuedMessages!: QueuedMessages;
  @Use() private readonly sources!: SessionOrigins;
  @Use() private readonly state!: AgentState;
  @Use() private readonly recorder!: UsageRecording;
  @Use() private readonly errors!: Errors;
  @Use() private readonly modelScopeAuth!: ModelScopeAuth;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly traceIndex!: TraceIndex;
  @Use() private readonly traces!: Traces;
  @Use() private readonly traceStore!: TraceIndexStore;
  @Use() private readonly access!: Access;
  @Use() private readonly sandbox!: Sandbox;
  /** The Sandbox card's presets live in the sandbox's settings group. */
  @Use() private readonly pluginConfig!: PluginConfig;
  @Use() private readonly projectEvents!: ProjectEvents;
  @Use() private readonly messagingRepo!: MessagingBindings;
  /** Company-mode caches: which organization owns a Session (read at every command spawn). */
  @Use() private readonly orgCache!: OrgCache;
  @Provide() manager!: Sessions;
  @Provide() sessionService!: SessionServiceIface;
  @Provide() env!: SessionEnv;
  @Provide() activity!: SessionActivity;
  @Bind("sessions.adopt-traces") adoptTraces!: AppInitializerFn;
  setup() {
    const { config, settings, authState } = this;
    const log = (line: string) => this.log.info(line);
    const channels = this.channels as ChannelHub;
    const sessionsRepo = this.sessionsRepo;
    const sources = this.sources;
    const recorder = this.recorder;
    const errors = this.errors;
    const projectConfig = this.projectConfig;
    const sandbox = this.sandbox as SandboxService;
    const pluginConfig = this.pluginConfig;
    const orgCache = this.orgCache;
    const modelScopeAuth = this.modelScopeAuth;

    const assembly: AgentAssembly = {
      supportsChatAudio,
      // ModelScope's group key is an access token the bridge refreshes, so each request reads
      // it fresh. A model with a key of its own keeps that key (undefined = the credential
      // the client was built with stands), and so does one on an address the group's key was not
      // issued for; the rest use the group key, refreshed first, and a model with neither has
      // nothing to send.
      resolveModelApiKey: async ({ projectId, provider, modelId }) => {
        if (provider !== MODELSCOPE_PROVIDER_ID) return undefined;
        if (!(await projectConfig.usesGroupApiKey(projectId, provider, modelId))) return undefined;
        await modelScopeAuth.ensureFresh({ projectId, provider });
        const apiKey = await projectConfig.getGroupApiKey(projectId, provider);
        if (apiKey === undefined) throw modelCredentialMissing(modelId);
        return apiKey;
      },
    };
    projectConfig.setModelApiKeyResolver(assembly.resolveModelApiKey!);

    // Which commands run confined, under which policy, by which backend is policy — the
    // sandbox module's; core only carries the spawn seam, reached through this getter.
    const env: SessionEnv = {
      proxyEnv: (): ProxyEnvPolicy | null => {
        if (!settings.getProxyForAgent()) return { mode: "strip" };
        const url = settings.getProxyUrl();
        return url === null ? null : { mode: "inject", url, noProxy: agentNoProxy() };
      },
      controlEnv: (ctx: ControlEnvContext): Record<string, string> => {
        const host =
          config.host === "0.0.0.0" || config.host === "::"
            ? "127.0.0.1"
            : (loopbackHostRoles(config.host)?.app ?? config.host);
        const token = authState.apiToken;
        const orgId = orgCache.ownerOfSession(ctx.sessionId)?.orgId ?? null;
        return {
          PENGUIN_API_URL: `http://${host}:${config.port}`,
          ...(token !== null ? { PENGUIN_API_TOKEN: token } : {}),
          PENGUIN_PROJECT_ID: ctx.projectId,
          PENGUIN_AGENT_ID: ctx.agentId,
          PENGUIN_SESSION_ID: ctx.sessionId,
          // A desk or ticket session also learns its organization, so `penguin org` needs no
          // --org-id inside it. Looked up per spawn from the cache the ledger and the tickets
          // project into.
          ...(orgId !== null ? { PENGUIN_ORG_ID: orgId } : {}),
        };
      },
      // The directory core puts at the FRONT of PATH for every command an Agent runs (and for
      // its hook scripts): the shim directory bootAppDeps wrote this harness's own `penguin`
      // into. Derived from the config rather than passed along, so the platform half needs no
      // new capability — and read for truth rather than for null, because a runtime older than
      // this field publishes a config without it and wrote no shim either: no field, no
      // directory, feature off, rather than a push declined over a PATH entry. A checkout whose
      // CLI cannot run has a shim too — the stub that says why — and it leads PATH all the same,
      // so no other installation's `penguin` answers in its place.
      pathPrepend: (): string[] =>
        config.cliEntry || config.cliLaunch?.unavailable ? [cliShimDir(config.root)] : [],
      // Each Session confines under its OWN policy — the snapshot on its row, its root's for a
      // subagent — so a settings change reaches only Sessions created after it. A row from
      // before snapshots takes the settings at its first command and keeps them from then on.
      // Under workspace-write the agent level of the Agent's workbench folders is writable too,
      // once something has created it: `<agentDir>/app` (data and cache) and its runtime folder
      // under `<root>/run` (sockets, pipes, locks). The server and machine levels are not.
      confineSpawn: (ctx: ControlEnvContext) =>
        sandbox.confinerFor(
          () => {
            const root = manager.rootSessionOf(ctx.sessionId);
            const row = sessionsRepo.findById(root);
            if (row?.sandbox) return row.sandbox;
            const snapshot = sandbox.currentSettings();
            if (row !== null) sessionsRepo.updateSandbox(root, snapshot);
            return snapshot;
          },
          agentWritableRoots(config.root, ctx.projectId, ctx.agentId),
        ),
    };

    const notifyProjectUsers = (projectId: string, event: SessionServerEvent): void =>
      this.projectEvents.notifyProjectUsers(projectId, event);
    const titles = this.titleGenerators.create({
      sessions: sessionsRepo,
      channels,
      recorder,
      errors,
      log,
      notifyProjectUsers,
    });
    const resolveAgentDir = (projectId: string, agentId: string): string => {
      assertValidId("project_id", projectId);
      assertValidId("agent_id", agentId);
      return agentDir(config.root, projectId, agentId);
    };
    const openAgent = async (
      projectId: string,
      agentId: string,
      onConfig?: (config: ProjectConfig) => void,
    ): Promise<AgentSessions> => {
      const dir = resolveAgentDir(projectId, agentId);
      await ensureDataRootLayout(config.root);
      return this.agentOpener.openExisting(dir, {
        projectConfig: async () => {
          const cfg = await loadProjectConfig(config.root, projectId).catch((err: unknown) => {
            throw err instanceof ProjectConfigSyntaxError ? unreadableConfig(err) : err;
          });
          manager.noticeModelConfigSnapshot(projectId, cfg);
          onConfig?.(cfg);
          return cfg;
        },
        // COMPAT (remove `root` at 0.3.0): kept only for core Agent's residual legacy helpers
        // (Windows relocation on resume, `{{PROJECT_DIR}}`, and cross-agent subagents).
        identity: { projectId, agentId, root: config.root },
        proxyEnv: env.proxyEnv,
        controlEnv: env.controlEnv,
        pathPrepend: env.pathPrepend,
        confineSpawn: env.confineSpawn,
        assembly,
      });
    };
    const manager = new SessionManager({
      state: this.state as AgentStateStore,
      sessions: sessionsRepo,
      queuedMessages: this.queuedMessages,
      traces: this.traces,
      access: this.access,
      recordedChild: async (row) => {
        await this.traceIndex.reconcileAgent(row.projectId, row.agentId);
        const trace = this.traceStore.getSession(row.sessionId);
        return (
          trace?.projectId === row.projectId &&
          trace.agentId === row.agentId &&
          trace.metaRead &&
          trace.source === "subagent"
        );
      },
      channels,
      root: config.root,
      loader: this.sessionLoaders.create(config.root, openAgent, sources, {
        resolveAgentDir,
      }),
      sources,
      recorder,
      errors,
      modelScopeAuth: this.modelScopeAuth,
      projectConfig,
      titles,
      log,
      notifyProjectUsers,
      // A person talking to a desk (the chat page, a bound bot) starts a new @-chain: the
      // desk's next channel message is hop 1 again, whatever mention last woke it.
      onHumanInput: (sessionId) => {
        if (orgCache.ownerOfSession(sessionId) !== null) orgCache.setTriggerHop(sessionId, 0);
      },
      clock: this.clock,
    });
    const sessionService = new SessionService({
      root: config.root,
      openAgent,
      sessions: sessionsRepo,
      manager,
      projectConfig,
      sources,
      traceIndex: this.traceIndex,
      traceStore: this.traceStore,
      notifyProjectUsers,
      messagingChannel: (sessionId) => enabledMessagingChannel(this.messagingRepo, sessionId),
      // Company mode: which organization owns a Session, so development mode's list can hide
      // organization sessions and the company sidebar can group its own. The caches are a
      // projection of the organization's files, rebuilt every reconcile pass, so a row that
      // has not been projected yet reads as an ordinary Session for one pass — never as the
      // wrong organization.
      orgIdOfSession: (sessionId) => orgCache.ownerOfSession(sessionId)?.orgId,
      orgIdsOfProject: (projectId) => orgCache.orgIdsOfProject(projectId),
      sandboxDefaults: () => sandbox.currentSettings(),
      sandboxDimensions: () => [...new Set(sandbox.backends().flatMap((b) => b.dimensions))],
      sandboxUnavailable: () => sandbox.failures(),
      sandboxBackends: () => sandbox.backends().map((b) => b.name),
      // The Sandbox card's presets, read per view: a rename there reaches the next read.
      sandboxPresets: () =>
        sandboxPresetsOf(
          pluginConfig.schema(SANDBOX_GROUP),
          pluginConfig.get(SANDBOX_GROUP),
          resolveTable,
        ),
      sandboxSwitchOn: () => sandboxEnabledOf(pluginConfig.get(SANDBOX_GROUP)),
      // The default preset's approval mode, while the switch is on.
      sandboxDefaultApproval: () =>
        sandboxStartOf(
          pluginConfig.schema(SANDBOX_GROUP),
          pluginConfig.get(SANDBOX_GROUP),
          resolveTable,
        ).approvalMode,
      sandboxEnforceable: (policy) => enforceable(policy, sandbox.backends()),
    });
    this.traces.importedApproval = (projectId) => sessionService.tracedApproval(projectId);
    this.manager = manager;
    this.sessionService = sessionService;
    this.env = env;
    this.activity = {
      sessionInUse: (sessionId) => manager.sessionInUse(sessionId),
      agentInUse: (projectId, agentId) => manager.agentInUse(projectId, agentId),
      workInProgress: () => manager.workInProgress(),
    };
    // Startup adoption sweep: fold Trace-only Sessions into the index, contributed to
    // `AppInitializersModule.ready` (the boot runs it once the whole tree is up). Fire-and-forget
    // — a broken trace shard must not block the boot.
    this.adoptTraces = () => {
      void sessionService.adoptUnmanagedTraceSessions().catch((err: unknown) => {
        errors.record({ source: "process", err, code: "trace_adoption_failed" });
      });
    };
  }

  /**
   * The Sessions with a Task in flight. The state itself crosses a swap as a live object
   * (hmr/platform.ts); this is for the successor that cannot take it over — it never reads
   * the state, so the ids travel as data.
   */
  park(): Json {
    return { running: this.manager.runningSessionIds() };
  }
}

/** Builds the loader a manager runs sessions through; a test stands in a fake session. */
@Interface()
export abstract class SessionLoaders {
  abstract create(
    root: string,
    openAgent: (projectId: string, agentId: string) => Promise<AgentSessions>,
    sources: Opaque<"SessionOrigins", SessionOrigins>,
    opts?: CoreSessionLoaderOptions,
  ): Opaque<"SessionLoader", SessionLoader>;
}
@Component()
export class CoreSessionLoaders implements SessionLoaders {
  create(
    root: string,
    openAgent: (projectId: string, agentId: string) => Promise<AgentSessions>,
    sources: SessionOrigins,
    opts?: CoreSessionLoaderOptions,
  ): SessionLoader {
    return createCoreSessionLoader(root, openAgent, sources, opts);
  }
}

/** Builds the title generator; a test stands in a notifier that never calls a model. */
@Interface()
export abstract class TitleGenerators {
  abstract create(
    deps: Opaque<"TitleGeneratorDeps", ConstructorParameters<typeof TitleGenerator>[0]>,
  ): Opaque<"TitleNotifier", TitleNotifier>;
}
@Component()
export class DefaultTitleGenerators implements TitleGenerators {
  create(deps: ConstructorParameters<typeof TitleGenerator>[0]): TitleNotifier {
    return new TitleGenerator(deps);
  }
}
