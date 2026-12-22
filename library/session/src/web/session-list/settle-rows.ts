import type { SessionInfo } from "@prismshadow/penguin-server/api";

type Row = Pick<SessionInfo, "sessionId" | "lastActiveAt" | "status">;

export interface SettledRows {
  /** The last use each conversation is ordered by, which may be behind its own. */
  places: ReadonlyMap<string, string>;
  /** The conversations that came while the reader had a hand on the list, not shown yet. */
  waiting: ReadonlySet<string>;
  /** The conversations that are to change place, or did in the last change. */
  moving: ReadonlySet<string>;
  /** Whether something changes once the hand is gone. */
  due: boolean;
}

export const NOTHING_SETTLED: SettledRows = {
  places: new Map(),
  waiting: new Set(),
  moving: new Set(),
  due: false,
};

/**
 * Where the conversations stand in the list: by last use, but nobody is moved out from under the
 * reader's hand, and nobody moves for having started. People find a conversation by its place, so
 * one that runs keeps its own until the run is over; then it rises, its reply being the news.
 *
 * While `held` nothing changes place, and a conversation that is new to the list (one a schedule
 * started, say) waits: put in at the top it would push every row under the pointer down by one.
 * Not the one the reader just opened (`open`), nor older ones, which come because the reader asks
 * for more of the list.
 *
 * Returns what it was given while nothing changes.
 */
export function settleRows(
  rows: readonly Row[],
  settled: SettledRows,
  held: boolean,
  open: string | null,
): SettledRows {
  const before = settled.places;
  let newest = "";
  if (held) for (const at of before.values()) if (at > newest) newest = at;
  const places = new Map<string, string>();
  const waiting = new Set<string>();
  const moving = new Set<string>();
  let due = false;
  for (const { sessionId, lastActiveAt, status } of rows) {
    const place = before.get(sessionId);
    if (place !== undefined && (status !== "idle" || place !== lastActiveAt)) moving.add(sessionId);
    if (place === undefined) {
      if (newest !== "" && lastActiveAt > newest && sessionId !== open) waiting.add(sessionId);
      else places.set(sessionId, lastActiveAt);
    } else if (place === lastActiveAt || status !== "idle") {
      places.set(sessionId, place);
    } else {
      places.set(sessionId, held ? place : lastActiveAt);
      due ||= held;
    }
  }
  const same =
    places.size === before.size &&
    [...places].every(([id, at]) => before.get(id) === at) &&
    waiting.size === settled.waiting.size &&
    [...waiting].every((id) => settled.waiting.has(id)) &&
    [...moving].every((id) => settled.moving.has(id));
  if (same && settled.due === (due || waiting.size > 0)) return settled;
  return { places, waiting, moving, due: due || waiting.size > 0 };
}
