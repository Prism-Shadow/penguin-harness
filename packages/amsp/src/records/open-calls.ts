/**
 * When a tool call is over, read out of its Session's records: the one rule for every reader that
 * keeps the calls still open, such as a client's open questions, a timeline's lanes or the prompts
 * of subagents about to start.
 *
 * A call is over with its output. It can also end without one:
 * - Its Request did not complete, and nobody had decided the call: it is never dispatched. One
 *   that was allowed runs on to its output.
 * - The next Request of its Session begins, or the run ends with an `abort`: both come after every
 *   output there will be. This also ends the calls of a process that died.
 */
import type { AmspRecord, MessageOrigin } from "./types.js";

/** A call as its readers tell it apart: its id, and the chain of the child Session that made it (absent or empty: the main one). */
export interface CallRef {
  toolCallId: string;
  origin?: readonly MessageOrigin[] | undefined;
}

/** What the rule reads of a record. */
type Evidence = Pick<AmspRecord, "payload" | "origin">;
interface Fields {
  type?: string;
  tool_call_id?: string;
  status?: string;
}

/** Whether `record` ends `call`. `decided`: the call has an `approval_decision` on record. */
export function endsCall(record: Evidence, call: CallRef, decided: boolean): boolean {
  const p = record.payload as Fields;
  switch (p.type) {
    case "tool_call_output":
      return p.tool_call_id === call.toolCallId && sameSession(record.origin, call.origin);
    case "request_end":
      return isIncomplete(p) && !decided && sameSession(record.origin, call.origin);
    case "request_begin":
    case "abort":
      return sameSession(record.origin, call.origin);
    default:
      return false;
  }
}

/** Whether `record` takes back the question whether `call` may run: it was decided, here or elsewhere, or it is over. */
export function endsQuestion(record: Evidence, call: CallRef): boolean {
  const p = record.payload as Fields;
  return p.type === "approval_decision"
    ? p.tool_call_id === call.toolCallId && sameSession(record.origin, call.origin)
    : endsCall(record, call, false);
}

/**
 * Whether an output with this `status` says that its call never ran: the run was stopped before
 * anyone decided it. The time since the call was a wait then, not its execution.
 */
export function neverRan(status: unknown, decided: boolean): boolean {
  return status === "aborted" && !decided;
}

/** A Trace from before requests recorded how they ended carries no status: nothing says the Request failed. */
const isIncomplete = (end: Fields): boolean =>
  end.status !== undefined && end.status !== "completed";

function sameSession(
  a: readonly MessageOrigin[] | undefined,
  b: readonly MessageOrigin[] | undefined,
): boolean {
  const length = a?.length ?? 0;
  return length === (b?.length ?? 0) && (length === 0 || a!.every((id, i) => id === b![i]));
}
