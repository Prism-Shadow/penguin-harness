/**
 * UI-neutral types shared by interactive terminal surfaces (the readline REPL and future
 * full-screen TUI frontends). Carries no terminal, readline, ANSI or renderer concrete types.
 */
import type { DefaultChatThinkingLevel, ThinkingLevelName } from "@prismshadow/penguin-core";
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import type { ModelTarget } from "../switch-model-command.js";
import type { ModelThinkingFacts } from "../thinking-command.js";

/**
 * What a new interactive chat's Session is created with at the first message: the CLI flags,
 * the calling Session's values when running inside an agent, and what `/thinking` and
 * `/switch-model` changed before the first message. No model is the Project's default; no
 * level is the agent's configured one.
 */
export interface PendingSession {
  workspace: string;
  modelId?: string;
  provider?: string;
  approvalMode?: string;
  thinkingLevel?: ThinkingLevelName;
}

/**
 * How a message submitted while the Session is busy is delivered via `POST /tasks`:
 * - `steer`: sends `steerIfBusy: true` (steers a running Task; queues behind compaction).
 * - `queue`: sends `queueIfBusy: true` (queues as a follow-up for after the active run).
 */
export type BusySendMode = "steer" | "queue";

/** Validated startup options shared by interactive CLI entrypoints (`chat`, and future `tui`/`cli`). */
export interface InteractiveLaunchOptions {
  projectId?: string;
  agentId?: string;
  workspace?: string;
  modelId?: string;
  provider?: string;
  approve?: string;
  approvalMode: string;
  thinking?: DefaultChatThinkingLevel;
  resume?: string | true;
  verbose: boolean;
  server?: string;
}

/** Display-ready metadata for an interactive session's opening banner or header. */
export interface InteractiveBannerInfo {
  agentId: string;
  workspace: string;
  modelDisplay: string;
  connectionLabel: string;
  readinessNotice: string | null;
  isNewConversation: boolean;
}

/** Structured diagnostic for a failed interactive API call. */
export interface InteractiveErrorInfo {
  message: string;
  /** True when the server rejected `steerIfBusy` with `task_in_progress` (older server). */
  serverTooOld: boolean;
}

/** Model-specific thinking metadata attached to non-error `/thinking` outcomes. */
export interface ThinkingModelDetails {
  /** Model row thinking facts from `GET /models`, or undefined when unreported (older server). */
  thinking: ModelThinkingFacts | undefined;
  /** Distinct levels offered on the current model (>= 2), or undefined to fall back to all levels. */
  choices: readonly string[] | undefined;
  /** Effective level the model applies when it does not list the requested/current level. */
  appliedAs: string | undefined;
  /** Localized note naming `appliedAs` (without trailing newline), or null when not remapped. */
  appliedNote: string | null;
}

/** Result of applying `/thinking` or `/thinking <level>`. */
export type ThinkingOutcome =
  | { kind: "invalid"; value: string }
  | ({ kind: "current"; label: string } & ThinkingModelDetails)
  | ({ kind: "held"; level: DefaultChatThinkingLevel } & ThinkingModelDetails)
  | ({ kind: "pinned"; level: DefaultChatThinkingLevel } & ThinkingModelDetails)
  | { kind: "error"; message: string };

/** Immediate evaluation of `/switch-model` before running a live switch turn. */
export type SwitchModelCommandOutcome =
  | { kind: "usage_error" }
  | { kind: "current"; label: string }
  | { kind: "held"; label: string; readinessNotice: string | null }
  | { kind: "needs_turn"; target: ModelTarget };

/** Result of executing a live `/switch-model` request against an active Session. */
export type SwitchModelOutcome =
  | {
      kind: "switched";
      previousLabel: string;
      currentLabel: string;
      changed: boolean;
      streamed: boolean;
    }
  | { kind: "refused"; message: string };

/** Result of executing `/compact` against an active Session. */
export type CompactOutcome = { kind: "compacted" } | { kind: "nothing" };

/** Result of executing `/clear` against an active Session. */
export type ClearOutcome = {
  kind: "cleared";
  previousSessionId: string;
  resumeCommand: string | null;
};

/** Result of executing a user message or `/goal` turn, including lazy-create and first-message rollback state. */
export type TurnOutcome =
  | { status: "completed" }
  | { status: "session_create_failed"; error: unknown; messageKept: true }
  | { status: "failed"; error: unknown; messageKept: boolean };

/** Result of posting a message to `POST /tasks`. */
export type SendMessageResult = TaskCreateResponse;
