/**
 * Company-mode caches. Every table here is a projection of an organization's files (which
 * desk session an employee has, which sessions contribute to a ticket, how far a calendar
 * event or a channel scan has got, what a ticket looked like when it was last notified) or a
 * user's own read cursor. The service rebuilds the projections every reconcile pass, so a
 * dropped table costs one pass of silence, never a wrong answer. `org_desk_notices` is the
 * one queue in the family: the ticket changes an employee has not been told about yet, held
 * until its next calendar sweep carries them, so dropping it loses those digests and nothing
 * else — the changes themselves live in the ticket files and the all-hands channel.
 * `org_desk_mentions` is its twin for channel mentions: held until the desk is idle, then
 * delivered together in one run; dropping it loses the mentions not delivered yet, and the
 * messages stay in the channel files.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { OrgCache, OrgCalendarOutcome, OrgTicketChange } from "./organization.js";

export interface OrgSessionRow {
  sessionId: string;
  projectId: string;
  orgId: string;
  agentId: string;
  /** The employee's current desk (renewed desks stay for cost attribution). */
  current: boolean;
  /** Hop of the last mention-chain trigger delivered to this session. */
  triggerHop: number;
}

export interface OrgTicketSessionRow {
  projectId: string;
  orgId: string;
  ticketId: string;
  sessionId: string;
  agentId: string;
  triggerHop: number;
}

export interface OrgCalendarStateRow {
  projectId: string;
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
  projectId: string;
  orgId: string;
  ticketId: string;
  status: string;
  owner: string;
  blocked: string;
  blockedBy: string;
}

export interface OrgBudgetStateRow {
  projectId: string;
  orgId: string;
  agentId: string;
  period: string;
  warnedAt: string | null;
  pausedAt: string | null;
}

/**
 * One ticket change waiting for an employee's next calendar sweep. `seq` is the delivery
 * order (a rowid alias, so it never repeats) and `at` is when the change was noticed.
 */
export interface OrgDeskNoticeRow {
  seq: number;
  projectId: string;
  orgId: string;
  agentId: string;
  ticketId: string;
  change: OrgTicketChange;
  at: string;
}

/**
 * One channel mention waiting for an employee's desk to be idle. `seq` is the delivery order;
 * `date` is the channel day file the message sits in, so delivery can read it back from the
 * file (the truth) instead of a copy here.
 */
export interface OrgDeskMentionRow {
  seq: number;
  projectId: string;
  orgId: string;
  agentId: string;
  channelId: string;
  date: string;
  messageId: string;
  hop: number;
}

/** Where a session belongs, when it belongs to an organization at all. */
export interface OrgSessionOwner {
  projectId: string;
  orgId: string;
  agentId: string;
  kind: "desk" | "ticket";
  triggerHop: number;
}

