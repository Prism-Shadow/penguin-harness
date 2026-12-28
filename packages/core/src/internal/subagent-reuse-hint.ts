/**
 * The continuation hint a parent agent reads every time a subagent's run completes: in a
 * `run_subagent` result that finished inside its window, in an `input_subagent` poll that sees
 * the run end, and in the subagent's `[background_task_done]` notice. A subagent keeps its
 * whole conversation after a run, so related follow-up work belongs on that same session, not
 * on a fresh child that starts from nothing. Repeated on every completion, so it stays two
 * short lines; only a completed run carries it — a failed or stopped one keeps its id visible
 * through the note it already has, without being pushed for reuse.
 */
export function subagentReuseHint(subagentId: string): string {
  return (
    `For related follow-up work, reuse this session with ` +
    `input_subagent(subagent_id="${subagentId}", prompt=...).\n` +
    `This preserves its conversation history and context.`
  );
}
