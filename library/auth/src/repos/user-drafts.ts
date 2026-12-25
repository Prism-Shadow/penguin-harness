/**
 * The user_drafts, user_parked_drafts and user_draft_states tables: each user's unsent drafts, by
 * key. What a key may be, who may write over what and how many are kept is the workspace domain's
 * (account-drafts.ts); this only stores the rows, one user's at a time, and forgets them with their
 * Session, Project or Agent.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { DraftRows, DraftStateRow, DraftTable, UserDraftsStore } from "../account-data.js";

const TABLES: Record<DraftTable, string> = {
  drafts: "user_drafts",
  parked: "user_parked_drafts",
};

const STATE = "chain, number, mark, words, over, tries_json AS triesJson";

@Component()
export class UserDraftsRepo implements UserDraftsStore {
  @Use() private readonly db!: Db;

  change<T>(userId: string, work: (rows: DraftRows) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work(this.rowsOf(userId));
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  private rowsOf(userId: string): DraftRows {
    const { db } = this;
    const now = new Date().toISOString();
    return {
      get: (table, key) => {
        const row = db
          .prepare(`SELECT value_json FROM ${TABLES[table]} WHERE user_id = ? AND draft_key = ?`)
          .get(userId, key) as { value_json: string } | undefined;
        return row?.value_json ?? null;
      },
      list: (table, prefix = "") =>
        db
          .prepare(
            `SELECT draft_key AS key, value_json AS valueJson FROM ${TABLES[table]}
             WHERE user_id = ? AND substr(draft_key, 1, ?) = ? ORDER BY draft_key`,
          )
          .all(userId, prefix.length, prefix) as { key: string; valueJson: string }[],
      sizes: () =>
        db
          .prepare(
            `SELECT 'drafts' AS "table", draft_key AS key, LENGTH(value_json) AS chars, updated_at
             FROM user_drafts WHERE user_id = ?1
             UNION ALL
             SELECT 'parked', draft_key, LENGTH(value_json), updated_at
             FROM user_parked_drafts WHERE user_id = ?1
             ORDER BY updated_at ASC, key ASC`,
          )
          .all(userId) as { table: DraftTable; key: string; chars: number }[],
      put: (table, key, { sessionId, projectId }, valueJson) => {
        db.prepare(
          `INSERT INTO ${TABLES[table]} (user_id, draft_key, session_id, project_id, value_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, draft_key) DO UPDATE SET
             session_id = excluded.session_id,
             project_id = excluded.project_id,
             value_json = excluded.value_json,
             updated_at = excluded.updated_at`,
        ).run(userId, key, sessionId, projectId, valueJson, now);
      },
      remove: (table, key) => {
        db.prepare(`DELETE FROM ${TABLES[table]} WHERE user_id = ? AND draft_key = ?`).run(
          userId,
          key,
        );
      },
      state: (key) =>
        (db
          .prepare(`SELECT ${STATE} FROM user_draft_states WHERE user_id = ? AND draft_key = ?`)
          .get(userId, key) as DraftStateRow | undefined) ?? null,
      states: () =>
        db
          .prepare(
            `SELECT draft_key AS key, ${STATE} FROM user_draft_states
             WHERE user_id = ? ORDER BY updated_at DESC, draft_key`,
          )
          .all(userId) as unknown as (DraftStateRow & { key: string })[],
      putState: (key, { chain, number, mark, words, over, triesJson }) => {
        db.prepare(
          `INSERT OR REPLACE INTO user_draft_states
             (user_id, draft_key, chain, number, mark, words, over, tries_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(userId, key, chain, number, mark, words, over, triesJson, now);
      },
      removeState: (key) => {
        db.prepare("DELETE FROM user_draft_states WHERE user_id = ? AND draft_key = ?").run(
          userId,
          key,
        );
      },
    };
  }

  deleteBySession(sessionId: string): void {
    this.db.prepare("DELETE FROM user_drafts WHERE session_id = ?").run(sessionId);
  }

  deleteByProject(projectId: string): void {
    // The Session-keyed drafts are found through the Session index, so this runs before the
    // Project's index rows go.
    this.db
      .prepare(
        `DELETE FROM user_drafts WHERE project_id = ?
           OR session_id IN (SELECT session_id FROM sessions WHERE project_id = ?)`,
      )
      .run(projectId, projectId);
    this.db.prepare("DELETE FROM user_parked_drafts WHERE project_id = ?").run(projectId);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    this.db
      .prepare(
        `DELETE FROM user_drafts
         WHERE session_id IN (SELECT session_id FROM sessions WHERE project_id = ? AND agent_id = ?)`,
      )
      .run(projectId, agentId);
  }
}
