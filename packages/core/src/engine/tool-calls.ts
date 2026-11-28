/**
 * Tool calls: one call through the approval boundary and the Environment, and the outputs that
 * answer a batch of calls. A turn dispatches each call as it arrives; a compaction answers a
 * committed reply's calls after it.
 */
import {
  approvalDecision,
  isCompleteModelMessage,
  isSessionMeta,
  subagentEvent,
  toolCallOutput,
} from "@prismshadow/amsp/records";
import type { AmspRecord, ApprovalDecision, ToolCallPayload } from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  EnvironmentInterface,
  PreToolUseFn,
  PreToolUseOutcome,
} from "../interfaces/index.js";
import { errorMessage } from "../internal/error-message.js";
import type { MergeQueue } from "../internal/merge-queue.js";

/** What running a call needs from the engine. */
export interface ToolHost {
  readonly environment: EnvironmentInterface;
  /** Best-effort Trace write (see ContextTrace.write). */
  write(msg: AmspRecord): Promise<void>;
}

/** Where a batch's records go: the stream its consumer drains, and the complete outputs collected. */
export interface ToolRun {
  queue: MergeQueue;
  /** One complete output per answered call, in completion order (see `outputsByCall`). */
  outputs: AmspRecord[];
}

/** The output of a call that did not run to its end because the user interrupted. */
export function interruptedOutput(toolCallId: string): AmspRecord {
  return toolCallOutput({
    output: "[interrupted: tool aborted by user]",
    toolCallId,
    status: "aborted",
  });
}

/** The output of a call that failed without running, or whose tool threw: `[tool error] <message>`. */
export function toolErrorOutput(toolCallId: string, message: string): AmspRecord {
  return toolCallOutput({ output: `[tool error] ${message}`, toolCallId, status: "fatal" });
}

/**
 * The output answering each call, in call order and once per tool_call_id (a provider reusing
 * an id is answered once); undefined for a call that has none.
 */
export function outputsByCall(
  ids: readonly string[],
  outputs: readonly AmspRecord[],
): (AmspRecord | undefined)[] {
  const byId = new Map<string, AmspRecord>();
  for (const out of outputs) {
    const id = (out.payload as { tool_call_id?: string }).tool_call_id;
    if (id !== undefined) byId.set(id, out);
  }
  return [...new Set(ids)].map((id) => byId.get(id));
}

/**
 * A turn's call: the pre-tool-use hooks are consulted, every answer recorded as a `hook` event
 * in stream order, then the call goes through the approval boundary. A consult that throws
 * collapses to no opinion — a broken hook must not decide anything.
 */
export async function dispatchToolCall(
  host: ToolHost,
  call: AmspRecord<ToolCallPayload>,
  run: ToolRun,
  opts: {
    approve: ApproveFn;
    preToolUse?: PreToolUseFn | undefined;
    signal?: AbortSignal | undefined;
  },
): Promise<void> {
  const { approve, preToolUse, signal } = opts;
  let hooked: PreToolUseOutcome | null = null;
  if (preToolUse) {
    try {
      hooked = await preToolUse(call);
    } catch (err) {
      process.stderr.write(`[penguin] preToolUse consult threw: ${errorMessage(err)}; ignoring.\n`);
    }
    if (hooked) {
      for (const event of hooked.events) {
        run.queue.push(event);
        await host.write(event);
      }
    }
    if (signal?.aborted) return;
  }
  // An approved call runs concurrently: neither the rest of the LLM stream nor the next
  // call's approval waits for it.
  await decideAndRun(host, call, run, approve, signal, hooked);
}

/**
 * One call through the approval boundary: the decision — the pre-tool-use hook's when it gave
 * one (deny refuses without asking, allow approves without asking: the command policy already
 * had the last word on an allow), else the approval callback's, any throw of which collapses to
 * deny so it never leaves a committed tool_use unanswered — recorded as an `approval_decision`
 * on the stream and in the Trace. A denied call gets an aborted output at once, one fixed line
 * naming the decider ("forbidden" is the command policy's answer; a hook deny names the hook
 * and its reason); an allowed one runs concurrently. Nothing is recorded once `signal` fired
 * during the decision.
 */
