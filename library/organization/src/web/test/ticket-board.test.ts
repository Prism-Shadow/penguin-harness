/**
 * The ticket board (library/organization/src/web/company/ticket-board.ts).
 *
 * - Only the five lifecycle statuses are ticket statuses.
 * - Cards sort by priority, then the earlier due date, then id.
 * - The board renders every column, narrowed to blocked cards and by the search box (title,
 *   id, owner and parent, case-insensitively, and the owner's name through the chart), both
 *   narrowings at once.
 * - Only a move into rejected needs a reason, and a same-column drop is no move; an empty
 *   blocked string is not blocked.
 * - A new id's slug is lowercase words joined by hyphens.
 * - A due date is overdue once today has passed it; the creation day is read off the id.
 * - The tickets the server flagged invalid are listed in column order.
 */
import { describe, expect, it } from "vitest";
import type { OrgTicketItem, OrgTicketsResponse } from "@prismshadow/penguin-server/api";
import {
  allTickets,
  boardColumns,
  canMove,
  invalidTickets,
  isBlocked,
  isOverdue,
  isTicketSlug,
  isTicketStatus,
  matchesTicketQuery,
  moveNeedsReason,
  daysLate,
  firstOf,
  shortDay,
  showCounts,
  showOf,
  sortTickets,
  waitsForMe,
  ticketCreatedDate,
} from "@prismshadow/penguin-library-organization/web/company/ticket-board";

function ticket(over: Partial<OrgTicketItem> & { ticketId: string }): OrgTicketItem {
  return {
    title: over.ticketId,
    status: "proposed",
    owner: "user:alice",
    notify: [],
    priority: "P1",
    sessions: [],
    running: false,
    cost: 0,
    ...over,
  };
}

function board(over: Partial<OrgTicketsResponse["columns"]> = {}): OrgTicketsResponse {
  return {
    columns: { proposed: [], in_progress: [], review: [], done: [], rejected: [], ...over },
    invalidFiles: [],
  };
}

describe("columns", () => {
  it("knows the lifecycle statuses and nothing else", () => {
    expect(isTicketStatus("review")).toBe(true);
    expect(isTicketStatus("blocked")).toBe(false);
    expect(isTicketStatus(null)).toBe(false);
  });

  it("sort cards by priority, then earlier due date, then id", () => {
    const sorted = sortTickets([
      ticket({ ticketId: "t3", priority: "P1", due: "2026-09-10" }),
      ticket({ ticketId: "t1", priority: "P2" }),
      ticket({ ticketId: "t4", priority: "P1", due: "2026-09-01" }),
      ticket({ ticketId: "t2", priority: "P0" }),
      ticket({ ticketId: "t0", priority: "P1" }),
    ]);
    expect(sorted.map((t) => t.ticketId)).toEqual(["t2", "t4", "t3", "t0", "t1"]);
  });

  it("boardColumns renders every column, filtered to blocked cards on request", () => {
    const res = board({
      proposed: [
        ticket({ ticketId: "a" }),
        ticket({ ticketId: "b", blocked: "waiting", blockedBy: "user:alice" }),
      ],
      review: [ticket({ ticketId: "c", status: "review" })],
    });
    // What is held up stands first.
    expect(boardColumns(res).map((c) => c.tickets.map((t) => t.ticketId))).toEqual([
      ["b", "a"],
      [],
      ["c"],
      [],
      [],
    ]);
    expect(
      boardColumns(res, { show: "blocked" }).map((c) => c.tickets.map((t) => t.ticketId)),
    ).toEqual([["b"], [], [], [], []]);
    expect(allTickets(res).map((t) => t.ticketId)).toEqual(["a", "b", "c"]);
  });

  it("the search box matches title, id, owner and parent, case-insensitively, and the owner's name through the chart", () => {
    const t = ticket({
      ticketId: "2026-09-02-site",
      title: "Build the Marketplace site",
      owner: "agent:mk_dev",
      parent: "2026-09-02-launch",
    });
    const names = new Map([["mk_dev", "Dev"]]);
    expect(matchesTicketQuery(t, "")).toBe(true);
    expect(matchesTicketQuery(t, "  marketplace ")).toBe(true);
    expect(matchesTicketQuery(t, "09-02-site")).toBe(true);
    expect(matchesTicketQuery(t, "mk_dev")).toBe(true);
    expect(matchesTicketQuery(t, "launch")).toBe(true);
    expect(matchesTicketQuery(t, "dev", names)).toBe(true);
    expect(matchesTicketQuery(t, "seo")).toBe(false);
    const res = board({
      proposed: [t, ticket({ ticketId: "x", title: "SEO", blocked: "r" })],
      done: [ticket({ ticketId: "y", title: "Marketplace launch post", status: "done" })],
    });
    expect(
      boardColumns(res, { query: "market" }).map((c) => c.tickets.map((x) => x.ticketId)),
    ).toEqual([["2026-09-02-site"], [], [], ["y"], []]);
    // Both narrowings apply at once.
    expect(
      boardColumns(res, { query: "seo", show: "blocked" }).map((c) =>
        c.tickets.map((x) => x.ticketId),
      ),
    ).toEqual([["x"], [], [], [], []]);
  });
});

