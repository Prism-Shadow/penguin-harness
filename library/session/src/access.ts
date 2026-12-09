/**
 * Who may read a Session, and what a refusal says — the one rule every Session route resolves
 * its Session by.
 */
import { HttpError } from "@prismshadow/penguin-library-http";
import type { SessionRow } from "./repos/sessions.js";
import { sessionProjectId, type ScopePathLookup } from "./session.js";

/** `row` (the Session the path names, or null), for a caller who may read it; else the refusal. */
export function readableSession(
  row: SessionRow | null,
  user: { userId: string; isAdmin?: boolean },
  access: { requireProjectAccess(userId: string, projectId: string): unknown },
  scopeNodes: Pick<ScopePathLookup, "path">,
): SessionRow {
  const missing = () =>
    new HttpError(404, "session_not_found", "Session does not exist or you do not have access.");
  if (row === null) throw missing();
  const projectId = sessionProjectId(scopeNodes, row);
  if (projectId === undefined) throw missing();
  try {
    access.requireProjectAccess(user.userId, projectId);
  } catch {
    if (user.isAdmin === true) {
      throw new HttpError(403, "session_forbidden", "This account may not read this Session.");
    }
    throw missing();
  }
  return row;
}
