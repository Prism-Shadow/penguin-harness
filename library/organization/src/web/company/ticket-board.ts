/**
 * The ticket board's shaping (pure, unit tested): the five columns in lifecycle order, how
 * cards sort inside one, the blocked-only filter and the search box, which moves need a
 * reason, the per-column counts the overview shows, the shape an id slug must take, and the
 * two facts a card reads off a ticket's own fields — whether its due date has passed and the
 * day its id was minted.
 */
import type {
  OrgTicketItem,
  OrgTicketStatus,
  OrgTicketsResponse,
} from "@prismshadow/penguin-library-organization/types";

import { TICKET_SLUG_PATTERN, ticketCreatedDate } from "@prismshadow/penguin-web/internal";
export { ticketCreatedDate };

/** The five kanban columns, in lifecycle order. */
export const TICKET_COLUMNS: readonly OrgTicketStatus[] = [
  "proposed",
  "in_progress",
  "review",
  "done",
  "rejected",
];

export function isTicketStatus(value: string | null | undefined): value is OrgTicketStatus {
  return (TICKET_COLUMNS as readonly string[]).includes(value ?? "");
}

/** Whether a typed slug can be used as written; an empty box is not a slug and is left to the server. */
export function isTicketSlug(value: string): boolean {
  return TICKET_SLUG_PATTERN.test(value);
}

const PRIORITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2 };

export function isBlocked(t: Pick<OrgTicketItem, "blocked">): boolean {
  return t.blocked !== undefined && t.blocked !== "";
}

/** Whether anything is still to be done about it. */
export function isOpen(status: OrgTicketStatus): boolean {
  return status !== "done" && status !== "rejected";
}

/** What the board shows: everything, or one of the things that ask for a hand. */
export const TICKET_SHOWS = ["all", "blocked", "overdue", "mine"] as const;
export type TicketShow = (typeof TICKET_SHOWS)[number];

/** The choice an address names: `?blocked=1` (the overview's link) or `?show=`. */
export function showOf(params: URLSearchParams): TicketShow {
  if (params.get("blocked") === "1") return "blocked";
  const named = params.get("show");
  return TICKET_SHOWS.find((s) => s === named) ?? "all";
}

/**
 * An open ticket that goes on only with the reader's own word: it is theirs, or it is held up until
 * they have decided. `me` is their principal.
 */
export function waitsForMe(
  t: Pick<OrgTicketItem, "status" | "owner" | "blockedBy" | "blocked">,
  me: string | null,
): boolean {
  if (me === null || !isOpen(t.status)) return false;
  return isBlocked(t) ? t.blockedBy === me : t.owner === me;
}

/** Whether a ticket is among those `show` asks for. */
export function isShown(
  t: OrgTicketItem,
  show: TicketShow,
  { me, todayKey }: { me: string | null; todayKey: string },
): boolean {
  if (show === "blocked") return isOpen(t.status) && isBlocked(t);
  if (show === "overdue") return isOpen(t.status) && isOverdue(t.due, todayKey);
  if (show === "mine") return waitsForMe(t, me);
  return true;
}

/** How many tickets each choice shows. */
export function showCounts(
  res: Pick<OrgTicketsResponse, "columns">,
  about: { me: string | null; todayKey: string },
): Record<TicketShow, number> {
  const counts: Record<TicketShow, number> = { all: 0, blocked: 0, overdue: 0, mine: 0 };
  for (const t of allTickets(res))
    for (const show of TICKET_SHOWS) if (isShown(t, show, about)) counts[show] += 1;
  return counts;
}

/** Whole days a due day (`yyyy-mm-dd`) lies before today, 0 for none. */
export function daysLate(due: string, todayKey: string): number {
  if (!isOverdue(due, todayKey)) return 0;
  return Math.round((Date.parse(todayKey) - Date.parse(due.slice(0, 10))) / 86_400_000);
}

/** A due day in short: without its year when that is this year's. */
export function shortDay(due: string, todayKey: string): string {
  return due.startsWith(todayKey.slice(0, 5)) ? due.slice(5) : due;
}

/** What asks for a hand stands first: the reader's own word, then what is held up, then what is late. */
function needRank(t: OrgTicketItem, about: { me: string | null; todayKey: string }): number {
  const rank = (["mine", "blocked", "overdue"] as const).findIndex((show) =>
    isShown(t, show, about),
  );
  return rank < 0 ? 3 : rank;
}

