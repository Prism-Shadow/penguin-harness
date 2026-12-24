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
 * The question before it says what the server counts at that moment (`countForQuestion`), and only
 * that is archived: a conversation that came in while the question was open stays, and the
 * Workspace with it.
 */
import type {
  SessionsArchiveCount,
  SessionsArchiveResponse,
} from "@prismshadow/penguin-server/api";
import {
  ApiError,
  isSidebarRow,
  machineForSession,
  workspaceGroupKey,
  workspaceGroupQuery,
  type LaidOutSession,
} from "@prismshadow/penguin-web/internal";

export interface DeleteWorkspaceTarget {
  /** workspaceGroupKey(path, machineId). */
  key: string;
  path: string;
  machineId: string | null;
  /** The group's displayed name, for the question. */
  label: string;
  /** Active conversations the confirm dialog announced. */
  count: number;
  /** How many of them are at work, and how many wait for an approval. */
  running: number;
  waiting: number;
  /** When its server counted them; null for one that can't, where the numbers are the list's. */
  asOf: string | null;
  /** The numbers are the list's for now: the server is still counting. */
  counting?: true;
}

/**
 * What the question says: `listed` (what the list knows) with the numbers of its server. A machine
 * too old to count keeps the list's, and so does a group the list has no conversations of when
 * nobody answers: it can go without its machine. Any other failure is the caller's to say.
 */
export async function countForQuestion(
  listed: DeleteWorkspaceTarget,
  count: (workspaceGroup: string, machineId: string | null) => Promise<SessionsArchiveCount>,
): Promise<DeleteWorkspaceTarget> {
  try {
    return { ...listed, ...(await count(workspaceGroupQuery(listed.key), listed.machineId)) };
  } catch (error) {
    if (listed.count === 0 || isOutdatedMachine(error, listed.machineId)) return listed;
    throw error;
  }
}

/**
 * The held rows an archived group takes along: its sidebar rows but the `kept` ones. An archived
 * conversation or a program's Session of the same directory was none of them, so its page stays.
 */
export const rowsGoing = (
  held: readonly LaidOutSession[],
  key: string,
  kept: readonly string[],
): LaidOutSession[] =>
  held.filter(
    (s) =>
      isSidebarRow(s) &&
      workspaceGroupKey(s.workspace, machineForSession(s.sessionId)) === key &&
      !kept.includes(s.sessionId),
  );

export interface DeleteWorkspaceDeps {
  /** POST …/sessions/archive on the group's server, for what was counted at `until`. */
  archive: (
    workspaceGroup: string,
    machineId: string | null,
    until?: string,
  ) => Promise<SessionsArchiveResponse>;
  /** Leaves the open conversation for a new chat when it is one of this group's, `kept` aside. */
  leaveIfOpenIn: (key: string, kept: readonly string[]) => void;
  /** The store's archiveGroup. */
  archiveGroup: (key: string, kept: readonly string[]) => void;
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
      const answer = await deps.archive(
        workspaceGroupQuery(target.key),
        target.machineId,
        target.asOf ?? undefined,
      );
      archived = answer.done;
      kept = answer.kept ?? [];
    } catch (error) {
      return { ok: false, error };
    }
    // Leave first, so the page never paints the stub of a row it is about to drop (the single
    // archive's rule).
    deps.leaveIfOpenIn(target.key, kept);
    deps.archiveGroup(target.key, kept);
  }
  // Its name stays with the conversations that do.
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
