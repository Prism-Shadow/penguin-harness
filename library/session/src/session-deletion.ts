/**
 * Deleting a Session: the one path DELETE /api/sessions/:id and the archive page's batch delete
 * share, so a Session goes the same way whichever surface the user deleted it from.
 *
 * A Session takes its subagent children with it. A child is listed nowhere — its parent's Agent
 * panel is the only door to it — so one left behind would be a conversation nobody can reach,
 * still holding its Trace files and its index row. The children are read from the `subagent`
 * pointer records of the parent's Trace (Traces.subagentChildren) once the parent's own runs have
 * stopped, since a run still in flight could spawn another; core spawns children one level deep,
 * and the walk recurses anyway, behind the same depth backstop the history read uses.
 *
 * Only the children a Session spawned itself are its own. A fork copies its source's history,
 * the source's pointer records with it, so its Trace names children that still belong to the
 * source — and that the source's history still shows. A pointer recorded before the Session was
 * created is one of those copies, and the child it names is left where it is. Moved from the
 * server's services (services+http+cli restack S14) with the deletion paths that call it.
 *
 * Files go before records, and an entry the OS will not let the server remove does not stop the
 * deletion. A scratchpad holds whatever the Session's commands wrote — a process running as
 * another user included — so its removal is tolerant (`removeTree`): what it may not remove is
 * left and reported, and the deletion goes on. The order keeps a failure part-way consistent: the
 * scratchpad first (work files, no record of anything), then the Trace files, then the index row
 * and what hangs off it. A Session whose deletion stopped on an unexpected error is therefore
 * still listed and still opens, and deleting it again picks up where this one stopped; one whose
 * row is gone was deleted, whatever it left on disk.
 *
 * The one error that is expected there is a full disk: what the files leave can be taken by another
 * program before the row goes. The Session is deleted all the same, and stays closed to new Tasks;
 * its row goes as soon as there is room for that.
 */
import path from "node:path";
import { scratchpadDir } from "@prismshadow/penguin-core";
import { isDiskFull } from "@prismshadow/penguin-library-http/errors";
import { removeTree } from "@prismshadow/penguin-library-http/remove-tree";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import { recordSkipped } from "@prismshadow/penguin-library-http/skipped-paths";
import type { ErrorSink } from "@prismshadow/penguin-library-http/observability-ports";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { UserDraftsStore } from "@prismshadow/penguin-library-auth";
import type { SessionIndex, SessionOrigins } from "./session.js";

/** What deleting a Session reaches. */
export interface SessionDeletionDeps {
  /** The data root (the scratchpad lives under it). */
  root: string;
  manager: {
    /** Marks the Session as being deleted and aborts its runs; the runs' settling promises. */
    beginSessionDeletion(sessionId: string): Promise<void>[];
    endSessionDeletion(sessionId: string): void;
  };
  traces: Pick<Traces, "subagentChildren" | "deleteSessionTraces">;
  sessions: Pick<SessionIndex, "findById" | "deleteById">;
  /** Closes and drops the Session's messaging bindings (no-op when unbound). */
  unbindMessaging(sessionId: string): void;
  sources: Pick<SessionOrigins, "delete">;
  /** Every user's unsent drafts of the Session (its composer, its form answers). */
  drafts: Pick<UserDraftsStore, "deleteBySession">;
  /** Where a deletion that left files on disk is recorded (one error per deleted tree). */
  errors: ErrorSink;
}

/** The Session to delete: its id, where its files live, and when it was created. */
export interface DeletedSession {
  sessionId: string;
  projectId: string;
  agentId: string;
  /** ISO time; a `subagent` pointer recorded before it was copied in by a fork. */
  createdAt: string;
}

/** How long a deletion waits for an aborted run's interrupt cleanup before removing its files. */
const RUN_SETTLE_MS = 5000;

/** How long until a write the full disk refused is tried again. */
const ROOM_RETRY_MS = 3000;

