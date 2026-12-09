/**
 * The organization mechanisms: what a node may require, declared apart from what
 * implements it.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Opaque } from "@prismshadow/penguin-core/kernel";
import type {
  OrgBudgetStateRow,
  OrgCalendarStateRow,
  OrgCacheRepo,
  OrgDeskNoticeRow,
  OrgSessionOwner,
  OrgSessionRow,
  OrgTicketSessionRow,
  OrgTicketStateRow,
} from "./organizations.js";

/** From packages/server (api/types.ts): the org runtime's calendar/ticket outcomes -
 * the org cache rows carry them. */
export type OrgCalendarOutcome = "fired" | "queued" | "paused" | "missed" | "error";

export type OrgTicketChange = "assigned" | "blocked" | "blocker_closed" | "done" | "rejected";

/**
 * OrgCache: the mechanism OrgCacheRepo implements. The whole repo, except that
 * `orgIdsOfProject` is named rather than inherited — a Map has no wire form, so the
 * contract carries it as an opaque host object the way the kernel's other live values are.
 */
@Interface()
export abstract class OrgCache {
  abstract deskSessions(scopeId: number, orgId: string): OrgSessionRow[];
  abstract syncDeskSessions(
    scopeId: number,
    orgId: string,
    rows: Array<{ sessionId: string; agentId: string; current: boolean }>,
  ): void;
  abstract ticketSessions(scopeId: number, orgId: string): OrgTicketSessionRow[];
  abstract syncTicketSessions(
    scopeId: number,
    orgId: string,
    rows: Array<{ ticketId: string; sessionId: string; agentId: string }>,
  ): void;
  abstract addTicketSession(
    scopeId: number,
    orgId: string,
    ticketId: string,
    sessionId: string,
    agentId: string,
  ): void;
  abstract ownerOfSession(sessionId: string): OrgSessionOwner | null;
  abstract orgIdsOfScope(scopeId: number): Opaque<"OrgIdsBySession", Map<string, string>>;
  abstract setTriggerHop(sessionId: string, hop: number): void;
  abstract findCalendar(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
  ): OrgCalendarStateRow | null;
  abstract listCalendar(scopeId: number, orgId: string): OrgCalendarStateRow[];
  abstract registerCalendar(args: {
    scopeId: number;
    orgId: string;
    agentId: string;
    name: string;
    startAtMs: number;
    defHash: string;
  }): { row: OrgCalendarStateRow; fresh: boolean };
  abstract markCalendarSlot(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    slotMs: number | null,
  ): void;
  abstract markCalendarFired(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    firedAt: string,
    oneShot: boolean,
  ): void;
  abstract markCalendarMissed(scopeId: number, orgId: string, agentId: string, name: string): void;
  abstract markCalendarOutcome(
    scopeId: number,
    orgId: string,
    agentId: string,
    name: string,
    outcome: OrgCalendarOutcome,
  ): void;
  abstract deleteMissingCalendar(
    scopeId: number,
    orgId: string,
    present: Array<{ agentId: string; name: string }>,
  ): void;
  abstract deleteCalendar(scopeId: number, orgId: string, agentId: string, name: string): void;
  abstract findTicketState(
    scopeId: number,
    orgId: string,
    ticketId: string,
  ): OrgTicketStateRow | null;
  abstract upsertTicketState(row: OrgTicketStateRow): void;
  abstract deleteMissingTicketState(scopeId: number, orgId: string, presentIds: string[]): void;
  abstract channelOffset(scopeId: number, orgId: string, channelId: string, date: string): number;
  abstract setChannelOffset(
    scopeId: number,
    orgId: string,
    channelId: string,
    date: string,
    offset: number,
  ): void;
  abstract readCursor(
    scopeId: number,
    orgId: string,
    channelId: string,
    userId: string,
  ): string | null;
  abstract setReadCursor(
    scopeId: number,
    orgId: string,
    channelId: string,
    userId: string,
    lastReadId: string,
  ): void;
  abstract budgetState(
    scopeId: number,
    orgId: string,
    agentId: string,
    period: string,
  ): OrgBudgetStateRow | null;
  abstract listBudgetStates(scopeId: number, orgId: string, period: string): OrgBudgetStateRow[];
  abstract markBudget(
    scopeId: number,
    orgId: string,
    agentId: string,
    period: string,
    patch: { warnedAt?: string | null; pausedAt?: string | null },
  ): void;
  abstract queueDeskNotice(row: Omit<OrgDeskNoticeRow, "seq">): void;
  abstract takeDeskNotices(scopeId: number, orgId: string, agentId: string): OrgDeskNoticeRow[];
  abstract deleteDeskNotices(scopeId: number, orgId: string, agentId: string): void;
  abstract deleteOrg(scopeId: number, orgId: string): void;
  abstract deleteByScopeIds(scopeIds: readonly number[]): void;
}

// ---------------------------------------------------------------------------
// Channel vocabulary (was api/types.ts's; the CompanyServerEvent names them)
// ---------------------------------------------------------------------------

export type OrgChannelNoticeKind =
  | "employee_joined"
  | "employee_left"
  | "channel_created"
  | "channel_archived"
  | "channel_unarchived"
  | "channel_joined"
  | "channel_invited"
  | "channel_left"
  | "channel_removed"
  | "budget_warned"
  | "budget_paused"
  /**
   * Legacy, read-only: ticket changes no longer write into a channel — the board is read from
   * the board and the overview's inbox. These three kinds stay so the lines already in an
   * organization's message files keep rendering; nothing writes them any more.
   */
  | "ticket_blocked"
  | "ticket_done"
  | "ticket_rejected";

export interface OrgChannelNotice {
  kind: OrgChannelNoticeKind;
  params: Record<string, string>;
}

export interface OrgChannelMessage {
  id: string;
  /** ISO 8601 UTC. */
  time: string;
  /** `agent:<id>` / `user:<id>` / `system`. */
  sender: string;
  hop: number;
  text: string;
  /** Principals mentioned, `all` included. */
  mentions: string[];
  refs?: { ticket?: string; session?: string; replyTo?: string };
  /** Present on `system` lines the server wrote with a structured notice; absent on lines from before the field existed. */
  notice?: OrgChannelNotice;
}

/** The org scheduler's trigger kinds (an org_run event names which one started the run). */
export type OrgTriggerKind = "init" | "event" | "mention" | "ticket_notice" | "ticket_work";
