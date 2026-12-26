/**
 * The ports the session domain's services need from the server's assembly. The server binds
 * them to its own mechanisms (see the Providers and construction sites in packages/server);
 * the package defines the shapes so it never imports the server.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { AmspRecord, ModelRef, ToolCallPayload } from "@prismshadow/penguin-core";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import type { SessionSource } from "@prismshadow/amsp";
import type {
  ApprovalMode,
  ModelRefDto,
  RuntimeSession,
  SessionBackgroundTasks,
  SessionInfo,
  SessionUnsaved,
  SessionStatus,
  ApprovalReason,
  PendingSteeringInfo,
  PendingFollowUpInfo,
  SubagentRuntimeInfo,
} from "./session.js";
import type { SessionRow } from "./repos/sessions.js";

/**
 * The session runtime's view the services read and adopt through — the server's SessionManager
 * satisfies this structurally. `adopt` puts a just-created Session's runtime into the active
 * table; the reads back the list DTO's live fields (status, pending counts, the model handoff
 * target) and `noticeModelConfigEdit` tells the runtime the Project's model config moved under
 * a runtime it is about to build.
 */
@Interface()
export abstract class SessionRuntimes {
  abstract adopt(row: SessionRow, session: RuntimeSession): void;
  abstract statusOf(sessionId: string): SessionStatus;
  abstract pendingApprovalCount(sessionId: string): number;
  abstract pendingFollowUpCount(sessionId: string): number;
  abstract backgroundTasksOf(sessionId: string): SessionBackgroundTasks | undefined;
  abstract unsavedOf(sessionId: string): SessionUnsaved | undefined;
  abstract pendingModel(sessionId: string): ModelRefDto | undefined;
  abstract noticeModelConfigEdit(projectId: string): Promise<void>;
}

/**
 * Where a Project's default model reference lives. The server's `ProjectConfigStore` satisfies
 * this structurally (the trace domain's pricing port is the same shape of port).
 */
@Interface()
export abstract class SessionDefaultModel {
  /** The Project's current default model reference; undefined when it has none (400 `no_default_model`). */
  abstract getDefaultModelRef(projectId: string): Promise<ModelRef | undefined>;
}

/**
 * What a Project pins for its new chats, as far as creating a Session needs it. The server's
 * `ProjectConfigStore` satisfies this structurally, like the default model above.
 */
@Interface()
export abstract class SessionChatDefaults {
  /** The Project's `[default_chat]` block; rejects when the Project's config cannot be read. */
  abstract getChatDefaults(projectId: string): Promise<{ approvalMode?: ApprovalMode }>;
}

/**
 * The Project facts the session runtime reads directly: the driver registry falls back to
 * the Project's owner when no run has named a driver. The server's `Projects` satisfies
 * this structurally (the project domain sits above this package, so this port restates
 * only the one member the runtime reaches for).
 */
@Interface()
export abstract class SessionProjects {
  /** The Project row, or null when the id names no Project. */
  abstract findById(projectId: string): { ownerUserId: string } | null;
}

/** Goal-mode progress on the session channel (the chat page drives its goal banner from these). */
export type GoalServerEvent =
  /** A goal run began (published before the first round). */
  | { type: "goal_started"; sessionId: string; objective: string; budget: number }
  /** A round is starting; `used` is the runner's accounting up to this point. */
  | { type: "goal_round"; sessionId: string; round: number; used: number; budget: number }
  /** The goal reached a terminal state. */
  | {
      type: "goal_finished";
      sessionId: string;
      outcome: "complete" | "blocked" | "budget_limited" | "aborted";
      rounds: number;
      used: number;
    };

