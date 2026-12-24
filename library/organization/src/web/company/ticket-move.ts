/** Moving a ticket to another column: done at once, with Undo beside the line that says so. */
import type {
  OrgTicketItem,
  OrgTicketsResponse,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { toast } from "@prismshadow/penguin-kit";

import { S, api, offerUndo } from "@prismshadow/penguin-web/internal";

/**
 * Moves it and offers the way back at once, before the server has answered: the reader sees the
 * mistake then. A write that fails takes the offer away again and throws.
 *
 * Undo leaves nothing of the move behind: not in the ticket's history, and not in what its employees
 * are told next. When one of them knew already, or work began meanwhile, a line says so.
 */
export async function moveTicket({
  projectId,
  orgId,
  ticket,
  to,
  reason,
  nameOf,
  draw,
  changed,
}: {
  projectId: string;
  orgId: string;
  ticket: Pick<OrgTicketItem, "ticketId" | "title" | "status" | "running">;
  to: OrgTicketStatus;
  /** Only for a move into `rejected`. */
  reason?: string;
  /** An employee's name, for the line that says who knew already. */
  nameOf: (agentId: string) => string;
  /** Shows the ticket in a column before the server has written it. */
  draw?: (status: OrgTicketStatus) => void;
  /** Something was written: read it again. */
  changed: () => void;
}): Promise<void> {
  draw?.(to);
  const written = api.moveOrgTicket(projectId, orgId, ticket.ticketId, {
    status: to,
    ...(reason !== undefined ? { reason } : {}),
  });
  const said = S.company.tickets.movedTo(ticket.title, S.company.tickets.columns[to] ?? to);
  const withdraw = offerUndo(said, async () => {
    draw?.(ticket.status);
    try {
      await written;
      const undone = await api.undoOrgTicketMove(projectId, orgId, ticket.ticketId, {
        status: ticket.status,
      });
      if (undone.ticket.running && !ticket.running) {
        toast.warning(S.company.tickets.undoneRunning(ticket.title));
      } else if (undone.told.length > 0) {
        toast.warning(S.company.tickets.undoneTold(undone.told.map(nameOf)));
      }
    } finally {
      // Read again either way: a refused undo shows the ticket where it is.
      changed();
    }
  });
  try {
    await written;
    changed();
  } catch (e) {
    withdraw();
    throw e;
  }
}

/** The board with one ticket in its new column, drawn while the server is still writing it. */
export function withMoved(
  board: OrgTicketsResponse,
  ticketId: string,
  to: OrgTicketStatus,
  now: string,
): OrgTicketsResponse {
  const columns = { ...board.columns };
  let moved: OrgTicketItem | undefined;
  for (const status of Object.keys(columns) as OrgTicketStatus[]) {
    const found = columns[status].find((t) => t.ticketId === ticketId);
    if (found === undefined) continue;
    moved = found;
    columns[status] = columns[status].filter((t) => t !== found);
  }
  if (moved === undefined) return board;
  const { closedAt: _closedAt, ...rest } = moved;
  const closes = to === "done" || to === "rejected";
  columns[to] = [...columns[to], { ...rest, status: to, ...(closes ? { closedAt: now } : {}) }];
  return { ...board, columns };
}
