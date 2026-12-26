/**
 * Backup files for the plugin's suites, written by the plugin's own writer into a temp folder, and
 * opened the way the CLI opens one.
 */
import { createWriteStream, openAsBlob } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TarGzWriter } from "../../src/format/tar-write.js";
import type { BackupManifest, BackupPart, BackupSummary } from "../../src/types.js";

export interface FileEntry {
  name: string;
  body: string | Uint8Array;
}

export function manifest(
  parts: BackupPart[],
  overrides: Partial<BackupManifest> = {},
): BackupManifest {
  return {
    format: 1,
    parts,
    createdAt: "2026-12-15T09:30:00.000Z",
    app: { version: "0.2.22" },
    source: { os: "linux", arch: "x64" },
    ...overrides,
  };
}

export const emptySummary = (): BackupSummary => ({ counts: {}, leftOut: [] });

export async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-test-"));
}

/** Writes `entries` as a backup file at `file`, in the order given. */
export async function writeBackupFile(file: string, entries: readonly FileEntry[]): Promise<void> {
  const tar = new TarGzWriter(createWriteStream(file));
  for (const { name, body } of entries) {
    await tar.addBuffer(name, typeof body === "string" ? new TextEncoder().encode(body) : body);
  }
  await tar.close();
}

/** The manifest, `entries`, then the summary: a whole backup. */
export function backupEntries(
  parts: BackupPart[],
  entries: readonly FileEntry[],
  summary: BackupSummary = emptySummary(),
  overrides: Partial<BackupManifest> = {},
): FileEntry[] {
  return [
    { name: "backup.json", body: JSON.stringify(manifest(parts, overrides)) },
    ...entries,
    { name: "summary.json", body: JSON.stringify(summary) },
  ];
}

/** Opens `file` from its start, as the CLI does for each pass. */
export const opener = (file: string) => async () => (await openAsBlob(file)).stream();
