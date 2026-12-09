/** Scope-native user drafts repo backed by scope_user_drafts (ZERO cross-table joins). */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { DraftWrite, StoredDraft, UserDraftsStore } from "../account-data.js";

@Component()
export class UserDraftsRepo implements UserDraftsStore {
  @Use() private readonly db!: Db;

  list(userId: string): StoredDraft[] {
    const rows = this.db
      .prepare(
        "SELECT draft_key, value_json FROM scope_user_drafts WHERE user_id = ? ORDER BY draft_key",
      )
      .all(userId) as { draft_key: string; value_json: string }[];
    return rows.map((r) => ({ key: r.draft_key, valueJson: r.value_json }));
  }

  apply(
    userId: string,
    writes: readonly DraftWrite[],
    bounds: { maxCount: number; maxChars: number },
  ): void {
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const upsert = this.db.prepare(
        `INSERT INTO scope_user_drafts (user_id, draft_key, session_id, scope_id, value_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, draft_key) DO UPDATE SET
           session_id = excluded.session_id,
           scope_id = excluded.scope_id,
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      );
      const remove = this.db.prepare(
        "DELETE FROM scope_user_drafts WHERE user_id = ? AND draft_key = ?",
      );
      for (const w of writes) {
        if (w.valueJson === null) remove.run(userId, w.key);
        else upsert.run(userId, w.key, w.sessionId, w.scopeId, w.valueJson, now);
      }
      this.evict(userId, new Set(writes.map((w) => w.key)), bounds);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  private evict(
    userId: string,
    keep: ReadonlySet<string>,
    bounds: { maxCount: number; maxChars: number },
  ): void {
    const rows = this.db
      .prepare(
        `SELECT draft_key, LENGTH(value_json) AS chars FROM scope_user_drafts
         WHERE user_id = ? ORDER BY updated_at ASC, draft_key ASC`,
      )
      .all(userId) as { draft_key: string; chars: number }[];
    let count = rows.length;
    let chars = rows.reduce((sum, r) => sum + r.chars, 0);
    const remove = this.db.prepare(
      "DELETE FROM scope_user_drafts WHERE user_id = ? AND draft_key = ?",
    );
    for (const row of rows) {
      if (count <= bounds.maxCount && chars <= bounds.maxChars) return;
      if (keep.has(row.draft_key)) continue;
      remove.run(userId, row.draft_key);
      count -= 1;
      chars -= row.chars;
    }
  }

  deleteBySession(sessionId: string): void {
    this.db.prepare("DELETE FROM scope_user_drafts WHERE session_id = ?").run(sessionId);
  }

  deleteBySessions(sessionIds: readonly string[]): void {
    if (sessionIds.length === 0) return;
    const ph = sessionIds.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM scope_user_drafts WHERE session_id IN (${ph})`).run(...sessionIds);
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const ph = scopeIds.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM scope_user_drafts WHERE scope_id IN (${ph})`).run(...scopeIds);
  }
}
