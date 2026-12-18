/**
 * Model-visible projection of a settled `tool_call_output` record (PRFC-0017 `ToolResultTransform`).
 *
 * The Trace keeps raw `payload.output`, `payload.status`, `images`, and any provider `fidelity`
 * immutable alongside `hook_projection`. Live execution and Trace replay pass complete tool
 * outputs through `projectHookOutput` for model consumption without mutating the raw record or
 * re-invoking hooks.
 */
import type { AmspPayload, AmspRecord, ToolCallOutputPayload } from "@prismshadow/amsp/records";

/**
 * Applies a valid `hook_projection` to a complete `tool_call_output` record, returning a shallow
 * projected copy with `payload.output` replaced. Original record, raw output, `status`, `images`,
 * and any provider `fidelity` are preserved untouched; non-`tool_call_output` records (including
 * streaming `partial_tool_call_output`) and invalid/absent projections are returned as-is.
 */
export function projectHookOutput<P extends AmspPayload>(record: AmspRecord<P>): AmspRecord<P> {
  if (record.type !== "model_msg") return record;
  const payload = record.payload as unknown;
  if (
    payload === null ||
    typeof payload !== "object" ||
    (payload as { type?: unknown }).type !== "tool_call_output"
  ) {
    return record;
  }
  const projection = record.hook_projection as unknown;
  if (projection === null || typeof projection !== "object" || Array.isArray(projection)) {
    return record;
  }
  const { output, source } = projection as { output?: unknown; source?: unknown };
  if (typeof output !== "string" || typeof source !== "string") return record;
  const toolOutput = payload as ToolCallOutputPayload;
  if (toolOutput.output === output) return record;
  return {
    ...record,
    payload: {
      ...toolOutput,
      output,
    } as unknown as P,
  };
}
