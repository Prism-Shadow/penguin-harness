/** Moving a ticket to another column: done at once, with Undo beside the line that says so. */
import type {
  OrgTicketItem,
  OrgTicketsResponse,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { toast } from "@prismshadow/penguin-kit";

import { S, api, offerUndo } from "@prismshadow/penguin-web/internal";
import { moveNeedsReason } from "./ticket-board";

/**
 * Moves it and offers the way back at once, before the server has answered: the reader sees the
 * mistake then. A write that fails takes the offer away again and throws. A ticket that was rejected
 * has no Undo: going back there would need a reason of its own.
 */
export async function moveTicket({
  projectId,
  orgId,
  ticket,
  to,
  reason,
  draw,
  changed,
}: {
  projectId: string;
  orgId: string;
  ticket: Pick<OrgTicketItem, "ticketId" | "title" | "status">;
  to: OrgTicketStatus;
  /** Only for a move into `rejected`. */
  reason?: string;
  /** Shows the ticket in a column before the server has written it. */
  draw?: (status: OrgTicketStatus) => void;
  /** Something was written: read it again. */
  changed: () => void;
}): Promise<void> {
  const put = async (status: OrgTicketStatus, why?: string) => {
    draw?.(status);
    await api.moveOrgTicket(projectId, orgId, ticket.ticketId, {
      status,
      ...(why !== undefined ? { reason: why } : {}),
    });
    changed();
  };
  const said = S.company.tickets.movedTo(ticket.title, S.company.tickets.columns[to] ?? to);
  const written = put(to, reason);
  const back = moveNeedsReason(ticket.status)
    ? null
    : offerUndo(said, async () => {
        draw?.(ticket.status);
        await written;
        // The board is read again either way, so a refused undo shows the ticket where it is.
        await put(ticket.status).catch((e: unknown) => {
          changed();
          throw e;
        });
      });
  try {
    await written;
  } catch (e) {
    back?.();
    throw e;
  }
  if (back === null) toast.success(said);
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
