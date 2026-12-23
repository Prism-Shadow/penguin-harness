/**
 * Where the conversation's last run ended, and whether it has gone on to another model since: what
 * the line a failed or stopped run ended on offers (message-stream.tsx), and when a message goes
 * to the model chosen for it (session/use-resend-on-switch.ts).
 */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/**
 * The last item that is not housekeeping. The ended run's own stats row can settle after it, and,
 * while nothing runs, so can a compaction or another model: they leave an unfinished turn's
 * input held. Anything else that follows (a message, a new run's reply) has already sent it again.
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
