/** Scope-native company-mode cache repo backed by scope_org_* tables (INTEGER scope_id). */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { OrgCache, OrgCalendarOutcome, OrgTicketChange } from "./organization.js";

export interface OrgSessionRow {
  sessionId: string;
  scopeId: number;
  orgId: string;
  agentId: string;
  current: boolean;
  triggerHop: number;
}

export interface OrgTicketSessionRow {
  scopeId: number;
  orgId: string;
  ticketId: string;
  sessionId: string;
  agentId: string;
  triggerHop: number;
}

export interface OrgCalendarStateRow {
  scopeId: number;
  orgId: string;
  agentId: string;
  name: string;
  startAtMs: number;
  defHash: string;
  lastSlotMs: number | null;
  lastFiredAt: string | null;
  firedOnce: boolean;
  missed: boolean;
  invalidReason: string | null;
  lastOutcome: OrgCalendarOutcome | null;
}

export interface OrgTicketStateRow {
  scopeId: number;
  orgId: string;
  ticketId: string;
  status: string;
  owner: string;
  blocked: string;
  blockedBy: string;
}

export interface OrgBudgetStateRow {
  scopeId: number;
  orgId: string;
  agentId: string;
  period: string;
  warnedAt: string | null;
  pausedAt: string | null;
}

export interface OrgDeskNoticeRow {
  seq: number;
  scopeId: number;
  orgId: string;
  agentId: string;
  ticketId: string;
  change: OrgTicketChange;
  at: string;
}

export interface OrgSessionOwner {
  scopeId: number;
  orgId: string;
  agentId: string;
  kind: "desk" | "ticket";
  triggerHop: number;
}

const ORG_TABLES = [
  "scope_org_sessions",
  "scope_org_ticket_sessions",
  "scope_org_calendar_state",
  "scope_org_ticket_state",
  "scope_org_channel_state",
  "scope_org_channel_reads",
  "scope_org_budget_state",
  "scope_org_desk_notices",
] as const;

type Row = Record<string, unknown>;

const calendarRow = (r: Row): OrgCalendarStateRow => ({
  scopeId: Number(r.scope_id),
  orgId: r.org_id as string,
  agentId: r.agent_id as string,
  name: r.name as string,
  startAtMs: Number(r.start_at_ms),
  defHash: r.def_hash as string,
  lastSlotMs: r.last_slot_ms === null ? null : Number(r.last_slot_ms),
  lastFiredAt: (r.last_fired_at as string | null) ?? null,
  firedOnce: Number(r.fired_once) === 1,
  missed: Number(r.missed) === 1,
  invalidReason: (r.invalid_reason as string | null) ?? null,
  lastOutcome: (r.last_outcome as OrgCalendarOutcome | null) ?? null,
});

const budgetRow = (r: Row): OrgBudgetStateRow => ({
  scopeId: Number(r.scope_id),
  orgId: r.org_id as string,
  agentId: r.agent_id as string,
  period: r.period as string,
  warnedAt: (r.warned_at as string | null) ?? null,
  pausedAt: (r.paused_at as string | null) ?? null,
});

@Component()
export class OrgCacheRepo implements OrgCache {
  @Use() private readonly db!: Db;

