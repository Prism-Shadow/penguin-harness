import type { SessionCategoryCounts } from "@prismshadow/penguin-server/api";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import {
  isSidebarRow,
  machineForSession,
  workspaceGroupKey,
} from "@prismshadow/penguin-web/internal";

/** The conversations of a list, whole and by Agent, and how many there are, by Agent and by folder. */
export interface ListRows {
  sessions: LaidOutSession[];
  byAgent: ReadonlyMap<string, LaidOutSession[]>;
  countsByAgent: ReadonlyMap<string, SessionCategoryCounts>;
  workspaceCountsByAgent: ReadonlyMap<string, Readonly<Record<string, SessionCategoryCounts>>>;
}

export const NONE_GONE: ReadonlySet<string> = new Set();

/**
 * The list as it was when the reader put a hand on it, each conversation as it is now: a mark or a
 * title changes in place, while one that came since is not there, and one that was archived or
 * deleted since is, among the `gone`. One the reader took off the list here (`mine`) is not: it
 * leaves alone, and the counts with it.
 */
export function heldRows(
  held: ListRows,
  now: readonly LaidOutSession[],
  isDeleted: (sessionId: string) => boolean,
  mine: ReadonlySet<string>,
): ListRows & { gone: ReadonlySet<string> } {
  const known = new Map(now.map((s) => [s.sessionId, s]));
  const gone = new Set<string>();
  const asIsNow = (rows: LaidOutSession[]): LaidOutSession[] =>
    rows.flatMap((s) => {
      const live = known.get(s.sessionId);
      if (live !== undefined && isSidebarRow(live)) return [live];
      if (mine.has(s.sessionId)) return [];
      // One that only fell out of what is loaded can still be opened.
      if (live !== undefined || isDeleted(s.sessionId)) gone.add(s.sessionId);
      return [s];
    });
  const sessions = asIsNow(held.sessions);
  const shown = new Set(sessions.map((s) => s.sessionId));
  return {
    sessions,
    byAgent: new Map([...held.byAgent].map(([agentId, rows]) => [agentId, asIsNow(rows)])),
    ...countedWithout(
      held,
      held.sessions.filter((s) => !shown.has(s.sessionId)),
    ),
    gone: gone.size === 0 ? NONE_GONE : gone,
  };
}

function countedWithout(held: ListRows, taken: readonly LaidOutSession[]) {
  const { countsByAgent, workspaceCountsByAgent } = held;
  if (taken.length === 0) return { countsByAgent, workspaceCountsByAgent };
  const one = (counts: SessionCategoryCounts) => ({
    ...counts,
    active: Math.max(0, counts.active - 1),
  });
  const agents = new Map(countsByAgent);
  const folders = new Map(workspaceCountsByAgent);
  for (const { agentId, workspace, sessionId } of taken) {
    const all = agents.get(agentId);
    if (all !== undefined) agents.set(agentId, one(all));
    const of = folders.get(agentId);
    const key = workspaceGroupKey(workspace, machineForSession(sessionId));
    const folder = of?.[key];
    if (folder !== undefined) folders.set(agentId, { ...of, [key]: one(folder) });
  }
  return { countsByAgent: agents, workspaceCountsByAgent: folders };
}

/**
 * Whether the reader brought a conversation to the list since: one of theirs (`mine`: archived,
 * deleted or brought back here) is on it again, or the open one is new to it.
 */
export function broughtHere(
  held: Pick<ListRows, "sessions">,
  now: Pick<ListRows, "sessions">,
  mine: ReadonlySet<string>,
  open: string | null,
): boolean {
  const has = (rows: Pick<ListRows, "sessions">, id: string) =>
    rows.sessions.some((s) => s.sessionId === id);
  return [...mine, ...(open === null ? [] : [open])].some((id) => has(now, id) && !has(held, id));
}
