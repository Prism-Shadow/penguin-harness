/**
 * Files a route serves, writes or deletes by a client-supplied path under one folder: the path
 * must name a place inside that folder after the filesystem has had its say, not just on paper.
 * A lexical check alone (no `..`, no leading slash) lets a link planted inside the folder carry
 * a read, a write or a delete to wherever the link points. Reads resolve the path and require it
 * to land exactly where it was asked for; writes and deletes walk it with lstat, so no link on
 * the way is followed. The folder itself may lie below a link (a package in a linked prefix, a
 * knowledge base placed elsewhere on purpose): what it holds is what is contained.
 */
import fs from "node:fs/promises";
import type { Stats } from "node:fs";
import path from "node:path";

/** A relative path of plain segments: no leading slash, no backslash, no empty, `.` or `..` segment. */
export function isSafeRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/**
 * The file `rel` names under `dir`, or null: `rel` must be a safe relative path, and the file must
 * exist, be a regular file and be reached through no link — resolved, it is exactly `rel` under
 * the resolved `dir`, so neither a link out of the folder nor one inside it hands out a file.
 */
export async function containedFile(dir: string, rel: string): Promise<string | null> {
  if (!isSafeRelPath(rel)) return null;
  try {
    const root = await fs.realpath(dir);
    const file = await fs.realpath(path.join(dir, rel));
    if (file !== path.join(root, ...rel.split("/"))) return null;
    return (await fs.stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

/**
 * Where a write or a delete of `rel` under `dir` may land, or null: `rel` must be a safe relative
 * path, every folder on the way that already exists must be a real directory, and whatever already
 * stands at `rel` must be a regular file — each checked with lstat, so a write never goes through
 * a link and a delete never removes anything but the file asked for. Folders not there yet are
 * the writer's to create.
 */
export async function containedWriteTarget(dir: string, rel: string): Promise<string | null> {
  if (!isSafeRelPath(rel)) return null;
  const segments = rel.split("/");
  const target = path.join(dir, ...segments);
  try {
    let at = dir;
    for (const segment of segments.slice(0, -1)) {
      at = path.join(at, segment);
      const folder = await lstatOrNull(at);
      if (folder === null) return target;
      if (!folder.isDirectory()) return null;
    }
    const existing = await lstatOrNull(target);
    return existing === null || existing.isFile() ? target : null;
  } catch {
    return null;
  }
}

/** lstat, with nothing there (or a file where a folder was expected) as null. */
async function lstatOrNull(p: string): Promise<Stats | null> {
  try {
    return await fs.lstat(p);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
}
