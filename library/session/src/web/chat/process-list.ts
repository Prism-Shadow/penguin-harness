/** The rules of the list of background processes in a conversation's details. */
import type { SessionProcessInfo } from "@prismshadow/penguin-server/api";
import { ApiError } from "@prismshadow/penguin-web/internal";

/** The entries that "clear exited" removes: every one that no longer runs. */
export function exitedProcessIds(
  processes: readonly Pick<SessionProcessInfo, "processId" | "running">[],
): string[] {
  return processes.filter((p) => !p.running).map((p) => p.processId);
}

/**
 * The one failure of a batch that is worth a toast. Those in `staleStatuses` only mean that the
 * list was old, and it is read anew anyway; any other fails the rest of the batch alike.
 */
export function reportableProcessFailure(
  results: readonly PromiseSettledResult<unknown>[],
  staleStatuses: readonly number[],
): { error: unknown } | null {
  for (const result of results) {
    if (result.status !== "rejected") continue;
    const error: unknown = result.reason;
    if (error instanceof ApiError && staleStatuses.includes(error.status)) continue;
    return { error };
  }
  return null;
}