/**
 * A column's cards: what asks for a hand first, then by priority (P0 above P2), the earlier due
 * date and the id, so equal tickets keep their place when the board is read again.
 */
export function sortTickets(
  tickets: readonly OrgTicketItem[],
  about: { me: string | null; todayKey: string } = { me: null, todayKey: "" },
): OrgTicketItem[] {
  return [...tickets].sort(
    (a, b) =>
      needRank(a, about) - needRank(b, about) ||
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
      (a.due ?? "￿").localeCompare(b.due ?? "￿") ||
      a.ticketId.localeCompare(b.ticketId),
  );
}

export interface BoardColumn {
  status: OrgTicketStatus;
  tickets: OrgTicketItem[];
}

/**
 * The search box's match: case-insensitive, against the title, the id, the owner principal
 * and the parent id, and — when the caller passes the chart's names — the owner's display
 * name, so "dev" finds Dev's tickets whether the user thinks in ids or names.
 */
export function matchesTicketQuery(
  t: Pick<OrgTicketItem, "title" | "ticketId" | "owner" | "parent">,
  query: string,
  names?: ReadonlyMap<string, string>,
): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  const ownerId = t.owner.startsWith("agent:") ? t.owner.slice(6) : null;
  const ownerName = ownerId !== null ? names?.get(ownerId) : undefined;
  return [t.title, t.ticketId, t.owner, t.parent, ownerName].some(
    (v) => v !== undefined && v.toLowerCase().includes(q),
  );
}

/** Closed tickets, the last one closed first; one without a stamp by its id, which carries its day. */
function sortClosed(tickets: readonly OrgTicketItem[]): OrgTicketItem[] {
  const key = (t: OrgTicketItem) => t.closedAt ?? /\d{4}-\d{2}-\d{2}/.exec(t.ticketId)?.[0] ?? "";
  return [...tickets].sort(
    (a, b) => key(b).localeCompare(key(a)) || a.ticketId.localeCompare(b.ticketId),
  );
}

/** How many of its closed tickets a column shows before "all": they grow for ever. */
const CLOSED_SHOWN = 5;

/** What a column draws at first; the rest of a long closed column comes on request. */
export function firstOf(column: BoardColumn): OrgTicketItem[] {
  const cut = !isOpen(column.status) && column.tickets.length > CLOSED_SHOWN + 1;
  return cut ? column.tickets.slice(0, CLOSED_SHOWN) : column.tickets;
}

/** The board as rendered: every column, cards sorted, narrowed by what is shown and the search box. */
export function boardColumns(
  res: Pick<OrgTicketsResponse, "columns">,
  opts: {
    show?: TicketShow;
    me?: string | null;
    todayKey?: string;
    query?: string;
    names?: ReadonlyMap<string, string>;
  } = {},
): BoardColumn[] {
  const about = { me: opts.me ?? null, todayKey: opts.todayKey ?? "" };
  return TICKET_COLUMNS.map((status) => {
    const all = res.columns[status] ?? [];
    const kept = all.filter(
      (t) =>
        isShown(t, opts.show ?? "all", about) &&
        matchesTicketQuery(t, opts.query ?? "", opts.names),
    );
    return { status, tickets: isOpen(status) ? sortTickets(kept, about) : sortClosed(kept) };
  });
}

/** Moving into `rejected` records a reason under Result; every other move is a bare status change. */
export function moveNeedsReason(target: OrgTicketStatus): boolean {
  return target === "rejected";
}

/** A drop is a move only across columns; dropping a card back on its own column changes nothing. */
export function canMove(from: OrgTicketStatus, to: OrgTicketStatus): boolean {
  return from !== to;
}

/** Every ticket of the board in column order — the parent picker's list and the id → title map. */
export function allTickets(res: Pick<OrgTicketsResponse, "columns">): OrgTicketItem[] {
  return TICKET_COLUMNS.flatMap((status) => res.columns[status] ?? []);
}

/** A due date (`yyyy-mm-dd`) is overdue once the local day `todayKey` (same form) has passed it. */
export function isOverdue(due: string | undefined, todayKey: string): boolean {
  return due !== undefined && /^\d{4}-\d{2}-\d{2}/.test(due) && due.slice(0, 10) < todayKey;
}

/** Tickets the server flagged (status disagreeing with the column, a duplicate id), in column order. */
export function invalidTickets(res: Pick<OrgTicketsResponse, "columns">): OrgTicketItem[] {
  return allTickets(res).filter((t) => t.invalid !== undefined);
}
