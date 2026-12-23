/**
 * The stamp of a package directory: one hash over the path, size, inode and change times of
 * every entry under it, so a read made from its files can be kept until any of them changes.
 *
 * The library promises that its files are the truth — editing a SKILL.md or a hook script takes
 * effect at once (library-reader.ts) — so what it keeps of a read is good only while the files
 * are the ones it read. A stamp answers that from metadata alone: a write changes the file's
 * modification time, an added, removed or renamed entry changes its directory's, and a file put
 * in place of another has a new inode. Nothing is read but the directory listings and each
 * entry's `stat`, which is what makes it cheaper than the read it stands in for: a package's
 * skills and workbench sources run to megabytes.
 *
 * A file system stamps times from a clock that ticks in milliseconds or coarser, so two writes in
 * one tick can leave a file with the same size and times — the race git's index calls "racily
 * clean". A stamp therefore says whether the directory is `settled`: nothing under it was
 * modified in the last {@link SETTLE_MS}. Only a read of a settled directory may be kept; any
 * write after it lands in a later tick, and so changes the stamp. A directory that may be entered
 * but not listed never is: an edit of a file in it changes nothing the stamp can see.
 *
 * A caller that takes only some of the package's top-level directories names them (`entered`, by
 * their {@link dirKey}): the others are stamped by their own entry and not entered. A package's
 * sources, tests and bundled data are most of its files, and the reader takes nothing from them.
 *
 * Symbolic links are followed, as the reader follows them, and each directory is entered once.
 * `node_modules` and `.git` are not entered: the reader takes nothing from either. An entry that
 * cannot be stat'ed (gone between the listing and the stat) is part of the stamp as missing, so a
 * directory mid-change never matches the stamp of a settled one.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Directories the reader never takes anything from. */
const SKIPPED = new Set(["node_modules", ".git"]);

/** How long nothing under a directory must have been modified for a read of it to be kept. */
export const SETTLE_MS = 2000;

export interface DirStamp {
  stamp: string;
  /** Nothing under the directory was modified in the last {@link SETTLE_MS}, and all of it was seen. */
  settled: boolean;
}

/**
 * One spelling for all names a disk may take for the same directory: macOS and Windows tell
 * neither letter case nor the ways to encode an accent apart. On a disk that does, two such
 * directories are both entered.
 */
export const dirKey = (name: string): string => name.normalize("NFC").toLowerCase();

/**
 * The stamp of everything under `dir`, or of its top level and the `entered` directories there;
 * null when `dir` is not there. A step per entry, so a caller can pause between two of them.
 */
export function* stampSteps(
  dir: string,
  entered?: ReadonlySet<string>,
): Generator<void, DirStamp | null> {
  const hash = createHash("sha1");
  const seen = new Set<string>();
  let newest = 0n;
  let allListed = true;
  // Depth first in name order, so the same tree always hashes the same.
  const left: Array<{ abs: string; rel: string; depth: number }> = [
    { abs: dir, rel: "", depth: 0 },
  ];
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    const { abs, rel, depth } = next;
    yield;
    let stat: fs.BigIntStats;
    try {
      stat = fs.statSync(abs, { bigint: true });
    } catch {
      if (depth === 0) return null;
      hash.update(`${rel}\0missing\n`);
      continue;
    }
    if (stat.mtimeNs > newest) newest = stat.mtimeNs;
    hash.update(
      `${rel}\0${stat.mode}\0${stat.size}\0${stat.ino}\0${stat.mtimeNs}\0${stat.ctimeNs}\n`,
    );
    if (!stat.isDirectory()) continue;
    if (depth === 1 && entered !== undefined && !entered.has(dirKey(rel))) continue;
    const id = `${stat.dev}:${stat.ino}`;
    if (seen.has(id)) continue;
    seen.add(id);
    let names: string[];
    try {
      names = fs.readdirSync(abs);
    } catch {
      allListed = false;
      hash.update(`${rel}\0unlisted\n`);
      continue;
    }
    for (const name of names.sort().reverse()) {
      if (SKIPPED.has(name)) continue;
      left.push({
        abs: path.join(abs, name),
        rel: rel === "" ? name : `${rel}/${name}`,
        depth: depth + 1,
      });
    }
  }
  const settled = allListed && newest < BigInt(Date.now() - SETTLE_MS) * 1_000_000n;
  return { stamp: hash.digest("hex"), settled };
}

/** The stamp of one file, as {@link stampSteps} stamps each entry; null when it is not there. */
export function fileStamp(file: string): DirStamp | null {
  try {
    const stat = fs.statSync(file, { bigint: true });
    return {
      stamp: `${stat.mode}:${stat.size}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}`,
      settled: stat.mtimeNs < BigInt(Date.now() - SETTLE_MS) * 1_000_000n,
    };
  } catch {
    return null;
  }
}
