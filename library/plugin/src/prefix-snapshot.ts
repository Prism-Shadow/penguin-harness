/**
 * A snapshot of the plugin prefix, and the prefix put back to it (05 「安装从不卡住 › 中途取消」).
 * An install's transaction (install-transaction.ts) takes one before anything touches the prefix
 * and, when the install is cancelled or fails before its commit point, mirrors the prefix back
 * to it: whatever is new goes, whatever was replaced or removed comes back.
 *
 * The snapshot is a tree of hard links, so it costs directory entries, not bytes. That is safe
 * because nothing an install runs rewrites a package's files in place: npm extracts into fresh
 * directories and retires the old ones by renaming them, and an install made without npm stages
 * and renames too (prefix-place.ts). The files that ARE rewritten in place — the prefix's
 * package.json and lockfiles, npm's hidden lockfile, the `.bin` shims — are copied instead. Where
 * the filesystem cannot link, every file is copied.
 *
 * Restoring preserves the snapshot until the journal closes, and compares files by inode: a file the install did not touch is still the very
 * file the snapshot links to, and is left alone.
 */
import { constants as fsConstants, type Stats, type BigIntStats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

/** What the snapshot copies rather than links, relative to the prefix: npm rewrites them in place. */
function copied(rel: string): boolean {
  return (
    rel === "package.json" ||
    rel === "package-lock.json" ||
    rel === "npm-shrinkwrap.json" ||
    rel === "node_modules/.package-lock.json" ||
    rel.startsWith("node_modules/.bin/") ||
    /^node_modules\/@[^/]+\/\.bin\//.test(rel)
  );
}

/** How many filesystem operations a walk keeps in flight at once. */
const PARALLEL = 32;

/** A tiny limiter: at most PARALLEL tasks run at a time, the rest queue. */
function limiter() {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      queue.shift()?.();
    }
  };
}

const LINK_REFUSED = new Set(["EXDEV", "EPERM", "ENOTSUP", "EMLINK", "EACCES", "ENOSYS"]);

/**
 * Takes a snapshot of `prefix` into `into` (which must not exist yet), leaving out the top-level
 * entries in `skip` (the transactions' own directory).
 */