export async function decideAndRun(
  host: ToolHost,
  call: AmspRecord<ToolCallPayload>,
  run: ToolRun,
  approve: ApproveFn,
  signal: AbortSignal | undefined,
  hooked: PreToolUseOutcome | null = null,
): Promise<void> {
  const toolCallId = call.payload.tool_call_id;
  let decision: ApprovalDecision;
  if (hooked?.decision === "deny" || hooked?.decision === "allow") {
    decision = hooked.decision;
  } else {
    try {
      decision = await approve(call);
    } catch (err) {
      process.stderr.write(`[penguin] approve callback threw: ${errorMessage(err)}; denying.\n`);
      decision = "deny";
    }
  }
  if (signal?.aborted) return;
  const decided = approvalDecision(decision, toolCallId);
  run.queue.push(decided);
  await host.write(decided);
  if (decision === "allow") {
    run.queue.addProducer();
    void execute(host, call, run, signal, approve).finally(() => {
      run.queue.removeProducer();
    });
    return;
  }
  const denied = toolCallOutput({
    output:
      hooked?.decision === "deny"
        ? `Tool call denied by the ${hooked.name ?? "pre_tool_use"} hook${hooked.reason ? `: ${hooked.reason}` : ""}.`
        : decision === "forbidden"
          ? "Tool call denied by policy."
          : "Tool call denied by user.",
    toolCallId,
    status: "aborted",
  });
  run.queue.push(denied);
  await host.write(denied);
  run.outputs.push(denied);
}

/**
 * Runs one approved call: its partial and complete outputs go to the stream, and the complete
 * one is collected.
 *
 * The Environment is contracted to close every call with exactly one complete
 * `tool_call_output` and never to throw. It can be injected through the public API, though, and
 * this promise is not awaited: an exception that escaped would be an unhandled rejection, and
 * the missing output would leave the committed tool_use unanswered, which the provider rejects
 * on the next request. So an exception is collapsed into a failed output here, keeping exactly
 * one complete output per call.
 */
async function execute(
  host: ToolHost,
  call: AmspRecord<ToolCallPayload>,
  run: ToolRun,
  signal: AbortSignal | undefined,
  approve: ApproveFn,
): Promise<void> {
  let completed = false;
  try {
    for await (const out of host.environment.executeTool({
      toolCall: call,
      ...(signal ? { signal } : {}),
      // The approval callback travels with the call: run_subagent hands it to the child
      // Session, which inherits the parent's approval mode.
      approve,
    })) {
      run.queue.push(out);
      // A record relayed from a nested Session is forwarded to the stream and not written:
      // the child has a Trace of its own. A direct child's session_meta leaves one pointer
      // here, so reopening this Session can expand the child's Trace; a grandchild's is
      // recorded by the child. A relayed record is never collected either — a child's
      // tool_call_output pairs with none of this Session's calls.
      if (out.origin && out.origin.length > 0) {
        if (isSessionMeta(out) && out.origin.length === 1) {
          await host.write(subagentEvent(out.origin[0]!));
        }
        continue;
      }
      await host.write(out);
      if (isCompleteModelMessage(out) && out.payload.type === "tool_call_output") {
        run.outputs.push(out);
        completed = true;
      }
    }
  } catch (err) {
    if (completed) {
      // Thrown after the complete output was written: the pairing is intact.
      process.stderr.write(`[penguin] environment threw after tool output: ${errorMessage(err)}\n`);
      return;
    }
    const failed = toolErrorOutput(call.payload.tool_call_id, errorMessage(err));
    run.queue.push(failed);
    await host.write(failed);
    run.outputs.push(failed);
  }
}
