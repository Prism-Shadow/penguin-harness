import type { SessionInfo } from "@prismshadow/penguin-server/api";

type Row = Pick<SessionInfo, "sessionId" | "lastActiveAt" | "status">;

export interface SettledRows {
  /** The last use each conversation is ordered by, which may be behind its own. */
  places: ReadonlyMap<string, string>;
  /** The conversations that are to change place, or did in the last change. */
  moving: ReadonlySet<string>;
}

export const NOTHING_SETTLED: SettledRows = { places: new Map(), moving: new Set() };

/**
 * Where the conversations stand in the list: by last use, but nobody moves for having started.
 * People find a conversation by its place, so one that runs keeps its own until the run is over;
 * then it rises, its reply being the news. While the reader has a hand on the list (`held`)
 * nobody moves at all.
 *
 * Returns what it was given while nothing changes.
 */
export function settleRows(rows: readonly Row[], settled: SettledRows, held: boolean): SettledRows {
  const before = settled.places;
  const places = new Map<string, string>();
  const moving = new Set<string>();
  for (const { sessionId, lastActiveAt, status } of rows) {
    const place = before.get(sessionId) ?? lastActiveAt;
    if (before.has(sessionId) && (status !== "idle" || place !== lastActiveAt))
      moving.add(sessionId);
    places.set(sessionId, held || status !== "idle" ? place : lastActiveAt);
  }
  const same =
    places.size === before.size &&
    [...places].every(([id, at]) => before.get(id) === at) &&
    [...moving].every((id) => settled.moving.has(id));
  return same ? settled : { places, moving };
}
