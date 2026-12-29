/**
 * The sessions mechanisms: what a node may require, declared apart from what implements it.
 */
import { Interface, Opaque } from "@prismshadow/penguin-core/kernel";
import type { SessionSource } from "@prismshadow/amsp";
import type { SessionRow } from "./repos/sessions.js";
import type {
  AmspRecord,
  ApprovalContext,
  ApprovalDecision,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  BackgroundTaskDoneEvent,
  CompactAvailability,
  HostedSubagentAccess,
  SessionTitleResult,
  StopReason,
  SubagentMessageOptions,
  SubagentMessageOutcome,
  ThinkingLevelName,
  ToolCallListing,
  ToolCallPayload,
  ToolDetachResult,
  UnsavedTrace,
} from "@prismshadow/penguin-core";
import type { SandboxSettings } from "@prismshadow/penguin-core/plugin";
import type { ScheduleStateRow } from "./repos/schedules.js";
import type { ScheduleDefinition } from "./schedule-file.js";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import type {
  ApprovalMode,
  ApprovalReason,
  MessagingChannel,
  ModelRefDto,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionBackgroundTasks,
  SessionInfo,
  SessionResponse,
  SessionSandbox,
  SessionSandboxMode,
  SessionSandboxNetwork,
  SessionSandboxPreset,
  SessionStatus,
  SessionUnsaved,
  ShownPermission,
  SubagentRuntimeInfo,
  UnavailableSandboxBackend,
} from "./contract.js";
export type {
  ApprovalMode,
  ApprovalReason,
  MessagingChannel,
  ModelRefDto,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionBackgroundTasks,
  SessionInfo,
  SessionResponse,
  SessionSandbox,
  SessionSandboxMode,
  SessionSandboxNetwork,
  SessionSandboxPreset,
  SessionStatus,
  SessionUnsaved,
  ShownPermission,
  SubagentRuntimeInfo,
  UnavailableSandboxBackend,
} from "./contract.js";

/** SessionIndex: the mechanism SessionsRepo implements. */
@Interface()
export abstract class SessionIndex {
  abstract insert(row: SessionRow): void;
  abstract insertOrIgnore(row: SessionRow): void;
  abstract insertFork(sourceSessionId: string, row: SessionRow): SessionRow;
  abstract markOrgClient(sessionIds: readonly string[]): void;
  abstract markHasTrace(sessionId: string): void;
  abstract markDriven(sessionId: string, at: string): void;
  abstract touchLastActive(sessionId: string, at: string): void;
  abstract findById(sessionId: string): SessionRow | null;
  abstract listByAgent(projectId: string, agentId: string): SessionRow[];
  abstract listByProject(projectId: string): SessionRow[];
  abstract findBySuffix(projectId: string, suffix: string): SessionRow[];
  abstract possibleParents(
    child: SessionRow,
  ): Pick<SessionRow, "projectId" | "agentId" | "sessionId" | "createdAt">[];
  abstract updateParent(sessionId: string, parentSessionId: string): void;
  abstract updateApprovalMode(sessionId: string, mode: ApprovalMode): void;
  abstract updateSandbox(sessionId: string, sandbox: SandboxSettings): void;
  abstract updateThinkingLevel(sessionId: string, level: ThinkingLevelName): void;
  abstract updateTitle(sessionId: string, title: string): void;
  abstract updateTitleIfNull(sessionId: string, title: string): void;
  abstract updateModel(sessionId: string, provider: string, modelId: string): void;
  abstract setListing(
    sessionIds: readonly string[],
    listing: "archived" | "kept",
    at: string,
  ): void;
  abstract replaceId(oldSessionId: string, newSessionId: string): void;
  abstract deleteByAgent(projectId: string, agentId: string): void;
  abstract deleteByProject(projectId: string): void;
  abstract deleteById(sessionId: string): void;
}

/**
 * SessionDrivers: the human a Session acts for — the one who last started a run in it (a prompt
 * in the app, the scheduler on its creator's behalf), else the owner of its Project. An agent's
 * calls reach the server with the admin API token; this is how they are attributed to a person
 * (whose own Chrome the agent then drives). The mechanism SessionDriverRegistry implements.
 */
