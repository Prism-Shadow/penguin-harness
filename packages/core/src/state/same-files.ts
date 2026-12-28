/**
 * Whether an install would change anything on disk: the test that lets reinstalling the same
 * Skill, hook package or workbench source leave the files as they are.
 *
 * Content is compared byte for byte. A file counts as unchanged only when it is a regular file
 * holding exactly the bytes the install would write; a link, a directory or anything else
 * standing at that path is a change, so the install replaces it as it always did.
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

/** The bytes `data` is written as (a string as UTF-8, as `writeFile` writes it). */
function bytesOf(data: string | Uint8Array): Uint8Array {
  return typeof data === "string" ? Buffer.from(data, "utf8") : data;
}

/** Whether `file` is a regular file holding exactly `data`. */
export async function fileHolds(file: string, data: string | Uint8Array): Promise<boolean> {
  const stat = await fs.lstat(file).catch(() => null);
  if (stat === null || !stat.isFile()) return false;
  const want = bytesOf(data);
  if (stat.size !== want.byteLength) return false;
  const have = await fs.readFile(file).catch(() => null);
  return have !== null && Buffer.compare(have, want) === 0;
}

/**
 * Whether the directory `dir` holds exactly `files` (relative `/` path → content): the same set
 * of regular files with the same bytes, and nothing else — no other file, link or empty folder.
 * A missing `dir`, or one that is itself a link, holds nothing.
 */
export async function folderHoldsExactly(
  dir: string,
  files: Iterable<[string, string | Uint8Array]>,
): Promise<boolean> {
  const want = new Map<string, string | Uint8Array>();
  for (const [rel, data] of files) want.set(path.posix.normalize(rel), data);
  const top = await fs.lstat(dir).catch(() => null);
  if (top === null || !top.isDirectory()) return false;
  // Every folder an install creates is the parent of one of its files.
  const folders = new Set<string>();
  for (const rel of want.keys()) {
    for (let up = path.posix.dirname(rel); up !== "."; up = path.posix.dirname(up)) folders.add(up);
  }
  const found: string[] = [];
  const walk = async (rel: string): Promise<boolean> => {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(rel === "" ? dir : path.join(dir, rel), { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!folders.has(child) || !(await walk(child))) return false;
      } else if (entry.isFile()) {
        if (!want.has(child)) return false;
        found.push(child);
      } else {
        return false;
      }
    }
    return true;
  };
  if (!(await walk("")) || found.length !== want.size) return false;
  for (const [rel, data] of want) {
    if (!(await fileHolds(path.join(dir, ...rel.split("/")), data))) return false;
  }
  return true;
}