  deskSessions(scopeId: number, orgId: string): OrgSessionRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_org_sessions WHERE scope_id = ? AND org_id = ? ORDER BY agent_id, current DESC",
      )
      .all(scopeId, orgId) as Row[];
    return rows.map((r) => ({
      sessionId: r.session_id as string,
      scopeId: Number(r.scope_id),
      orgId: r.org_id as string,
      agentId: r.agent_id as string,
      current: Number(r.current) === 1,
      triggerHop: Number(r.trigger_hop),
    }));
  }

  syncDeskSessions(
    scopeId: number,
    orgId: string,
    rows: Array<{ sessionId: string; agentId: string; current: boolean }>,
  ): void {
    const keep = new Set(rows.map((r) => r.sessionId));
    for (const existing of this.deskSessions(scopeId, orgId)) {
      if (!keep.has(existing.sessionId)) {
        this.db
          .prepare("DELETE FROM scope_org_sessions WHERE session_id = ?")
          .run(existing.sessionId);
      }
    }
    const upsert = this.db.prepare(
      `INSERT INTO scope_org_sessions (session_id, scope_id, org_id, agent_id, current)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET scope_id = excluded.scope_id, org_id = excluded.org_id,
         agent_id = excluded.agent_id, current = excluded.current`,
    );
    for (const r of rows) upsert.run(r.sessionId, scopeId, orgId, r.agentId, r.current ? 1 : 0);
  }

  ticketSessions(scopeId: number, orgId: string): OrgTicketSessionRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_org_ticket_sessions WHERE scope_id = ? AND org_id = ? ORDER BY ticket_id, session_id",
      )
      .all(scopeId, orgId) as Row[];
    return rows.map((r) => ({
      scopeId: Number(r.scope_id),
      orgId: r.org_id as string,
      ticketId: r.ticket_id as string,
      sessionId: r.session_id as string,
      agentId: r.agent_id as string,
      triggerHop: Number(r.trigger_hop),
    }));
  }

  syncTicketSessions(
    scopeId: number,
    orgId: string,
    rows: Array<{ ticketId: string; sessionId: string; agentId: string }>,
  ): void {
    const keep = new Set(rows.map((r) => `${r.ticketId}\0${r.sessionId}`));
    for (const existing of this.ticketSessions(scopeId, orgId)) {
      if (!keep.has(`${existing.ticketId}\0${existing.sessionId}`)) {
        this.db
          .prepare(
            "DELETE FROM scope_org_ticket_sessions WHERE scope_id = ? AND org_id = ? AND ticket_id = ? AND session_id = ?",
          )
          .run(scopeId, orgId, existing.ticketId, existing.sessionId);
      }
    }
    const upsert = this.db.prepare(
      `INSERT INTO scope_org_ticket_sessions (scope_id, org_id, ticket_id, session_id, agent_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(scope_id, org_id, ticket_id, session_id) DO UPDATE SET agent_id = excluded.agent_id`,
    );
    for (const r of rows) upsert.run(scopeId, orgId, r.ticketId, r.sessionId, r.agentId);
  }

  addTicketSession(
    scopeId: number,
    orgId: string,
    ticketId: string,
    sessionId: string,
    agentId: string,
  ): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO scope_org_ticket_sessions (scope_id, org_id, ticket_id, session_id, agent_id)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(scopeId, orgId, ticketId, sessionId, agentId);
  }

  ownerOfSession(sessionId: string): OrgSessionOwner | null {
    const desk = this.db
      .prepare("SELECT * FROM scope_org_sessions WHERE session_id = ?")
      .get(sessionId) as Row | undefined;
    if (desk) {
      return {
        scopeId: Number(desk.scope_id),
        orgId: desk.org_id as string,
        agentId: desk.agent_id as string,
        kind: "desk",
        triggerHop: Number(desk.trigger_hop),
      };
    }
    const ticket = this.db
      .prepare(
        "SELECT * FROM scope_org_ticket_sessions WHERE session_id = ? ORDER BY ticket_id LIMIT 1",
      )
      .get(sessionId) as Row | undefined;
    return ticket
      ? {
          scopeId: Number(ticket.scope_id),
          orgId: ticket.org_id as string,
          agentId: ticket.agent_id as string,
          kind: "ticket",
          triggerHop: Number(ticket.trigger_hop),
        }
      : null;
  }

  orgIdsOfScope(scopeId: number): Map<string, string> {
    const ids = new Map<string, string>();
    for (const table of ["scope_org_ticket_sessions", "scope_org_sessions"] as const) {
      const rows = this.db
        .prepare(`SELECT session_id, org_id FROM ${table} WHERE scope_id = ?`)
        .all(scopeId) as Array<{ session_id: string; org_id: string }>;
      for (const r of rows) ids.set(r.session_id, r.org_id);
    }
    return ids;
  }

  setTriggerHop(sessionId: string, hop: number): void {
    this.db
      .prepare("UPDATE scope_org_sessions SET trigger_hop = ? WHERE session_id = ?")
      .run(hop, sessionId);
    this.db
      .prepare("UPDATE scope_org_ticket_sessions SET trigger_hop = ? WHERE session_id = ?")
      .run(hop, sessionId);
  }

  findCalendar(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
  ): OrgCalendarStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM scope_org_calendar_state WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?",
      )
      .get(scopeId, orgId, agentId, name) as Row | undefined;
    return r ? calendarRow(r) : null;
  }

  listCalendar(scopeId: number, orgId: string): OrgCalendarStateRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_org_calendar_state WHERE scope_id = ? AND org_id = ? ORDER BY agent_id, name",
      )
      .all(scopeId, orgId) as Row[];
    return rows.map(calendarRow);
  }

  registerCalendar(args: {
    scopeId: number;
    orgId: string;
    agentId: string;
    name: string;
    startAtMs: number;
    defHash: string;
  }): { row: OrgCalendarStateRow; fresh: boolean } {
    const existing = this.findCalendar(args.scopeId, args.orgId, args.agentId, args.name);
    let fresh = false;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO scope_org_calendar_state (scope_id, org_id, agent_id, name, start_at_ms, def_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(args.scopeId, args.orgId, args.agentId, args.name, args.startAtMs, args.defHash);
      fresh = true;
    } else if (existing.startAtMs !== args.startAtMs) {
      this.db
        .prepare(
          `UPDATE scope_org_calendar_state
             SET start_at_ms = ?, def_hash = ?, last_slot_ms = NULL, last_fired_at = NULL,
                 fired_once = 0, missed = 0, invalid_reason = NULL, last_outcome = NULL
           WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.startAtMs, args.defHash, args.scopeId, args.orgId, args.agentId, args.name);
      fresh = true;
    } else if (existing.defHash !== args.defHash) {
      this.db
        .prepare(
          `UPDATE scope_org_calendar_state SET def_hash = ?, invalid_reason = NULL
           WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.defHash, args.scopeId, args.orgId, args.agentId, args.name);
    }
    const row = this.findCalendar(args.scopeId, args.orgId, args.agentId, args.name);
    if (!row) throw new Error("Failed to read back scope_org_calendar_state after registration");
    return { row, fresh };
  }

  markCalendarSlot(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    slotMs: number | null,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_org_calendar_state SET last_slot_ms = ?
         WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(slotMs, scopeId, orgId, agentId, name);
  }

  markCalendarFired(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    firedAt: string,
    oneShot: boolean,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_org_calendar_state
           SET last_fired_at = ?, fired_once = CASE WHEN ? THEN 1 ELSE fired_once END
         WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(firedAt, oneShot ? 1 : 0, scopeId, orgId, agentId, name);
  }

  markCalendarMissed(scopeId: number, orgId: string, agentId: string, name: string): void {
    this.db
      .prepare(
        `UPDATE scope_org_calendar_state SET missed = 1
         WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(scopeId, orgId, agentId, name);
  }

  markCalendarOutcome(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    outcome: OrgCalendarOutcome,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_org_calendar_state SET last_outcome = ?
         WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(outcome, scopeId, orgId, agentId, name);
  }

  deleteMissingCalendar(
    scopeId: number,
    orgId: string,
    present: Array<{ agentId: string; name: string }>,
  ): void {
    const keep = new Set(present.map((p) => `${p.agentId}\0${p.name}`));
    for (const row of this.listCalendar(scopeId, orgId)) {
      if (!keep.has(`${row.agentId}\0${row.name}`)) {
        this.deleteCalendar(scopeId, orgId, row.agentId, row.name);
      }
    }
  }

  deleteCalendar(scopeId: number, orgId: string, agentId: string, name: string): void {
    this.db
      .prepare(
        "DELETE FROM scope_org_calendar_state WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND name = ?",
      )
      .run(scopeId, orgId, agentId, name);
  }

  findTicketState(scopeId: number, orgId: string, ticketId: string): OrgTicketStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM scope_org_ticket_state WHERE scope_id = ? AND org_id = ? AND ticket_id = ?",
      )
      .get(scopeId, orgId, ticketId) as Row | undefined;
    return r
      ? {
          scopeId: Number(r.scope_id),
          orgId: r.org_id as string,
          ticketId: r.ticket_id as string,
          status: r.status as string,
          owner: r.owner as string,
          blocked: r.blocked as string,
          blockedBy: r.blocked_by as string,
        }
      : null;
  }

  upsertTicketState(row: OrgTicketStateRow): void {
    this.db
      .prepare(
        `INSERT INTO scope_org_ticket_state (scope_id, org_id, ticket_id, status, owner, blocked, blocked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(scope_id, org_id, ticket_id) DO UPDATE SET status = excluded.status,
           owner = excluded.owner, blocked = excluded.blocked, blocked_by = excluded.blocked_by`,
      )
      .run(row.scopeId, row.orgId, row.ticketId, row.status, row.owner, row.blocked, row.blockedBy);
  }

  deleteMissingTicketState(scopeId: number, orgId: string, presentIds: string[]): void {
    const keep = new Set(presentIds);
    const rows = this.db
      .prepare("SELECT ticket_id FROM scope_org_ticket_state WHERE scope_id = ? AND org_id = ?")
      .all(scopeId, orgId) as Array<{ ticket_id: string }>;
    for (const r of rows) {
      if (!keep.has(r.ticket_id)) {
        this.db
          .prepare(
            "DELETE FROM scope_org_ticket_state WHERE scope_id = ? AND org_id = ? AND ticket_id = ?",
          )
          .run(scopeId, orgId, r.ticket_id);
      }
    }
  }

  channelOffset(scopeId: number, orgId: string, channelId: string, date: string): number {
    const r = this.db
      .prepare(
        "SELECT offset_bytes FROM scope_org_channel_state WHERE scope_id = ? AND org_id = ? AND channel_id = ? AND date = ?",
      )
      .get(scopeId, orgId, channelId, date) as { offset_bytes: number } | undefined;
    return r ? Number(r.offset_bytes) : 0;
  }

  setChannelOffset(
    scopeId: number,
    orgId: string,
    channelId: string,
    date: string,
    offset: number,
  ): void {
    this.db
      .prepare(
        `INSERT INTO scope_org_channel_state (scope_id, org_id, channel_id, date, offset_bytes) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(scope_id, org_id, channel_id, date) DO UPDATE SET offset_bytes = excluded.offset_bytes`,
      )
      .run(scopeId, orgId, channelId, date, offset);
  }

  readCursor(scopeId: number, orgId: string, channelId: string, userId: string): string | null {
    const r = this.db
      .prepare(
        "SELECT last_read_id FROM scope_org_channel_reads WHERE scope_id = ? AND org_id = ? AND channel_id = ? AND user_id = ?",
      )
      .get(scopeId, orgId, channelId, userId) as { last_read_id: string } | undefined;
    return r ? r.last_read_id : null;
  }

  setReadCursor(
    scopeId: number,
    orgId: string,
    channelId: string,
    userId: string,
    lastReadId: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO scope_org_channel_reads (scope_id, org_id, channel_id, user_id, last_read_id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(scope_id, org_id, channel_id, user_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
      )
      .run(scopeId, orgId, channelId, userId, lastReadId);
  }

  budgetState(
    scopeId: number,
    orgId: string,
    agentId: string,
    period: string,
  ): OrgBudgetStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM scope_org_budget_state WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
      )
      .get(scopeId, orgId, agentId, period) as Row | undefined;
    return r ? budgetRow(r) : null;
  }

  listBudgetStates(scopeId: number, orgId: string, period: string): OrgBudgetStateRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_org_budget_state WHERE scope_id = ? AND org_id = ? AND period = ? ORDER BY agent_id",
      )
      .all(scopeId, orgId, period) as Row[];
    return rows.map(budgetRow);
  }

  markBudget(
    scopeId: number,
    orgId: string,
    agentId: string,
    period: string,
    patch: { warnedAt?: string | null; pausedAt?: string | null },
  ): void {
    this.db
      .prepare(
        `INSERT INTO scope_org_budget_state (scope_id, org_id, agent_id, period) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_id, org_id, agent_id, period) DO NOTHING`,
      )
      .run(scopeId, orgId, agentId, period);
    if (patch.warnedAt !== undefined) {
      this.db
        .prepare(
          "UPDATE scope_org_budget_state SET warned_at = ? WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
        )
        .run(patch.warnedAt, scopeId, orgId, agentId, period);
    }
    if (patch.pausedAt !== undefined) {
      this.db
        .prepare(
          "UPDATE scope_org_budget_state SET paused_at = ? WHERE scope_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
        )
        .run(patch.pausedAt, scopeId, orgId, agentId, period);
    }
  }

  queueDeskNotice(row: Omit<OrgDeskNoticeRow, "seq">): void {
    this.db
      .prepare(
        `INSERT INTO scope_org_desk_notices (scope_id, org_id, agent_id, ticket_id, change, at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(row.scopeId, row.orgId, row.agentId, row.ticketId, row.change, row.at);
  }

  takeDeskNotices(scopeId: number, orgId: string, agentId: string): OrgDeskNoticeRow[] {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db
        .prepare(
          `SELECT * FROM scope_org_desk_notices
           WHERE scope_id = ? AND org_id = ? AND agent_id = ? ORDER BY seq`,
        )
        .all(scopeId, orgId, agentId) as Row[];
      this.db
        .prepare(
          "DELETE FROM scope_org_desk_notices WHERE scope_id = ? AND org_id = ? AND agent_id = ?",
        )
        .run(scopeId, orgId, agentId);
      this.db.exec("COMMIT");
      return rows.map((r) => ({
        seq: Number(r.seq),
        scopeId: Number(r.scope_id),
        orgId: r.org_id as string,
        agentId: r.agent_id as string,
        ticketId: r.ticket_id as string,
        change: r.change as OrgTicketChange,
        at: r.at as string,
      }));
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  deleteDeskNotices(scopeId: number, orgId: string, agentId: string): void {
    this.db
      .prepare(
        "DELETE FROM scope_org_desk_notices WHERE scope_id = ? AND org_id = ? AND agent_id = ?",
      )
      .run(scopeId, orgId, agentId);
  }

  deleteOrg(scopeId: number, orgId: string): void {
    for (const table of ORG_TABLES) {
      this.db.prepare(`DELETE FROM ${table} WHERE scope_id = ? AND org_id = ?`).run(scopeId, orgId);
    }
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const ph = scopeIds.map(() => "?").join(", ");
    for (const table of ORG_TABLES) {
      this.db.prepare(`DELETE FROM ${table} WHERE scope_id IN (${ph})`).run(...scopeIds);
    }
  }
}
