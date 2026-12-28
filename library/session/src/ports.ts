/**
 * The ports the session domain's services need from the server's assembly. The server binds
 * them to its own mechanisms (see the Providers and construction sites in packages/server);
 * the package defines the shapes so it never imports the server.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ModelRef } from "@prismshadow/penguin-core";
import type {
  ApprovalMode,
  ModelRefDto,
  RuntimeSession,
  SessionBackgroundTasks,
  SessionUnsaved,
  SessionStatus,
} from "./session.js";
import type { SessionRow } from "./repos/sessions.js";
export type {
  GoalServerEvent,
  ProjectConfigFault,
  ProjectRole,
  ProjectSummary,
  SessionApprovalsEvent,
  SessionArchivedEvent,
  SessionBackgroundEvent,
  SessionCreatedEvent,
  SessionDeletedEvent,
  SessionServerEvent,
  SessionServiceEvent,
  SessionStateEvent,
  SessionTitleEvent,
  SessionUnsavedEvent,
} from "./contract.js";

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
