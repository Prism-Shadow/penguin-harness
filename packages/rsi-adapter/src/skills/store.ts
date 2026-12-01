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
  /** Directory the previous bytes were moved to, relative to the skills root. */
  backupDirRel: string;
}

export interface SkillBackup {
  backupId: string;
  sourceId: string;
  agentId: string;
  manifest: SkillBackupEntry[];
  createdAt: string;
  restoredAt: string | null;
}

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
}

type Row = Record<string, unknown>;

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
      return transaction(() => {
        db.prepare("UPDATE skill_backups SET restored_at = ? WHERE backup_id = ?").run(
          at,
          backupId,
        );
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
      });
    },
  };
}
