/**
 * The overview page's shaping (library/organization/src/web/company/overview-summary.ts).
 *
 * - Employees are counted, and those who work now, live states overriding the snapshot where known.
 * - The board says how many tickets there are and how many are open; a missing column is zero.
 * - Today's timeline orders instances by time (the last firing over the next) and marks the
 *   unevaluated ones upcoming.
 * - The inbox orders rows newest first (undated last, ties by mention, blocked, done), says
 *   what each row is about and where it leads, dates a ticket by its close then its id's day,
 *   keeps the newest rows under the cap, and is empty for an older server.
 * - The filter chips count and admit rows by category.
 * - First steps: fresh while only the CEO is employed and the board is empty, the CEO first
 *   while the desk was never opened, and no next step once all three are done.
 */
import { describe, expect, it } from "vitest";
import type {
  OrgChannelMessage,
  OrgEmployeeState,
  OrgInbox,
  OrgTicketItem,
} from "@prismshadow/penguin-server/api";
import {
  INBOX_ROWS,
  boardSummary,
  employeeCounts,
  firstSteps,
  inboxRows,
  todayEntries,
} from "@prismshadow/penguin-library-organization/web/company/overview-summary";

const ticket = (ticketId: string, extra: Partial<OrgTicketItem> = {}): OrgTicketItem => ({
  ticketId,
  title: ticketId,
  status: "review",
  owner: "user:alice",
  notify: [],
  priority: "P1",
  sessions: [],
  running: false,
  cost: 0,
  ...extra,
});

const roster = [
  { agentId: "a", state: "running" },
  { agentId: "b", state: "paused" },
  { agentId: "c", state: "idle" },
] as const;

describe("employeeCounts", () => {
  it("counts the live states where they are known, and the snapshot's for the rest", () => {
    expect(employeeCounts(roster)).toEqual({ total: 3, running: 1 });
    // "a" finished (the chart still says running), "c" started.
    const live = new Map<string, OrgEmployeeState>([
      ["a", "idle"],
      ["c", "running"],
    ]);
    expect(employeeCounts(roster, live)).toEqual({ total: 3, running: 1 });
    expect(employeeCounts(roster, new Map([["a", "idle"]]))).toEqual({ total: 3, running: 0 });
  });
});

describe("boardSummary", () => {
  it("counts every ticket, and those still moving", () => {
    const b = { proposed: 1, in_progress: 2, review: 1, done: 4, rejected: 1 };
    expect(boardSummary(b)).toEqual({ total: 9, open: 4 });
    expect(boardSummary({})).toEqual({ total: 0, open: 0 });
  });
});

describe("todayEntries", () => {
  it("orders instances by time, and marks unevaluated ones upcoming", () => {
    const t = todayEntries([
      { agentId: "a", name: "later", nextFireAt: "2026-09-02T15:00:00Z" },
      {
        agentId: "b",
        name: "fired",
        title: "Board review",
        // The last firing counts, not the next one.
        lastFiredAt: "2026-09-02T08:00:00Z",
        nextFireAt: "2026-09-03T08:00:00Z",
        lastOutcome: "fired",
      },
      { agentId: "c", name: "missed", lastFiredAt: "2026-09-02T09:00:00Z", lastOutcome: "missed" },
      { agentId: "g", name: "untimed" },
    ]);
    expect(t.map((e) => [e.key, e.title, e.mark])).toEqual([
      ["b/fired", "Board review", "fired"],
      ["c/missed", "missed", "missed"],
      ["a/later", "later", "upcoming"],
      ["g/untimed", "untimed", "upcoming"],
    ]);
    expect(t[0]?.at).toBe(Date.parse("2026-09-02T08:00:00Z"));
    expect(t[3]?.at).toBeNull();
  });
});

const ME = "user:alice";

const message = (
  id: string,
  time: string,
  extra: Partial<OrgChannelMessage> = {},
): OrgChannelMessage => ({
  id,
  time,
  sender: "agent:bob",
  hop: 0,
  text: id,
  mentions: [ME],
  ...extra,
});