export type SessionServerEvent =
  /**
   * Approval request escalated to a human: every call under always-ask, plus rw/unknown-permission
   * calls under read-only, plus — under every mode but deny-all — a call a command-policy `ask`
   * rule matched, which carries `reason` (see runtime/approvals.ts); pending approvals are
   * resent on reconnect.
   */
  | {
      type: "approval_request";
      /** What the answer names (`ApprovalDecisionRequest.id`); absent from a server older than it. */
      id?: string;
      toolCall: AmspRecord<ToolCallPayload>;
      origin?: string[];
      reason?: ApprovalReason;
      /** The path arguments that lead outside the Session's workspace; absent when none does. */
      outside?: OutsidePath[];
    }
  /**
   * An `approval_request` that ended without an answer: the run that asked was stopped. No
   * `approval_decision` follows; whoever still shows the question takes it back.
   */
  | { type: "approval_closed"; id?: string; toolCallId: string; origin?: string[] }
  /** Session run status flip (for toggling the input area and list); `queued` = queued follow-up count (see TaskCreateRequest.queueIfBusy). */
  | {
      type: "task_state";
      state: SessionStatus;
      /** The active context's configured model window when known to this runtime. */
      contextWindow?: number | string;
      queued?: number;
      /** Steering messages queued but not yet delivered (absent = none): lets the composer's hint and its content survive reloads. */
      pendingSteering?: PendingSteeringInfo[];
      /**
       * Steering the run ended without delivering (absent = none) — an interrupt while a tool
       * was running is the ordinary way to produce one. Handed back rather than discarded: the
       * composer recalls each by the same handle and restores it into the draft, so the typed
       * message returns to the input box instead of being lost.
       */
      returnedSteering?: PendingSteeringInfo[];
      /** Queued follow-up tasks awaiting auto-start (absent = none): per-entry content + recall handle, alongside the `queued` count. */
      pendingFollowUps?: PendingFollowUpInfo[];
      /**
       * On an `idle` state only: whether the Session is quiescent — it owes no background
       * report (no completion notice queued, no reporting command or subagent round still
       * running). `false` means a report will start another Task. A fresh idle `task_state`
       * with `true` follows once the last owed report has settled without one. A one-shot
       * caller (`penguin run`) ends at an idle with `true`; when the field is absent (an older
       * server or a subagent child's state), the first idle ends it.
       */
      quiescent?: boolean;
      /**
       * Live subagent children of this session's runtime (absent = none): the panel renders
       * child running marks from this structural liveness instead of parsing tool-output
       * text. Refreshed on every child run start/settle.
       */
      subagents?: SubagentRuntimeInfo[];
    }
  | SessionServiceEvent
  | GoalServerEvent;

/** The Session lifecycle events the services publish. */
export type SessionServiceEvent =
  | SessionCreatedEvent
  | SessionArchivedEvent
  | SessionDeletedEvent
  | SessionTitleEvent
  | SessionStateEvent
  | SessionBackgroundEvent
  | SessionUnsavedEvent
  | SessionApprovalsEvent;

/**
 * A Session now exists. On the user channel for every creation — the CLI, another tab,
 * a schedule, an agent spawning a child — so the list learns about rows it did not make;
 * and on the parent Session's channel for a subagent, which no list shows. `source` is what
 * the new Session's meta records, and it tells a client which list, if any, the row joins.
 */
export type SessionCreatedEvent = {
  type: "session_created";
  projectId: string;
  agentId: string;
  sessionId: string;
  source: SessionSource;
  /**
   * The new Session as a list serves it, for a person's conversation (source `user`): the row
   * joins the list without a request. Absent for any other source, and from an older server.
   */
  session?: SessionInfo;
};

/**
 * The user's listing decision on one Session changed (PATCH `archived`, the archive page's
 * batch unarchive): an archived row leaves the sidebar, an unarchived one joins it. One per
 * Session, to the Project's users.
 */
export type SessionArchivedEvent = {
  type: "session_archived";
  sessionId: string;
  projectId: string;
  agentId: string;
  archived: boolean;
};

/**
 * A Session was deleted (DELETE, the subagent children deleted with it, the archive page's
 * batch delete): every client drops the row. One per Session, to the Project's users.
 */
export type SessionDeletedEvent = { type: "session_deleted"; sessionId: string; projectId: string };

