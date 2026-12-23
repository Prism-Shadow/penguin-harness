import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { isSidebarRow } from "@prismshadow/penguin-web/internal";

/** The conversations of a list, whole and by Agent. */
export interface ListRows {
  sessions: SessionInfo[];
  byAgent: ReadonlyMap<string, SessionInfo[]>;
}

export const NONE_GONE: ReadonlySet<string> = new Set();

/**
 * The list as it was when the reader put a hand on it, each conversation as it is now: a mark or a
 * title changes in place, while one that came since is not there, and one that was archived or
 * deleted since is, among the `gone`.
 */
export function heldRows(
  held: ListRows,
  now: readonly SessionInfo[],
  isDeleted: (sessionId: string) => boolean,
): ListRows & { gone: ReadonlySet<string> } {
  const known = new Map(now.map((s) => [s.sessionId, s]));
  const gone = new Set<string>();
  const asIsNow = (s: SessionInfo): SessionInfo => {
    const live = known.get(s.sessionId);
    if (live !== undefined && isSidebarRow(live)) return live;
    // One that only fell out of what is loaded can still be opened.
    if (live !== undefined || isDeleted(s.sessionId)) gone.add(s.sessionId);
    return s;
  };
  return {
    sessions: held.sessions.map(asIsNow),
    byAgent: new Map([...held.byAgent].map(([agentId, rows]) => [agentId, rows.map(asIsNow)])),
    gone: gone.size === 0 ? NONE_GONE : gone,
  };
}

/**
 * Whether the reader changed the list here since: a conversation of theirs (`mine`: archived,
 * deleted or brought back here) left it or is on it again, or the open one is new to it.
 */
export function changedHere(
  held: ListRows,
  now: ListRows,
  mine: ReadonlySet<string>,
  open: string | null,
): boolean {
  const has = (rows: ListRows, id: string) => rows.sessions.some((s) => s.sessionId === id);
  return (
    [...mine].some((id) => has(held, id) !== has(now, id)) ||
    (open !== null && has(now, open) && !has(held, open))
  );
}
