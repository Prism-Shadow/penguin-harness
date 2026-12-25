/**
 * Minimal typed renderer port consumed by `watchTask` and `SessionView`.
 *
 * `StreamRenderer` (plain streaming CLI) and `Transcript` (structured model for the native
 * TUI) both implement `SessionRenderer`. Only `handle` is required; server-event and
 * prompt-lock hooks are optional so each surface handles only the lifecycle signals it needs.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  MessageOrigin,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import type { GoalServerEvent, ServerEvent } from "@prismshadow/penguin-server/api";

/** The server's `task_state` control frame on a Session SSE stream. */
export type TaskStateEvent = Extract<ServerEvent, { type: "task_state" }>;

/** The server's `approval_request` control frame on a Session SSE stream. */
export type ApprovalRequestEvent = Extract<ServerEvent, { type: "approval_request" }>;

/**
 * Renderer port for watching a Session (`SessionView`) or one Task (`watchTask`).
 *
 * Plain CLI renderers implement the text/screen-lock hooks (`beginUserPrompt`,
 * `endUserPrompt`, `printLine`, `printGoalRound`). Structured TUI renderers implement the
 * event hooks (`onTaskState`, `onApprovalRequest`, `onGoalEvent`, `onResync`) alongside
 * `handle`, `followSession`, `setContextWindow`, `noteApprovalDecision`, and `endTask`.
 */
export interface SessionRenderer {
  /**
   * Opt-in for structured TUI renderers that observe nested background-subagent origin frames
   * (`approval_request` and origin-tagged AMSP records) while the parent Session is idle.
   * Plain readline renderers omit this (and `onApprovalRequest`) so idle prompts keep stdin.
   */
  readonly acceptsIdleOriginFrames?: boolean;
  /** Consume one AMSP record from a joined run or live SSE stream. */
  handle(msg: AmspRecord): void;
  /** Consume a batch of replayed/backlogged AMSP records (e.g. joined run tail) without computing fake live rates. */
  handleReplay?(records: readonly AmspRecord[]): void;
  /** Name the active Session id ahead of any `session_meta` record. */
  followSession?(sessionId: string): void;
  /** Adopt the effective context window reported by `task_state` (number or `"unknown"`). */
  setContextWindow?(contextWindow: number | string): void;
  /** Observe a `task_state` server event (status, queue, steering, subagents, context window). */
  onTaskState?(event: TaskStateEvent): void;
  /** Observe an `approval_request` server event as soon as it arrives on the stream. */
  onApprovalRequest?(event: ApprovalRequestEvent): void;
  /** Observe a `goal_started` / `goal_round` / `goal_finished` server event. */
  onGoalEvent?(event: GoalServerEvent): void;
  /** Observe an SSE stream reconnection before post-reconnect catch-up frames are delivered. */
  onReconnect?(): void;
  /** Observe a `resync_required` event (server replay buffer evicted on reconnect). */
  onResync?(): void;
  /** Enter an interactive approval prompt for `toolCall` (plain CLI screen lock). */
  beginUserPrompt?(toolCall?: AmspRecord<ToolCallPayload>): void;
  /** Record the decision for an approval before the prompt unlocks. */
  noteApprovalDecision?(toolCall: AmspRecord<ToolCallPayload>, decision: ApprovalDecision): void;
  /** Clear a pending approval and its tool-call flag without recording a decision (e.g. server 404). */
  clearPendingApproval?(toolCallId: string, origin?: readonly MessageOrigin[]): void;
  /** Leave an interactive approval prompt (plain CLI screen unlock). */
  endUserPrompt?(): void;
  /** Print a standalone notice line (plain CLI fallback for `resync_required`). */
  printLine?(text: string): void;
  /** Print a goal round boundary line (plain CLI goal mode). */
  printGoalRound?(text: string, previousRoundElapsed?: number): void;
  /** Settle the watched task (flush open streams, record stats/elapsed time). */
  endTask?(elapsedMs?: number): void;
}
