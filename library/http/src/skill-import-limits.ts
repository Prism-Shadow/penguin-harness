/**
 * Caps shared by every path that pulls Skill files in from outside the library — the archive
 * upload/download routes and the directory import. One set of numbers, so a limit raised for one
 * entry point cannot quietly leave another behind, and one message, so the failure reads the same
 * wherever the user hit it. `unzipBounded` is where they are enforced on the way in, since an
 * archive can only be bounded before it is inflated.
 */
import { HttpError, badRequest } from "./errors.js";
import { readZipEntries } from "./zip-entries.js";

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
  /** Reject Unix special files (symlinks, devices, FIFOs) in the same pass when provided. */
  rejectSpecial?: (entryName: string) => HttpError;
}

/**
 * Bounded async zip extraction backed by `yauzl` (`readZipEntries`): enforces entry-count,
 * file-count, per-file, and total uncompressed caps before and during streaming, skips trailing-`/`
 * directory entries without inflating them, rejects backslash paths, and checks central CRC-32.
 */
export async function unzipBounded(
  archive: Uint8Array,
  limits: UnzipLimits = {},
): Promise<Record<string, Uint8Array>> {
  const maxFiles = limits.maxFiles ?? MAX_ARCHIVE_FILES;
  const tooLarge = limits.tooLarge ?? badRequest;
  return readZipEntries(archive, {
    maxFiles,
    maxFileBytes: MAX_FILE_BYTES,
    maxTotalBytes: MAX_TOTAL_BYTES,
    tooLarge,
    ...(limits.rejectSpecial ? { rejectSpecial: limits.rejectSpecial } : {}),
  });
}

export function skillTooLarge(): HttpError {
  return new HttpError(
    413,
    "skill_too_large",
    `Skill directory exceeds the archive limits (${MAX_ARCHIVE_FILES} files, 5MB per file, 20MB total).`,
  );
}
