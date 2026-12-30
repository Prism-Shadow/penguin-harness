/**
 * The overview page's shaping (pure, unit tested): the employee counts, how many tickets there are,
 * today's calendar as an ordered timeline with each instance's outcome, the inbox — what names the reader, what is stuck and what has
 * landed, newest first — and whether an organization is still fresh enough that a three-step
 * guide serves it better than an empty dashboard.
 */
import type { OrgCalendarOutcome } from "@prismshadow/penguin-server/api";
import type {
  OrgCalendarItem,
  OrgEmployeeItem,
  OrgEmployeeState,
  OrgInbox,
  OrgTicketItem,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { DEFAULT_CHANNEL_ID } from "./channel-list";
import { mentionNameHandles, mentionRuns } from "./channel-mentions";
import { TICKET_COLUMNS, ticketCreatedDate } from "./ticket-board";

export interface EmployeeCounts {
  total: number;
  running: number;
}

/**
 * The employee tallies. `liveStates` is what the session list says each employee is doing
 * (org-sessions.ts, liveEmployeeStates), which outranks the chart's own `state`: that snapshot
 * is re-read on organization events and a run ending publishes none, so the running count
 * would otherwise keep counting employees that had already stopped. An employee the map does
 * not name — or a page that passes no map at all — falls back to the snapshot.
 */
export function employeeCounts(
  employees: ReadonlyArray<Pick<OrgEmployeeItem, "agentId" | "state">>,
  liveStates?: ReadonlyMap<string, OrgEmployeeState>,
): EmployeeCounts {
  const running = employees.filter((e) => (liveStates?.get(e.agentId) ?? e.state) === "running");
  return { total: employees.length, running: running.length };
}

export interface BoardSummary {
  total: number;
  /** proposed + in_progress + review: what is still moving. */
  open: number;
}

export function boardSummary(board: Partial<Record<OrgTicketStatus, number>>): BoardSummary {
  const total = TICKET_COLUMNS.reduce((n, c) => n + (board[c] ?? 0), 0);
  const open = (board.proposed ?? 0) + (board.in_progress ?? 0) + (board.review ?? 0);
  return { total, open };
}

/** What today's timeline says about one instance: its recorded outcome, or that it is still ahead. */
export type TimelineMark = OrgCalendarOutcome | "upcoming";

export interface TimelineEntry {
  key: string;
  agentId: string;
  title: string;
  /** Epoch ms of the instance shown: the last firing today, else the next one; null when the event carries neither. */
  at: number | null;
  mark: TimelineMark;
}

const parse = (iso: string | undefined): number | null => {
  if (iso === undefined) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

/** Today's events in time order, each with the mark its outcome earns; unknown times sort last. */
export function todayEntries(
  today: ReadonlyArray<
    Pick<
      OrgCalendarItem,
      "agentId" | "name" | "title" | "lastFiredAt" | "nextFireAt" | "lastOutcome"
    >
  >,
): TimelineEntry[] {
  return today
    .map((ev) => ({
      key: `${ev.agentId}/${ev.name}`,
      agentId: ev.agentId,
      title: ev.title ?? ev.name,
      at: parse(ev.lastFiredAt) ?? parse(ev.nextFireAt),
      mark: ev.lastOutcome ?? ("upcoming" as const),
    }))
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.key.localeCompare(b.key));
}

/**
 * How many rows the inbox holds. Past this the reader is better served by the channel and the
 * board themselves, and the section stops being something a person can scan.
 */
export const INBOX_ROWS = 40;

/**
 * What an inbox row is about — the three things the organization has to say to a person:
 * something was said TO them, something is stuck, something is finished. The order is also how
 * rows of the same instant are ranked.
 */
export type InboxCategory = "mention" | "blocked" | "done";

const CATEGORY_ORDER: Record<InboxCategory, number> = {
  mention: 0,
  blocked: 1,
  done: 2,
};

/** Where a row leads: the channel it was said in, or the ticket it is about. */
export type InboxTarget =
  { kind: "channel"; channelId: string } | { kind: "ticket"; ticketId: string };

export interface InboxRow {
  key: string;
  category: InboxCategory;
  title: string;
  /** The aside after the title: who said it, who owns it, what it waits for. */
  detail?: string;
  /** ISO 8601, or null when the source carries no time at all. */
  time: string | null;
  target: InboxTarget;
}

export interface InboxInput {
  /**
   * The three lists as the organization detail sends them. A server older than the field sends
   * none, which is an empty inbox rather than an error: every row here is a convenience the
   * pages behind it also offer.
   */
  inbox: OrgInbox | undefined;
  /**
   * A principal's display name. A function rather than a map because `all` and `system` have
   * localized names: the page passes its own `principalLabel` bound to the employee names.
   */
  names: (principal: string) => string;
  /**
   * The employees' names by agent id, so a mention written by name is recognised as the
   * channel recognises it. Without them only the id-shaped tokens are found.
   */
  employeeNames?: ReadonlyMap<string, string>;
}

/** The first line of a message that carries anything; "" when the whole text is blank. */
function firstLine(text: string): string {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed !== "") return trimmed;
  }
  return "";
}

