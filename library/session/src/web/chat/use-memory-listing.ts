/**
 * The open Session's memory listing, owned by chat-page and shared by two consumers: the Memory
 * panel's list/detail views, and the memory-changes card's deleted-row filtering (a changed file
 * the loaded listing doesn't carry no longer exists, so the card drops its rows — see
 * memory-nav.ts deletedChangeKeys).
 *
 * One request per load (GET …/memory/sessions/:sessionId): the User scope, the Session's own
 * Workspace scope and every scope the conversation changed — never the Agent's other Workspaces,
 * which the Agent settings Memory tab still lists in full.
 *
 * Fetches only when wanted (the panel is open, or this conversation has memory changes to
 * mark), and refetches when `changes` moves — the caller passes an identity-stable array, so
 * streaming ticks never re-fire this. Read from the server the conversation's Agent lives on
 * (`machineId`; null for this server): an Agent of the same id elsewhere is another Agent.
 */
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

  // A listing for another Session, Agent or server is not this one's: not loaded.
  if (state?.key !== key) return { machineId, scopes: null, error: null, settled: false };
  // While a refetch for newer changes is on its way the panel keeps showing the last listing
  // (no flash on every Task that touched memory), but only the listing answered for these
  // exact changes may say that a changed file was deleted (`settled`).
  return {
    machineId,
    scopes: state.scopes,
    error: state.error,
    settled: state.changes === changes,
  };
}
