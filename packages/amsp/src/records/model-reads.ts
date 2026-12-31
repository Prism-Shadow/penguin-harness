/**
 * What the model read of a tool result that `tool_result` hooks changed. The `tool_call_output`
 * record keeps the tool's own text; each hook that changed it left a `hook` event behind it with
 * the text it made. Whoever rebuilds or measures the model's input reads the records through
 * `recordsAsModelReads`.
 */
import type { AmspPayload, AmspRecord, HookPayload, ToolCallOutputPayload } from "./types.js";

/** The result a `tool_result` hook's event changed, and the text it made; null for any other payload. */
export function changedResult(payload: AmspPayload): { toolCallId: string; text: string } | null {
  const p = payload as Partial<HookPayload>;
  if (p.type !== "hook" || p.hook !== "tool_result") return null;
  const { tool_call_id: toolCallId, result: text } = p.output ?? {};
  return typeof toolCallId === "string" && typeof text === "string" ? { toolCallId, text } : null;
}

/** The records with every changed tool result carrying the text the model read as its `output`. */
export function recordsAsModelReads(records: readonly AmspRecord[]): AmspRecord[] {
  const read = [...records];
  const resultAt = new Map<string, number>();
  for (const [i, record] of records.entries()) {
    const p = record.payload as Partial<ToolCallOutputPayload>;
    if (p.type === "tool_call_output" && p.tool_call_id) resultAt.set(p.tool_call_id, i);
    const changed = changedResult(record.payload);
    const at = changed ? resultAt.get(changed.toolCallId) : undefined;
    if (!changed || at === undefined) continue;
    const result = records[at] as AmspRecord<ToolCallOutputPayload>;
    read[at] = { ...result, payload: { ...result.payload, output: changed.text } };
  }
  return read;
}
