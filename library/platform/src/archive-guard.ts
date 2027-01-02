/**
 * An archived Session never runs. Whether one is archived is asked here and nowhere else, by the
 * SessionManager before it hands out or starts a runtime — every way to start work passes it
 * (messages, retries, goals, compactions, schedules, the Agent API, chat bots, background
 * reports), so none can forget to ask.
 *
 * - A Session the user archived is refused by the mark on its row (`archived_at`). A company
 *   Session is in no list and cannot be archived; a mark left on one says nothing.
 * - A subagent has no mark of its own: it is refused while its parent is archived. The parent is
 *   known in memory while the parent's runtime is loaded; after a restart it is found by the
 *   `subagent` pointers of the Traces of the Project's other Sessions, once per child.
 */
import type { SessionSource } from "@prismshadow/amsp";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { Traces } from "@prismshadow/penguin-library-trace";

/** The refusal of every request that would make an archived Session work. */
export const sessionArchived = (): HttpError =>
  new HttpError(
    409,
    "session_archived",
    "This conversation is archived, so it cannot run. Unarchive it first.",
  );

/** The refusal to archive Sessions that are at work without being told to stop them. */
export const sessionRunning = (running: number): HttpError =>
  new HttpError(
    409,
    "session_running",
    running === 1
      ? "This conversation is still at work. Archiving it stops that work: send `stop: true` to do so."
      : `${running} of these conversations are still at work. Archiving them stops that work: send \`stop: true\` to do so.`,
    undefined,
    { running: String(running) },
  );

export interface ArchiveGuardDeps {
  sessions: Pick<SessionIndex, "findById" | "listByProject">;
  /** A Session's recorded source; undefined while it is not known. */
  sourceOf: (row: SessionRow) => Promise<SessionSource | undefined>;
  /** The root a loaded subagent runs under; the id itself when none is known. */
  rootOf: (sessionId: string) => string;
  traces?: Pick<Traces, "ownedSubagents">;
}

/** How deep a chain of subagents is followed (a tampered Trace could point at an ancestor). */
const MAX_DEPTH = 4;

export class ArchiveGuard {
  /** Child → parent, once read from the Traces; a child never changes its parent. */
  private readonly parents = new Map<string, string>();

  constructor(private readonly deps: ArchiveGuardDeps) {}

  /**
   * The mark alone, with no lookup: what a lock-free pre-check can say. An organization's row is
   * left to {@link assertMayRun}, which knows whether it is a company Session.
   */
  markedArchived(sessionId: string): boolean {
    const row = this.deps.sessions.findById(this.deps.rootOf(sessionId));
    return row !== null && row.client !== "org" && isMarked(row);
  }

  /** Throws 409 `session_archived` when the Session, or the one it is a subagent of, is archived. */
  async assertMayRun(sessionId: string): Promise<void> {
    if (await this.isArchived(sessionId, 0)) throw sessionArchived();
  }

  private async isArchived(sessionId: string, depth: number): Promise<boolean> {
    const row = this.deps.sessions.findById(sessionId);
    if (row === null) return false;
    const root = this.deps.rootOf(sessionId);
    if (depth >= MAX_DEPTH) return false;
    if (root !== sessionId) return this.isArchived(root, depth + 1);
    const source = await this.deps.sourceOf(row);
    if (source === "company") return false;
    if (source !== "subagent") return isMarked(row);
    const parent = await this.parentOf(row);
    return parent !== null && this.isArchived(parent, depth + 1);
  }

  /** The Session that spawned `child`, by the pointer its Trace holds; null when none names it. */
  private async parentOf(child: SessionRow): Promise<string | null> {
    const known = this.parents.get(child.sessionId);
    if (known !== undefined) return known;
    const traces = this.deps.traces;
    if (traces === undefined) return null;
    const older = this.deps.sessions
      .listByProject(child.projectId)
      .filter((row) => row.sessionId !== child.sessionId && row.createdAt <= child.createdAt);
    // The parent was at work when it spawned the child, so one last active after that comes first.
    const likely = older.filter((row) => row.lastActiveAt >= child.createdAt);
    const rest = older.filter((row) => row.lastActiveAt < child.createdAt && isMarked(row));
    for (const row of [...likely, ...rest]) {
      const owned = await traces.ownedSubagents(row);
      if (owned.some((spawned) => spawned.sessionId === child.sessionId)) {
        this.parents.set(child.sessionId, row.sessionId);
        return row.sessionId;
      }
    }
    return null;
  }
}

function isMarked(row: SessionRow): boolean {
  return (row.archivedAt ?? null) !== null;
}
