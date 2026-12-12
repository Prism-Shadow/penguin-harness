/**
 * Vocabulary both sides of the engine share.
 *
 * These are the types that resist the LLM/Environment split because both contracts genuinely
 * need them: the tool schema Environment produces and the LLM consumes, the thinking level a
 * Session sets and both a request and a spawned child carry, and the approval callback that
 * touches all three boundaries (Human answers it, the engine calls it, Environment forwards
 * it to derived sessions).
 *
 * Docs: packages/docs/content/interfaces.{zh,en}.md (site path /docs/interfaces).
 */
import type {
  ApprovalDecision,
  ErrorCode,
  AmspRecord,
  ToolCallPayload,
} from "@prismshadow/amsp/records";

// ToolDefinition is defined with the records (@prismshadow/amsp: the tool_list_ready event carries the full tool schema); re-exported here to keep the original import path.
export type { ToolDefinition } from "@prismshadow/amsp/records";

/**
 * Thinking level of one request. Shared: the LLM takes it per request and as a construction
 * default, and a spawned child Session inherits or overrides it. Defined with the records
 * (`request_begin.thinking_level` records it), re-exported here at its old path.
 */
export type { ThinkingLevelName } from "@prismshadow/amsp/records";

/** Recursive JSON value type used across CodeMode requests, structured tool outputs, and redaction. */
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/**
 * How a run was cut off early, returned as the **return value** of the run generators
 * (`ContextEngine.run` / `Session.run` / `SubagentHandle.run`): `null` means the run ran
 * to completion. The engine knows which exit it took, so consumers that must not treat a
 * cut-off run as finished (the goal hook deciding whether to re-fire a round, a subagent
 * round reporting completion) read this instead of re-deriving it from the stream —
 * failures emit no abort event, only their terminal request_end / compaction_end records.
 * `abort` is a user interruption; `llm_failure` a terminal LLM request failure;
 * `compaction_failure` no next context could be opened mid-task (at a Task boundary the same
 * failure is advisory and the run returns null); `max_turns` the Task's turn cap — the
 * engine closes the Task with an `abort` record coded `max_turns` and holds the pending input
 * as carry-over for the next run. The error pair mirrors the terminal record's `error_code` /
 * `error_message`.
 */
export interface RunCutoff {
  kind: "abort" | "llm_failure" | "compaction_failure" | "max_turns";
  errorCode?: ErrorCode;
  errorMessage?: string;
}

/**
 * Why a call is put to the host beyond its approval mode — today one kind: a command-policy
 * `ask` rule matched it (`rule` is that rule's name). A host that receives one must not answer
 * by mode alone (allow-all would wave the call through): it puts the call to a person, or
 * denies it when it cannot.
 */
export interface ApprovalReason {
  kind: "policy";
  rule: string;
}

/** What `Session` tells an {@link ApproveFn} besides the call itself; empty means an ordinary call, decided by the approval mode. */
export interface ApprovalContext {
  /** Present when the Project's security policy asks for a person (see {@link ApprovalReason}). */
  reason?: ApprovalReason;
  /** Present when the tool call is invoked from inside a CodeMode execution (PRFC-0044 §4.4). */
  codemode?: {
    executionId: string;
    entrypoint: "tool" | "cli";
    parentToolCallId?: string;
    phase?: "prepare_read" | "prepare_write" | "review";
  };
  /** Per-call abort signal so a cancelled or timed-out CodeMode call can withdraw its pending approval. */
  signal?: AbortSignal;
  /** Populated by the approval layer to explain a denial (`approval_denied`, `approval_unavailable`, or `cancelled`). */
  outcome?: {
    code?: "approval_denied" | "approval_unavailable" | "cancelled";
    message?: string;
  };
}

/**
 * Per-tool approval callback: the Human boundary gives allow/deny for each complete `tool_call`.
 * `context_engine` calls it once per tool call within a turn, with the call alone. Subagents
 * forward the parent's approval callback, so the child Agent **inherits the parent Agent's
 * approval mode**. The third decision, `"forbidden"`, is never a host's answer: `Session.run`
 * wraps the injected callback with the project sandbox command policy (see
 * {@link CommandPolicyConfig}). A call a `deny` rule matches answers `"forbidden"` without the
 * wrapped callback being consulted; a call an `ask` rule matches reaches it with
 * `context.reason`, which the host answers by asking a person whatever its approval mode. The
 * context is optional, so a one-argument callback still fits — it then decides an `ask` hit
 * like any other call.
 * Docs: /docs/interfaces § "ApproveFn".
 */