@Interface()
export abstract class SessionDrivers {
  /** `userId` started a run in `sessionId`. */
  abstract note(sessionId: string, userId: string): void;
  /** The human `sessionId` acts for; null for a Session the server does not know. */
  abstract driverOf(sessionId: string): string | null;
  /**
   * The person whose run is in progress in `sessionId` right now — the signed-in user who started
   * it (RuntimeEntry.runDriver) — or, for a subagent's Session, in its root; null when no run is
   * in progress, or the one in progress was started by nobody (the local API token, a schedule
   * without a creator, the Agent API, company mode, a goal, a compaction) or was steered by
   * someone else. Memory only: nothing is in progress after a restart. What a `session-driver`
   * plugin command runs as for an Agent.
   */
  abstract runDriverOf(sessionId: string): string | null;
}

/**
 * What a run that has just ended asks of the CURRENT generation: start the next queued
 * follow-up, or deliver background notices that raced the run's exit. A run outlives the
 * generation that launched it (see AgentState.current), and what it starts next is the
 * current logic's to start.
 */
export interface RunStarter {
  startQueuedFollowUp(sessionId: string): Promise<void>;
  startBackgroundNoticeTask(sessionId: string): Promise<void>;
}

/** AgentState: the mechanism AgentStateStore implements — the Session runtime's in-memory state, data only. */
@Interface()
export abstract class AgentState {
  /** The live Session runtimes, keyed by Session id. */
  abstract readonly entries: Map<string, RuntimeEntry>;
  abstract readonly childRoots: Map<string, string>;
  abstract readonly locks: Map<string, Promise<unknown>>;
  abstract readonly deletingAgents: Set<string>;
  abstract readonly deletingSessions: Set<string>;
  abstract readonly agentGenerations: Map<string, number>;
  /** Changes to kept messages' rows that are still to be written, by message id. */
  abstract readonly owedRows: Map<string, OwedRow>;
  /** The live fragment log. */
  abstract readonly liveTail: LiveTail;
  /** The generation working on this state right now; every generation points it at itself when it takes the state over. */
  abstract current: RunStarter | null;
}

/**
 * Core's `ApproveFn` as this port states it, with the context member by member. The context holds an
 * AbortSignal beside its data, and an interface table names such a type of another package instead of
 * describing it: the Session plugin's table and the host's, which reads core's source, would differ,
 * and the plugin would not load.
 */
export type RunApproval = (
  toolCall: AmspRecord<ToolCallPayload>,
  context?: { [K in keyof ApprovalContext]: ApprovalContext[K] },
) => Promise<ApprovalDecision>;

/** The target pair plus a run's options (`approve` answers the run's tool rounds). */
export type RunOpts = {
  approve: RunApproval;
  signal: AbortSignal;
};

/** The target pair plus a run's options (`approve` answers the compaction's tool rounds). */
export interface SwitchModelOpts extends RunOpts {
  provider: string;
  modelId: string;
}

/**
 * A queued message's file attachment as held for recall: the scratchpad path it was written
 * to, plus what is needed to rebuild the composer-shaped part — the submitted name and media
 * type (the bytes stay on disk; queued entries never hold file payloads in memory).
 */
export interface RecallableFile {
  fileName: string;
  path: string;
  mime: string;
}

/**
 * A queued message's original content, held while it waits in a queue so a recall (DELETE
 * /steer/:id, DELETE /follow-ups/:id) can hand it back to the composer for editing (#287).
 * `text` and `images` are the same strings the queued input already references (no extra
 * copy); files stay on disk in the Session scratchpad and are read back only at recall.
 */
export interface RecallStore {
  text: string;
  images: string[];
  /** The audio clips as submitted (WAV / MP3 data URLs, PRFC-0041); absent = none. */
  audio?: string[];
  files: RecallableFile[];
}

/** A message a person sent, as the database keeps it until a run has recorded it. */
export interface QueuedMessage {
  /** The recall handle: PendingSteeringInfo.id / PendingFollowUpInfo.id. */
  id: string;
  /** The signed-in person who sent it, who alone gets it back; null when nobody signed in did. */
  sender: string | null;
  recall: RecallStore;
  /** The timestamp of the message's own record: a Task's input keeps it in the Trace. */
  sentAt: string;
  /**
   * When a run was given the message; null while it waits. Steering has "steering" until it is
   * delivered, and its record's time from then on. A row left behind with a value set
   * belongs to a run the process did not outlive: whether the message counts as sent is the
   * Trace's to say (SessionManager.settleQueued).
   */
  takenAt: string | null;
}

