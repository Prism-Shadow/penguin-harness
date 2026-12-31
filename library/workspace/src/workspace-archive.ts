/**
 * Archiving a whole Workspace group: the sidebar's "delete workspace"
 * (`/api/projects/:projectId/sessions/archive`). GET counts what it would archive, for the question
 * that asks first; POST archives.
 *
 * The group's rows are exactly the ones the sidebar lists under it — the Session list's
 * `category: "active"`, `excludeOrg` rows of every Agent of the Project, narrowed to one
 * Workspace group (workspace-group.ts) — loaded on a page or not. A subagent or company
 * Session, an organization's row and a row already archived are never among them.
 *
 * Each one is archived as `PATCH /api/sessions/:id {archived: true}` archives it: the archive
 * mark is written and the keep mark cleared, and the Project's users hear `session_archived`
 * for it. A running Session is archived and keeps running; nothing is aborted and no Trace is
 * written. The marks are one write on this server's index, so the call archives every row or,
 * failing, none. With the count's time (`until`) it archives the rows that count saw: one that was
 * created or unarchived since is left alone and named, since nobody was asked about it.
 *
 * The ports are structural: the listing view and the event are narrowed to what archiving
 * touches, so the caller hands in the session list's row reader and the project library's
 * event hub directly; the rows and the listing writes use the sessions library's own shapes
 * (type-only imports through the tsconfig source mapping, no runtime dependency).
 */
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { SessionIndex, SessionServiceEvent } from "@prismshadow/penguin-library-session";
import type {
  SessionsArchiveCount,
  SessionsArchiveResponse,
} from "@prismshadow/penguin-library-session/contract";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { matchesWorkspaceGroup } from "./workspace-group.js";

/**
 * Who is reading the rows, as far as the archive cares (the session library's ListingView):
 * a server that adopted this one says when, and sees the Sessions held here
 * before then as CLI tasks.
 */
export type { ListingView } from "@prismshadow/penguin-library-session/listing";
import type { ListingView } from "@prismshadow/penguin-library-session/listing";

/** What finding a Workspace group's rows reaches. */
export interface WorkspaceRowsDeps {
  sessions: Pick<SessionIndex, "listByProject">;
  /** One Agent's active rows, classified as the Session list classifies them for `view`. */
  activeRows(projectId: string, agentId: string, view: ListingView): Promise<SessionRow[]>;
  /** The clock the count's time and the archive mark are read from (tests pin it). */
  clock?: Clock;
}

/** What counting one reaches besides. */
export interface WorkspaceCountDeps extends WorkspaceRowsDeps {
  /** What goes on in a Session now; null when nothing does. */
  workOf(sessionId: string): "approvals" | "running" | null;
}

/** What archiving one reaches besides. */
export interface WorkspaceArchiveDeps extends WorkspaceRowsDeps {
  sessions: Pick<SessionIndex, "listByProject" | "setListing">;
  notifyProjectUsers(projectId: string, event: SessionServiceEvent): void;
}

const nowOf = (deps: WorkspaceRowsDeps): string => (deps.clock ?? systemClock).now().toISOString();

/** The active rows of one Workspace group, of every Agent of the Project. */
async function groupRows(
  deps: WorkspaceRowsDeps,
  projectId: string,
  workspaceGroup: string,
  view: ListingView,
): Promise<SessionRow[]> {
  const agentIds = new Set(deps.sessions.listByProject(projectId).map((row) => row.agentId));
  const matched: SessionRow[] = [];
  for (const agentId of agentIds) {
    for (const row of await deps.activeRows(projectId, agentId, view)) {
      if (matchesWorkspaceGroup(row.workspace, workspaceGroup)) matched.push(row);
    }
  }
  return matched;
}

/** What archiving the group now would archive, and when that was counted. */
export async function countWorkspaceGroup(
  deps: WorkspaceCountDeps,
  projectId: string,
  workspaceGroup: string,
  view: ListingView,
): Promise<SessionsArchiveCount> {
  // Before the rows are read: one that comes in while they are is then left alone, not taken along.
  const asOf = nowOf(deps);
  const rows = await groupRows(deps, projectId, workspaceGroup, view);
  const work = rows.map((row) => deps.workOf(row.sessionId));
  return {
    count: rows.length,
    running: work.filter((kind) => kind === "running").length,
    waiting: work.filter((kind) => kind === "approvals").length,
    asOf,
  };
}

/** Whether a row came into the list after `until`: created since, or unarchived. */
const cameSince = (row: SessionRow, until: string): boolean =>
  Date.parse(row.keptAt ?? row.createdAt) > Date.parse(until);

/**
 * Archives every active Session of one Workspace group in a Project (`workspaceGroup` is a path,
 * or the merged temporary group's `temp`, as the list's filter takes it) and returns how many
 * it archived; 0 when none matched, with nothing written or announced. With `until` the ones that
 * came in after it stay, named in `kept`.
 */
export async function archiveWorkspaceGroup(
  deps: WorkspaceArchiveDeps,
  projectId: string,
  workspaceGroup: string,
  view: ListingView,
  until?: string,
): Promise<SessionsArchiveResponse> {
  const rows = await groupRows(deps, projectId, workspaceGroup, view);
  const since = until === undefined ? [] : rows.filter((row) => cameSince(row, until));
  const matched = rows.filter((row) => !since.includes(row));
  const kept = since.length > 0 ? { kept: since.map((row) => row.sessionId) } : {};
  if (matched.length === 0) return { done: 0, ...kept };
  const at = nowOf(deps);
  deps.sessions.setListing(
    matched.map((row) => row.sessionId),
    "archived",
    at,
  );
  for (const row of matched) {
    deps.notifyProjectUsers(projectId, {
      type: "session_archived",
      sessionId: row.sessionId,
      projectId,
      agentId: row.agentId,
      archived: true,
    });
  }
  return { done: matched.length, ...kept };
}
