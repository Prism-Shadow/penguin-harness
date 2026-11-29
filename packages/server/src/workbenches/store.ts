/**
 * Where an Agent's workbenches live and what a folder's revision is.
 *
 *   <agentStateDir>/workbenches/<id>/package.json   `penguin.modules` manifests (a plugin package)
 *   <agentStateDir>/workbenches/<id>/index.ts       default export `{ modules: { <Name>: { create } } }`
 *   <agentStateDir>/workbenches/<id>/ui/            the pages its contributed tabs name
 *   <agentStateDir>/workbenches/<id>/state.json     the workbench's own document (WorkbenchHost.getState)
 *   <agentStateDir>/workbenches/<id>/.harness/      the types it was written against (harness-types.ts)
 *   <agentStateDir>/workbenches/<id>/.build/        its emitted code, per revision (compile.ts)
 *   <agentStateDir>/workbenches/<id>/.disabled      present: this workbench is switched off
 *   <agentStateDir>/workbenches/<id>/.hidden-from-sidebar  present: not in its Agent's sidebar
 *   <agentStateDir>/workbenches/.disabled           present: every workbench of the Agent is
 *
 * The folder's source is every file except `state.json` (the state is the workbench's data,
 * not its code, and survives a rollback untouched), `node_modules` and the dot entries, which
 * are the server's. Its revision is git's tree id of that source (./repo.ts), so the versions
 * the Agent State repository records carry the same revision. Reading is tolerant: a folder
 * without a package.json is not a workbench.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fsyncDir, fsyncFile, withFileLock } from "./fs-lock.js";
import { removeLeftovers } from "./leftovers.js";
import { blobOid, isGitName, treeId, type SourceFile } from "./repo.js";
import { agentDir, readPluginIcon } from "@prismshadow/penguin-core";

export const STATE_FILE = "state.json";
export const UI_DIR = "ui";
/**
 * An empty file that switches workbenches off: in a workbench's folder, that one; beside the
 * folders, all of the Agent's. A dot entry, so it is no part of the source, a version or an
 * export, the watcher does not react to it, and a plugin update or an archive import (which
 * replace source only) leaves it where it is.
 */
export const DISABLED_MARKER = ".disabled";

/**
 * An empty file in a workbench's folder that keeps it off its Agent's sidebar list. It belongs to
 * this installation, not to the source: a dot entry like {@link DISABLED_MARKER}, so every member
 * of the Project sees the same list, a plugin update or an archive import keeps it, and it goes
 * with the folder.
 */
export const HIDDEN_FROM_SIDEBAR = ".hidden-from-sidebar";

/**
 * Whether `dir` (a workbench's folder, or the folder of all of them) holds the off marker, or the
 * named marker ({@link HIDDEN_FROM_SIDEBAR}).
 */
export async function isSwitchedOff(dir: string, marker = DISABLED_MARKER): Promise<boolean> {
  return fs.lstat(path.join(dir, marker)).then(
    () => true,
    () => false,
  );
}

/**
 * Removes the off marker (or the named one) from `dir` when `on`, or writes it there, creating
 * `dir` when it is missing; one already there is left as it is.
 */
