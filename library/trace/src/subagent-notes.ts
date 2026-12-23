/**
 * What a parent Trace says about the run state of its subagents, read from the notes the
 * harness itself writes: a `run_subagent` / `input_subagent` tool output ends with a note
 * naming the handle and whether the child is still running, and a `[background_task_done]`
 * notice (kind subagent) reports that a child's round ended. The latest word per handle is
 * what the parent model last heard. A child it stopped itself is settled even where the note
 * says that it is still stopping: nothing is reported of such a round.
 */
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";

/** One harness word about a subagent handle: still running, or settled. */
export interface SubagentNote {
  handle: string;
  state: "running" | "done";
}

/** The tools whose outputs carry a subagent run-state note. */
export const SUBAGENT_NOTE_TOOLS: ReadonlySet<string> = new Set(["run_subagent", "input_subagent"]);

const NOTE_RE =
  /\[(?:(?:subagent (?:running(?: in background)?|still running)|moved to the background by the user) with subagent_id ([\w-]+)|(?:subagent idle with|abort issued; the current run of) subagent_id ([\w-]+))/g;

/** The last run-state note of a subagent tool output (quoted text earlier in it is overridden by the trailing note), or null for none. */
export function subagentNoteOfOutput(output: string): SubagentNote | null {
  let last: RegExpExecArray | null = null;
  for (const m of output.matchAll(NOTE_RE)) last = m;
  if (last === null) return null;
  return last[1] !== undefined
    ? { handle: last[1], state: "running" }
    : { handle: last[2]!, state: "done" };
}

/** The handle a `[background_task_done]` subagent notice settles, or null when the text is no such notice. */
export function subagentNoteOfNotice(text: string): SubagentNote | null {
  const parsed = parseBackgroundTaskDoneMessage(text);
  if (parsed === null || parsed.done.kind !== "subagent") return null;
  return { handle: parsed.done.id, state: "done" };
}

/** Whether a note's handle names this child: its recorded handle, its full Session ID, or a suffix of at least eight characters. */
export function noteNamesChild(
  handle: string,
  child: { sessionId: string; alias: string | null },
): boolean {
  if (handle === child.alias || handle === child.sessionId) return true;
  const suffix = handle.replace(/^subagent-/, "");
  return suffix.length >= 8 && child.sessionId.endsWith(suffix);
}