export type ApproveFn = (
  toolCall: AmspRecord<ToolCallPayload>,
  context?: ApprovalContext,
) => Promise<ApprovalDecision>;

/**
 * What one pass over the pre-tool-use hooks produced, handed to `context_engine` by the
 * Session-wired {@link PreToolUseFn}: the `hook` events to record (every non-void answer,
 * in hook order), and the first decision — `"deny"` refuses the call without consulting the
 * approval callback, `"allow"` approves it the same way (the project command policy still
 * outranks an allow: the Session downgrades a policy-vetoed allow to `null` before the
 * engine sees it), `null` leaves the call to the normal approval boundary. `name` / `reason`
 * are the deciding hook's, for the denied output line the model reads.
 */
export interface PreToolUseOutcome {
  events: AmspRecord[];
  decision: "allow" | "deny" | null;
  name?: string;
  reason?: string;
}

/**
 * Pre-tool-use hook consult: called by `context_engine` once per complete `tool_call`,
 * BEFORE the approval callback. Wired by the Session from the Agent's installed hook
 * packages (`hooks.json` `pre_tool_use` commands); absent when none are installed, and the
 * engine then goes straight to approval.
 * Docs: /docs/agent-loop § "Hooks".
 */
export type PreToolUseFn = (
  toolCall: AmspRecord<ToolCallPayload>,
  context?: { codemode?: boolean; signal?: AbortSignal | undefined },
) => Promise<PreToolUseOutcome | null>;

/**
 * What one pass over the user-prompt hooks produced, handed to `context_engine` by the
 * Session-wired {@link UserPromptFn}: the records in hook order — one harness-stamped user
 * text per non-empty `context` a hook answered, one `hook` event per hook that failed. The
 * engine yields and writes them right behind the Prompt; the user texts join the Task's
 * first request input.
 */
export interface UserPromptOutcome {
  records: AmspRecord[];
}

/**
 * User-prompt hook consult: called by `context_engine` once at the start of a run, after
 * the Prompt is written and before the first request, with the run's new input. Wired by
 * the Session from the Agent's installed hook packages (`hooks.json` `user_prompt`
 * commands); answers null when the input carries no text of the user's own or no hook is
 * due, and the engine then sends the Prompt as it is.
 * Docs: /docs/agent-loop § "User-prompt hooks".
 */
export type UserPromptFn = (
  input: AmspRecord[],
  signal?: AbortSignal,
) => Promise<UserPromptOutcome | null>;

/**
 * What a command-policy hit does: `deny` refuses the call as `"forbidden"` without asking
 * anyone; `ask` hands it to the host's {@link ApproveFn} with a policy reason, which puts it to
 * a person whatever the approval mode.
 */
export type CommandPolicyAction = "deny" | "ask";

/**
 * One command-policy rule — plain project-editable data: a name (identifies the rule in the
 * settings UI), a regex source tested against the whitespace-normalized command, an optional
 * free-text description, a per-rule switch, and what a hit does.
 * Docs: /docs/configuration § "Command policy".
 */
export interface CommandPolicyRule {
  name: string;
  /** JavaScript regex source (no flags). */
  pattern: string;
  /** What the rule catches (free text, shown in the settings UI). */
  description?: string;
  /** Per-rule switch; absent = true. */
  enabled?: boolean;
  /** What a hit does; absent = `"deny"`. */
  action?: CommandPolicyAction;
}

/**
 * The project sandbox command policy (the `[command_policy]` block of
 * `.project_config.toml`, threaded into every Session the Agent creates). `Session.run`
 * wraps the injected approval callback with it, so a `deny` hit is refused without the human
 * being asked and an `ask` hit is put to a person — under every approval mode. It is
 * Project-owned security config, deliberately
 * outside Agent State so the Agent cannot rewrite it. It applies only while `enabled` is
 * `true`: an absent config, or one that does not say `enabled: true`, applies no rule. The
 * factory rule set is seeded into new projects like model presets (copied at creation, never
 * rewritten), and an absent `rules` list means the factory set. An accident guardrail, not a
 * security boundary — see
 * internal/command-policy.ts for what walks past it.
 * Docs: /docs/configuration § "Command policy".
 */
export interface CommandPolicyConfig {
  /** Master switch: only `true` turns the policy on; absent = off. */
  enabled?: boolean;
  /** The rule list; absent = the factory set (a stored empty list means no rules). A `deny` hit outranks an `ask` hit; within one action the first match in list order names the rule. */
  rules?: CommandPolicyRule[];
}
