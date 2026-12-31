/**
 * Whose turn it is to play. One film at a time: the one the visitor started, else the first in
 * view that has not played yet, so a row that shows two cards tells them one after the other.
 */
export interface CaseState {
  /** Enough of the card is on the screen to follow it. */
  inView?: boolean;
  /** Played to its end, or stopped by the visitor: it does not start by itself any more. */
  rested?: boolean;
}

export function whoseTurn<Id extends string>(
  ids: readonly Id[],
  states: Readonly<Partial<Record<Id, CaseState>>>,
  started: Id | null,
  byItself: boolean,
): Id | null {
  if (started !== null) return states[started]?.inView ? started : null;
  if (!byItself) return null;
  return ids.find((id) => states[id]?.inView && !states[id]?.rested) ?? null;
}
