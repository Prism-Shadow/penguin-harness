import type { SessionIndex } from "./session.js";
import { badRequest } from "@prismshadow/penguin-library-http/errors";

/**
 * The two capabilities a session's resources are counted and closed against, declared here
 * as a port (the server's Access and SessionIndex satisfy it structurally): the project
 * access rule, and the Session lookups the resources' Session ids resolve through.
 */
export interface SessionResourceAccess {
  access: { requireProjectAccess(userId: string, projectId: string): unknown };
  sessions: Pick<SessionIndex, "findById">;
}

/**
 * Lifetime host for resources attached to a Session in the session tree (terminals,
 * browser pages, etc.). Attaching to a missing or deleting Session fails with 404
 * `session_not_found`; deleting the Session tree invokes every attached disposer.
 * Returns an idempotent `detach` callback for normal close, re-ownership, or HMR hand-off.
 */
export interface SessionResourceHost {
  attachResource(
    sessionId: string,
    dispose: () => void,
    opts?: { allowDeleting?: boolean },
  ): () => void;
}

interface Resource<Id> {
  id: Id;
  sessionId?: string | null;
}

export function countSessionResources<Id>(
  auth: SessionResourceAccess,
  userId: string,
  projectId: string,
  list: () => readonly Resource<Id>[],
): { counts: Record<string, number> } {
  auth.access.requireProjectAccess(userId, projectId);
  const counts = new Map<string, number>();
  for (const { sessionId } of list()) {
    if (sessionId && auth.sessions.findById(sessionId)?.projectId === projectId) {
      counts.set(sessionId, (counts.get(sessionId) ?? 0) + 1);
    }
  }
  return { counts: Object.fromEntries(counts) };
}

export async function closeSessionResources<Id>(
  auth: SessionResourceAccess,
  userId: string,
  projectId: string,
  selected: unknown,
  list: () => readonly Resource<Id>[],
  close: (id: Id, sessionId: string) => Promise<boolean | void> | boolean | void,
): Promise<{ results: Array<{ sessionId: string; closed: number; error?: string }> }> {
  auth.access.requireProjectAccess(userId, projectId);
  if (
    !Array.isArray(selected) ||
    !selected.every((id): id is string => typeof id === "string" && id.length > 0)
  ) {
    throw badRequest("sessionIds must be a list of non-empty Session IDs.");
  }
  const resources = list();
  const results = [];
  for (const sessionId of new Set(selected)) {
    if (auth.sessions.findById(sessionId)?.projectId !== projectId) {
      results.push({ sessionId, closed: 0, error: "session_not_found" });
      continue;
    }
    let closed = 0;
    let failed = false;
    for (const resource of resources) {
      if (resource.sessionId !== sessionId) continue;
      try {
        auth.access.requireProjectAccess(userId, projectId);
        if ((await close(resource.id, sessionId)) !== false) closed++;
      } catch {
        // A parallel close is already complete. A resource moved to another Session is never retried.
        failed ||= list().some(
          (current) => current.id === resource.id && current.sessionId === sessionId,
        );
      }
    }
    results.push({ sessionId, closed, ...(failed ? { error: "close_failed" } : {}) });
  }
  return { results };
}
