/**
 * The three Skill-ledger tables. A push records its backup and its receipt in one transaction;
 * a rollback marks that backup and bumps the epoch in one transaction, which retires every
 * request_id of the previous epoch.
 */
import type { DatabaseSync } from "node:sqlite";
import type { SkillsPushResponse } from "@prismshadow/rsi-protocol";

export interface SkillBackupEntry {
  name: string;
  /** False when the push created the Skill: rollback deletes the directory. */
  existedBefore: boolean;
  /** Digest before the push, or `"absent"`. */
  previousHash: string;
  appliedHash: string;
  /** Directory the previous bytes were moved to, relative to the backup root. */
  backupDirRel: string;
  /** Where the backup resides; omitted for legacy records written inside `skillsDir`. */
  backupRoot?: "state_dir" | "skills_dir";
}

export interface SkillBackup {
  backupId: string;
  sourceId: string;
  agentId: string;
  manifest: SkillBackupEntry[];
  createdAt: string;
  restoredAt: string | null;
}

export type SkillRollbackIntentStatus = "pending" | "completed" | "aborted";

export interface SkillRollbackIntent {
  intentId: string;
  backupId: string;
  sourceId: string;
  agentId: string;
  skillsDir: string;
  names: string[];
  expectedHashes: Record<string, string>;
  parkingDir: string;
  status: SkillRollbackIntentStatus;
  createdAt: string;
  updatedAt: string;
}

export type NewSkillRollbackIntent = Omit<SkillRollbackIntent, "status" | "updatedAt">;

export interface SkillReceipt {
  payloadSha256: string;
  response: SkillsPushResponse;
}

export interface SkillStore {
  epoch(sourceId: string, agentId: string): number;
  receipt(sourceId: string, agentId: string, requestId: string, epoch: number): SkillReceipt | null;
  backup(backupId: string): SkillBackup | null;
  recordPush(
    backup: SkillBackup,
    receipt: SkillReceipt & {
      sourceId: string;
      agentId: string;
      requestId: string;
      epoch: number;
      createdAt: string;
    },
  ): void;
  recordRollback(backupId: string, sourceId: string, agentId: string, at: string): number;
  beginRollbackIntent(intent: NewSkillRollbackIntent): void;
  rollbackIntent(intentId: string): SkillRollbackIntent | null;
  pendingRollbackIntents(filter?: { sourceId?: string; agentId?: string }): SkillRollbackIntent[];
  commitRollbackIntent(
    intentId: string,
    backupId: string,
    sourceId: string,
    agentId: string,
    at: string,
  ): number | null;
  abortRollbackIntent(intentId: string, at: string): boolean;
}

type Row = Record<string, unknown>;

