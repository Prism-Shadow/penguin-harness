import type { A2uiActions, MemoryChangeRow, TaskStats } from "@prismshadow/penguin-web/internal";
import type { LockedSettings } from "./failure-help";
import type { NamedFiles } from "./named-files";
import type { FailurePress, RequestFailure } from "./request-failure-report";
import type { StoppedMessage } from "./stopped-turn";
import type { ForkTarget } from "./task-stats-line";
import type { ElidedBodies, PendingApproval } from "./use-session-stream";

interface ModelRef {
  provider: string;
  modelId: string;
}

/**
 * What a transcript's rows know of the conversation around them, and what they can ask of it. An
 * action that is left out is not offered. Those of the run (background, retry, edit, fix) work on
 * the main conversation only: a subagent's run belongs to its own Session.
 */
export interface StreamRenderContext {
  /** By `approvalKey(origin, toolCallId)`: a parent's and a child's calls can have the same id. */
  pendingApprovals: ReadonlyMap<string, PendingApproval>;
  /** `id`: the question the card showed, as another may have taken its place since. */
  onApprove: (
    toolCallId: string,
    decision: "allow" | "deny",
    origin: string[],
    id?: string,
  ) => Promise<void>;
  /** The call goes on as a background task and the turn goes on without it. */
  onSendToBackground?: (toolCallId: string) => Promise<void>;
  /** The Sessions these rows are nested in; empty for the main conversation. */
  origin: string[];
  /** The Task at this level still runs: its last work group is under way. */
  taskRunning: boolean;
  /** What the turn cost in USD, by the model it ran on; null without a price. */
  taskCost?: (stats: TaskStats, model?: ModelRef) => number | null;
  /** Skips the wait before a failed request is sent again. */
  onRetryNow?: () => void;
  /** Stops sending it again: ends the run, as Stop does. */
  onGiveUp?: () => void;
  /** Runs once more what a run ended on; only its last line, with no Task running, offers it. */
  onRetry?: () => Promise<void>;
  /** Puts a stopped run's message back in the composer; false when that refused it. */
  onEditStopped?: (message: StoppedMessage) => Promise<boolean>;
  /** Opens a failed request's details, with the press that helps when there is one. */
  onShowFailure?: (failure: RequestFailure, press: FailurePress | null) => void;
  /** Opens the setting that helps with a failed request; `model` null when the records don't say. */
  onFixRequest?: (fix: "key" | "settings" | "network" | "model", model: ModelRef | null) => void;
  /** Which of those settings the person may not change. */
  lockedSettings?: LockedSettings;
  /** Opens a Workspace file in the Files panel. Keeps its identity: every link reads it. */
  onOpenFile?: (path: string) => void;
  /** Opens the subagents panel on a child; `origin` is its parents, without itself. */
  onOpenSubagent?: (sessionId: string, origin: string[]) => void;
  /** Whether each child runs, as the server lists them: for one whose records aren't here. */
  listedSubagents?: ReadonlyMap<string, boolean>;
  onOpenMemory?: () => void;
  onLocateMemoryChange?: (row: MemoryChangeRow) => void;
  /** Changed memories that are gone since; absent until the list has loaded. */
  deletedMemoryKeys?: ReadonlySet<string>;
  /** The Session's Workspace, an absolute path. */
  workspace?: string | null;
  /** Which of the files the replies name exist. */
  files?: NamedFiles;
  /** Downloads a Workspace file, or shows it in its folder. */
  fileActs?: { url: (path: string) => string; reveal: (path: string) => void };
  /** Starts a new Session from the conversation up to a finished turn. */
  onFork?: (target: ForkTarget) => Promise<void>;
  /**
   * The actions of the reply whose form takes input (a2ui-reply.ts); every other reply gets them
   * switched off. Keeps its identity: with a new one every block of every reply renders.
   */
  a2uiActions?: A2uiActions;
  /** Fetches what a history window carried folded, as its row is opened. */
  bodies?: ElidedBodies;
}
