/**
 * How a subagent's latest round ended, by its own records on this page: `stopped` when an abort
 * closed it, `failed` when its last request ended in an error nothing retried, else `done`.
 */
import type { StreamModel } from "@prismshadow/penguin-web/internal";

export type SubagentEnd = "done" | "failed" | "stopped";

export function subagentEnd(model: StreamModel): SubagentEnd {
  for (let i = model.items.length - 1; i >= 0; i--) {
    const item = model.items[i]!;
    // The Task's figures come behind whatever ended it.
    if (item.kind === "task_stats") continue;
    if (item.kind === "abort") return "stopped";
    if (item.kind === "llm_error") return "failed";
    if (item.kind === "reconnect") return item.gaveUp ? "failed" : "done";
    return "done";
  }
  return "done";
}
