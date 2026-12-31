/** Where the last run ended, and whether the conversation has gone on to another model since. */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/**
 * The last item that is not housekeeping: a run's stats, a compaction and a change of model leave
 * the unfinished turn's input held. Anything else that follows has sent it again.
 */
export function runEnd(
  items: readonly ChatItem[],
  taskRunning: boolean,
): { at: number; switchedTo: ModelRefDto | undefined } {
  let at = items.length - 1;
  let switchedTo: ModelRefDto | undefined;
  for (; at >= 0; at--) {
    const item = items[at]!;
    if (item.kind === "task_stats") continue;
    if (taskRunning || (item.kind !== "model_change" && item.kind !== "compaction")) break;
    if (item.kind === "model_change") switchedTo ??= item.to;
  }
  return { at, switchedTo };
}
