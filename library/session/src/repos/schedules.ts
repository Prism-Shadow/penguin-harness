/** Scope-native schedule runtime state repo backed by scope_schedule_state (WITHOUT ROWID, STRICT). */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { Schedules } from "../session.js";

export interface ScheduleStateRow {
  scopeId: number;
  agentId: string;
  name: string;
  creatorUserId: string | null;
  startAtMs: number;
  defHash: string;
  lastSlotMs: number | null;
  lastFiredAt: string | null;
  firedOnce: boolean;
  missed: boolean;
  invalidReason: string | null;
}

function mapRow(r: Record<string, unknown>): ScheduleStateRow {
  return {
    scopeId: Number(r.scope_id),
    agentId: r.agent_id as string,
    name: r.name as string,
    creatorUserId: (r.creator_user_id as string | null) ?? null,
    startAtMs: Number(r.start_at_ms),
    defHash: r.def_hash as string,
    lastSlotMs: r.last_slot_ms === null ? null : Number(r.last_slot_ms),
    lastFiredAt: (r.last_fired_at as string | null) ?? null,
    firedOnce: Number(r.fired_once) === 1,
    missed: Number(r.missed) === 1,
    invalidReason: (r.invalid_reason as string | null) ?? null,
  };
}

@Component()
export class SchedulesRepo implements Schedules {
  @Use() private readonly db!: Db;

  find(scopeId: number, agentId: string, name: string): ScheduleStateRow | null {
    const r = this.db
      .prepare(
        "SELECT * FROM scope_schedule_state WHERE scope_id = ? AND agent_id = ? AND name = ?",
      )
      .get(scopeId, agentId, name);
    return r ? mapRow(r as Record<string, unknown>) : null;
  }

  listByAgent(scopeId: number, agentId: string): ScheduleStateRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_schedule_state WHERE scope_id = ? AND agent_id = ? ORDER BY name",
      )
      .all(scopeId, agentId);
    return rows.map((r) => mapRow(r as Record<string, unknown>));
  }

  registerOrSync(args: {
    scopeId: number;
    agentId: string;
    name: string;
    startAtMs: number;
    defHash: string;
    creatorUserId: string | null;
    attested?: boolean;
  }): { row: ScheduleStateRow; fresh: boolean } {
    const existing = this.find(args.scopeId, args.agentId, args.name);
    let fresh = false;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO scope_schedule_state
             (scope_id, agent_id, name, creator_user_id, start_at_ms, def_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          args.scopeId,
          args.agentId,
          args.name,
          args.creatorUserId,
          args.startAtMs,
          args.defHash,
        );
      fresh = true;
    } else if (existing.startAtMs !== args.startAtMs) {
      this.db
        .prepare(
          `UPDATE scope_schedule_state
             SET start_at_ms = ?, def_hash = ?, last_slot_ms = NULL, last_fired_at = NULL,
                 fired_once = 0, missed = 0, invalid_reason = NULL, creator_user_id = ?
           WHERE scope_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(
          args.startAtMs,
          args.defHash,
          args.creatorUserId,
          args.scopeId,
          args.agentId,
          args.name,
        );
      fresh = true;
    } else if (existing.defHash !== args.defHash) {
      this.db
        .prepare(
          `UPDATE scope_schedule_state SET def_hash = ?, invalid_reason = NULL, creator_user_id = ?
           WHERE scope_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.defHash, args.creatorUserId, args.scopeId, args.agentId, args.name);
    } else if (args.attested === true && existing.creatorUserId !== args.creatorUserId) {
      this.db
        .prepare(
          `UPDATE scope_schedule_state SET creator_user_id = ?
           WHERE scope_id = ? AND agent_id = ? AND name = ?`,
        )
        .run(args.creatorUserId, args.scopeId, args.agentId, args.name);
    }
    const row = this.find(args.scopeId, args.agentId, args.name);
    if (!row) throw new Error("Failed to read back scope_schedule_state after registration");
    return { row, fresh };
  }

  markSlot(scopeId: number, agentId: string, name: string, slotMs: number): void {
    this.db
      .prepare(
        `UPDATE scope_schedule_state SET last_slot_ms = ?
         WHERE scope_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(slotMs, scopeId, agentId, name);
  }

  markFired(
    scopeId: number,
    agentId: string,
    name: string,
    firedAt: string,
    oneShot: boolean,
  ): void {
    this.db
      .prepare(
        `UPDATE scope_schedule_state SET last_fired_at = ?, fired_once = CASE WHEN ? THEN 1 ELSE fired_once END
         WHERE scope_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(firedAt, oneShot ? 1 : 0, scopeId, agentId, name);
  }

  markMissed(scopeId: number, agentId: string, name: string): void {
    this.db
      .prepare(
        `UPDATE scope_schedule_state SET missed = 1
         WHERE scope_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(scopeId, agentId, name);
  }

  markInvalid(scopeId: number, agentId: string, name: string, reason: string): void {
    this.db
      .prepare(
        `UPDATE scope_schedule_state SET invalid_reason = ?
         WHERE scope_id = ? AND agent_id = ? AND name = ?`,
      )
      .run(reason, scopeId, agentId, name);
  }

  delete(scopeId: number, agentId: string, name: string): void {
    this.db
      .prepare("DELETE FROM scope_schedule_state WHERE scope_id = ? AND agent_id = ? AND name = ?")
      .run(scopeId, agentId, name);
  }

  deleteMissing(scopeId: number, agentId: string, presentNames: string[]): string[] {
    const existing = this.listByAgent(scopeId, agentId).map((r) => r.name);
    const keep = new Set(presentNames);
    const removed = existing.filter((n) => !keep.has(n));
    for (const n of removed) this.delete(scopeId, agentId, n);
    return removed;
  }

  deleteByAgent(scopeId: number, agentId: string): void {
    this.db
      .prepare("DELETE FROM scope_schedule_state WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const ph = scopeIds.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM scope_schedule_state WHERE scope_id IN (${ph})`).run(...scopeIds);
  }
}
