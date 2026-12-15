/**
 * A ticket's history and folded sections in the ticket drawer (library/organization/src/web/company/
 * ticket-history.ts).
 *
 * - History rows list newest first, each with a key of its own.
 * - A row keeps who acted and when, and never the note the action wrote, except the object a
 *   move or an assignment needs: the column moved to (the reason after ':' stays out) and the
 *   new owner. A note that names no column or owner leaves the row without an object.
 * - An entry older than the history's timestamps is kept; no history lists nothing.
 * - The folded sections count the children and the ticket's sessions, and report each list's
 *   emptiness on its own.
 */
import { describe, expect, it } from "vitest";
import type { OrgTicketDetail, OrgTicketHistoryEntry } from "@prismshadow/penguin-server/api";
import {
  historyMoveTarget,
  ticketHistoryRows,
  ticketSummaryCounts,
} from "@prismshadow/penguin-library-organization/web/company/ticket-history";

const entry = (over: Partial<OrgTicketHistoryEntry> = {}): OrgTicketHistoryEntry => ({
  at: "2026-09-08T10:00:00.000Z",
  by: "user:alice",
  action: "created",
  ...over,
});

describe("ticketHistoryRows", () => {
  it("lists the newest first and keys every row apart", () => {
    const rows = ticketHistoryRows([
      entry({ at: "2026-09-08T10:00:00.000Z", action: "created" }),
      entry({ at: "2026-09-08T11:00:00.000Z", action: "moved", note: "in_progress" }),
      entry({ at: "2026-09-08T11:00:00.000Z", action: "moved", note: "review" }),
    ]);
    expect(rows.map((r) => r.action)).toEqual(["moved", "moved", "created"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(3);
  });

  it("keeps who acted and when, and drops what the action wrote", () => {
    const rows = ticketHistoryRows([
      entry({ by: "agent:mk_dev", action: "progress", note: "drafted the schema" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      at: "2026-09-08T10:00:00.000Z",
      by: "agent:mk_dev",
      action: "progress",
    });
    expect(JSON.stringify(rows[0])).not.toContain("drafted the schema");
  });

  it("keeps the column a move went to and drops the reason", () => {
    expect(historyMoveTarget("review")).toBe("review");
    expect(historyMoveTarget("rejected: out of scope")).toBe("rejected");
    expect(historyMoveTarget("blocked: waiting on x")).toBeNull();
    expect(historyMoveTarget(undefined)).toBeNull();
    const rows = ticketHistoryRows([
      entry({ action: "moved", note: "in_progress: picked up: today" }),
      entry({ action: "moved" }),
    ]);
    expect(rows[1]).toMatchObject({ action: "moved", to: "in_progress" });
    expect(JSON.stringify(rows[1])).not.toContain("picked up");
    expect(rows[0]).toMatchObject({ action: "moved", to: null });
  });

  it("keeps the owner an assignment named", () => {
    const rows = ticketHistoryRows([
      entry({ action: "assigned", note: "agent:docs_expert" }),
      entry({ action: "assigned" }),
    ]);
    expect(rows[1]).toMatchObject({ action: "assigned", owner: "agent:docs_expert" });
    expect(rows[0]).toMatchObject({ action: "assigned", owner: null });
  });

  it("keeps an entry that predates the history's timestamps", () => {
    expect(ticketHistoryRows([entry({ at: "" })])[0]!.at).toBe("");
  });

  it("is empty for a ticket with no history", () => {
    expect(ticketHistoryRows([])).toEqual([]);
  });
});

describe("ticketSummaryCounts", () => {
  const detail = (
    children: string[],
    sessions: number,
  ): Pick<OrgTicketDetail, "children" | "sessionItems"> => ({
    children,
    sessionItems: Array.from({ length: sessions }, (_, i) => ({
      sessionId: `s${i}`,
      agentId: "mk_dev",
      status: "idle" as const,
    })),
  });

  it("counts the children and the ticket's sessions", () => {
    expect(ticketSummaryCounts(detail(["a", "b"], 3))).toEqual({
      children: 2,
      sessions: 3,
      childrenEmpty: false,
      sessionsEmpty: false,
    });
  });

  it("reports each list's emptiness on its own, so one fold's count never speaks for the other", () => {
    expect(ticketSummaryCounts(detail([], 0))).toEqual({
      children: 0,
      sessions: 0,
      childrenEmpty: true,
      sessionsEmpty: true,
    });
    expect(ticketSummaryCounts(detail([], 1))).toMatchObject({
      childrenEmpty: true,
      sessionsEmpty: false,
    });
    expect(ticketSummaryCounts(detail(["a"], 0))).toMatchObject({
      childrenEmpty: false,
      sessionsEmpty: true,
    });
  });
});
