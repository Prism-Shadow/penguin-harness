/**
 * Model-visible projection of a settled `tool_call_output` (PRFC-0017 `ToolResultTransform`).
 * Live execution and Trace replay consume `hook_projection.output` without mutating the raw record.
 */
import type { AmspPayload, AmspRecord } from "@prismshadow/amsp/records";

/** Applies a valid `hook_projection` to a complete `tool_call_output`, returning a shallow copy. */
export function projectHookOutput<P extends AmspPayload>(record: AmspRecord<P>): AmspRecord<P> {
  if (record.type !== "model_msg") return record;
  const payload: AmspPayload = record.payload;
  if (!("type" in payload) || payload.type !== "tool_call_output") return record;
  const projection = record.hook_projection;
  const output = projection?.output;
  if (typeof output !== "string" || typeof projection?.source !== "string") return record;
  if (payload.output === output) return record;
  return { ...record, payload: { ...payload, output } as P };
}