export async function takeSnapshot(
  prefix: string,
  into: string,
  skip: ReadonlySet<string>,
): Promise<void> {
  const run = limiter();
  let linking = true;
  const file = async (from: string, to: string, rel: string) => {
    if (linking && !copied(rel)) {
      try {
        await fs.link(from, to);
        return;
      } catch (err) {
        if (!LINK_REFUSED.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
        // This filesystem does not link: every file is copied from here on.
        linking = false;
      }
    }
    await fs.copyFile(from, to, fsConstants.COPYFILE_FICLONE);
  };
  const walk = async (from: string, to: string, rel: string): Promise<void> => {
    await fs.mkdir(to, { recursive: true });
    const entries = await run(() => fs.readdir(from, { withFileTypes: true }));
    await Promise.all(
      entries.map(async (entry) => {
        if (rel === "" && skip.has(entry.name)) return;
        const src = path.join(from, entry.name);
        const dst = path.join(to, entry.name);
        const sub = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (entry.isSymbolicLink()) await run(() => copyLink(src, dst));
        else if (entry.isDirectory()) await walk(src, dst, sub);
        else if (entry.isFile()) await run(() => file(src, dst, sub));
        // Sockets, pipes and devices have no place in a prefix; they are not kept.
      }),
    );
  };
  await walk(prefix, into, "");
}

/** Recreates a symbolic link (on Windows a directory's link is a junction, as npm makes it). */
async function copyLink(from: string, to: string): Promise<void> {
  const target = await fs.readlink(from);
  let type: "file" | "junction" | undefined;
  if (process.platform === "win32") {
    const resolved = await fs.stat(from).catch(() => null);
    type = resolved?.isDirectory() === true ? "junction" : "file";
  }
  await fs.symlink(target, to, type);
}

/** What putting the prefix back changed, by top-level package of `node_modules`. */
export interface RestoreReport {
  /** Packages the install had added, now gone again. */
  removed: string[];
  /** Packages the install had replaced or removed, now back as they were. */
  restored: string[];
  /** Entries changed outside `node_modules` (archives, staging, the manifests). */
  other: number;
}

/** The top-level package a prefix-relative path belongs to; null outside `node_modules/<pkg>`. */
function packageOf(rel: string): string | null {
  const parts = rel.split("/");
  if (parts[0] !== "node_modules" || parts.length < 2) return null;
  const first = parts[1]!;
  // npm's own entries (.bin, .package-lock.json, a retired `.name-hash` directory).
  if (first.startsWith(".")) return null;
  if (first.startsWith("@")) return parts.length >= 3 ? `${first}/${parts[2]}` : null;
  return first;
}

const sameFile = (a: BigIntStats, b: BigIntStats) => a.ino === b.ino && a.dev === b.dev;

/**
 * Mirrors `prefix` back to the snapshot at `from`, leaving the top-level entries in `skip` alone;
 * the snapshot stays complete if recovery must be replayed. Answers what changed.
 */
export async function restoreSnapshot(
  prefix: string,
  from: string,
  skip: ReadonlySet<string>,
): Promise<RestoreReport> {
  const run = limiter();
  const touched = new Set<string>();
  let other = 0;
  const note = (rel: string) => {
    const pkg = packageOf(rel);
    if (pkg !== null) touched.add(pkg);
    else if (rel !== "node_modules" && !rel.startsWith("node_modules/.")) other += 1;
  };
  const lstat = (p: string) =>
    fs.lstat(p, { bigint: true }).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
  const replace = async (live: string, snap: string, liveStat: BigIntStats | Stats | null) => {
    if (liveStat !== null) await fs.rm(live, { recursive: true, force: true });
    await fs.cp(snap, live, {
      recursive: true,
      verbatimSymlinks: true,
      mode: fsConstants.COPYFILE_FICLONE,
    });
  };
  const mirror = async (live: string, snap: string, rel: string): Promise<void> => {
    const [liveNames, snapEntries] = await Promise.all([
      run(() => fs.readdir(live).catch(() => [] as string[])),
      run(() => fs.readdir(snap, { withFileTypes: true })),
    ]);
    const kept = new Set(snapEntries.map((e) => e.name));
    await Promise.all(
      liveNames.map(async (name) => {
        if (rel === "" && skip.has(name)) return;
        if (kept.has(name)) return;
        const sub = rel === "" ? name : `${rel}/${name}`;
        await run(() => fs.rm(path.join(live, name), { recursive: true, force: true }));
        note(sub);
      }),
    );
    await Promise.all(
      snapEntries.map(async (entry) => {
        if (rel === "" && skip.has(entry.name)) return;
        const L = path.join(live, entry.name);
        const S = path.join(snap, entry.name);
        const sub = rel === "" ? entry.name : `${rel}/${entry.name}`;
        const liveStat = await run(() => lstat(L));
        if (entry.isDirectory()) {
          if (liveStat !== null && liveStat.isDirectory()) return mirror(L, S, sub);
          await run(() => replace(L, S, liveStat));
          return note(sub);
        }
        if (entry.isSymbolicLink()) {
          if (liveStat?.isSymbolicLink() === true) {
            const [a, b] = await run(() => Promise.all([fs.readlink(L), fs.readlink(S)]));
            if (a === b) return;
          }
          await run(() => replace(L, S, liveStat));
          return note(sub);
        }
        const snapStat = await run(() => fs.lstat(S, { bigint: true }));
        if (liveStat !== null && liveStat.isFile() && sameFile(liveStat, snapStat)) return;
        if (liveStat !== null && liveStat.isFile() && copied(sub)) {
          const [a, b] = await run(() => Promise.all([fs.readFile(L), fs.readFile(S)]));
          if (a.equals(b)) return;
        }
        await run(() => replace(L, S, liveStat));
        note(sub);
      }),
    );
  };
  await fs.mkdir(prefix, { recursive: true });
  const before = new Set(await topPackages(from));
  await mirror(prefix, from, "");
  const removed: string[] = [];
  const restored: string[] = [];
  for (const pkg of [...touched].sort()) (before.has(pkg) ? restored : removed).push(pkg);
  return { removed, restored, other };
}

/** The top-level packages of a prefix's `node_modules`, scoped ones as `@scope/name`. */
async function topPackages(prefix: string): Promise<string[]> {
  const nm = path.join(prefix, "node_modules");
  const names = await fs.readdir(nm).catch(() => [] as string[]);
  const out: string[] = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    if (name.startsWith("@")) {
      for (const inner of await fs.readdir(path.join(nm, name)).catch(() => [] as string[])) {
        out.push(`${name}/${inner}`);
      }
    } else out.push(name);
  }
  return out;
}