describe("what asks for a hand", () => {
  const about = { me: "user:carol", todayKey: "2026-09-10" };
  const res = board({
    in_progress: [
      ticket({ ticketId: "urgent", priority: "P0" }),
      ticket({ ticketId: "late", priority: "P2", due: "2026-09-08" }),
      ticket({ ticketId: "stuck", priority: "P1", blocked: "no key", blockedBy: "user:bob" }),
      ticket({
        ticketId: "asked",
        priority: "P2",
        blocked: "which name?",
        blockedBy: "user:carol",
      }),
      ticket({ ticketId: "own", priority: "P1", owner: "user:carol" }),
    ],
    done: [ticket({ ticketId: "past", status: "done", owner: "user:carol", due: "2026-09-01" })],
  });

  it("stands above priority: the reader's word, then what is held up, then what is late", () => {
    const [, inProgress] = boardColumns(res, about);
    expect(inProgress!.tickets.map((t) => t.ticketId)).toEqual([
      "own",
      "asked",
      "stuck",
      "late",
      "urgent",
    ]);
  });

  it("is counted for the row above the board, and a closed ticket asks for nothing", () => {
    expect(showCounts(res, about)).toEqual({ all: 6, blocked: 2, overdue: 1, mine: 2 });
    // A closed ticket may still carry its reason; it is held up no more.
    const shut = ticket({ ticketId: "shut", status: "done", blocked: "no key" });
    expect(showCounts(board({ done: [shut] }), about)).toMatchObject({ all: 1, blocked: 0 });
    // The reader's own ticket that is held up by somebody else waits for that person.
    const own = ticket({
      ticketId: "own",
      owner: "user:carol",
      blocked: "x",
      blockedBy: "user:bob",
    });
    expect(waitsForMe(own, about.me)).toBe(false);
  });

  it("is named by the address, the overview's link included", () => {
    expect(showOf(new URLSearchParams("blocked=1"))).toBe("blocked");
    expect(showOf(new URLSearchParams("show=mine"))).toBe("mine");
    expect(showOf(new URLSearchParams("show=nonsense"))).toBe("all");
  });

  it("a due day is said as days late, or without this year", () => {
    expect(daysLate("2026-09-08", "2026-09-10")).toBe(2);
    expect(daysLate("2026-09-10", "2026-09-10")).toBe(0);
    expect(shortDay("2026-09-12", "2026-09-10")).toBe("09-12");
    expect(shortDay("2027-01-02", "2026-09-10")).toBe("2027-01-02");
  });
});

describe("closed columns", () => {
  const closed = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      ticket({
        ticketId: `ticket-2026-09-01-${i}`,
        status: "done",
        closedAt: `2026-09-${String(i + 1).padStart(2, "0")}T08:00:00.000Z`,
      }),
    );

  it("show the last closed first, and only the last five of many", () => {
    const [done] = boardColumns(board({ done: closed(9) })).filter((c) => c.status === "done");
    expect(firstOf(done!).map((t) => t.closedAt!.slice(8, 10))).toEqual([
      "09",
      "08",
      "07",
      "06",
      "05",
    ]);
    // One more than that is shown rather than announced.
    const [six] = boardColumns(board({ done: closed(6) })).filter((c) => c.status === "done");
    expect(firstOf(six!)).toHaveLength(6);
  });
});

describe("moves and blocks", () => {
  it("only a move into rejected needs a reason, and a same-column drop is no move", () => {
    expect(moveNeedsReason("rejected")).toBe(true);
    expect(moveNeedsReason("done")).toBe(false);
    expect(canMove("proposed", "proposed")).toBe(false);
    expect(canMove("proposed", "in_progress")).toBe(true);
  });

  it("an empty blocked string is not blocked", () => {
    expect(isBlocked(ticket({ ticketId: "a", blocked: "" }))).toBe(false);
    expect(isBlocked(ticket({ ticketId: "b", blocked: "r" }))).toBe(true);
    expect(isBlocked(ticket({ ticketId: "c" }))).toBe(false);
  });
});

describe("id slug", () => {
  it("accepts lowercase words joined by hyphens and nothing else", () => {
    expect(isTicketSlug("marketplace")).toBe(true);
    expect(isTicketSlug("marketplace-site")).toBe(true);
    expect(isTicketSlug("a-b-c")).toBe(true);
    // Digits are the date prefix's job, not the slug's.
    expect(isTicketSlug("site2")).toBe(false);
    expect(isTicketSlug("2026-site")).toBe(false);
    expect(isTicketSlug("Marketplace")).toBe(false);
    expect(isTicketSlug("marketplace site")).toBe(false);
    expect(isTicketSlug("marketplace_site")).toBe(false);
    expect(isTicketSlug("marketplace-")).toBe(false);
    expect(isTicketSlug("-marketplace")).toBe(false);
    expect(isTicketSlug("")).toBe(false);
    expect(isTicketSlug("站点")).toBe(false);
  });
});

describe("card facts", () => {
  it("a due date is overdue only once today has passed it", () => {
    expect(isOverdue("2026-09-01", "2026-09-02")).toBe(true);
    expect(isOverdue("2026-09-02", "2026-09-02")).toBe(false);
    expect(isOverdue("2026-09-03", "2026-09-02")).toBe(false);
    expect(isOverdue(undefined, "2026-09-02")).toBe(false);
    expect(isOverdue("soon", "2026-09-02")).toBe(false);
  });

  it("reads the creation day off the id and leaves other shapes alone", () => {
    expect(ticketCreatedDate("ticket-2026-09-02-marketplace")).toBe("2026-09-02");
    expect(ticketCreatedDate("2026-09-02-marketplace")).toBe("2026-09-02");
    expect(ticketCreatedDate("2026-09-02-t-fb79d3")).toBe("2026-09-02");
    expect(ticketCreatedDate("marketplace")).toBeNull();
    expect(ticketCreatedDate("2026-09-02")).toBeNull();
  });

  it("lists the tickets the server flagged, in column order", () => {
    const res = board({
      proposed: [ticket({ ticketId: "a" }), ticket({ ticketId: "b", invalid: "duplicate id" })],
      review: [ticket({ ticketId: "c", status: "review", invalid: "status mismatch" })],
    });
    expect(invalidTickets(res).map((t) => t.ticketId)).toEqual(["b", "c"]);
  });
});