/** The model-generated title after the first turn has been persisted (for in-place list updates). */
export type SessionTitleEvent = { type: "session_title"; sessionId: string; title: string };

/**
 * The user-channel counterpart of `task_state`: the same run-state flip, named by
 * `sessionId`, delivered on GET /api/events.
 *
 * `task_state` is session-scoped and deliberately carries no id, so it only ever reaches the
 * one conversation a tab has subscribed to — every OTHER row in that tab's Session list would
 * otherwise keep whatever status its last list fetch returned. This event exists so the list
 * can stay live without polling; the per-Session contract is unchanged.
 *
 * `lastActiveAt` and `hasTrace` are the row's own fields as they stand after the flip, both
 * written just before publishing (`markDriven` at run start sets has_trace and stamps
 * last_active_at; `touchLastActive` stamps again at run end). They are what let a list act on
 * the flip without refetching: the stamp separates "this finished while I was looking
 * elsewhere" from "this finished before I last looked", and `hasTrace` separates a Session
 * that has now run from one that never has — a first run would otherwise settle back into the
 * blank "never ran" row the client still believes in.
 *
 * `projectId` names the Session's Project: a list showing one Project ignores another's flips
 * without a request, and a flip for a Session of its own Project that it holds no row for is a
 * row it is missing — one that became active below its activity cursor (see SessionsResponse) —
 * which it fetches by id.
 *
 * Published only to the user channels of the Project's owner and members.
 */
export type SessionStateEvent = {
  type: "session_state";
  sessionId: string;
  projectId: string;
  state: SessionStatus;
  lastActiveAt: string;
  hasTrace: boolean;
};

/**
 * A Session's background-task counts changed: a command promoted to the background, a
 * process that exited or was stopped, a background subagent starting or settling a round,
 * a released session. The counts are the row's `backgroundTasks` as they stand after the
 * change — zeros included, so a list can clear its mark without refetching. Published to
 * the user channels of the Project's owner and members, like `session_state`.
 */
export type SessionBackgroundEvent = {
  type: "session_background";
  sessionId: string;
  processes: number;
  subagents: number;
};

/**
 * The disk began to refuse a Session's Trace, refuses it for another reason, or took all of it
 * again (`unsaved` null). Published to the user channels of the Project's owner and members, like
 * `session_state`: the list and the open conversation read the row's `unsaved`.
 */
export type SessionUnsavedEvent = {
  type: "session_unsaved";
  sessionId: string;
  unsaved: SessionUnsaved | null;
};

/**
 * A Session's count of tool calls waiting for a person's approval changed: a call was
 * escalated (every call under always-ask, rw/unknown calls under read-only), answered, or
 * denied by an interrupt. The count is the row's `pendingApprovalCount` as it stands after
 * the change, zeros included, so a list moves its mark without refetching; the calls
 * themselves are on the Session's own stream (`approval_request`, replayed on subscribe).
 * Published to the user channels of the Project's owner and members, like `session_state`.
 */
export type SessionApprovalsEvent = { type: "session_approvals"; sessionId: string; count: number };

/** The user's role in a Project (the project domain's ProjectRole, restated — the session domain does not import the project domain). */
export type ProjectRole = "owner" | "member";

/** Why a Project's `.project_config.toml` cannot be read: where it stops being TOML. */
export interface ProjectConfigFault {
  /** Absolute path on the server's machine. */
  file: string;
  line: string;
  column: string;
  /** The parser's reason, in English. */
  reason: string;
}

/** A Project in the user's reach, as the archive page names it (the server's ProjectSummary). */
export interface ProjectSummary {
  projectId: string;
  /** Display name (the `name` in project_config.toml); the page falls back to projectId when unset. */
  name?: string;
  /** Current user's role in this Project. */
  role: ProjectRole;
  ownerUserId: string;
  createdAt: string;
  /** Set while the Project's config file cannot be read; `name` is then unknown too. */
  configFault?: ProjectConfigFault;
}
