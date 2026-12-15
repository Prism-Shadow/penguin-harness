/**
 * Automatic backups' retention: after one is written, the folder keeps the newest `keep` of this
 * install's automatic backups and the older ones are deleted. A file counts when its name is a
 * backup's (`isBackupFileName`) and its manifest says it was made from this data root
 * (`source.installId`) by automatic backups (`trigger: "schedule"`). Nothing else in the folder is
 * ever touched or counted: a backup a person made (an absent `trigger` reads as one), another
 * install's backups, a file that cannot be read as a backup, a folder, anything under another name.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { isBackupFileName, readBackupManifest } from "../format/index.js";

export interface RetentionResult {
  /** The files deleted. */
  deleted: string[];
  /** The files that could not be deleted, with why. */
  failed: Array<{ file: string; message: string }>;
}

/** This install's automatic backups in `folder`, newest first. */
async function ownBackups(
  folder: string,
  installId: string,
): Promise<Array<{ file: string; createdAt: number }>> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const own: Array<{ file: string; createdAt: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isBackupFileName(entry.name)) continue;
    const file = path.join(folder, entry.name);
    const manifest = await readBackupManifest(file).catch(() => null);
    if (manifest?.source.installId !== installId || manifest.trigger !== "schedule") continue;
    const createdAt = Date.parse(manifest.createdAt);
    if (!Number.isFinite(createdAt)) continue;
    own.push({ file, createdAt });
  }
  return own.sort((a, b) => b.createdAt - a.createdAt || b.file.localeCompare(a.file));
}

/**
 * Deletes this install's automatic backups in `folder` beyond the newest `keep`. Without an install id
 * (a data root that could not store one) no file can be told to be this install's, so none is.
 */
export async function pruneBackups(
  folder: string,
  installId: string | null,
  keep: number,
): Promise<RetentionResult> {
  const result: RetentionResult = { deleted: [], failed: [] };
  if (installId === null) return result;
  for (const { file } of (await ownBackups(folder, installId)).slice(Math.max(1, keep))) {
    try {
      await fs.rm(file);
      result.deleted.push(file);
    } catch (err) {
      result.failed.push({ file, message: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}
