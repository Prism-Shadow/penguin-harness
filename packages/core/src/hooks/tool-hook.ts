/**
 * The hooks around a tool call: `pre_tool_use` before it, `tool_result` after it.
 *
 * Pre-tool-use hooks — consulted by `context_engine` once per complete tool call, BEFORE
 * the approval boundary. A hook is told which call is up (name, id, raw argument JSON) plus
 * where the Session's record is, and answers with a decision: `deny` refuses the call (the
 * model reads the hook's reason in the denied output), `allow` approves it without asking
 * the host, no answer leaves the call to the normal approval flow. The first decision wins;
 * every non-void answer is recorded as one `hook` event on the stream and in the Trace. A
 * hook that throws is recorded with the error as its reason and treated as having no
 * opinion.
 *
 * Two boundaries hold by construction: the project command policy outranks a hook `allow`
 * (the Session downgrades a policy-vetoed allow before the engine sees it — hook packages
 * live in agent-writable state and must not override Project-owned security config), and a
 * `deny` can only ever narrow what would have run.
 *
 * Tool-result hooks — consulted once per result, before the model reads it. A hook is told the
 * call, the result's text and its status, and may answer with the text the model reads instead.
 * The status and any images stay as they are.
 *
 * Hooks installed into an Agent's `agent_state/hooks/` are scripts run through
 * script-hook.ts; the in-process interface here is what SDK embedders and tests register
 * directly. Docs: /docs/agent-loop § "Hooks".
 */
import { hookEvent } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolStatus } from "@prismshadow/amsp/records";
import type { PreToolUseOutcome } from "../interfaces/index.js";
import { failedAnswer } from "./answer.js";

/** What a pre-tool-use hook is told: the call under decision, and where the Session's record is. */
export interface PreToolUseHookInput {
  sessionId: string;
  /** Absolute path of the Trace file being written (absent for a Trace-less Session). */
  tracePath?: string;
  toolName: string;
  toolCallId: string;
  /** The call's raw argument JSON, as the model wrote it. */
  argumentsJson: string;
  signal?: AbortSignal;
}

/** A pre-tool-use hook's answer; `undefined` (no answer) means "no opinion, nothing to record". */
export interface PreToolUseHookResult {
  /** `deny` refuses the call with `reason` in its output; `allow` approves without asking the host. Omitted: the hook only leaves a record. */
  decision?: "allow" | "deny";
  /** One line for people — the `hook` event carries it, and a deny puts it in the denied output. */
  reason?: string;
  /** The hook's own structured record, scalars only — the `hook` event carries it. */
  output?: Record<string, string | number | boolean>;
}

/** A named pre-tool-use hook. The name identifies its `hook` events and the denied output line. */
export interface PreToolUseHook {
  name: string;
  run(input: PreToolUseHookInput): Promise<PreToolUseHookResult | void>;
}

/**
 * Runs the pre-tool-use hooks in registration order and turns every non-void answer into a
 * `hook` event. The first decision wins; later answers are recorded but not honored. A
 * throwing hook is recorded with the error as its reason.
 */
export async function runPreToolUseHooks(
  hooks: readonly PreToolUseHook[],
  input: PreToolUseHookInput,
): Promise<PreToolUseOutcome> {
  const outcome: PreToolUseOutcome = { events: [], decision: null };
  for (const hook of hooks) {
    let result: PreToolUseHookResult | void;
    try {
      result = await hook.run(input);
    } catch (err) {
      result = failedAnswer(err);
    }
    if (!result) continue;
    if (outcome.decision === null && result.decision !== undefined) {
      outcome.decision = result.decision;
      outcome.name = hook.name;
      if (result.reason !== undefined) outcome.reason = result.reason;
    }
    outcome.events.push(
      hookEvent({
        hook: "pre_tool_use",
        name: hook.name,
        ...(result.decision !== undefined ? { decision: result.decision } : {}),
        ...(result.reason !== undefined ? { reason: result.reason } : {}),
        ...(result.output !== undefined ? { output: result.output } : {}),
      }),
    );
  }
  return outcome;
}

/** What a tool-result hook is told: the call that ran, and what it returned. */
export interface ToolResultHookInput extends PreToolUseHookInput {
  /** The result's text, or what the hook before this one made of it. */
  result: string;
  status: ToolStatus;
}

/** A tool-result hook's answer; no answer, or a blank `result`, leaves the text as it is. */
export interface ToolResultHookResult {
  /** The text the model reads instead. */
  result?: string;
}

/** A named tool-result hook. The name identifies its `hook` events. */
export interface ToolResultHook {
  name: string;
  run(input: ToolResultHookInput): Promise<ToolResultHookResult | void>;
}

/** Characters a hook may add to a result: room for a note, never for flooding the context. */
const MAX_ADDED_CHARS = 16_000;

/**
 * Runs the tool-result hooks in registration order, each on the text the one before it left.
 * Returns one `hook` event per hook that changed the text, with the text it made, or failed: a
 * hook that throws or answers with too long a text changes nothing. The last text is the model's.
 */
export async function runToolResultHooks(
  hooks: readonly ToolResultHook[],
  input: ToolResultHookInput,
): Promise<AmspRecord[]> {
  const events: AmspRecord[] = [];
  let text = input.result;
  for (const hook of hooks) {
    try {
      const next = (await hook.run({ ...input, result: text }))?.result;
      if (next === undefined || next.trim() === "" || next === text) continue;
      if (next.length > text.length + MAX_ADDED_CHARS) {
        throw new Error(`the answer adds more than ${MAX_ADDED_CHARS} characters to the result`);
      }
      text = next;
      const output = { tool_call_id: input.toolCallId, result: text };
      events.push(hookEvent({ hook: "tool_result", name: hook.name, output }));
    } catch (err) {
      events.push(hookEvent({ hook: "tool_result", name: hook.name, ...failedAnswer(err) }));
    }
  }
  return events;
}