/** Recursion backstop for the child walk (a tampered Trace could point at an ancestor). */
const MAX_CHILD_DEPTH = 4;

/** The deletions under way, by Session: a second one asked for meanwhile waits for the first. */
const underWay = new Map<string, Promise<void>>();

/** Whether a deletion of this Session is under way: asking for it again joins that one. */
export function deletionUnderWay(sessionId: string): boolean {
  return underWay.has(sessionId) || waitForRoom.has(sessionId);
}

/**
 * Deletes `row` and every subagent child below it: each one's running work is aborted first
 * (new Tasks are refused with 409 meanwhile, so nothing recreates the Trace under the deletion),
 * then its scratchpad, its Trace files, its index row, its messaging bindings, its source entry
 * and every user's drafts of it go. Children are deleted before their parent. `onDeleted` hears
 * each id as it goes, so a failure part-way still announces what is already gone. Asked for a
 * Session whose deletion is under way, it waits for that one and ends, or fails, as that does.
 *
 * Resolves with the entries the OS refused to remove, across the whole tree (empty when nothing
 * stayed); when there are any, one error is recorded for them against `row`.
 */
export async function deleteSessionTree(
  deps: SessionDeletionDeps,
  row: DeletedSession,
  onDeleted: (sessionId: string) => void,
): Promise<SkippedPath[]> {
  const first = underWay.get(row.sessionId);
  // What the OS refused is that deletion's to report.
  if (first !== undefined) return first.then(() => []);
  const skipped: SkippedPath[] = [];
  await deleteOne(deps, row, onDeleted, new Set([row.sessionId]), 0, skipped);
  recordSkipped(deps.errors, {
    source: "session",
    what: `Deleting Session ${row.sessionId}`,
    ctx: { projectId: row.projectId, agentId: row.agentId, sessionId: row.sessionId },
    skipped,
  });
  return skipped;
}

/**
 * The Sessions whose files are gone and whose rows wait for room. They stay closed to new Tasks
 * until the rows go: a message taken in between would go with them.
 */
const waitForRoom = new Set<string>();

/**
 * Whether `write` is made at once. On a full disk it is not: it is tried again until there is room,
 * and `written` hears of it. Any other error is thrown, or ends the later tries (the database is
 * closed, and the server is ending).
 */
function writesNow(write: () => void, written: () => void): boolean {
  try {
    write();
    return true;
  } catch (err) {
    if (!isDiskFull(err)) throw err;
  }
  const retry = setInterval(() => {
    try {
      write();
    } catch (err) {
      if (isDiskFull(err)) return;
    }
    clearInterval(retry);
    written();
  }, ROOM_RETRY_MS);
  retry.unref();
  return false;
}

/** The subagent child a pointer in `parent`'s Trace names, as its deletion takes it; null for one it leaves. */
function deletedChild(
  deps: Pick<SessionDeletionDeps, "sessions">,
  parent: DeletedSession,
  child: Awaited<ReturnType<Traces["subagentChildren"]>>[number],
): DeletedSession | null {
  // A pointer older than this Session came in with a fork's copy of its source's
  // history: the child is the source's. An unreadable time proves nothing either way,
  // and a child left behind costs less than one deleted from under another Session.
  if (!(Date.parse(child.spawnedAt) >= Date.parse(parent.createdAt))) return null;
  // The index row is the better witness of where the child lives; a child that never
  // got one (a Trace another process wrote) is found through the Trace index instead.
  const row = deps.sessions.findById(child.sessionId);
  if (row !== null && row.projectId !== parent.projectId) return null;
  const agentId = row?.agentId ?? child.agentId;
  if (agentId === null) return null;
  return {
    sessionId: child.sessionId,
    projectId: parent.projectId,
    agentId,
    // A child with no row was created when its pointer was recorded.
    createdAt: row?.createdAt ?? child.spawnedAt,
  };
}