/** The page's own naming is not what these tests are about: principals stand for themselves. */
const inbox = (source: Partial<OrgInbox> = {}) =>
  inboxRows({
    inbox: { mentions: [], blockedTickets: [], doneTickets: [], ...source },
    names: (principal) => principal,
  });

/** One row of each category, plus a done ticket whose id carries no date and that never got stamped closed. */
const mixed = () =>
  inbox({
    mentions: [
      message("m1", "2026-09-01T08:00:00Z", { text: "standup done" }),
      message("m2", "2026-09-07T09:00:00Z", { text: "  \n@alice ping\nsecond line" }),
    ],
    blockedTickets: [
      ticket("ticket-2026-09-06-blocked", {
        status: "in_progress",
        blocked: "waiting on legal",
        blockedBy: "agent:carol",
      }),
    ],
    doneTickets: [
      { ...ticket("2026-09-05-done", { status: "done", owner: "agent:carol" }) },
      { ...ticket("nodate", { status: "done" }) },
    ],
  });

describe("inboxRows", () => {
  it("orders by time descending and leaves an undated row last", () => {
    expect(mixed().map((r) => r.key)).toEqual([
      "mention/m2",
      "blocked/ticket-2026-09-06-blocked",
      "done/2026-09-05-done",
      "mention/m1",
      "done/nodate",
    ]);
  });

  it("ranks rows of the same instant by category: what names you, then what is stuck, then what landed", () => {
    const at = "2026-09-06T00:00:00.000Z";
    const rows = inbox({
      mentions: [message("m", at)],
      blockedTickets: [ticket("2026-09-06-b", { blocked: "waiting" })],
      doneTickets: [{ ...ticket("2026-09-06-d", { status: "done" }), closedAt: at }],
    });
    expect(rows.map((r) => r.category)).toEqual(["mention", "blocked", "done"]);
  });

  it("produces the three categories, each pointing at what it is about", () => {
    const rows = mixed();
    // A mention leads with its first line that carries anything, and names its sender. A bare
    // id is read as an employee's, as the channel reads it (names here stand for themselves).
    expect(rows.find((r) => r.key === "mention/m2")).toMatchObject({
      category: "mention",
      title: "@agent:alice ping",
      detail: "agent:bob",
      target: { kind: "channel", channelId: "default_channel" },
    });
    // A blocked ticket says why it is stuck, then who it waits on.
    expect(rows.find((r) => r.key === "blocked/ticket-2026-09-06-blocked")).toMatchObject({
      category: "blocked",
      title: "ticket-2026-09-06-blocked",
      detail: "waiting on legal · agent:carol",
      target: { kind: "ticket", ticketId: "ticket-2026-09-06-blocked" },
    });
    // A done ticket asks nothing of the reader: its owner as the aside, and a muted mark.
    expect(rows.find((r) => r.key === "done/2026-09-05-done")).toMatchObject({
      category: "done",
      detail: "agent:carol",
      target: { kind: "ticket", ticketId: "2026-09-05-done" },
    });
  });

  it("shows a mention as the channel names it, never as its wire token", () => {
    const employees = new Map([["docs_expert", "Docs Expert"]]);
    const names = (principal: string) =>
      principal === "all"
        ? "Everyone"
        : principal.startsWith("agent:")
          ? (employees.get(principal.slice(6)) ?? principal.slice(6))
          : principal.replace(/^user:/, "");
    const rows = inboxRows({
      inbox: {
        mentions: [
          message("a", "2026-09-07T09:00:00Z", { text: "Done. @all freeze docs" }),
          message("b", "2026-09-07T08:00:00Z", { text: "@agent:docs_expert and @user:alice look" }),
          message("c", "2026-09-07T07:00:00Z", { text: "ask @Docs Expert, mail x@all.com" }),
        ],
        blockedTickets: [],
        doneTickets: [],
      },
      names,
      employeeNames: employees,
    });
    expect(rows.map((r) => r.title)).toEqual([
      "Done. @Everyone freeze docs",
      "@Docs Expert and @alice look",
      "ask @Docs Expert, mail x@all.com",
    ]);
  });

  it("carries whichever half of a blocked ticket's aside was recorded, and none of neither", () => {
    const rows = inbox({
      blockedTickets: [
        ticket("2026-09-01-reason", { blocked: "waiting on legal" }),
        ticket("2026-09-02-who", { blocked: "  ", blockedBy: "agent:carol" }),
        ticket("2026-09-03-nothing"),
      ],
    });
    expect(rows.find((r) => r.key === "blocked/2026-09-01-reason")?.detail).toBe(
      "waiting on legal",
    );
    expect(rows.find((r) => r.key === "blocked/2026-09-02-who")?.detail).toBe("agent:carol");
    expect(rows.find((r) => r.key === "blocked/2026-09-03-nothing")?.detail).toBeUndefined();
  });

  it("dates a ticket by when it was closed, falling back to its id's day and then to nothing", () => {
    const rows = mixed();
    expect(rows.find((r) => r.key === "blocked/ticket-2026-09-06-blocked")?.time).toBe(
      "2026-09-06T00:00:00.000Z",
    );
    expect(rows.find((r) => r.key === "done/2026-09-05-done")?.time).toBe(
      "2026-09-05T00:00:00.000Z",
    );
    expect(rows.find((r) => r.key === "done/nodate")?.time).toBeNull();
    const closed = inbox({
      doneTickets: [
        { ...ticket("2026-09-05-done", { status: "done" }), closedAt: "2026-09-08T10:00:00Z" },
      ],
    });
    expect(closed[0]?.time).toBe("2026-09-08T10:00:00Z");
  });

  it("is empty for an inbox a server older than the field did not send", () => {
    expect(inboxRows({ inbox: undefined, names: (p) => p })).toEqual([]);
    expect(inbox()).toEqual([]);
  });

  it("keeps the newest rows when there are more than the cap", () => {
    const many = Array.from({ length: INBOX_ROWS + 20 }, (_, i) =>
      message(`m${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
    );
    const rows = inbox({ mentions: many });
    expect(rows).toHaveLength(INBOX_ROWS);
    expect(rows[0]?.key).toBe(`mention/m${INBOX_ROWS + 19}`);
  });
});

describe("firstSteps", () => {
  it("is fresh while nobody but the CEO is employed and the board is empty", () => {
    const s = firstSteps({
      employeeCount: 1,
      boardTotal: 0,
      ceoDeskOpened: true,
      calendarCount: 0,
    });
    expect(s.fresh).toBe(true);
    expect(s.done).toEqual({ ceo: true, hire: false, schedule: false });
    expect(s.next).toBe("hire");
  });

  it("points at the CEO first when the desk was never opened", () => {
    const s = firstSteps({
      employeeCount: 1,
      boardTotal: 0,
      ceoDeskOpened: false,
      calendarCount: 0,
    });
    expect(s.next).toBe("ceo");
  });

  it("stops being fresh once someone is hired or a ticket is filed", () => {
    expect(
      firstSteps({ employeeCount: 2, boardTotal: 0, ceoDeskOpened: true, calendarCount: 0 }).fresh,
    ).toBe(false);
    expect(
      firstSteps({ employeeCount: 1, boardTotal: 1, ceoDeskOpened: true, calendarCount: 0 }).fresh,
    ).toBe(false);
  });

  it("has no next step once all three are done", () => {
    const s = firstSteps({
      employeeCount: 3,
      boardTotal: 0,
      ceoDeskOpened: true,
      calendarCount: 2,
    });
    expect(s.done).toEqual({ ceo: true, hire: true, schedule: true });
    expect(s.next).toBeNull();
  });
});