/**
 * A message line as plain text with its mentions read the way the channel draws them: `@all`
 * reads "@Everyone", `@agent:id` and a bare id the employee's name, `@user:x` the user id. The
 * wire tokens never reach a preview.
 */
function mentionText(
  line: string,
  names: (principal: string) => string,
  employeeNames: ReadonlyMap<string, string>,
): string {
  return mentionRuns(line, mentionNameHandles(employeeNames))
    .map((run) => {
      if (run.mention === null) return run.text;
      const token = run.mention;
      const principal = token === "all" || /^(agent|user):/.test(token) ? token : `agent:${token}`;
      return `@${names(principal)}`;
    })
    .join("");
}

/**
 * A board item has no timestamp. Rank it by its filing day when its id records one.
 */
function ticketTime(ticketId: string): string | null {
  const day = ticketCreatedDate(ticketId);
  if (day === null) return null;
  const iso = `${day}T00:00:00.000Z`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/**
 * A blocked ticket's aside: why it is stuck, then who it waits on. The reason is what the
 * reader acts on and the principal is who they act through, so the reason leads; either half
 * may be missing, and a ticket blocked with neither recorded carries no aside at all.
 */
function blockedDetail(ticket: OrgTicketItem, names: (principal: string) => string): string {
  const reason = ticket.blocked?.trim() ?? "";
  const waitsOn =
    ticket.blockedBy === undefined || ticket.blockedBy === "" ? "" : names(ticket.blockedBy);
  return [reason, waitsOn].filter((part) => part !== "").join(" · ");
}

/**
 * The inbox as one list, newest first: the messages that name the reader (or everyone), the
 * tickets that are blocked, and the tickets closed as done this period. Nothing else — a
 * dashboard that repeats the whole channel is a second channel, and what earns a place here is
 * what is addressed to the reader, what has stopped, and what has landed.
 *
 * Rows without a time sort last (a ticket whose id carries no date and that was never stamped
 * closed), ties fall back to the category order and then the key, and the list is capped at
 * `INBOX_ROWS`.
 */
export function inboxRows(input: InboxInput): InboxRow[] {
  const rows: InboxRow[] = [];

  for (const message of input.inbox?.mentions ?? []) {
    rows.push({
      key: `mention/${message.id}`,
      category: "mention",
      title: mentionText(firstLine(message.text), input.names, input.employeeNames ?? new Map()),
      detail: input.names(message.sender),
      time: message.time,
      target: { kind: "channel", channelId: DEFAULT_CHANNEL_ID },
    });
  }

  for (const ticket of input.inbox?.blockedTickets ?? []) {
    const detail = blockedDetail(ticket, input.names);
    rows.push({
      key: `blocked/${ticket.ticketId}`,
      category: "blocked",
      title: ticket.title,
      ...(detail !== "" ? { detail } : {}),
      time: ticketTime(ticket.ticketId),
      target: { kind: "ticket", ticketId: ticket.ticketId },
    });
  }

  for (const ticket of input.inbox?.doneTickets ?? []) {
    rows.push({
      key: `done/${ticket.ticketId}`,
      category: "done",
      title: ticket.title,
      ...(ticket.owner !== undefined ? { detail: input.names(ticket.owner) } : {}),
      // A ticket closed before the field existed still has the day it was filed to rank by.
      time: ticket.closedAt ?? ticketTime(ticket.ticketId),
      target: { kind: "ticket", ticketId: ticket.ticketId },
    });
  }

  return rows
    .map((row) => ({ row, ms: row.time === null ? null : parse(row.time) }))
    .sort((a, b) => {
      if (a.ms === null || b.ms === null) {
        if (a.ms !== b.ms) return a.ms === null ? 1 : -1;
      } else if (a.ms !== b.ms) return b.ms - a.ms;
      return (
        CATEGORY_ORDER[a.row.category] - CATEGORY_ORDER[b.row.category] ||
        a.row.key.localeCompare(b.row.key)
      );
    })
    .slice(0, INBOX_ROWS)
    .map((entry) => entry.row);
}

/** The three steps a new organization walks: talk to the CEO, hire, schedule. */
export type FirstStep = "ceo" | "hire" | "schedule";
export const FIRST_STEPS: readonly FirstStep[] = ["ceo", "hire", "schedule"];

export interface FirstStepsState {
  /** True while the guide replaces the dashboard: nobody hired and nothing on the board. */
  fresh: boolean;
  done: Record<FirstStep, boolean>;
  /** The first step not yet done, or null when all three are. */
  next: FirstStep | null;
}

/**
 * Whether the organization is still at its first steps, and which of them are done. The
 * guide stands only while no one but the CEO is employed and the board is empty; hiring or
 * filing a ticket means the organization is at work, and the dashboard takes over even if
 * no calendar event exists yet.
 */
export function firstSteps(input: {
  employeeCount: number;
  boardTotal: number;
  ceoDeskOpened: boolean;
  calendarCount: number;
}): FirstStepsState {
  const done: Record<FirstStep, boolean> = {
    ceo: input.ceoDeskOpened,
    hire: input.employeeCount > 1,
    schedule: input.calendarCount > 0,
  };
  const fresh = input.employeeCount <= 1 && input.boardTotal === 0;
  const next = FIRST_STEPS.find((step) => !done[step]) ?? null;
  return { fresh, done, next };
}
