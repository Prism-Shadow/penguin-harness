/**
 * The Agent's memory listing (overview + every scope's files), owned by chat-page and
 * shared by two consumers: the Memory panel's list/detail views, and the memory-changes
 * card's deleted-row filtering (a changed file the loaded listing doesn't carry no longer
 * exists, so the card drops its rows — see memory-nav.ts deletedChangeKeys).
 *
 * Fetches only when wanted (the panel is open, or this conversation has memory changes to
 * mark), and refetches when `changes` moves — the caller passes an identity-stable array
 * (see chat-page's stabilization), so streaming ticks never re-fire this.
 *
 * Read from the server the conversation's Agent lives on: a Session on a machine runs that
 * machine's Agent, whose memory is over there (`machineId`; null for this server). An Agent of
 * the same id here is another Agent, and its memory is not this conversation's.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { MemoryScopeInfo } from "@prismshadow/penguin-library-agent/types";
import { api, failureNode, scopeKey } from "@prismshadow/penguin-web/internal";
import type { MemoryChangeRow } from "@prismshadow/penguin-web/internal";

import type { ScopeFiles } from "./memory-nav";

export function filterSessionScopes(
  scopes: readonly MemoryScopeInfo[],
  workspace: string | null,
  changes: readonly MemoryChangeRow[],
): MemoryScopeInfo[] {
  const norm = (p: string): string => {
    const s = p.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[A-Za-z]:/.test(s) || p.includes("\\") ? s.toLowerCase() : s;
  };
  const changedKeys = new Set(
    changes.flatMap((c) =>
      c.scope === "workspace" && c.scopeKey !== undefined ? [c.scopeKey] : [],
    ),
  );
  const normWs = workspace ? norm(workspace) : null;
  const matched = normWs
    ? scopes.find(
        (s) =>
          s.kind === "workspace" &&
          s.workspacePath !== undefined &&
          norm(s.workspacePath) === normWs,
      )
    : undefined;
  return scopes.filter((s) => {
    if (s.kind === "user" || changedKeys.has(s.scopeKey)) return true;
    return matched !== undefined ? s.scopeKey === matched.scopeKey : s.fileCount > 0;
  });
}

export function useMemoryListing(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  wanted: boolean,
  changes: readonly MemoryChangeRow[],
  workspace: string | null = null,
): { scopes: ScopeFiles[] | null; error: ReactNode } {
  /**
   * The Agent a listing is about: its id in its Project, on the server that holds it. The
   * Project is part of it — every Project has a `default_agent`, and one Project's memory
   * shown under another's is that other Agent's memory, delete marks and all.
   */
  const agentKey = scopeKey(projectId, agentId, machineId);
  const [state, setState] = useState<{
    forAgent: string | null;
    scopes: ScopeFiles[] | null;
    /** Why the listing could not be read, with 「[报告问题]」 for a failure; null once it was. */
    error: ReactNode;
  }>({ forAgent: null, scopes: null, error: null });

  useEffect(() => {
    if (!wanted || projectId === null || agentId === null) return;
    let cancelled = false;
    void (async () => {
      try {
        const overview = await api.getMemoryOverview(projectId, agentId, machineId);
        const relevant = filterSessionScopes(overview.scopes, workspace, changes);
        const scopes = await Promise.all(
          relevant.map(async (info) => {
            const listed = await api.getMemoryFiles(projectId, agentId, info.scopeKey, machineId);
            return { info, files: listed.files, orphanFiles: listed.orphanFiles };
          }),
        );
        if (!cancelled) setState({ forAgent: agentKey, scopes, error: null });
      } catch (err) {
        if (!cancelled) {
          setState({
            forAgent: agentKey,
            scopes: null,
            error: failureNode(err, { what: "an Agent's memory could not be listed" }),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, projectId, agentId, machineId, agentKey, changes, workspace]);

  // A listing loaded for another Agent — or for this id on another server — is not this
  // Agent's memory: report it as not loaded rather than briefly showing (and delete-marking
  // against) the wrong tree.
  if (state.forAgent !== agentKey) return { scopes: null, error: null };
  return { scopes: state.scopes, error: state.error };
}
