/**
 * The outputs the engine writes for a tool call itself, and the pairing of outputs with calls.
 * Pure. Running a call — the approval boundary and the Environment — is `context-engine.ts`.
 */
import { toolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord, ApprovalDecision } from "@prismshadow/amsp/records";
import type { PreToolUseOutcome } from "../interfaces/index.js";
import { toolCallIdOf } from "./payloads.js";

/**
 * The output of a call that was not allowed to run: one fixed line naming who refused — a
 * pre-tool-use hook (with its reason), the command policy (`forbidden`), or the user.
 */
export function deniedOutput(
  toolCallId: string,
  decision: ApprovalDecision,
  hooked: PreToolUseOutcome | null,
): AmspRecord {
  const output =
    hooked?.decision === "deny"
      ? `Tool call denied by the ${hooked.name ?? "pre_tool_use"} hook${hooked.reason ? `: ${hooked.reason}` : ""}.`
      : decision === "forbidden"
        ? "Tool call denied by policy."
        : "Tool call denied by user.";
  return toolCallOutput({ output, toolCallId, status: "aborted" });
}

/** The output of a call the run was stopped in front of, whether it waited for a hook, for a person or for its turn: nobody had decided it, so it never ran. */
export function notRunOutput(toolCallId: string): AmspRecord {
  return toolCallOutput({
    output: "[not run: stopped before this call started]",
    toolCallId,
    status: "aborted",
  });
}

/** The output of a call that could not run or broke while running: a `fatal` `[tool error]` line. */
export function toolErrorOutput(toolCallId: string, message: string): AmspRecord {
  return toolCallOutput({ output: `[tool error] ${message}`, toolCallId, status: "fatal" });
}

/**
 * The output answering each call, in call order and once per tool_call_id (a provider reusing
 * an id is answered once, by the latest output); undefined for a call that has none. Outputs
 * arrive in completion order, and the model is answered in the order it asked.
 */
export function outputsInCallOrder(
  ids: readonly string[],
  outputs: readonly AmspRecord[],
): (AmspRecord | undefined)[] {
  const byId = new Map<string, AmspRecord>();
  for (const output of outputs) {
    const id = toolCallIdOf(output);
    if (id !== undefined) byId.set(id, output);
  }
  return [...new Set(ids)].map((id) => byId.get(id));
}