export async function writeSwitch(
  dir: string,
  on: boolean,
  markerName = DISABLED_MARKER,
): Promise<void> {
  const marker = path.join(dir, markerName);
  if (on) {
    await fs.rm(marker, { force: true });
    return;
  }
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.writeFile(marker, "", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

export interface WorkbenchFolder {
  id: string;
  dir: string;
  /** Relative paths of the source, sorted (no state.json). */
  files: string[];
  /** Files left out of the source because git refuses their names; a load logs them. */
  refused: string[];
  revision: string;
  uiRev: string | null;
  pkg: { name: string; version: string | null };
  /**
   * The plugin icon (from `package.json#penguin.icon`, `icon.svg` at the root by default),
   * read through core's own reader: an SVG's markup or a PNG's bytes base64-encoded — safe
   * by the same face every plugin icon passes. An icon in one of the reader's other image
   * formats (jpeg, webp, gif, avif) stays out of this face: the manifest keeps svg and png.
   * Null when the workbench ships none or it is refused.
   */
  iconSvg: { kind: "svg" | "png"; data: string } | null;
}

export { workbenchesDir } from "@prismshadow/penguin-core";

export function isSafeRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/** A name the folder's source can hold: not the server's (dot entries, staged writes), not installed packages. */
function isSourceName(name: string): boolean {
  return name !== "node_modules" && !name.startsWith(".") && !isTempName(name);
}

/** The workbench's own document at the folder's root, under any case a disk may fold onto it. */
const isStateName = (name: string): boolean => name.toLowerCase() === STATE_FILE;

/**
 * A path inside the folder that is part of its source, and so what a restore may write: nothing
 * at or under `state.json`, and no name git refuses (no version could hold it).
 */
export function isSourcePath(rel: string): boolean {
  const segments = rel.split("/");
  return (
    isSafeRelPath(rel) &&
    !isStateName(segments[0] ?? "") &&
    segments.every((segment) => isSourceName(segment) && !isGitName(segment))
  );
}

/** The folder's source files; a name git refuses goes into `refused` instead. */
async function walk(
  dir: string,
  refused: string[],
  prefix = "",
  strict = false,
): Promise<string[]> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (strict) throw err;
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (!isSourceName(e.name) || (prefix === "" && isStateName(e.name))) continue;
    const rel = prefix === "" ? e.name : `${prefix}/${e.name}`;
    if (isGitName(e.name)) refused.push(rel);
    else if (e.isDirectory())
      out.push(...(await walk(path.join(dir, e.name), refused, rel, strict)));
    else if (e.isFile()) out.push(rel);
  }
  return out.sort();
}

async function readFiles(
  dir: string,
  files: string[],
  opts: { strict?: boolean } = {},
): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const rel of files) {
    try {
      out.push({ rel, body: await fs.readFile(path.join(dir, rel)) });
    } catch (err) {
      if (opts.strict) throw err;
      // Non-strict live reads tolerate files vanishing mid-edit (watcher brings the next round).
      continue;
    }
  }
  return out;
}

/** The git tree id of these files: a revision. */
function revisionOf(files: readonly SourceFile[]): string {
  return treeId(files.map((f) => ({ rel: f.rel, oid: blobOid(f.body) })));
}

/** Reads one workbench folder; null when it is not a workbench (no package.json). */
async function readFolderSnapshot(
  dir: string,
  id: string,
  opts: { strict?: boolean } = {},
): Promise<WorkbenchFolder | null> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(dir, "package.json"), "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // Only treat genuine absence as non-workbench; rethrow transient EACCES/EMFILE errors so
    // callers never evict a working runtime as deleted (R7 Minor #16).
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
  let pkg: { name?: unknown; version?: unknown; penguin?: { icon?: unknown } } = {};
  try {
    pkg = JSON.parse(raw) as typeof pkg;
  } catch {
    // A broken package.json is still a workbench folder: the loader reports the error.
  }
  const refused: string[] = [];
  const files = await walk(dir, refused, "", opts.strict === true);
  const source = await readFiles(dir, files, opts);
  // The pages' revision is the tree id of `ui/` itself.
  const ui = source
    .filter((f) => f.rel.startsWith(`${UI_DIR}/`))
    .map((f) => ({ ...f, rel: f.rel.slice(UI_DIR.length + 1) }));
  return {
    id,
    dir,
    files,
    refused: refused.sort(),
    revision: revisionOf(source),
    uiRev: ui.length === 0 ? null : revisionOf(ui),
    pkg: {
      name: typeof pkg.name === "string" && pkg.name !== "" ? pkg.name : id,
      version: typeof pkg.version === "string" ? pkg.version : null,
    },
    iconSvg: ((icon) => {
      if (icon === undefined) return null;
      if (icon.format === "svg") return { kind: "svg", data: new TextDecoder().decode(icon.bytes) };
      if (icon.format === "png")
        return { kind: "png", data: Buffer.from(icon.bytes).toString("base64") };
      return null;
    })(
      readPluginIcon(dir, typeof pkg.penguin?.icon === "string" ? pkg.penguin.icon : undefined)
        .icon,
    ),
  };
}

