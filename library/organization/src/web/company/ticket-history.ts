/**
 * The drawer's shaping of what hangs off a ticket (pure, unit tested): the operation history
 * the ticket's frontmatter carries — newest first, as a `principal · action [object] · time`
 * line — and the counts the two folded lists report from their closed headers.
 */
import type {
  OrgTicketDetail,
  OrgTicketHistoryAction,
  OrgTicketHistoryEntry,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";

import { isTicketStatus } from "./ticket-board";

export type TicketHistoryRow = {
  /** Stable across refetches: the entries themselves carry no id. */
  key: string;
  at: string;
  by: string;
} & (
  | {
      action: "moved";
      /** The column moved to; null when the note names none. */ to: OrgTicketStatus | null;
    }
  | {
      action: "assigned";
      /** The new owner's principal; null when the entry has none. */ owner: string | null;
    }
  | { action: Exclude<OrgTicketHistoryAction, "moved" | "assigned"> }
);

/**
 * The column a move went to. The server writes a move's note as `status` or `status: why`;
 * only the status is read (the reason stays out of the history), and a note that does not
 * start with a column gives null, so the line falls back to the verb with no object.
 */
export function historyMoveTarget(note: string | undefined): OrgTicketStatus | null {
  const status = (note ?? "").split(":")[0]!.trim();
  return isTicketStatus(status) ? status : null;
}

/**
 * The history as the drawer lists it: newest first. A move keeps the column it went to and an
 * assignment the owner it named, because those verbs need an object; every other entry's
 * `note` is left unread, so the history stays a log of operations rather than a second copy of
 * the progress, the block reason and the fields an edit touched.
 */
export function ticketHistoryRows(history: readonly OrgTicketHistoryEntry[]): TicketHistoryRow[] {
  return history
    .map((entry, i): TicketHistoryRow => {
      const base = { key: `${i}-${entry.at}-${entry.action}`, at: entry.at, by: entry.by };
      if (entry.action === "moved")
        return { ...base, action: "moved", to: historyMoveTarget(entry.note) };
      if (entry.action === "assigned") {
        const owner = (entry.note ?? "").trim();
        return { ...base, action: "assigned", owner: owner === "" ? null : owner };
      }
      return { ...base, action: entry.action };
    })
    .reverse();
}

export interface TicketSummaryCounts {
  children: number;
  sessions: number;
  /** Per list: an empty one still shows its fold, with "none" where the count would be. */
  childrenEmpty: boolean;
  sessionsEmpty: boolean;
}

/** What each folded list's header counts: the child tickets, and the ticket's own sessions. */
export function ticketSummaryCounts(
  detail: Pick<OrgTicketDetail, "children" | "sessionItems">,
): TicketSummaryCounts {
  const children = detail.children.length;
  const sessions = detail.sessionItems.length;
  return { children, sessions, childrenEmpty: children === 0, sessionsEmpty: sessions === 0 };
}