/**
 * QueuedMessages: the mechanism QueuedMessagesRepo implements. The queues themselves live on the
 * runtime (RuntimeEntry.followUps, .pendingSteering, .returnedSteering); this is what is left of
 * them once that runtime is gone, whether the process stopped, died or let go of an idle Session.
 */
@Interface()
export abstract class QueuedMessages {
  /** Written before the sender is told the message was taken; an id that is there already is written anew. */
  abstract add(message: {
    id: string;
    sessionId: string;
    sender: string | null;
    recall: RecallStore;
    sentAt: string;
    takenAt: string | null;
  }): void;
  /** Oldest first. */
  abstract listBySession(sessionId: string): QueuedMessage[];
  abstract setTaken(id: string, takenAt: string | null): void;
  abstract remove(id: string): void;
}

/** What the row of a kept message should be: gone, or given to a run at that time (null: waiting). */
export type OwedRow = "gone" | { takenAt: string | null };

/** One queued follow-up task (`queueIfBusy`): the task input, held until the session is idle. */
export interface QueuedFollowUp {
  /** Recall handle (PendingFollowUpInfo.id), assigned at queue time. */
  id: string;
  input: AmspRecord[];
  /**
   * Original content for recall, and the content `task_state` shows on the queued line.
   * Always present: a caller that knows more than the input carries (the HTTP route, which
   * also knows where the file attachments landed on disk) supplies it, and every other
   * queueing path gets it derived from the input — what can be recalled must not depend on
   * which door the message came through.
   */
  recall: RecallStore;
  /**
   * An interrupt (TaskCreateRequest.interrupt, POST /interrupt): it aborted the run it is
   * waiting on and starts first. Interrupts keep their own order at the head of the queue.
   */
  interrupt?: true;
  /** The signed-in person who queued it: the driver of the run it becomes (RuntimeEntry.runDriver). */
  driver?: string;
}

/** One undelivered steering entry: the display info broadcast on task_state, plus what a recall needs — the exact input list core queued (its unsteer handle) and the original content. */
export interface PendingSteeringEntry {
  info: PendingSteeringInfo;
  input: AmspRecord[];
  recall: RecallStore;
  /** See QueuedMessage.sender. */
  sender: string | null;
}

/**
 * The chat channels a Session can be bound to. The definition lives with the session contract
 * (SessionInfo names it); the messaging domain re-exports it unchanged.
 */
/** SessionResponse / RuntimeSession live below. */

/**
 * One subagent lookup result across the `RuntimeSession` contract boundary. `hosted` is marked
 * `Opaque` so plugin `.d.ts` builds and monorepo `.ts` builds project the same
 * `@prismshadow/penguin-core#HostedSubagentAccess` signature.
 */
export interface RuntimeSubagentResolution {
  sessionId: string;
  agentId: string | null;
  alias: string;
  hosted?: Opaque<"HostedSubagentAccess", HostedSubagentAccess>;
}

