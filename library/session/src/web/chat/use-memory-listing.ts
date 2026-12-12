/** Shared by the panel and deleted-row filtering. The caller stabilizes changes across streaming ticks. */
import { useEffect, useState, type ReactNode } from "react";
import { api, failureNode, type MemoryChangeRow } from "@prismshadow/penguin-web/internal";
import type { ScopeFiles } from "./memory-nav";

export function useMemoryListing(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  wanted: boolean,
  changes: readonly MemoryChangeRow[],
  sessionId: string | null,
) {
  const key = JSON.stringify([projectId, agentId, machineId, sessionId]);
  const [state, setState] = useState<{
    key: string;
    changes: readonly MemoryChangeRow[];
    scopes: ScopeFiles[] | null;
    /** Why the listing could not be read, with 「[报告问题]」 for a failure; null once it was. */
    error: ReactNode;
  } | null>(null);

  useEffect(() => {
    if (!wanted || projectId === null || agentId === null || sessionId === null) return;
    let cancelled = false;
    void (async () => {
      try {
        const changed = new Set(changes.flatMap((c) => (c.scopeKey ? [c.scopeKey] : [])));
        const scopes = await api.getSessionMemory(
          projectId,
          agentId,
          sessionId,
          machineId,
          changed,
        );
        if (!cancelled) setState({ key, changes, scopes, error: null });
      } catch (err) {
        if (!cancelled) {
          setState({
            key,
            changes,
            scopes: null,
            error: failureNode(err, { what: "an Agent's memory could not be listed" }),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, projectId, agentId, machineId, key, changes, sessionId]);

  // Only the matching response can establish whether a changed file was deleted.
  if (state?.key !== key || state.changes !== changes)
    return { machineId, scopes: null, error: null };
  return { machineId, scopes: state.scopes, error: state.error };
}