/** The subagents that deleting `row` takes with it, at every depth. */
export async function subagentsBelow(
  deps: Pick<SessionDeletionDeps, "traces" | "sessions">,
  row: DeletedSession,
): Promise<string[]> {
  const found = new Set([row.sessionId]);
  const walk = async (parent: DeletedSession, depth: number): Promise<void> => {
    if (depth >= MAX_CHILD_DEPTH) return;
    for (const child of await deps.traces.subagentChildren(
      parent.projectId,
      parent.agentId,
      parent.sessionId,
    )) {
      if (found.has(child.sessionId)) continue;
      const next = deletedChild(deps, parent, child);
      if (next === null) continue;
      found.add(child.sessionId);
      await walk(next, depth + 1);
    }
  };
  await walk(row, 0);
  found.delete(row.sessionId);
  return [...found];
}

function deleteOne(...args: Parameters<typeof deleteNow>): Promise<void> {
  const { sessionId } = args[1];
  const done = deleteNow(...args).finally(() => underWay.delete(sessionId));
  underWay.set(sessionId, done);
  return done;
}

async function deleteNow(
  deps: SessionDeletionDeps,
  row: DeletedSession,
  onDeleted: (sessionId: string) => void,
  visited: Set<string>,
  depth: number,
  skipped: SkippedPath[],
): Promise<void> {
  // Deleted a second time meanwhile: there is nothing left to do, and nothing to open again.
  if (waitForRoom.has(row.sessionId)) return onDeleted(row.sessionId);
  const runnings = deps.manager.beginSessionDeletion(row.sessionId);
  const end = () => {
    waitForRoom.delete(row.sessionId);
    deps.manager.endSessionDeletion(row.sessionId);
  };
  try {
    // Interrupt cleanup writes the Trace asynchronously: wait for it (capped) before reading
    // the pointers and removing the files, or a late write would recreate what was deleted.
    if (runnings.length > 0) {
      await Promise.race([
        Promise.allSettled(runnings).then(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, RUN_SETTLE_MS).unref?.()),
      ]);
    }
    if (depth < MAX_CHILD_DEPTH) {
      const children = await deps.traces.subagentChildren(
        row.projectId,
        row.agentId,
        row.sessionId,
      );
      for (const child of children) {
        // One already on its way out needs no second deletion; waiting for it could be waiting for
        // one that waits for this.
        if (visited.has(child.sessionId) || underWay.has(child.sessionId)) continue;
        const next = deletedChild(deps, row, child);
        if (next === null) continue;
        visited.add(child.sessionId);
        await deleteOne(deps, next, onDeleted, visited, depth + 1, skipped);
      }
    }
    // The session-level scratchpad (model temp files, attachments, whatever its commands wrote)
    // goes with the Session, as far as the OS lets it: what stays is reported, not fatal.
    skipped.push(
      ...(await removeTree(
        path.join(scratchpadDir(deps.root, row.projectId, row.agentId), row.sessionId),
      )),
    );
    skipped.push(
      ...(await deps.traces.deleteSessionTraces(row.projectId, row.agentId, row.sessionId)),
    );
    const written = writesNow(() => {
      deps.sessions.deleteById(row.sessionId);
      // A bound Session takes its messaging bindings with it: close the channel connection and
      // drop every channel's row (bulk Agent/Project deletes are reconciled by the bridge's next
      // start()).
      deps.unbindMessaging(row.sessionId);
      // Session ids are never reused, so a stale entry would never be matched; dropped anyway.
      deps.sources.delete(row.sessionId);
      // A draft of a Session that is gone has nowhere to be sent, in any user's browser.
      deps.drafts.deleteBySession(row.sessionId);
    }, end);
    if (!written) waitForRoom.add(row.sessionId);
    onDeleted(row.sessionId);
  } finally {
    if (!waitForRoom.has(row.sessionId)) end();
  }
}