/** Minimal interface for a runtime Session (satisfied by core Session; tests may inject a fake implementation). */
export interface RuntimeSession {
  readonly sessionId: string;
  /** Core's current context header, available even when a CLI attaches after its first Task. */
  readonly metaMessage?: AmspRecord;
  run(newMessages: AmspRecord[], opts: RunOpts): AsyncGenerator<AmspRecord>;
  compact(opts: RunOpts): AsyncGenerator<AmspRecord>;
  /**
   * The running context's model (core `Session.provider` / `Session.modelId`, getters over
   * the context's session_meta): the row's pair at creation, moved by each in-session switch
   * — and, after a restart, whatever the Trace resumed on. Optional: test fakes may omit them,
   * in which case the entry keeps the row's pair.
   */
  readonly provider?: string;
  readonly modelId?: string;
  /** Checks current Project configuration and credentials without starting a switch. */
  validateSwitchTarget?(ref: { provider: string; modelId: string }): Promise<void>;
  /**
   * Switches the Session's model in place (core `Session.switchModel`): closes the running
   * context on the model it ran on, then opens the next one on the target. A completed switch
   * streams the new context's main-session `session_meta` last, and the getters above answer
   * the target by then; a refusal is thrown before the first event; a Session that never ran
   * switches without streaming anything. Optional: test fakes may omit it, reading as
   * "switching is not available".
   */
  switchModel?(opts: SwitchModelOpts): AsyncGenerator<AmspRecord, StopReason>;
  /**
   * The Session's thinking level (core `Session.thinkingLevel`, plain state): soft-limited —
   * an assignment applies from the Session's very next LLM request. Optional: test fakes may
   * omit it.
   */
  thinkingLevel?: ThinkingLevelName;
  /** Whether compaction is possible and why; when not ok, compact() yields no messages (see core ContextEngine.compactability). */
  compactability(): CompactAvailability;
  /** Queues a mid-run steering input (core `Session.steer`); false when no Task is running. */
  steer(input: AmspRecord[]): boolean;
  /**
   * Withdraws a steering input queued via `steer` before core delivers it (core
   * `Session.unsteer`, matched by input-list identity); false when it is no longer queued —
   * already delivered, or the run exited. Optional: test fakes may omit it, in which case
   * every recall reports "already delivered".
   */
  unsteer?(input: AmspRecord[]): boolean;
  /** Skips the in-progress reconnect backoff, firing the next retry immediately (core `Session.skipReconnectWait`); false when no wait is in progress. */
  skipReconnectWait(): boolean;
  /**
   * Whether a run with empty input would send anything (core `Session.hasPendingInput`): the
   * input of a turn that failed or was stopped, held as carry-over — in process, or rebuilt
   * from the Trace after a restart — or a compaction summary waiting for the next run.
   * Optional: test fakes may omit it, reading as nothing held.
   */
  hasPendingInput?(): boolean;
  /**
   * The input with its audio clips saved to the Session's scratchpad (core
   * `Session.saveAudioInput`): named in the text and kept by reference, as the run records it.
   * Optional: test fakes may omit it, in which case a clip is echoed as it was sent.
   */
  saveAudioInput?(input: AmspRecord[]): Promise<AmspRecord[]>;
  /**
   * Whether the next Task opens a new Trace file (core `Session.contextOpenPending`): a
   * compaction left the next context's file to its first write, so that Task streams the new
   * `session_meta` behind its `task_begin`, and the input echo waits for it (see InputEcho).
   * Optional: test fakes may omit it, reading as no.
   */
  contextOpenPending?(): boolean;
  /**
   * Runs the named package's `user_prompt` hook (core `Session.runUserPromptHook` — hooks
   * run in core and nowhere else); null = the package is not installed or names no such
   * command. Optional: test fakes may omit it, reading as not installed.
   */
  runUserPromptHook?(
    name: string,
    prompt: string,
    extras?: Record<string, string | number | boolean>,
  ): Promise<{ context?: string } | null>;
  /** A tool's permission level from the running context's toolset (core `Session.toolPermission`; strict-tier — rebuilt at rotation). */
  toolPermission(name: string): "r" | "rw" | undefined;
  /**
   * Out-of-band one-shot request for title generation (core `Session.generateTitle`,
   * writes no history/Trace). Material defaults to what the Session collects itself
   * (the first Task's text gathered during run); `material` overrides this for
   * subagents.
   */
  generateTitle(args?: {
    material?: { userText: string; assistantText: string };
    signal?: AbortSignal;
  }): Promise<SessionTitleResult>;
  /**
   * Subscribes the idle-arrival signal for background-task completion notices (core
   * `Session.onBackgroundNotice`): fired when a `run_in_background` launch settles while no
   * Task is running — the manager then takes the queue and submits it as an ordinary task.
   * Optional: test fakes may omit it.
   */
  onBackgroundNotice?(listener: () => void): void;
  /** Takes the queued background completion notices as task input (core `Session.takeBackgroundNotices`). Optional, like onBackgroundNotice. */
  takeBackgroundNotices?(): AmspRecord[];
  /** Whether completion notices are still queued (core `Session.hasPendingBackgroundNotices`); pins the entry against idle eviction. Optional, like onBackgroundNotice. */
  hasPendingBackgroundNotices?(): boolean;
  /** Queues completion reports rebuilt from Traces after the runtime that owed them is gone (core `Session.recoverBackgroundNotices`). Optional, like onBackgroundNotice. */
  recoverBackgroundNotices?(events: readonly BackgroundTaskDoneEvent[]): void;
  /** Whether background results are still owed — a queued notice, or reporting work still running (core `Session.hasOutstandingBackgroundWork`); an idle Session without them is quiescent. Optional: a fake without it reads as quiescent. */
  hasOutstandingBackgroundWork?(): boolean;
  /** Refreshes the listen-port probes behind the process list's `serviceUrl` (core `Session.probeBackgroundCommandServices`). Optional: test fakes may omit it. */
  probeBackgroundCommandServices?(): Promise<void>;
  /** Subscribes live-forwarded background-subagent messages (core `Session.onBackgroundMessage`); the manager publishes them to the session channel. Optional: test fakes may omit it. */
  onBackgroundMessage?(listener: (msg: AmspRecord) => void): void;
  /** Background command processes owned by the Session's environment (core `Session.listBackgroundCommands`). Optional: test fakes may omit it. */
  listBackgroundCommands?(): BackgroundCommandInfo[];
  /** Kills one background command process (core `Session.killBackgroundCommand`); false when the id is unknown. Optional, like listBackgroundCommands. */
  killBackgroundCommand?(processId: string): boolean;
  /** Hands one EXECUTING tool call back as a background task (core `Session.detachToolCall`). Optional: test fakes may omit it, reading as "not_running". */
  detachToolCall?(toolCallId: string): ToolDetachResult;
  /** The tool calls the Session is executing right now (core `Session.listToolCalls`), for a task monitor. Optional: test fakes may omit it, reading as none. */
  listToolCalls?(): ToolCallListing[];
  /** Executing tool calls of one live subagent child session. Optional. */
  listSubagentToolCalls?(childSessionId: string): ToolCallListing[];
  /** Background command processes owned by one live subagent child session. Optional. */
  listSubagentBackgroundCommands?(childSessionId: string): BackgroundCommandInfo[];
  /** Kills one background command process of one live subagent child session. Optional. */
  killSubagentBackgroundCommand?(childSessionId: string, processId: string): boolean;
  /** Detaches one executing tool call of one live subagent child session. Optional. */
  detachSubagentToolCall?(childSessionId: string, toolCallId: string): ToolDetachResult;
  /** Whether a background subagent is mid-round (core `Session.hasRunningBackgroundSubagents`); pins the entry against idle eviction. Optional, like listBackgroundCommands. */
  hasRunningBackgroundSubagents?(): boolean;
  /** Immediately stop accepting children and wait for any outstanding host revival or run; `reason` is their abort reason (core `Session.disposeSubagents`). */
  disposeSubagents?(reason?: unknown): Promise<void>;
  /** All live subagent child sessions of the Session's environment (core `Session.listBackgroundSubagents`). Optional, like listBackgroundCommands. */
  setSubagentResolver?(
    resolve: (address: string) => Promise<RuntimeSubagentResolution | null>,
  ): void;
  listBackgroundSubagents?(): BackgroundSubagentInfo[];
  /** Host message to one child session — steering mid-run, a follow-up run when idle, a revival when released (core `Session.sendToBackgroundSubagent`). Optional. */
  sendToBackgroundSubagent?(
    childSessionId: string,
    messages: AmspRecord[],
    opts?: SubagentMessageOptions,
  ): Promise<SubagentMessageOutcome>;
  /** Subscribes the host's session-lifetime fallback approval sink for child sessions (core `Session.setSubagentApprovalFallback`, which wraps it with the command policy). Optional. */
  setSubagentApprovalFallback?(approve: RunApproval): void;
  /** Aborts one child session's current run, keeping the session (core `Session.abortBackgroundSubagentRun`); false when unknown or idle. Optional. */
  abortBackgroundSubagentRun?(childSessionId: string): boolean;
  /** Pins one live child session's thinking level (core `Session.setBackgroundSubagentThinkingLevel`); false when the child is not live. Optional. */
  setBackgroundSubagentThinkingLevel?(childSessionId: string, level: ThinkingLevelName): boolean;
  /** Subscribes subagent run-state changes (core `Session.onSubagentState`): the manager republishes `task_state` with the fresh live listing. Optional. */
  onSubagentState?(listener: () => void): void;
  /** Subscribes background-task state changes (core `Session.onBackgroundState`): the manager re-counts the live registries and publishes `session_background` when the counts moved. Optional. */
  onBackgroundState?(listener: () => void): void;
  /** Trace records the disk refused, held in memory (core `Session.unsavedTrace`); null when all of it is saved. Pins the entry: they go with the runtime. Optional: test fakes may omit it. */
  unsavedTrace?(): UnsavedTrace | null;
  /** The Session's own records among those (core `Session.unsavedRecords`). Optional, like unsavedTrace. */
  unsavedRecords?(): AmspRecord[];
  /** Subscribes the moments `unsavedTrace` begins, changes its reason and ends; `filled`: missing records are in the Trace now (core `Session.onUnsavedTrace`). Optional, like unsavedTrace. */
  onUnsavedTrace?(listener: (filled: boolean) => void): void;
  /** Releases environment resources — kills the remaining background processes — and tries unsaved Trace records one last time (core `Session.dispose`). Optional, idempotent. */
  dispose?(): void | Promise<void>;
}