/** Reads one workbench folder coherently under the in-process folder restore mutex (R10 Major #7). */
export async function readFolder(
  dir: string,
  id: string,
  opts: { strict?: boolean; readOnly?: boolean } = {},
): Promise<WorkbenchFolder | null> {
  if (opts.readOnly) {
    // Anonymous discovery stays strictly read-only while serializing behind any active in-process
    // restore so it neither mutates disk nor observes half-swapped source (R10 Major #7).
    return withInProcessFolderLock(dir, () => readFolderSnapshot(dir, id, opts));
  }
  return withInProcessFolderLock(dir, async () => {
    await recoverInterruptedRestore(dir);
    return readFolderSnapshot(dir, id, opts);
  });
}

/**
 * The folder's source as it was read: the files on disk now, or null when they no longer have
 * the folder's revision (edited since).
 */
export async function readLoadedSource(
  folder: WorkbenchFolder,
  opts: { strict?: boolean } = {},
): Promise<SourceFile[] | null> {
  const files = await readFiles(folder.dir, folder.files, opts);
  return revisionOf(files) === folder.revision ? files : null;
}

export async function listFolders(base: string): Promise<WorkbenchFolder[]> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: WorkbenchFolder[] = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || !isWorkbenchId(e.name)) continue;
    try {
      const folder = await readFolder(path.join(base, e.name), e.name);
      if (folder) out.push(folder);
    } catch {
      // Skip transiently unreadable folders here; live-runtime eviction rechecks fail closed.
    }
  }
  return out;
}

export async function readState(dir: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, STATE_FILE), "utf8")) as unknown;
  } catch {
    return null;
  }
}

/**
 * The suffix every staged write of ours carries. It is what tells the watcher and the
 * revision hash that a file is the server's own scratch and not an edit: a fixed
 * `state.json.tmp` was neither — it reloaded the workbench on every `setState`, and entered
 * the hash it was supposed to be outside of. The random middle keeps two concurrent writes
 * from truncating each other's staging file and renaming a half-written document into place.
 */
export const TMP_SUFFIX = ".penguin-tmp";
// The temp-suffix and workbench-id conventions are shared with the agent domain's State paths
// (its vocabulary module owns the predicates); imported for this module's own checks and
// re-exported for the workbench store's consumers.
import { isTempName, isWorkbenchId } from "@prismshadow/penguin-library-agent/agent-vocab";
export { isTempName, isWorkbenchId };
const tempPath = (file: string) => `${file}${TMP_SUFFIX}${randomBytes(6).toString("hex")}`;