function toRollbackIntent(row: Row): SkillRollbackIntent {
  return {
    intentId: String(row.intent_id),
    backupId: String(row.backup_id),
    sourceId: String(row.source_id),
    agentId: String(row.agent_id),
    skillsDir: String(row.skills_dir),
    names: JSON.parse(String(row.names_json)) as string[],
    expectedHashes: JSON.parse(String(row.expected_hashes_json)) as Record<string, string>,
    parkingDir: String(row.parking_dir),
    status: String(row.status) as SkillRollbackIntentStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function applyRollbackLedger(
  db: DatabaseSync,
  backupId: string,
  sourceId: string,
  agentId: string,
  at: string,
): number {
  db.prepare("UPDATE skill_backups SET restored_at = ? WHERE backup_id = ?").run(at, backupId);
  const row = db
    .prepare(
      `INSERT INTO skill_epochs (source_id, agent_id, epoch, updated_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(source_id, agent_id) DO UPDATE SET
         epoch = skill_epochs.epoch + 1,
         updated_at = excluded.updated_at
       RETURNING epoch`,
    )
    .get(sourceId, agentId, at) as Row;
  return Number(row.epoch);
}

export function createSkillStore(
  db: DatabaseSync,
  transaction: <T>(work: () => T) => T,
): SkillStore {
  return {
    epoch(sourceId, agentId) {
      const row = db
        .prepare("SELECT epoch FROM skill_epochs WHERE source_id = ? AND agent_id = ?")
        .get(sourceId, agentId) as Row | undefined;
      return row === undefined ? 0 : Number(row.epoch);
    },
    receipt(sourceId, agentId, requestId, epoch) {
      const row = db
        .prepare(
          `SELECT payload_sha256, response_json FROM skill_push_receipts
            WHERE source_id = ? AND agent_id = ? AND request_id = ? AND epoch = ?`,
        )
        .get(sourceId, agentId, requestId, epoch) as Row | undefined;
      if (row === undefined) return null;
      return {
        payloadSha256: String(row.payload_sha256),
        response: JSON.parse(String(row.response_json)) as SkillsPushResponse,
      };
    },
    backup(backupId) {
      const row = db
        .prepare(
          `SELECT backup_id, source_id, agent_id, manifest_json, created_at, restored_at
             FROM skill_backups WHERE backup_id = ?`,
        )
        .get(backupId) as Row | undefined;
      if (row === undefined) return null;
      return {
        backupId: String(row.backup_id),
        sourceId: String(row.source_id),
        agentId: String(row.agent_id),
        manifest: JSON.parse(String(row.manifest_json)) as SkillBackupEntry[],
        createdAt: String(row.created_at),
        restoredAt: row.restored_at === null ? null : String(row.restored_at),
      };
    },
    recordPush(backup, receipt) {
      transaction(() => {
        db.prepare(
          `INSERT INTO skill_backups
             (backup_id, source_id, agent_id, manifest_json, created_at, restored_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          backup.backupId,
          backup.sourceId,
          backup.agentId,
          JSON.stringify(backup.manifest),
          backup.createdAt,
          backup.restoredAt,
        );
        db.prepare(
          `INSERT INTO skill_push_receipts
             (source_id, agent_id, request_id, epoch, payload_sha256, response_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          receipt.sourceId,
          receipt.agentId,
          receipt.requestId,
          receipt.epoch,
          receipt.payloadSha256,
          JSON.stringify(receipt.response),
          receipt.createdAt,
        );
      });
    },
    recordRollback(backupId, sourceId, agentId, at) {
      return transaction(() => applyRollbackLedger(db, backupId, sourceId, agentId, at));
    },
    beginRollbackIntent(intent) {
      db.prepare(
        `INSERT INTO skill_rollback_intents
           (intent_id, backup_id, source_id, agent_id, skills_dir, names_json,
            expected_hashes_json, parking_dir, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(
        intent.intentId,
        intent.backupId,
        intent.sourceId,
        intent.agentId,
        intent.skillsDir,
        JSON.stringify(intent.names),
        JSON.stringify(intent.expectedHashes),
        intent.parkingDir,
        intent.createdAt,
        intent.createdAt,
      );
    },
    rollbackIntent(intentId) {
      const row = db
        .prepare(
          `SELECT intent_id, backup_id, source_id, agent_id, skills_dir, names_json,
                  expected_hashes_json, parking_dir, status, created_at, updated_at
             FROM skill_rollback_intents
            WHERE intent_id = ?`,
        )
        .get(intentId) as Row | undefined;
      return row === undefined ? null : toRollbackIntent(row);
    },
    pendingRollbackIntents(filter) {
      const clauses = ["status = 'pending'"];
      const params: string[] = [];
      if (filter?.sourceId !== undefined) {
        clauses.push("source_id = ?");
        params.push(filter.sourceId);
      }
      if (filter?.agentId !== undefined) {
        clauses.push("agent_id = ?");
        params.push(filter.agentId);
      }
      const rows = db
        .prepare(
          `SELECT intent_id, backup_id, source_id, agent_id, skills_dir, names_json,
                  expected_hashes_json, parking_dir, status, created_at, updated_at
             FROM skill_rollback_intents
            WHERE ${clauses.join(" AND ")}
            ORDER BY created_at ASC, intent_id ASC`,
        )
        .all(...params) as Row[];
      return rows.map(toRollbackIntent);
    },
    commitRollbackIntent(intentId, backupId, sourceId, agentId, at) {
      return transaction(() => {
        const result = db
          .prepare(
            `UPDATE skill_rollback_intents
                SET status = 'completed', updated_at = ?
              WHERE intent_id = ? AND status = 'pending'`,
          )
          .run(at, intentId);
        if (Number(result.changes) !== 1) return null;
        return applyRollbackLedger(db, backupId, sourceId, agentId, at);
      });
    },
    abortRollbackIntent(intentId, at) {
      const result = db
        .prepare(
          `UPDATE skill_rollback_intents
              SET status = 'aborted', updated_at = ?
            WHERE intent_id = ? AND status = 'pending'`,
        )
        .run(at, intentId);
      return Number(result.changes) === 1;
    },
  };
}
