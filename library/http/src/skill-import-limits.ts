/**
 * Caps shared by every path that pulls Skill files in from outside the library — the archive
 * upload/download routes and the directory import. One set of numbers, so a limit raised for one
 * entry point cannot quietly leave another behind, and one message, so the failure reads the same
 * wherever the user hit it. `unzipBounded` is where they are enforced on the way in, since an
 * archive can only be bounded before it is inflated.
 */
import zlib from "node:zlib";
import AdmZip from "adm-zip";
import { HttpError, badRequest } from "./errors.js";
import { MAX_ZIP_METADATA_ENTRIES } from "./zip-entries.js";

/** Decoded zip cap: aligned with the Agent snapshot import (stays within the 20MB body limit after base64). Shared with the hooks archive routes. */
export const MAX_ARCHIVE_BYTES = 14 * 1024 * 1024;
export const MAX_ARCHIVE_FILES = 200;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ZIP_METHOD_STORED = 0;

/**
 * Validates one zip entry path (zip-slip guard): rejects absolute paths (leading "/" or a
 * drive letter), backslashes and any ".." segment — a malicious archive must never write
 * outside the target directory. Shared by the Skill and hook archive imports.
 */
export function assertSafeEntryPath(name: string): void {
  if (name.includes("\\")) throw badRequest(`Invalid zip entry path (backslash): ${name}`);
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) {
    throw badRequest(`Invalid zip entry path (absolute): ${name}`);
  }
  if (name.split("/").some((segment) => segment === "..")) {
    throw badRequest(`Invalid zip entry path (traversal): ${name}`);
  }
}

/** What a caller may change about `unzipBounded`'s caps. */
export interface UnzipLimits {
  /** Files the archive may hold; MAX_ARCHIVE_FILES when absent. */
  maxFiles?: number;
  /** The error a broken cap throws, given its message; a 400 when absent. */
  tooLarge?: (message: string) => HttpError;
}

/**
 * Bounded zip extraction backed by `adm-zip` (full ZIP64 + central-directory ambiguity and
 * overlap checks): total central-directory entry count, file count, per-file size, and total
 * uncompressed size are verified BEFORE inflating any entry, and each inflated entry is verified
 * against its central-directory uncompressed length and CRC-32.
 *
 * Directory entries (trailing `/`) are skipped before file caps: they carry no content (file
 * paths recreate directories), so a directory entry is never inflated, never returned, and counts
 * towards nothing. Backslash paths are rejected before directory filtering so trailing `\` is
 * never treated as a directory marker.
 *
 * Throws the caps as 400s unless `limits.tooLarge` says otherwise; a corrupt or ambiguous archive
 * throws for the caller to translate.
 */
export function unzipBounded(
  archive: Uint8Array,
  limits: UnzipLimits = {},
): Record<string, Uint8Array> {
  const maxFiles = limits.maxFiles ?? MAX_ARCHIVE_FILES;
  const tooLarge = limits.tooLarge ?? badRequest;
  const zip = new AdmZip(Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength));
  const metadataCap = Math.max(MAX_ZIP_METADATA_ENTRIES, maxFiles * 4);
  if (zip.getEntryCount() > metadataCap) {
    throw tooLarge(`The zip archive exceeds the ${metadataCap}-entry limit.`);
  }
  const entries = zip.getEntries();
  const kept: AdmZip.IZipEntry[] = [];
  let declared = 0;
  for (const entry of entries) {
    if (entry.entryName.includes("\\")) {
      throw badRequest(`Invalid zip entry path (backslash): ${entry.entryName}`);
    }
    if (entry.entryName.endsWith("/")) continue;
    if (kept.length + 1 > maxFiles) {
      throw tooLarge(`The zip archive exceeds the ${maxFiles}-file limit.`);
    }
    if (
      entry.header.method === ZIP_METHOD_STORED &&
      entry.header.size !== entry.header.compressedSize
    ) {
      throw badRequest(`Corrupt stored zip entry length: ${entry.entryName}`);
    }
    const size = entry.header.size;
    if (size > MAX_FILE_BYTES) {
      throw tooLarge(`Zip entry exceeds the 5MB uncompressed limit: ${entry.entryName}`);
    }
    declared += size;
    if (declared > MAX_TOTAL_BYTES) {
      throw tooLarge("The zip archive exceeds the 20MB uncompressed limit.");
    }
    kept.push(entry);
  }
  const out: Record<string, Uint8Array> = Object.create(null);
  let actualTotal = 0;
  for (const entry of kept) {
    const data = entry.getData();
    if (data.byteLength !== entry.header.size) {
      throw badRequest(`Zip entry length mismatch: ${entry.entryName}`);
    }
    if (zlib.crc32(data) !== entry.header.crc >>> 0) {
      throw badRequest(`Zip entry CRC mismatch: ${entry.entryName}`);
    }
    actualTotal += data.byteLength;
    if (actualTotal > MAX_TOTAL_BYTES) {
      throw tooLarge("The zip archive exceeds the 20MB uncompressed limit.");
    }
    out[entry.entryName] = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return out;
}

export function skillTooLarge(): HttpError {
  return new HttpError(
    413,
    "skill_too_large",
    `Skill directory exceeds the archive limits (${MAX_ARCHIVE_FILES} files, 5MB per file, 20MB total).`,
  );
}
