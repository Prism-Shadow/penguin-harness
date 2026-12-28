/**
 * The outputs the engine writes for a tool call itself, and the pairing of outputs with calls.
 * Pure. Running a call — the approval boundary and the Environment — is `context-engine.ts`.
 */
import { toolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ApprovalAnswer, PreToolUseOutcome } from "../interfaces/index.js";
import { toolCallIdOf } from "./payloads.js";

/**
 * The output of a call that was not allowed to run: one fixed line naming who refused — a
 * pre-tool-use hook (with its reason), the command policy (`forbidden`), nobody (`unattended`:
 * the call needs a person and none is there), or the user.
 */
export function deniedOutput(
  toolCallId: string,
  answer: ApprovalAnswer,
  hooked: PreToolUseOutcome | null,
): AmspRecord {
  const output =
    hooked?.decision === "deny"
      ? `Tool call denied by the ${hooked.name ?? "pre_tool_use"} hook${hooked.reason ? `: ${hooked.reason}` : ""}.`
      : answer === "forbidden"
        ? "Tool call denied by policy."
        : answer === "unattended"
          ? "Tool call denied: it needs approval, and nobody is watching this session to give it. No one has seen this call or decided on it; the same call will be denied again."
          : "Tool call denied by user.";
  return toolCallOutput({ output, toolCallId, status: "aborted" });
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
