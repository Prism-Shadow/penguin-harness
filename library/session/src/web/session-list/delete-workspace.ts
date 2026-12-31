/**
 * The sidebar's "delete workspace" on one Workspace group (a directory on a machine): its active
 * conversations are archived on the server that holds them, in one request, and the group's
 * registry entry goes with its name. The files on disk are never touched; unarchiving any of the
 * conversations brings the group back, under its directory name.
 *
 * A group with no active conversations asks no server: only its registry entry is dropped, so a
 * registered Workspace on a machine that is not connected can still be removed. A failed request
 * changes nothing here, the entry included.
 *
 * The question before it says what the server counts at that moment, and only that is archived: a
 * conversation that came in while the question was open stays, and the Workspace with it.
 */
import type { SessionsArchiveResponse } from "@prismshadow/penguin-server/api";
import { ApiError, workspaceGroupQuery } from "@prismshadow/penguin-web/internal";

export interface DeleteWorkspaceTarget {
  /** workspaceGroupKey(path, machineId). */
  key: string;
  path: string;
  machineId: string | null;
  /** The group's displayed name, for the question. */
  label: string;
  /** Active conversations the question announces. */
  count: number;
  /** When the server counted them; absent for a machine too old to count, where the list did. */
  asOf?: string;
  /** The server has not answered yet, and the number is the list's. */
  counting?: true;
}

export interface DeleteWorkspaceDeps {
  /** POST …/sessions/archive on the group's server, for what was counted at `until`. */
  archive: (
    workspaceGroup: string,
    machineId: string | null,
    until?: string,
  ) => Promise<SessionsArchiveResponse>;
  /** Leaves the open conversation for a new chat when it is one of this group's, but not of `kept`. */
  leaveIfOpenIn: (key: string, kept: readonly string[]) => void;
  /** The store's archiveGroup. */
  archiveGroup: (key: string) => void;
  /** Drops the registry entry (no-op when the pair is not registered). */
  unregister: (path: string, machineId: string | null) => void;
}

export type DeleteWorkspaceOutcome =
  /** `stayed`: conversations that came in since the question, and keep the Workspace. */
  { ok: true; archived: number; stayed: number } | { ok: false; error: unknown };

export async function deleteWorkspaceGroup(
  target: DeleteWorkspaceTarget,
  deps: DeleteWorkspaceDeps,
): Promise<DeleteWorkspaceOutcome> {
  let archived = 0;
  let kept: readonly string[] = [];
  if (target.count > 0) {
    try {
      ({ done: archived, kept = [] } = await deps.archive(
        workspaceGroupQuery(target.key),
        target.machineId,
        target.asOf,
      ));
    } catch (error) {
      return { ok: false, error };
    }
    // Leave first, so the page never paints the stub of a row it is about to drop (the single
    // archive's rule).
    deps.leaveIfOpenIn(target.key, kept);
    // With some left, the list follows the server's word on each.
    if (kept.length === 0) deps.archiveGroup(target.key);
  }
  if (kept.length === 0) deps.unregister(target.path, target.machineId);
  return { ok: true, archived, stayed: kept.length };
}

/**
 * Whether a failed delete was refused by a machine whose build predates the route: its 404 is
 * an unknown route, told apart from the Project it cannot open (`project_not_found`), and this
 * server's own groups are never one.
 */
export function isOutdatedMachine(error: unknown, machineId: string | null): boolean {
  return (
    machineId !== null &&
    error instanceof ApiError &&
    error.status === 404 &&
    error.code !== "project_not_found"
  );
}