/** A Session runtime's pending approvals, as its holder uses them — what the server's ApprovalRegistry implements. */
export interface Approvals {
  readonly size: number;
  list(): PendingApproval[];
  /**
   * `signal` withdraws the question: it is answered `deny` and leaves the list. `outside` names the
   * paths that lead out of the workspace, for the person to see.
   */
  wait(
    toolCall: AmspRecord<ToolCallPayload>,
    reason?: ApprovalReason,
    signal?: AbortSignal,
    outside?: OutsidePath[],
  ): Promise<ApprovalDecision>;
  /** The questions asked under this `tool_call_id`, answered or not, each as its call's origin (`[]`: the Session's own). */
  askedUnder(toolCallId: string): readonly (readonly string[])[];
  /** `origin` is the subagent whose call is meant; without it, the Session's own call. */
  decide(toolCallId: string, decision: ApprovalDecision, origin?: readonly string[]): boolean;
  denyAll(): void;
  denyMain(): void;
}

/** One pending approval, as the approval subscription replays it. */
export interface PendingApproval {
  /**
   * The question's own id, made when it is asked. A `tool_call_id` comes from the provider and can
   * repeat, so an answer names this one.
   */
  id: string;
  toolCall: AmspRecord<ToolCallPayload>;
  origin?: string[];
  /** Why the call asks, when the mode did not send it here (a command-policy `ask` rule). */
  reason?: ApprovalReason;
  /** The path arguments that lead outside the Session's workspace; absent when none does. */
  outside?: OutsidePath[];
}

