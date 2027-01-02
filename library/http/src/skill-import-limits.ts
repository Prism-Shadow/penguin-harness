/**
 * Caps shared by every path that pulls Skill files in from outside the library — the archive
 * upload/download routes and the directory import. One set of numbers, so a limit raised for one
 * entry point cannot quietly leave another behind, and one message, so the failure reads the same
 * wherever the user hit it. `unzipBounded` is where they are enforced on the way in, since an
 * archive can only be bounded before it is inflated.
 */
import AdmZip from "adm-zip";
import { HttpError, badRequest } from "./errors.js";

/** Decoded zip cap: aligned with the Agent snapshot import (stays within the 20MB body limit after base64). Shared with the hooks archive routes. */
export const MAX_ARCHIVE_BYTES = 14 * 1024 * 1024;
export const MAX_ARCHIVE_FILES = 200;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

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
 * overlap checks): file count, per-file size, and total uncompressed size are verified from the
 * central directory BEFORE inflating any entry, and again against the inflated bytes.
 *
 * Directory entries are skipped before every cap: they carry no content (file paths recreate
 * directories), so a directory entry is never inflated, never returned, and counts towards
 * nothing.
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
  const entries = zip.getEntries();
  const kept: AdmZip.IZipEntry[] = [];
  let declared = 0;
  for (const entry of entries) {
    if (entry.isDirectory || entry.entryName.endsWith("/")) continue;
    if (kept.length + 1 > maxFiles) {
      throw tooLarge(`The zip archive exceeds the ${maxFiles}-file limit.`);
    }
    const size = Math.max(entry.header.size, entry.header.compressedSize);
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
    if (data.byteLength > MAX_FILE_BYTES) {
      throw tooLarge(`Zip entry exceeds the 5MB uncompressed limit: ${entry.entryName}`);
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