export async function writeState(dir: string, state: unknown): Promise<void> {
  const file = path.join(dir, STATE_FILE);
  const staged = tempPath(file);
  try {
    await fs.writeFile(staged, JSON.stringify(state ?? null, null, 2));
    await fs.rename(staged, file);
  } catch (err) {
    await fs.rm(staged, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function lstatOrNullStrict(target: string): Promise<import("node:fs").Stats | null> {
  try {
    return await fs.lstat(target);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
}

/** What stands where `rel` goes: a file (or link) in place of one of its directories, or a directory/file in its place. */
async function blockerOf(dir: string, rel: string): Promise<string | null> {
  const segments = rel.split("/");
  for (let i = 1; i < segments.length; i++) {
    const ancestor = path.join(dir, ...segments.slice(0, i));
    const stat = await lstatOrNullStrict(ancestor);
    if (stat === null) return null;
    if (!stat.isDirectory()) return ancestor;
  }
  const target = path.join(dir, rel);
  const stat = await lstatOrNullStrict(target);
  return stat !== null ? target : null;
}

/**
 * Reads `id` below `baseDir` ONLY when `baseDir` actually contains an entry with exact spelling
 * `id`. On case-insensitive volumes (macOS APFS / Windows NTFS), this prevents `Demo` and `demo`
 * from opening the same physical folder under different FIFO keys and Git subtrees (R5 Major #8).
 */
export async function hasExactEntry(baseDir: string, name: string): Promise<boolean> {
  try {
    const entries = await fs.readdir(baseDir);
    return entries.includes(name);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // Only treat genuine absence as false; rethrow transient I/O errors so callers never evict
    // a live workbench on EACCES/EMFILE (R6 Major #7).
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw err;
  }
}

export async function readExactFolder(
  baseDir: string,
  workbenchId: string,
  opts: { strict?: boolean; readOnly?: boolean } = {},
): Promise<WorkbenchFolder | null> {
  if (!(await hasExactEntry(baseDir, workbenchId))) return null;
  return readFolder(path.join(baseDir, workbenchId), workbenchId, opts);
}

const RESTORE_STAGING = `.restore${TMP_SUFFIX}`;
/** Distinct prefix for crash-recoverable rollback backups outside `RESTORE_STAGING` GC (R7 Major #8). */
const RESTORE_PRESERVED_PREFIX = ".restore-preserved-";
/**
 * Single ownership lock per workbench folder unifying restore & recovery both in-process
 * (synchronous FIFO queue registered before any `await`) and cross-process (`withFileLock`),
 * so two recoverers never race and readers wait for a coherent snapshot (R9 Server Major #2).
 */
const folderRestoreQueues = new Map<string, Promise<unknown>>();
const folderRestoreScope = new AsyncLocalStorage<ReadonlySet<string>>();
const RESTORE_MANIFEST_FILE = ".manifest.json";
const BACKUP_NAME_RE = /^\d+$/;

function restoreLockPathFor(resolvedDir: string): string {
  const key =
    process.platform === "win32" || process.platform === "darwin"
      ? resolvedDir.toLowerCase()
      : resolvedDir;
  const hash = createHash("sha1").update(key, "utf8").digest("hex");
  const parent = path.dirname(resolvedDir);
  const grandParent = path.dirname(parent);
  if (path.basename(parent) === "workbenches" && path.basename(grandParent) === "agent_state") {
    return path.join(
      path.dirname(grandParent),
      ".workbench-migration",
      "restore-locks",
      `${hash}.sqlite`,
    );
  }
  return path.join(parent, `.penguin-wb-restore-${hash}.sqlite`);
}

async function waitForActiveRestore(dir: string): Promise<void> {
  const resolved = path.resolve(dir);
  if (folderRestoreScope.getStore()?.has(resolved)) return;
  while (true) {
    const active = folderRestoreQueues.get(resolved);
    if (!active) return;
    await active.catch(() => undefined);
  }
}

async function withInProcessFolderLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const resolved = path.resolve(dir);
  const held = folderRestoreScope.getStore();
  if (held?.has(resolved)) return fn();

  const prior = folderRestoreQueues.get(resolved) ?? Promise.resolve();
  const nextScope = new Set(held);
  nextScope.add(resolved);
  const wrapped = () => folderRestoreScope.run(nextScope, fn);
  const run = prior.then(wrapped, wrapped);
  const tail = run.then(
    () => {
      if (folderRestoreQueues.get(resolved) === tail) folderRestoreQueues.delete(resolved);
    },
    () => {
      if (folderRestoreQueues.get(resolved) === tail) folderRestoreQueues.delete(resolved);
    },
  );
  // Register synchronously BEFORE any await so concurrent callers serialize strictly (R9 Major #2).
  folderRestoreQueues.set(resolved, tail);
  return run;
}

async function withFolderRestoreLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const resolved = path.resolve(dir);
  return withInProcessFolderLock(resolved, () => withFileLock(restoreLockPathFor(resolved), fn));
}

interface RestoreManifest {
  version: 1;
  phase: "backing-up" | "installing" | "rolling-back";
  moved: Array<{ rel: string; backup: string }>;
  incoming: string[];
}

function parseRestoreManifestStrict(raw: string, manifestPath: string): RestoreManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`corrupt restore manifest ${manifestPath}: ${(err as Error).message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`corrupt restore manifest ${manifestPath}: expected JSON object`);
  }
  const obj = parsed as Partial<RestoreManifest>;
  if (
    obj.version !== 1 ||
    (obj.phase !== "backing-up" && obj.phase !== "installing" && obj.phase !== "rolling-back") ||
    !Array.isArray(obj.moved) ||
    !Array.isArray(obj.incoming) ||
    !obj.moved.every(
      (m) =>
        m !== null &&
        typeof m === "object" &&
        !Array.isArray(m) &&
        typeof m.rel === "string" &&
        typeof m.backup === "string" &&
        isSourcePath(m.rel) &&
        BACKUP_NAME_RE.test(m.backup),
    ) ||
    !obj.incoming.every((r) => typeof r === "string" && isSourcePath(r))
  ) {
    throw new Error(`corrupt restore manifest ${manifestPath}: invalid schema or path`);
  }
  // Reject duplicate backup names so two entries cannot alias the same backup file (R10 Minor #3).
  const seenBackups = new Set<string>();
  for (const m of obj.moved) {
    if (seenBackups.has(m.backup)) {
      throw new Error(`corrupt restore manifest ${manifestPath}: duplicate backup ${m.backup}`);
    }
    seenBackups.add(m.backup);
  }
  return {
    version: 1,
    phase: obj.phase,
    moved: obj.moved.map((m) => ({ rel: m.rel, backup: m.backup })),
    incoming: [...obj.incoming],
  };
}

async function writeDurableManifest(aside: string, manifest: RestoreManifest): Promise<void> {
  const tmp = path.join(aside, `.manifest-${randomBytes(4).toString("hex")}.tmp`);
  const dest = path.join(aside, RESTORE_MANIFEST_FILE);
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(tmp, "wx");
    await fh.writeFile(`${JSON.stringify(manifest)}\n`, "utf8");
    await fh.sync();
    await fh.close();
    fh = null;
    await fs.rename(tmp, dest);
    await fsyncDir(aside);
  } catch (err) {
    if (fh !== null) await fh.close().catch(() => undefined);
    await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
}

function addDirChain(set: Set<string>, leafDir: string, stopAt: string): void {
  let cur = path.resolve(leafDir);
  const root = path.resolve(stopAt);
  set.add(root);
  while (cur !== root && cur.startsWith(`${root}${path.sep}`)) {
    set.add(cur);
    cur = path.dirname(cur);
  }
}

async function syncDirsSet(dirs: Iterable<string>): Promise<void> {
  const unique = new Set<string>();
  for (const d of dirs) unique.add(path.resolve(d));
  for (const d of unique) await fsyncDir(d);
}

async function pruneEmptyParents(
  dirPath: string,
  stopAt: string,
  touchedDirs: Set<string>,
): Promise<void> {
  let cur = path.resolve(dirPath);
  const root = path.resolve(stopAt);
  while (cur !== root && cur.startsWith(`${root}${path.sep}`)) {
    try {
      await fs.rmdir(cur);
      touchedDirs.add(path.dirname(cur));
    } catch {
      break;
    }
    cur = path.dirname(cur);
  }
}

async function rollbackFromAside(
  dir: string,
  aside: string,
  manifest: RestoreManifest,
): Promise<void> {
  // 1. Only remove incoming files while in "installing", flush affected dirs, THEN durably
  // transition to "rolling-back" BEFORE restoring any backup (R9 Server Majors #3 & #4).
  if (manifest.phase === "installing") {
    const touchedDirs = new Set<string>([dir]);
    for (const rel of manifest.incoming) {
      if (!isSourcePath(rel)) continue;
      const p = path.join(dir, rel);
      const st = await lstatOrNullStrict(p);
      if (st !== null && !st.isDirectory()) {
        await fs.rm(p, { force: true });
        touchedDirs.add(path.dirname(p));
      }
      // Always prune empty parent directories created for incoming paths even if a crash happened
      // right after `mkdir(foo)` before renaming `foo/bar.ts` (R10 Server Major #5).
      await pruneEmptyParents(path.dirname(p), dir, touchedDirs);
    }
    await syncDirsSet(touchedDirs);
    manifest.phase = "rolling-back";
    await writeDurableManifest(aside, manifest);
  }
  // 2. Restore every moved original/blocker in exact reverse order, flushing ALL destination dirs
  // BEFORE retiring the manifest (R9 Majors #3 & #4, R10 Majors #5 & #6).
  const restoredDirs = new Set<string>([dir, aside]);
  for (let i = manifest.moved.length - 1; i >= 0; i -= 1) {
    const entry = manifest.moved[i]!;
    if (!isSourcePath(entry.rel) || !BACKUP_NAME_RE.test(entry.backup)) continue;
    const src = path.join(aside, entry.backup);
    const srcStat = await lstatOrNullStrict(src);
    if (srcStat === null) continue;
    const dest = path.join(dir, entry.rel);
    // If an interrupted file-to-directory swap left an empty directory at `dest`, remove it before rename (R10 Major #5).
    const destStat = await lstatOrNullStrict(dest);
    if (destStat !== null && destStat.isDirectory() && !srcStat.isDirectory()) {
      await fs.rmdir(dest);
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(src, dest);
    addDirChain(restoredDirs, path.dirname(dest), dir);
  }
  await syncDirsSet(restoredDirs);
  await fs.unlink(path.join(aside, RESTORE_MANIFEST_FILE)).catch((err) => {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  });
  await fsyncDir(aside).catch(() => undefined);
  await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
  await fsyncDir(dir).catch(() => undefined);
}

/**
 * Recovers any interrupted `restoreSourceFromDir` transaction recorded in `.restore-preserved-*`
 * under the single per-folder restore/recovery lock (in-process + cross-process), failing closed
 * on unreadable or corrupt manifests (R9 Server Majors #2, #3, #4).
 */
export async function recoverInterruptedRestore(dir: string): Promise<void> {
  await waitForActiveRestore(dir);
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return;
    throw err;
  }
  if (!entries.some((e) => e.isDirectory() && e.name.startsWith(RESTORE_PRESERVED_PREFIX))) {
    return;
  }

  await withFolderRestoreLock(dir, async () => {
    let lockedEntries: import("node:fs").Dirent[];
    try {
      lockedEntries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return;
      throw err;
    }
    const preserved = lockedEntries
      .filter((e) => e.isDirectory() && e.name.startsWith(RESTORE_PRESERVED_PREFIX))
      .map((e) => e.name)
      .sort();
    for (const name of preserved) {
      const aside = path.join(dir, name);
      const manifestPath = path.join(aside, RESTORE_MANIFEST_FILE);
      let raw: string;
      try {
        raw = await fs.readFile(manifestPath, "utf8");
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
          continue;
        }
        throw err;
      }
      const parsed = parseRestoreManifestStrict(raw, manifestPath);
      await rollbackFromAside(dir, aside, parsed);
    }
  });
}

/**
 * Atomically swaps `folder`'s source files with the files populated into `incoming` by `populate`.
 * Serialized through the single per-folder restore/recovery lock with durable phase fsyncs and
 * strict post-commit cleanup isolation (R9 Server Majors #2, #3, #4).
 */
export async function restoreSourceFromDir(
  folder: WorkbenchFolder,
  populate: (incomingDir: string) => Promise<string[]>,
): Promise<void> {
  await withFolderRestoreLock(folder.dir, async () => {
    await recoverInterruptedRestore(folder.dir);
    await removeLeftovers(folder.dir, RESTORE_STAGING);
    const staging = await fs.mkdtemp(path.join(folder.dir, RESTORE_STAGING));
    const incoming = path.join(staging, "new");
    const aside = await fs.mkdtemp(path.join(folder.dir, RESTORE_PRESERVED_PREFIX));
    await fs.mkdir(incoming);
    await fsyncDir(folder.dir);

    const manifest: RestoreManifest = {
      version: 1,
      phase: "backing-up",
      moved: [],
      incoming: [],
    };
    let movedAny = false;
    let committed = false;
    let seq = 0;
    const backupSourceDirs = new Set<string>([folder.dir, aside]);
    const moveAside = async (from: string) => {
      const rel = path.relative(folder.dir, from).split(path.sep).join("/");
      const backup = String(seq++);
      manifest.moved.push({ rel, backup });
      await writeDurableManifest(aside, manifest);
      await fs.rename(from, path.join(aside, backup));
      backupSourceDirs.add(path.dirname(from));
      movedAny = true;
    };
    try {
      const incomingFiles = await populate(incoming);
      const foreign = incomingFiles.find((rel) => !isSourcePath(rel));
      if (foreign) throw new Error(`that version holds ${foreign}, which is not workbench source`);
      manifest.incoming = [...incomingFiles];
      await writeDurableManifest(aside, manifest);

      // Re-enumerate live source files INSIDE the restore lock so files written by a previous lock
      // holder are never omitted from the backup plan (R10 Server Major #7).
      const liveFiles = await walk(folder.dir, [], "", true);
      const filesToMove = [...new Set([...liveFiles, ...folder.files])].sort();
      for (const rel of filesToMove) {
        const current = path.join(folder.dir, rel);
        if ((await lstatOrNullStrict(current)) !== null) {
          await moveAside(current);
        }
      }
      for (const rel of incomingFiles) {
        const blocker = await blockerOf(folder.dir, rel);
        if (blocker !== null) {
          await moveAside(blocker);
        }
      }
      await syncDirsSet(backupSourceDirs);
      manifest.phase = "installing";
      await writeDurableManifest(aside, manifest);

      const installedDirs = new Set<string>([folder.dir]);
      for (const rel of incomingFiles) {
        const src = path.join(incoming, rel);
        const dest = path.join(folder.dir, rel);
        await fsyncFile(src);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.rename(src, dest);
        // Track EVERY intermediate directory up to `folder.dir` so recursive mkdirs are synced too (R10 Major #6).
        addDirChain(installedDirs, path.dirname(dest), folder.dir);
        movedAny = true;
      }
      await syncDirsSet(installedDirs);

      // Durable commit barrier: unlink `.manifest.json` AND verify `fsyncDir(aside)` BEFORE
      // deleting backup files in `aside` (R10 Server Major #6).
      await fs.unlink(path.join(aside, RESTORE_MANIFEST_FILE));
      committed = true;
    } catch (err) {
      if (!committed) {
        if (movedAny) {
          try {
            await rollbackFromAside(folder.dir, aside, manifest);
          } catch (undo) {
            await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
            throw new AggregateError(
              [err, undo],
              `The restore failed and the previous files could not all be put back; they are kept in ${aside}.`,
            );
          }
        } else {
          await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
        }
        await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
    }
    // Only garbage-collect `aside` once the manifest unlink is durably synced to disk (R10 Major #6).
    let commitSynced = false;
    try {
      await fsyncDir(aside);
      commitSynced = true;
    } catch {
      // Leave `aside` intact until a subsequent recovery sees `.manifest.json` is absent.
    }
    if (commitSynced) {
      await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
    }
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    await fsyncDir(folder.dir).catch(() => undefined);
  });
}

export async function restoreSource(
  folder: WorkbenchFolder,
  files: readonly SourceFile[],
): Promise<void> {
  const foreign = files.find((f) => !isSourcePath(f.rel));
  if (foreign) throw new Error(`that version holds ${foreign.rel}, which is not workbench source`);
  await restoreSourceFromDir(folder, async (incoming) => {
    for (const file of files) {
      const dest = path.join(incoming, file.rel);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.body);
    }
    return files.map((f) => f.rel);
  });
}