const calendarRow = (r: Record<string, unknown>): OrgCalendarStateRow => ({
  projectId: r.project_id as string,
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

@Component()
export class OrgCacheRepo implements OrgCache {
  @Use() private readonly db!: Db;

  // ---- desk sessions ----

  deskSessions(projectId: string, orgId: string): OrgSessionRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM org_sessions WHERE project_id = ? AND org_id = ? ORDER BY agent_id, current DESC",
      )
      .all(projectId, orgId) as Record<string, unknown>[];
    return rows.map((r) => ({
      sessionId: r.session_id as string,
      projectId: r.project_id as string,
      orgId: r.org_id as string,
      agentId: r.agent_id as string,
      current: Number(r.current) === 1,
      triggerHop: Number(r.trigger_hop),
    }));
  }

  /** Makes the table match the ledger: unknown rows are added, rows for sessions no longer in it removed, hops kept. */
  syncDeskSessions(
    projectId: string,
    orgId: string,
    rows: Array<{ sessionId: string; agentId: string; current: boolean }>,
  ): void {
    // One transaction for the whole sync. A statement written on its own is a transaction of
    // its own, and with `synchronous = FULL` each commit waits for the disk: over the ledger of
    // an organization a few weeks old — 340 desks, 699 rows in the cache — that came to 9 s of
    // write stalls on every reconcile pass and every session list, all of it for rows that had
    // not changed. Inside one savepoint the same writes take 25 ms, and the pass stays a single
    // commit. A savepoint rather than BEGIN so a caller already in a transaction nests.
    const keep = new Set(rows.map((r) => r.sessionId));
    this.db.exec("SAVEPOINT org_desk_sessions_sync");
    try {
      for (const existing of this.deskSessions(projectId, orgId)) {
        if (!keep.has(existing.sessionId)) {
          this.db.prepare("DELETE FROM org_sessions WHERE session_id = ?").run(existing.sessionId);
        }
      }
      const upsert = this.db.prepare(
        `INSERT INTO org_sessions (session_id, project_id, org_id, agent_id, current)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET project_id = excluded.project_id, org_id = excluded.org_id,
           agent_id = excluded.agent_id, current = excluded.current`,
      );
      for (const r of rows) upsert.run(r.sessionId, projectId, orgId, r.agentId, r.current ? 1 : 0);
      this.db.exec("RELEASE org_desk_sessions_sync");
    } catch (err) {
      this.db.exec("ROLLBACK TO org_desk_sessions_sync");
      this.db.exec("RELEASE org_desk_sessions_sync");
      throw err;
    }
  }

  // ---- ticket sessions ----

  ticketSessions(projectId: string, orgId: string): OrgTicketSessionRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM org_ticket_sessions WHERE project_id = ? AND org_id = ? ORDER BY ticket_id, session_id",
      )
      .all(projectId, orgId) as Record<string, unknown>[];
    return rows.map((r) => ({
      projectId: r.project_id as string,
      orgId: r.org_id as string,
      ticketId: r.ticket_id as string,
      sessionId: r.session_id as string,
      agentId: r.agent_id as string,
      triggerHop: Number(r.trigger_hop),
    }));
  }

  syncTicketSessions(
    projectId: string,
    orgId: string,
    rows: Array<{ ticketId: string; sessionId: string; agentId: string }>,
  ): void {
    // One transaction, for the reason syncDeskSessions gives: 1,852 contributing sessions over
    // 611 tickets are 1,852 commits of their own otherwise.
    const keep = new Set(rows.map((r) => `${r.ticketId}\0${r.sessionId}`));
    this.db.exec("SAVEPOINT org_ticket_sessions_sync");
    try {
      for (const existing of this.ticketSessions(projectId, orgId)) {
        if (!keep.has(`${existing.ticketId}\0${existing.sessionId}`)) {
          this.db
            .prepare(
              "DELETE FROM org_ticket_sessions WHERE project_id = ? AND org_id = ? AND ticket_id = ? AND session_id = ?",
            )
            .run(projectId, orgId, existing.ticketId, existing.sessionId);
        }
      }
      const upsert = this.db.prepare(
        `INSERT INTO org_ticket_sessions (project_id, org_id, ticket_id, session_id, agent_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, org_id, ticket_id, session_id) DO UPDATE SET agent_id = excluded.agent_id`,
      );
      for (const r of rows) upsert.run(projectId, orgId, r.ticketId, r.sessionId, r.agentId);
      this.db.exec("RELEASE org_ticket_sessions_sync");
    } catch (err) {
      this.db.exec("ROLLBACK TO org_ticket_sessions_sync");
      this.db.exec("RELEASE org_ticket_sessions_sync");
      throw err;
    }
  }

  addTicketSession(
    projectId: string,
    orgId: string,
    ticketId: string,
    sessionId: string,
    agentId: string,
  ): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO org_ticket_sessions (project_id, org_id, ticket_id, session_id, agent_id)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(projectId, orgId, ticketId, sessionId, agentId);
  }

  /** Which organization a session belongs to (desk first, then ticket), or null. */
  ownerOfSession(sessionId: string): OrgSessionOwner | null {
    const desk = this.db
      .prepare("SELECT * FROM org_sessions WHERE session_id = ?")
      .get(sessionId) as Record<string, unknown> | undefined;
    if (desk) {
      return {
        projectId: desk.project_id as string,
        orgId: desk.org_id as string,
        agentId: desk.agent_id as string,
        kind: "desk",
        triggerHop: Number(desk.trigger_hop),
      };
    }
    const ticket = this.db
      .prepare("SELECT * FROM org_ticket_sessions WHERE session_id = ? ORDER BY ticket_id LIMIT 1")
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!ticket) return null;
    return {
      projectId: ticket.project_id as string,
      orgId: ticket.org_id as string,
      agentId: ticket.agent_id as string,
      kind: "ticket",
      triggerHop: Number(ticket.trigger_hop),
    };
  }

  /**
   * Every organization-owned session of a Project, session id -> organization id, desk and
   * ticket sessions together. Two queries for the whole Project, so a session list can stamp
   * `SessionInfo.orgId` on its rows without a lookup per row; `ownerOfSession` stays the
   * point query for the single-session GET. Desk rows win a collision, as they do there.
   */
  orgIdsOfProject(projectId: string): Map<string, string> {
    const ids = new Map<string, string>();
    for (const table of ["org_ticket_sessions", "org_sessions"]) {
      const rows = this.db
        .prepare(`SELECT session_id, org_id FROM ${table} WHERE project_id = ?`)
        .all(projectId) as Array<{ session_id: string; org_id: string }>;
      for (const r of rows) ids.set(r.session_id, r.org_id);
    }
    return ids;
  }

  /** Records the hop of the trigger just delivered to a session (both tables, whichever holds it). */
  setTriggerHop(sessionId: string, hop: number): void {
    this.db
      .prepare("UPDATE org_sessions SET trigger_hop = ? WHERE session_id = ?")
      .run(hop, sessionId);
    this.db
      .prepare("UPDATE org_ticket_sessions SET trigger_hop = ? WHERE session_id = ?")
      .run(hop, sessionId);
  }

  // ---- calendar state (mirrors schedule_state) ----

  findCalendar(
    projectId: string,
    orgId: string,
    agentId: string,
    name: string,
  ): OrgCalendarStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM org_calendar_state WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?",
      )
      .get(projectId, orgId, agentId, name) as Record<string, unknown> | undefined;
    return r ? calendarRow(r) : null;
  }

  listCalendar(projectId: string, orgId: string): OrgCalendarStateRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM org_calendar_state WHERE project_id = ? AND org_id = ? ORDER BY agent_id, name",
      )
      .all(projectId, orgId) as Record<string, unknown>[];
    return rows.map(calendarRow);
  }

  /** Same identity rule as schedules: a `start_at` change resets the run state, a content change only clears the invalid mark. */
  registerCalendar(args: {
    projectId: string;
    orgId: string;
    agentId: string;
    name: string;
    startAtMs: number;
    defHash: string;
  }): { row: OrgCalendarStateRow; fresh: boolean } {
    const existing = this.findCalendar(args.projectId, args.orgId, args.agentId, args.name);
    let fresh = false;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO org_calendar_state (project_id, org_id, agent_id, name, start_at_ms, def_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(args.projectId, args.orgId, args.agentId, args.name, args.startAtMs, args.defHash);
      fresh = true;
    } else if (existing.startAtMs !== args.startAtMs) {
      this.db
        .prepare(
          `UPDATE org_calendar_state
             SET start_at_ms = ?, def_hash = ?, last_slot_ms = NULL, last_fired_at = NULL,
                 fired_once = 0, missed = 0, invalid_reason = NULL, last_outcome = NULL
           WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.startAtMs, args.defHash, args.projectId, args.orgId, args.agentId, args.name);
      fresh = true;
    } else if (existing.defHash !== args.defHash) {
      this.db
        .prepare(
          `UPDATE org_calendar_state SET def_hash = ?, invalid_reason = NULL
           WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.defHash, args.projectId, args.orgId, args.agentId, args.name);
    }
    const row = this.findCalendar(args.projectId, args.orgId, args.agentId, args.name);
    if (!row) throw new Error("Failed to read back org_calendar_state after registration");
    return { row, fresh };
  }

  markCalendarSlot(
    projectId: string,
    orgId: string,
    agentId: string,
    name: string,
    slotMs: number | null,
  ): void {
    this.db
      .prepare(
        `UPDATE org_calendar_state SET last_slot_ms = ?
         WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(slotMs, projectId, orgId, agentId, name);
  }

  markCalendarFired(
    projectId: string,
    orgId: string,
    agentId: string,
    name: string,
    firedAt: string,
    oneShot: boolean,
  ): void {
    this.db
      .prepare(
        `UPDATE org_calendar_state
           SET last_fired_at = ?, fired_once = CASE WHEN ? THEN 1 ELSE fired_once END
         WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(firedAt, oneShot ? 1 : 0, projectId, orgId, agentId, name);
  }

  markCalendarMissed(projectId: string, orgId: string, agentId: string, name: string): void {
    this.db
      .prepare(
        `UPDATE org_calendar_state SET missed = 1
         WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(projectId, orgId, agentId, name);
  }

  markCalendarOutcome(
    projectId: string,
    orgId: string,
    agentId: string,
    name: string,
    outcome: OrgCalendarOutcome,
  ): void {
    this.db
      .prepare(
        `UPDATE org_calendar_state SET last_outcome = ?
         WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(outcome, projectId, orgId, agentId, name);
  }

  /** Reconciliation cleanup: rows whose file is gone. */
  deleteMissingCalendar(
    projectId: string,
    orgId: string,
    present: Array<{ agentId: string; name: string }>,
  ): void {
    const keep = new Set(present.map((p) => `${p.agentId}\0${p.name}`));
    for (const row of this.listCalendar(projectId, orgId)) {
      if (!keep.has(`${row.agentId}\0${row.name}`)) {
        this.db
          .prepare(
            "DELETE FROM org_calendar_state WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?",
          )
          .run(projectId, orgId, row.agentId, row.name);
      }
    }
  }

  deleteCalendar(projectId: string, orgId: string, agentId: string, name: string): void {
    this.db
      .prepare(
        "DELETE FROM org_calendar_state WHERE project_id = ? AND org_id = ? AND agent_id = ? AND name = ?",
      )
      .run(projectId, orgId, agentId, name);
  }

  // ---- ticket state ----

  findTicketState(projectId: string, orgId: string, ticketId: string): OrgTicketStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM org_ticket_state WHERE project_id = ? AND org_id = ? AND ticket_id = ?",
      )
      .get(projectId, orgId, ticketId) as Record<string, unknown> | undefined;
    return r
      ? {
          projectId: r.project_id as string,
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
        `INSERT INTO org_ticket_state (project_id, org_id, ticket_id, status, owner, blocked, blocked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, org_id, ticket_id) DO UPDATE SET status = excluded.status,
           owner = excluded.owner, blocked = excluded.blocked, blocked_by = excluded.blocked_by`,
      )
      .run(
        row.projectId,
        row.orgId,
        row.ticketId,
        row.status,
        row.owner,
        row.blocked,
        row.blockedBy,
      );
  }

  deleteMissingTicketState(projectId: string, orgId: string, presentIds: string[]): void {
    const keep = new Set(presentIds);
    const rows = this.db
      .prepare("SELECT ticket_id FROM org_ticket_state WHERE project_id = ? AND org_id = ?")
      .all(projectId, orgId) as Array<{ ticket_id: string }>;
    for (const r of rows) {
      if (!keep.has(r.ticket_id)) {
        this.db
          .prepare(
            "DELETE FROM org_ticket_state WHERE project_id = ? AND org_id = ? AND ticket_id = ?",
          )
          .run(projectId, orgId, r.ticket_id);
      }
    }
  }

  // ---- channel cursors ----

  channelOffset(projectId: string, orgId: string, channelId: string, date: string): number {
    const r = this.db
      .prepare(
        "SELECT offset_bytes FROM org_channel_state WHERE project_id = ? AND org_id = ? AND channel_id = ? AND date = ?",
      )
      .get(projectId, orgId, channelId, date) as { offset_bytes: number } | undefined;
    return r ? Number(r.offset_bytes) : 0;
  }

  setChannelOffset(
    projectId: string,
    orgId: string,
    channelId: string,
    date: string,
    offset: number,
  ): void {
    this.db
      .prepare(
        `INSERT INTO org_channel_state (project_id, org_id, channel_id, date, offset_bytes) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, org_id, channel_id, date) DO UPDATE SET offset_bytes = excluded.offset_bytes`,
      )
      .run(projectId, orgId, channelId, date, offset);
  }

  readCursor(projectId: string, orgId: string, channelId: string, userId: string): string | null {
    const r = this.db
      .prepare(
        "SELECT last_read_id FROM org_channel_reads WHERE project_id = ? AND org_id = ? AND channel_id = ? AND user_id = ?",
      )
      .get(projectId, orgId, channelId, userId) as { last_read_id: string } | undefined;
    return r ? r.last_read_id : null;
  }

  setReadCursor(
    projectId: string,
    orgId: string,
    channelId: string,
    userId: string,
    lastReadId: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO org_channel_reads (project_id, org_id, channel_id, user_id, last_read_id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, org_id, channel_id, user_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
      )
      .run(projectId, orgId, channelId, userId, lastReadId);
  }

  // ---- budget marks ----

  budgetState(
    projectId: string,
    orgId: string,
    agentId: string,
    period: string,
  ): OrgBudgetStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM org_budget_state WHERE project_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
      )
      .get(projectId, orgId, agentId, period) as Record<string, unknown> | undefined;
    return r ? budgetRow(r) : null;
  }

  listBudgetStates(projectId: string, orgId: string, period: string): OrgBudgetStateRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM org_budget_state WHERE project_id = ? AND org_id = ? AND period = ? ORDER BY agent_id",
      )
      .all(projectId, orgId, period) as Record<string, unknown>[];
    return rows.map(budgetRow);
  }

  markBudget(
    projectId: string,
    orgId: string,
    agentId: string,
    period: string,
    patch: { warnedAt?: string | null; pausedAt?: string | null },
  ): void {
    this.db
      .prepare(
        `INSERT INTO org_budget_state (project_id, org_id, agent_id, period) VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, org_id, agent_id, period) DO NOTHING`,
      )
      .run(projectId, orgId, agentId, period);
    if (patch.warnedAt !== undefined) {
      this.db
        .prepare(
          "UPDATE org_budget_state SET warned_at = ? WHERE project_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
        )
        .run(patch.warnedAt, projectId, orgId, agentId, period);
    }
    if (patch.pausedAt !== undefined) {
      this.db
        .prepare(
          "UPDATE org_budget_state SET paused_at = ? WHERE project_id = ? AND org_id = ? AND agent_id = ? AND period = ?",
        )
        .run(patch.pausedAt, projectId, orgId, agentId, period);
    }
  }

  // ---- desk notices (the queue delivered in the next calendar sweep) ----

  /** Records a ticket change for an employee. Nothing is sent: the next sweep carries it. */
  queueDeskNotice(row: Omit<OrgDeskNoticeRow, "seq">): void {
    this.db
      .prepare(
        `INSERT INTO org_desk_notices (project_id, org_id, agent_id, ticket_id, change, at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(row.projectId, row.orgId, row.agentId, row.ticketId, row.change, row.at);
  }

  /**
   * The employee's queued changes in delivery order, removed as they are read: one
   * transaction, so a sweep never carries a notice a second sweep also carries.
   */
  takeDeskNotices(projectId: string, orgId: string, agentId: string): OrgDeskNoticeRow[] {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db
        .prepare(
          `SELECT * FROM org_desk_notices
           WHERE project_id = ? AND org_id = ? AND agent_id = ? ORDER BY seq`,
        )
        .all(projectId, orgId, agentId) as Record<string, unknown>[];
      this.db
        .prepare(
          "DELETE FROM org_desk_notices WHERE project_id = ? AND org_id = ? AND agent_id = ?",
        )
        .run(projectId, orgId, agentId);
      this.db.exec("COMMIT");
      return rows.map((r) => ({
        seq: Number(r.seq),
        projectId: r.project_id as string,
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

  /** An employee that left takes its undelivered notices with it: no sweep will ever carry them. */
  deleteDeskNotices(projectId: string, orgId: string, agentId: string): void {
    this.db
      .prepare("DELETE FROM org_desk_notices WHERE project_id = ? AND org_id = ? AND agent_id = ?")
      .run(projectId, orgId, agentId);
  }

  // ---- desk mentions (the queue delivered once the desk is idle) ----

  /**
   * Records a mention for an employee's desk. A message already queued for that employee is
   * left as it is: a pass that dies after this write but before the channel offset moves reads
   * the same lines again, and must not queue them twice.
   */
  queueDeskMention(row: Omit<OrgDeskMentionRow, "seq">): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO org_desk_mentions (project_id, org_id, agent_id, channel_id, date, message_id, hop)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(row.projectId, row.orgId, row.agentId, row.channelId, row.date, row.messageId, row.hop);
  }

  /** The employees with at least one mention waiting, in the order their oldest one arrived. */
  agentsWithDeskMentions(projectId: string, orgId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT agent_id FROM org_desk_mentions WHERE project_id = ? AND org_id = ?
         GROUP BY agent_id ORDER BY MIN(seq)`,
      )
      .all(projectId, orgId) as Array<{ agent_id: string }>;
    return rows.map((r) => r.agent_id);
  }

  /**
   * Up to `limit` of an employee's waiting mentions in delivery order, left in place: they are
   * removed with {@link dropDeskMentions} only once the run carrying them has started.
   */
  peekDeskMentions(
    projectId: string,
    orgId: string,
    agentId: string,
    limit: number,
  ): OrgDeskMentionRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM org_desk_mentions
         WHERE project_id = ? AND org_id = ? AND agent_id = ? ORDER BY seq LIMIT ?`,
      )
      .all(projectId, orgId, agentId, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      seq: Number(r.seq),
      projectId: r.project_id as string,
      orgId: r.org_id as string,
      agentId: r.agent_id as string,
      channelId: r.channel_id as string,
      date: r.date as string,
      messageId: r.message_id as string,
      hop: Number(r.hop),
    }));
  }

  /** Removes an employee's mentions up to and including `throughSeq` — the ones a run just carried. */
  dropDeskMentions(projectId: string, orgId: string, agentId: string, throughSeq: number): void {
    this.db
      .prepare(
        "DELETE FROM org_desk_mentions WHERE project_id = ? AND org_id = ? AND agent_id = ? AND seq <= ?",
      )
      .run(projectId, orgId, agentId, throughSeq);
  }

  /** An employee that left takes its undelivered mentions with it: no desk of its will run them. */
  deleteDeskMentions(projectId: string, orgId: string, agentId: string): void {
    this.db
      .prepare("DELETE FROM org_desk_mentions WHERE project_id = ? AND org_id = ? AND agent_id = ?")
      .run(projectId, orgId, agentId);
  }

  // ---- lifecycle ----

  deleteOrg(projectId: string, orgId: string): void {
    for (const table of [
      "org_sessions",
      "org_ticket_sessions",
      "org_calendar_state",
      "org_ticket_state",
      "org_channel_state",
      "org_channel_reads",
      "org_budget_state",
      "org_desk_notices",
      "org_desk_mentions",
    ]) {
      this.db
        .prepare(`DELETE FROM ${table} WHERE project_id = ? AND org_id = ?`)
        .run(projectId, orgId);
    }
  }

  deleteProject(projectId: string): void {
    for (const table of [
      "org_sessions",
      "org_ticket_sessions",
      "org_calendar_state",
      "org_ticket_state",
      "org_channel_state",
      "org_channel_reads",
      "org_budget_state",
      "org_desk_notices",
      "org_desk_mentions",
    ]) {
      this.db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(projectId);
    }
  }
}

const budgetRow = (r: Record<string, unknown>): OrgBudgetStateRow => ({
  projectId: r.project_id as string,
  orgId: r.org_id as string,
  agentId: r.agent_id as string,
  period: r.period as string,
  warnedAt: (r.warned_at as string | null) ?? null,
  pausedAt: (r.paused_at as string | null) ?? null,
});
