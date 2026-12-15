/**
 * Reading a backup file: its entries in order, as a stream, so a backup of many gigabytes is never
 * held in memory. The manifest is the first entry, so a summary reads a few kilobytes; a full read
 * checks every file entry against `checksums.json`, the last entry.
 *
 * Only regular files and folders are accepted: a link, a device or any other kind of entry makes
 * the backup unreadable — the writer records links in `links.json` instead of packing them.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import * as tar from "tar";
import {
  BackupFormatError,
  CHECKSUMS_ENTRY,
  MANIFEST_ENTRY,
  parseManifest,
  type BackupChecksums,
  type BackupManifest,
} from "./format.js";

/** An entry of the backup as a visitor sees it. */
export interface BackupEntry {
  /** The entry's name, `/`-separated, as written. */
  name: string;
  kind: "file" | "dir";
  size: number;
  /** Permission bits as recorded. */
  mode: number | undefined;
  mtime: Date | undefined;
  /** The body, chunk by chunk; read it before the next entry, or it is skipped. */
  body(): AsyncIterable<Uint8Array>;
}

/** How far a read has got through the compressed file. */
export interface BackupReadProgress {
  bytesRead: number;
  totalBytes: number;
}

const FILE_TYPES = new Set(["File", "OldFile", "ContiguousFile"]);

/** A stream of the file that counts the bytes read. */
async function* counted(
  file: string,
  onBytes: (n: number) => void,
): AsyncGenerator<Uint8Array, void, undefined> {
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
    onBytes((chunk as Buffer).byteLength);
    yield chunk as Buffer;
  }
}

/**
 * Calls `visit` for every entry of the backup at `file`, in order. A visit that returns `false`
 * stops the read. Throws a {@link BackupFormatError} on an entry that is neither a file nor a
 * folder, or a name a restore could not place.
 */
export async function forEachBackupEntry(
  file: string,
  visit: (entry: BackupEntry) => Promise<boolean | void>,
  onProgress?: (p: BackupReadProgress) => void,
): Promise<void> {
  const totalBytes = (await fs.stat(file)).size;
  let bytesRead = 0;
  const input = counted(file, (n) => {
    bytesRead += n;
    onProgress?.({ bytesRead, totalBytes });
  });
  const reader = tar.entries(input);
  try {
    for await (const entry of reader) {
      const kind = FILE_TYPES.has(entry.type) ? "file" : entry.type === "Directory" ? "dir" : null;
      if (kind === null) {
        throw new BackupFormatError(
          `The backup holds an entry of a kind it never writes (${entry.type}): ${entry.path}`,
        );
      }
      const name = entry.path.replace(/\/+$/, "");
      const go = await visit({
        name,
        kind,
        size: entry.size,
        mode: entry.mode,
        mtime: entry.mtime,
        body: () => entry.body as unknown as AsyncIterable<Uint8Array>,
      });
      if (go === false) break;
    }
  } catch (err) {
    if (err instanceof BackupFormatError) throw err;
    throw new BackupFormatError(
      `The file is not a readable backup (${err instanceof Error ? err.message : String(err)}).`,
    );
  } finally {
    await reader.return?.();
  }
}

/** Reads a whole small entry's body. */
export async function readBody(entry: BackupEntry): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of entry.body()) parts.push(Buffer.from(chunk));
  return Buffer.concat(parts);
}

/** The manifest of the backup at `file`: its first entry. */
export async function readBackupManifest(file: string): Promise<BackupManifest> {
  let manifest: BackupManifest | null = null;
  await forEachBackupEntry(file, async (entry) => {
    if (entry.name !== MANIFEST_ENTRY || entry.kind !== "file") {
      throw new BackupFormatError(
        "The file is not a PenguinHarness backup (no backup.json first).",
      );
    }
    manifest = parseManifest((await readBody(entry)).toString("utf8"));
    return false;
  });
  if (manifest === null) {
    throw new BackupFormatError("The file is not a PenguinHarness backup (it is empty).");
  }
  return manifest;
}

/** What a full read of a backup found. */
export interface BackupVerification {
  manifest: BackupManifest;
  /** File entries read. */
  files: number;
  /** Uncompressed bytes of those files. */
  bytes: number;
  /** Entries whose checksum does not match, or that `checksums.json` does not list, or lists but are missing. */
  problems: string[];
}

/**
 * Hashes each file entry as `visitFile` sees it and checks the lot against `checksums.json` at
 * the end. Shared by `verifyBackup` and the restore's unpacking, which writes the bodies as it
 * hashes them.
 */
export class ChecksumTracker {
  private readonly seen = new Map<string, string>();
  checksums: BackupChecksums | null = null;

  /** Hashes `chunks` for the entry `name`, handing each chunk on. */
  async *hash(name: string, chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    const h = createHash("sha256");
    for await (const chunk of chunks) {
      h.update(chunk);
      yield chunk;
    }
    this.seen.set(name, h.digest("hex"));
  }

  /** Reads `checksums.json`'s body. */
  async take(entry: BackupEntry): Promise<void> {
    try {
      this.checksums = JSON.parse((await readBody(entry)).toString("utf8")) as BackupChecksums;
    } catch {
      throw new BackupFormatError("checksums.json is not readable.");
    }
  }

  /** Every mismatch, entry not listed, and listed entry not seen. */
  problems(): string[] {
    if (this.checksums === null) return ["checksums.json is missing: the backup is incomplete."];
    const out: string[] = [];
    for (const [name, sum] of this.seen) {
      const want = this.checksums[name];
      if (want === undefined) out.push(`${name}: not listed in checksums.json`);
      else if (want !== sum) out.push(`${name}: checksum does not match`);
    }
    for (const name of Object.keys(this.checksums)) {
      if (!this.seen.has(name)) out.push(`${name}: listed in checksums.json but missing`);
    }
    return out;
  }
}

/** Reads the whole backup at `file` and checks every file entry's checksum, without restoring. */
export async function verifyBackup(
  file: string,
  onProgress?: (p: BackupReadProgress) => void,
): Promise<BackupVerification> {
  let manifest: BackupManifest | null = null;
  const tracker = new ChecksumTracker();
  let files = 0;
  let bytes = 0;
  let first = true;
  await forEachBackupEntry(
    file,
    async (entry) => {
      if (first) {
        first = false;
        if (entry.name !== MANIFEST_ENTRY || entry.kind !== "file") {
          throw new BackupFormatError(
            "The file is not a PenguinHarness backup (no backup.json first).",
          );
        }
      }
      if (entry.kind !== "file") return;
      if (entry.name === CHECKSUMS_ENTRY) {
        await tracker.take(entry);
        return;
      }
      const parts: Buffer[] = [];
      for await (const chunk of tracker.hash(entry.name, entry.body())) {
        bytes += chunk.byteLength;
        if (entry.name === MANIFEST_ENTRY) parts.push(Buffer.from(chunk));
      }
      files += 1;
      if (entry.name === MANIFEST_ENTRY) manifest = parseManifest(Buffer.concat(parts).toString());
    },
    onProgress,
  );
  if (manifest === null) {
    throw new BackupFormatError("The file is not a PenguinHarness backup (it is empty).");
  }
  return { manifest, files, bytes, problems: tracker.problems() };
}
