/**
 * Archiving a whole Workspace group: the sidebar's "delete workspace"
 * (`POST /api/projects/:projectId/sessions/archive`).
 *
 * The group's rows are exactly the ones the sidebar lists under it — the Session list's
 * `category: "active"`, `excludeOrg` rows of every Agent of the Project, narrowed to one
 * Workspace group (workspace-group.ts) — loaded on a page or not. A subagent or company
 * Session, an organization's row and a row already archived are never among them.
 *
 * Each one is archived as `PATCH /api/sessions/:id {archived: true}` archives it
 * (SessionManager.archiveSessions): what it does is stopped, and it never runs again until it is
 * unarchived. While any of them is at work and the request does not say `stop`, none is archived.
 *
 * The ports are structural: the listing view and the archiving are narrowed to what this
 * touches, so the caller hands in the session list's row reader and the runtime's archiving
 * directly; the rows use the sessions library's own shapes (type-only imports through the
 * tsconfig source mapping, no runtime dependency).
 */
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { matchesWorkspaceGroup } from "./workspace-group.js";

/**
 * Who is reading the rows, as far as the archive cares (the session library's ListingView):
 * a server that adopted this one says when, and sees the Sessions held here
 * before then as CLI tasks.
 */
export type { ListingView } from "@prismshadow/penguin-library-session/listing";
import type { ListingView } from "@prismshadow/penguin-library-session/listing";

/** What archiving a Workspace group reaches. */
export interface WorkspaceArchiveDeps {
  sessions: Pick<SessionIndex, "listByProject">;
  /** One Agent's active rows, classified as the Session list classifies them for `view`. */
  activeRows(projectId: string, agentId: string, view: ListingView): Promise<SessionRow[]>;
  /** Archives Sessions, stopping what they do when `stop` says so (409 `session_running` otherwise). */
  archive(sessionIds: readonly string[], opts: { stop?: boolean }): Promise<void>;
}

/**
 * Archives every active Session of one Workspace group in a Project (`workspaceGroup` is a path,
 * or the merged temporary group's `temp`, as the list's filter takes it) and returns how many
 * it archived; 0 when none matched, with nothing written or announced.
 * `stop` stops the ones at work.
 */
export async function archiveWorkspaceGroup(
  deps: WorkspaceArchiveDeps,
  projectId: string,
  workspaceGroup: string,
  view: ListingView,
  opts: { stop?: boolean } = {},
): Promise<number> {
  const agentIds = new Set(deps.sessions.listByProject(projectId).map((row) => row.agentId));
  const matched: SessionRow[] = [];
  for (const agentId of agentIds) {
    for (const row of await deps.activeRows(projectId, agentId, view)) {
      if (matchesWorkspaceGroup(row.workspace, workspaceGroup)) matched.push(row);
    }
  }
  if (matched.length === 0) return 0;
  await deps.archive(
    matched.map((row) => row.sessionId),
    opts,
  );
  return matched.length;
}
