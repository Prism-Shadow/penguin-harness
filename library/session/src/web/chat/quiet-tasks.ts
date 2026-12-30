/**
 * Tasks the conversation does not show, because nothing in them is meant for the reader.
 *
 * A stop hook that runs a flow of background subagents opens many: each completion notice that it
 * takes itself, before the model, and each turn that only starts the next subagents. The subagents
 * are listed in their panel and in the status line, so a row for every notice and every start would
 * only push the replies apart. Such a Task shows as soon as there is anything else in it: a reply,
 * another tool, an error, a stop, a call that waits for the person or was refused.
 *
 * Kept free of React so the rule is testable on its own (test/quiet-tasks.test.ts); the transcript
 * applies it in MessageItems.
 */
import type { ChatItem, ToolCallItem } from "@prismshadow/penguin-web/internal";

/** The tools whose work has a place of its own on the page. */
const ON_THE_PANEL = new Set(["run_subagent", "input_subagent"]);

function isQuiet(item: ChatItem, waits: (call: ToolCallItem) => boolean): boolean {
  if (item.kind === "thinking" || item.kind === "task_stats" || item.kind === "subagent")
    return true;
  if (item.kind !== "tool_call" || !ON_THE_PANEL.has(item.name)) return false;
  return !waits(item) && (item.decision ?? "allow") === "allow";
}

/** Whether an item is the input of a Task that only starts subagents, as its hook announced it. */
export const startsQuietly = (item: ChatItem): boolean =>
  item.kind === "user_text" && item.callsOnly === true;

/** The items to show; `waits` says whether a call waits for the person's approval. */
export function withoutQuietTasks(
  items: ChatItem[],
  waits: (call: ToolCallItem) => boolean,
): ChatItem[] {
  if (!items.some((item) => item.kind === "user_text" && (item.unasked || item.callsOnly)))
    return items;
  const shown: ChatItem[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    if (item.kind === "user_text" && item.unasked) {
      // What subagents used meanwhile is on the row that closes this Task, live only.
      while (items[i + 1]?.kind === "task_stats") i += 1;
      continue;
    }
    if (startsQuietly(item)) {
      let end = i + 1;
      while (end < items.length && isQuiet(items[end]!, waits)) end += 1;
      const next = items[end];
      if (next === undefined || next.kind === "user_text" || next.kind === "user_image") {
        i = end - 1;
        continue;
      }
    }
    shown.push(item);
  }
  return shown;
}
