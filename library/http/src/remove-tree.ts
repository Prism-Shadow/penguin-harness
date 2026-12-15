/**
 * Removing a directory tree that the server does not wholly own: a Session's scratchpad, a
 * Project's folder. Anything may have written into those, a process running as another user
 * included, and `fs.rm(dir, { recursive: true, force: true })` gives up on the first entry it may
 * not remove — its parent folder belongs to root, or another program holds it open — which turns
 * a cleanup into a failed deletion and leaves the thing the user deleted half in place.
 *
 * `removeTree` removes what it can and reports the rest. It tries the plain recursive `rm` first,
 * which is all there is to do in the usual case; when that is refused (EACCES, EPERM, EBUSY) it
 * walks what is left, depth first, removing every entry it may and collecting each one it may not,
 * with the operating system's code. A folder whose contents could not all go is left in place
 * without a report of its own: the entries inside it already say why. A symbolic link is removed
 * as a link and never followed. An entry that is already gone counts as removed.
 *
 * Only those three refusals are collected; anything else (a disk error, a full disk) still throws,
 * as `fs.rm` did, since it says something is wrong beyond one entry.
 */
import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";

/** The refusals a removal collects instead of throwing. */
export type SkippedCode = "EACCES" | "EPERM" | "EBUSY";

/** An entry a removal could not remove: its absolute path, and why, as the OS coded it. */
export interface SkippedPath {
  path: string;
  code: SkippedCode;
}

const SKIPPABLE: ReadonlySet<string> = new Set<SkippedCode>(["EACCES", "EPERM", "EBUSY"]);

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException)?.code;

/** The code to collect `err` under, or null when it must be thrown. */
function skippable(err: unknown): SkippedCode | null {
  const code = codeOf(err);
  return code !== undefined && SKIPPABLE.has(code) ? (code as SkippedCode) : null;
}

/**
 * Removes `target` and everything under it; resolves with the entries that stayed because the OS
 * refused to remove them (empty when nothing did). Rejects only on an error other than those
 * refusals.
 */
export async function removeTree(target: string): Promise<SkippedPath[]> {
  try {
    await fs.rm(target, { recursive: true, force: true });
    return [];
  } catch (err) {
    if (skippable(err) === null) throw err;
  }
  const skipped: SkippedPath[] = [];
  await removeEntry(target, skipped);
  return skipped;
}

/** Removes one entry (a folder with its contents); false when something of it stayed. */
async function removeEntry(at: string, skipped: SkippedPath[]): Promise<boolean> {
  let isDir: boolean;
  try {
    isDir = (await fs.lstat(at)).isDirectory();
  } catch (err) {
    if (codeOf(err) === "ENOENT") return true;
    return skip(at, err, skipped);
  }
  if (!isDir) return unlink(at, skipped);
  let entries: Dirent[];
  try {
    entries = await fs.readdir(at, { withFileTypes: true });
  } catch (err) {
    if (codeOf(err) === "ENOENT") return true;
    return skip(at, err, skipped);
  }
  let whole = true;
  for (const entry of entries) {
    if (!(await removeEntry(path.join(at, entry.name), skipped))) whole = false;
  }
  // A folder that still holds something cannot go; what it holds is already reported.
  if (!whole) return false;
  try {
    await fs.rmdir(at);
    return true;
  } catch (err) {
    if (codeOf(err) === "ENOENT") return true;
    return skip(at, err, skipped);
  }
}

async function unlink(file: string, skipped: SkippedPath[]): Promise<boolean> {
  try {
    await fs.unlink(file);
    return true;
  } catch (err) {
    if (codeOf(err) === "ENOENT") return true;
    // A read-only file on Windows refuses to be unlinked until it is made writable. Elsewhere the
    // refusal is the folder's, and loosening the file's own mode would only leave it
    // world-writable where it stands.
    if (process.platform !== "win32" || codeOf(err) !== "EPERM") return skip(file, err, skipped);
    try {
      await fs.chmod(file, 0o666);
      await fs.unlink(file);
      return true;
    } catch {
      return skip(file, err, skipped);
    }
  }
}

/** Collects `at` under the refusal `err` names, or throws `err` when it is not one. */
function skip(at: string, err: unknown, skipped: SkippedPath[]): false {
  const code = skippable(err);
  if (code === null) throw err;
  skipped.push({ path: at, code });
  return false;
}
