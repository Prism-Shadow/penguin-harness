/**
 * Tool calls a stop hook made in the model's place (see ScriptedReply), as the model reads them.
 *
 * In the records they are ordinary calls; only their id says who made them. The model's history
 * does not hold them as calls, for two reasons. A provider may want a call to carry what only its
 * own model produces (a thought signature, a reasoning item). And a model takes the calls in its
 * history for its own habit: with the plain calls in front of it, one went on to start more
 * subagents by itself. So a call and its output become one user-side note that says so, while the
 * hook's text stays an assistant message, since the user did read it as one.
 * Docs: /docs/agent-loop § "Stop hooks".
 */
import { randomUUID } from "node:crypto";
import { imageUrlMessage, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallOutputPayload, ToolCallPayload } from "@prismshadow/amsp/records";

const HOOK_CALL_ID = /^hookcall_[0-9a-f]{24}$/;

/** A fresh id for a call a hook makes. */
export function hookCallId(): string {
  return `hookcall_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

/** The hook calls of one model context: what their outputs, which name only the id, belong to. */
export class HookCalls {
  private readonly made = new Map<string, ToolCallPayload>();

  /** The records with each hook call taken out and each output of one turned into its note. */
  asNotes(records: readonly AmspRecord[]): AmspRecord[] {
    return records.flatMap((record) => {
      const payload = record.payload as Partial<ToolCallPayload | ToolCallOutputPayload>;
      if (!HOOK_CALL_ID.test(payload.tool_call_id ?? "")) return [record];
      if (payload.type === "tool_call") {
        this.made.set(payload.tool_call_id!, payload as ToolCallPayload);
        return [];
      }
      const { output, images = [] } = payload as ToolCallOutputPayload;
      const call = this.made.get(payload.tool_call_id!);
      return [
        userText(note(call, output), "harness"),
        ...images.map((url) => imageUrlMessage(url)),
      ];
    });
  }
}

function note(call: ToolCallPayload | undefined, output: string): string {
  return [
    "[hook_tool_call]",
    "Automatic record from the harness, not the user: a hook of this Session made this tool call, not you. What follows from it is the hook's to do as well, so do not make further calls like it on your own.",
    ...(call ? [`tool: ${call.name}`, `arguments: ${call.arguments}`] : []),
    `output: ${output}`,
    "[/hook_tool_call]",
  ].join("\n");
}