import type { ChannelEvent } from "@prismshadow/penguin-library-http/host-ports";
export type { ChannelEvent };

/** One run start folded into a fragment: where in the channel it went out, and by what digest. */
export interface RunStart {
  /** The channel event id the record went out as (`<epoch>-<seq>`). */
  id: string;
  timestamp: string;
  /** digest of the record as published; the Trace holds the same bytes. */
  digest: string;
}

/** The current run's log, as the run form of GET /messages reads it. */
export interface LiveRun {
  /** The run's records in publish order, each fragment rendered as its start with what was folded in. */
  records: AmspRecord[];
  /** How many of the run's oldest records the byte cap dropped. */
  omitted: number;
  starts: RunStart[];
}

/** The live fragment log: what the live form of GET /messages reads mid-run. */
export interface LiveTail {
  /** A run starts on the Session: a fresh log of its records (nothing from before it continues). */
  begin(sessionId: string): void;
  /** Feed one published message with the channel event it went out as. */
  observe(sessionId: string, msg: AmspRecord, published: ChannelEvent): void;
  fragments(sessionId: string): AmspRecord[];
  /** The current run's log; null when no run is under way. */
  run(sessionId: string): LiveRun | null;
  clear(sessionId: string): void;
}

/** Active-table entry: a loaded runtime Session plus its running state. */
export interface RuntimeEntry {
  sessionId: string;
  projectId: string;
  agentId: string;
  /**
   * The Session's current model (provider group paired with modelId): what the next drive
   * attributes usage to. The row's pair, kept in step with the runtime's own answer (see
   * `syncEntryModel`) — at load, and whenever a model switch moves it.
   */
  provider: string;
  modelId: string;
  session: RuntimeSession;
  /** Credential reloads may replace a runtime whose tools are still running. */
  retired?: Map<RuntimeSession, Promise<void> | null>;
  /** A confirmed choice waiting behind the inputs already queued when it was made. */
  queuedModel?: { target: { provider: string; modelId: string }; after: Set<string> };
  /** The target of the handoff already in progress. */
  switchingModel?: { provider: string; modelId: string };
  /**
   * The ordinary load's refusal, while this runtime — loaded for a model switch alone, because
   * the ordinary load refused it (see `SessionLoader.load`'s `switchTo`) — is still on the model
   * it cannot reach: no Task or compaction runs here, each is answered with it instead. Cleared
   * when the Session moves off that model (see `syncEntryModel`).
   */
  stranded?: { status: number; code: string; message: string };
  status: SessionStatus;
  approvals: Approvals;
  abort: AbortController | null;
  /** The in-flight drive Promise (awaited during graceful shutdown). */
  running: Promise<void> | null;
  /**
   * Agent config generation this runtime was built under (see
   * invalidateAgentRuntimes): once it falls behind the Agent's current generation,
   * the entry is discarded on its next idle access and re-resumed via the loader.
   */
  generation: number;
  /**
   * Queued follow-up tasks (`queueIfBusy`): task inputs accepted while a Task/compaction was
   * in progress, auto-started one at a time (in order) once the session returns to idle —
   * ordinary tasks with normal semantics, unlike the mid-run steering queue.
   * Deliberately NOT discarded on abort: they are future tasks the user explicitly queued.
   */
  followUps: QueuedFollowUp[];
  /**
   * The signed-in person who started the run in progress, set when the run launches (under the
   * Session lock) and cleared when it ends; null while idle, for a run nobody started (the local
   * API token, a schedule without a creator, the Agent API, company mode, a goal, a compaction),
   * and once someone else steers the run. Read by SessionDrivers.runDriverOf.
   */
  runDriver?: string | null;
  /**
   * The running Task's input messages, held from launch until the run ends. The engine
   * writes these exact envelopes to the Trace only after the session bootstrap (MCP
   * connect + discovery on the first run), so a history read during that window would
   * miss the user's own message — and the draft flow subscribes to the stream only after
   * the input publish, so the live channel cannot backfill it either. GET /messages
   * appends the ones the Trace has not caught up to yet (exact-envelope dedup).
   */
  pendingInputs: AmspRecord[];
  /**
   * The running Task's streamed bootstrap records (mcp_connect begin/end,
   * tool_list_ready), held until the run ends. Their Trace writes are deferred by the
   * engine until after the input lands (turn attribution), and the draft flow subscribes
   * only after they were published — so a history rebuild during the MCP connect would
   * otherwise show nothing at all (a silent blank while a slow server times out).
   * GET /messages appends whichever of them the Trace has not caught up to.
   */
  pendingBootstrap: AmspRecord[];
  /**
   * Steering messages queued on core but not yet delivered to the model — a display mirror
   * of core's steering queue (same FIFO order), so the composer's "steering queued" hint and
   * its content survive reloads: pushed on `steer`, shifted as each `[user_steering]`
   * message appears on the drive stream, dropped wholesale when the run exits (core
   * discards undelivered steering on abort/completion). The `info` halves are broadcast on
   * every `task_state`; the rest is the recall handle (see recallSteering).
   */
  pendingSteering: PendingSteeringEntry[];
  /**
   * Steering the run ended without ever delivering — handed back to the user instead of
   * discarded (#287 follow-up). An interrupt mid-tool-call is the ordinary way to get here:
   * core drops its queue when the run exits, so the message would otherwise vanish with the
   * text the user had already typed.
   *
   * Entries move here from `pendingSteering` when the run exits and stay recallable by the
   * same handle, so the composer pulls them back into its draft (auto-recall on observing
   * them, a reload included). They are deliberately NOT cleared when the next run starts:
   * the message was never delivered whatever happens later, and dropping it there would
   * reintroduce exactly the loss this list exists to prevent. Only a recall removes one.
   *
   * A Session whose queues a stopped server left behind loads with those messages here, queued
   * follow-ups included: the run they waited for is over, and none of them is sent by itself.
   * So does any message given to a run that threw before it had recorded it.
   */
  returnedSteering: PendingSteeringEntry[];
  /**
   * Ids of the messages (QueuedMessages rows) given to a run that has not recorded them yet, or
   * whose records the disk refuses; the rows go once they are in the Trace. A run cut off before
   * its first request leaves them here, its input carried into the next one. One that threw does
   * not: what it had not recorded is in `returnedSteering`.
   */
  takenMessages: string[];
  /** Timestamp of last activity (refreshed on load / status flip / drive completion / background-task change), used for idle-eviction checks. */
  lastActivityMs: number;
  /**
   * Background-task counts as last read from the runtime — at entry creation, then on every
   * background-state ping. The baseline `session_background` is published against: a ping
   * that leaves the counts where they were (a foreground-window child settling, an exited
   * process being removed from the list) publishes nothing.
   */
  backgroundTasks: SessionBackgroundTasks;
}

