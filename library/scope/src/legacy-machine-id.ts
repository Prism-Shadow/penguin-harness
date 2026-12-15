/**
 * Compatibility helpers for reading/minting this server's legacy 16-char `machine_id`
 * stored in SQLite (`machine` singleton table), without depending on `@penguinharness/ssh-fleet`.
 */
import type { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

const LEGACY_MACHINE_ID_BYTES = 12;

/** Returns this server's legacy machine id if minted, without side effects. */
export function peekLegacyMachineId(db: DatabaseSync): string | null {
  try {
    const row = db.prepare("SELECT machine_id FROM machine WHERE singleton = 1").get();
    return row ? (row.machine_id as string) : null;
  } catch {
    return null;
  }
}

/** Returns this server's legacy machine id, minting it once on first call. */
export function ensureLegacyMachineId(db: DatabaseSync): string {
  const existing = peekLegacyMachineId(db);
  if (existing !== null) return existing;
  const minted = randomBytes(LEGACY_MACHINE_ID_BYTES).toString("base64url");
  db.prepare("INSERT OR IGNORE INTO machine (singleton, machine_id) VALUES (1, ?)").run(minted);
  return peekLegacyMachineId(db) ?? minted;
}
