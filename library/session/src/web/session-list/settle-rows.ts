import { isAtWork, type LaidOutSession } from "@prismshadow/penguin-web/internal";

type Row = Pick<LaidOutSession, "sessionId" | "lastActiveAt">;

/** The last use each conversation is ordered by, which may be behind its own. */
export type Places = ReadonlyMap<string, string>;

export const NOTHING_SETTLED: Places = new Map();

/**
 * Where the conversations stand in the list: by last use, but nobody moves for having started.
 * People find a conversation by its place, so one that runs keeps its own until the run is over;
 * then it rises, its reply being the news. While the reader has a hand on the list (`held`)
 * nobody moves at all.
 *
 * Returns what it was given while nothing changes.
 */
export function settleRows(rows: readonly Row[], before: Places, held: boolean): Places {
  const places = new Map<string, string>();
  for (const row of rows) {
    const { sessionId, lastActiveAt } = row;
    const place = before.get(sessionId) ?? lastActiveAt;
    places.set(sessionId, held || isAtWork(row) ? place : lastActiveAt);
  }
  const same =
    places.size === before.size && [...places].every(([id, at]) => before.get(id) === at);
  return same ? before : places;
}