/** The schedule file's parsed definition — the schedule-file module (this package) owns the
 * shape; the contract re-exports it so the Schedules mechanism reads its own vocabulary. */
export type { ScheduleDefinition } from "./schedule-file.js";

/** The in-memory view of a registered task (the scheduler's listAgent returns these). */
export interface ScheduleEntry {
  def: ScheduleDefinition;
  state: ScheduleStateRow;
  queued: boolean;
}

/** SessionOrigins: the mechanism SessionSources implements. */
@Interface()
export abstract class SessionOrigins {
  /** `null`: the Session's Trace head records no source (written before it was required). */
  abstract set(sessionId: string, source: SessionSource | null): void;
  abstract get(sessionId: string): SessionSource | null | undefined;
  abstract delete(sessionId: string): void;
}

/** Schedules: the mechanism SchedulesRepo implements. */
@Interface()
export abstract class Schedules {
  abstract find(projectId: string, agentId: string, name: string): ScheduleStateRow | null;
  abstract listByAgent(projectId: string, agentId: string): ScheduleStateRow[];
  abstract registerOrSync(args: {
    projectId: string;
    agentId: string;
    name: string;
    startAtMs: number;
    defHash: string;
    /** Who vouches for the file as it stands: a person's own save; null for the token or a file found on disk. */
    creatorUserId: string | null;
    /** A person's save through the schedules route: the creator is written even when nothing changed. */
    attested?: boolean;
  }): { row: ScheduleStateRow; fresh: boolean };
  abstract markSlot(projectId: string, agentId: string, name: string, slotMs: number): void;
  abstract markFired(
    projectId: string,
    agentId: string,
    name: string,
    firedAt: string,
    oneShot: boolean,
  ): void;
  abstract markMissed(projectId: string, agentId: string, name: string): void;
  abstract markInvalid(projectId: string, agentId: string, name: string, reason: string): void;
  abstract delete(projectId: string, agentId: string, name: string): void;
  abstract deleteMissing(projectId: string, agentId: string, presentNames: string[]): string[];
  abstract deleteByAgent(projectId: string, agentId: string): void;
  abstract deleteByProject(projectId: string): void;
}

/** Scheduling: the mechanism Scheduler implements. */
@Interface()
export abstract class Scheduling {
  /** The runtime's schedule-file cache (the server's ScheduleFileCache class, compared by name). */
  abstract readonly files: Opaque<"ScheduleFileCache">;
  abstract start(): Promise<void>;
  abstract stop(): void;
  abstract tickOnce(): Promise<void>;
  abstract reconcileAgent(projectId: string, agentId: string): Promise<void>;
  abstract listAgent(
    projectId: string,
    agentId: string,
  ): Promise<{ entries: ScheduleEntry[]; invalid: Array<{ name: string; error: string }> }>;
  abstract listProject(projectId: string): Promise<{
    entries: Array<ScheduleEntry & { agentId: string }>;
    invalid: Array<{ agentId: string; name: string; error: string }>;
  }>;
  abstract dropEntry(projectId: string, agentId: string, name: string): void;
}
