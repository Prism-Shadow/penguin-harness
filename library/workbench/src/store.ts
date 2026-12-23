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
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { HttpError } from "@prismshadow/penguin-library-http";
import { blobOid, isGitName, treeId, type SourceFile } from "./repo.js";
import { readPluginIcon } from "@prismshadow/penguin-core";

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
  /**
   * What was there and could not be read. The revision lacks it, so nothing may be recorded under
   * it: a version without these files would say that they were deleted.
   */
  unread: string[];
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
  unread: string[],
  prefix = "",
): Promise<string[]> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    unread.push(prefix === "" ? "." : prefix);
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (!isSourceName(e.name) || (prefix === "" && isStateName(e.name))) continue;
    const rel = prefix === "" ? e.name : `${prefix}/${e.name}`;
    if (isGitName(e.name)) refused.push(rel);
    else if (e.isDirectory())
      out.push(...(await walk(path.join(dir, e.name), refused, unread, rel)));
    else if (e.isFile()) out.push(rel);
  }
  return out.sort();
}

async function readFiles(
  dir: string,
  files: readonly string[],
  unread: string[] = [],
): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const rel of files) {
    // A file listed a moment ago can be gone by now — an editor's own scratch file, the
    // Agent deleting one mid-write. What is still there is read, and `unread` names the rest.
    try {
      out.push({ rel, body: await fs.readFile(path.join(dir, rel)) });
    } catch {
      unread.push(rel);
    }
  }
  return out;
}

/** The git tree id of these files: a revision. */
function revisionOf(files: readonly SourceFile[]): string {
  return treeId(files.map((f) => ({ rel: f.rel, oid: blobOid(f.body) })));
}

/** Reads one workbench folder; null when it is not a workbench (no package.json). */
export async function readFolder(dir: string, id: string): Promise<WorkbenchFolder | null> {
  return (await readFolderSource(dir, id))?.folder ?? null;
}

/** {@link readFolder}, with the very bytes the revision was taken from. */
export async function readFolderSource(
  dir: string,
  id: string,
): Promise<{ folder: WorkbenchFolder; source: SourceFile[] } | null> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(dir, "package.json"), "utf8");
  } catch {
    return null;
  }
  let pkg: { name?: unknown; version?: unknown; penguin?: { icon?: unknown } } = {};
  try {
    pkg = JSON.parse(raw) as typeof pkg;
  } catch {
    // A broken package.json is still a workbench folder: the loader reports the error.
  }
  const refused: string[] = [];
  const unread: string[] = [];
  const files = await walk(dir, refused, unread);
  const source = await readFiles(dir, files, unread);
  // The pages' revision is the tree id of `ui/` itself.
  const ui = source
    .filter((f) => f.rel.startsWith(`${UI_DIR}/`))
    .map((f) => ({ ...f, rel: f.rel.slice(UI_DIR.length + 1) }));
  const folder: WorkbenchFolder = {
    id,
    dir,
    files,
    refused: refused.sort(),
    unread,
    revision: revisionOf(source),
    uiRev: ui.length === 0 ? null : revisionOf(ui),
    pkg: {
      name: typeof pkg.name === "string" && pkg.name !== "" ? pkg.name : id,
      version: typeof pkg.version === "string" ? pkg.version : null,
    },
    iconSvg: ((icon) => {
      if (icon === undefined) return null;
      // The manifest face keeps two of the reader's formats: an SVG as its markup (already
      // sanitized by the reader), a PNG as its bytes base64-encoded.
      if (icon.format === "svg") return { kind: "svg", data: new TextDecoder().decode(icon.bytes) };
      if (icon.format === "png")
        return { kind: "png", data: Buffer.from(icon.bytes).toString("base64") };
      return null;
    })(
      readPluginIcon(dir, typeof pkg.penguin?.icon === "string" ? pkg.penguin.icon : undefined)
        .icon,
    ),
  };
  return { folder, source };
}

const READ_AGAIN_MS = [50, 100, 200];

/**
 * {@link readFolderSource} for a load: a file being saved can be away for a moment, so what could
 * not be read is read again before it is taken for missing.
 */
export async function readSettledSource(
  dir: string,
  id: string,
): Promise<{ folder: WorkbenchFolder; source: SourceFile[] } | null> {
  let read = await readFolderSource(dir, id);
  for (const wait of READ_AGAIN_MS) {
    if (read !== null && read.folder.unread.length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    read = await readFolderSource(dir, id);
  }
  return read;
}

/**
 * The folder's source as it was read: the files on disk now, or null when they no longer have
 * the folder's revision (edited since).
 */
export async function readLoadedSource(folder: WorkbenchFolder): Promise<SourceFile[] | null> {
  if (folder.unread.length > 0) return null;
  const files = await readFiles(folder.dir, folder.files);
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
    const folder = await readFolder(path.join(base, e.name), e.name);
    if (folder) out.push(folder);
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

/** What stands where `rel` goes: a file (or link) in place of one of its directories, or a directory in its place. */
async function blockerOf(dir: string, rel: string): Promise<string | null> {
  const segments = rel.split("/");
  for (let i = 1; i < segments.length; i++) {
    const ancestor = path.join(dir, ...segments.slice(0, i));
    const stat = await fs.lstat(ancestor).catch(() => null);
    if (stat === null) return null;
    if (!stat.isDirectory()) return ancestor;
  }
  const target = path.join(dir, rel);
  const st = await fs.lstat(target).catch(() => null);
  return st !== null && (st.isDirectory() || st.isSymbolicLink()) ? target : null;
}

const RESTORE_STAGING = `.restore${TMP_SUFFIX}`;

type RestoreOp = { kind: "mkdir"; dir: string } | { kind: "move"; from: string; to: string };

async function hasExcludedEntries(rootDir: string, dirPath: string): Promise<boolean> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink() || entry.name.includes("\\")) return true;
    const full = path.join(dirPath, entry.name);
    const rel = path.relative(rootDir, full).split(path.sep).join("/");
    if (!isSourcePath(rel)) return true;
    if (entry.isDirectory()) {
      if (await hasExcludedEntries(rootDir, full)) return true;
    } else if (!entry.isFile()) {
      return true;
    }
  }
  return false;
}

const RESTORE_STALE_MS = 60 * 60 * 1000;
const RESTORE_COMPLETE = ".complete";

/**
 * Reaps stale restore staging directories ONLY when their swap completed (`.complete` marker) or
 * their `old/` directory is confirmed empty (so retained live originals from an earlier failed
 * undo are never silently deleted).
 */
async function removeEmptyRestoreLeftovers(dir: string, skipName: string): Promise<void> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const now = Date.now();
  for (const name of names) {
    if (name === skipName || !name.startsWith(RESTORE_STAGING)) continue;
    const entry = path.join(dir, name);
    const stat = await fs.lstat(entry).catch(() => null);
    if (stat === null || now - stat.mtimeMs <= RESTORE_STALE_MS) continue;
    const completed =
      (await fs.lstat(path.join(entry, RESTORE_COMPLETE)).catch(() => null)) !== null;
    if (!completed) {
      let retained: string[];
      try {
        retained = await fs.readdir(path.join(entry, "old"));
      } catch (err) {
        if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") {
          retained = [];
        } else {
          continue;
        }
      }
      if (retained.length > 0) continue;
    }
    await fs.rm(entry, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Atomically swaps `folder`'s source files with the files populated into `incoming` by `populate`.
 * `state.json`, `node_modules/`, and dot entries stay untouched; on any rename failure all moved
 * files and newly created directories unwind in exact reverse order (or stay in `aside` and are
 * reported in an `AggregateError`).
 */
export async function restoreSourceFromDir(
  folder: WorkbenchFolder,
  populate: (incomingDir: string) => Promise<string[]>,
): Promise<void> {
  const staging = await fs.mkdtemp(path.join(folder.dir, RESTORE_STAGING));
  const incoming = path.join(staging, "new");
  const aside = path.join(staging, "old");
  await fs.mkdir(incoming);
  await fs.mkdir(aside);
  const ops: RestoreOp[] = [];
  const ensureLiveDir = async (dirPath: string) => {
    const rel = path.relative(folder.dir, dirPath);
    if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
      await fs.mkdir(dirPath, { recursive: true });
      return;
    }
    let cur = folder.dir;
    for (const seg of rel.split(path.sep)) {
      cur = path.join(cur, seg);
      if (!(await fs.lstat(cur).catch(() => null))) {
        await fs.mkdir(cur);
        ops.push({ kind: "mkdir", dir: cur });
      }
    }
  };
  const move = async (from: string, to: string, trackLive = false) => {
    if (trackLive) await ensureLiveDir(path.dirname(to));
    else await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
    ops.push({ kind: "move", from, to });
  };
  try {
    const incomingFiles = await populate(incoming);
    const foreign = incomingFiles.find((rel) => !isSourcePath(rel));
    if (foreign) throw new Error(`that version holds ${foreign}, which is not workbench source`);
    await removeEmptyRestoreLeftovers(folder.dir, path.basename(staging));
    let set = 0;
    for (const rel of folder.files) {
      const current = path.join(folder.dir, rel);
      const st = await fs.lstat(current).catch(() => null);
      if (st !== null && st.isFile()) {
        await move(current, path.join(aside, String(set++)));
      }
    }
    for (const rel of incomingFiles) {
      const blocker = await blockerOf(folder.dir, rel);
      if (blocker !== null) {
        const st = await fs.lstat(blocker).catch(() => null);
        if (st?.isSymbolicLink()) {
          throw new HttpError(
            409,
            "workbench_conflict",
            `cannot replace symlink ${path.relative(folder.dir, blocker)}: symlinks are excluded from versioning`,
          );
        }
        if (st?.isDirectory() && (await hasExcludedEntries(folder.dir, blocker))) {
          throw new HttpError(
            409,
            "workbench_conflict",
            `cannot replace directory ${path.relative(folder.dir, blocker)} with a file: it contains files excluded from versioning`,
          );
        }
        await move(blocker, path.join(aside, String(set++)));
      }
      await move(path.join(incoming, rel), path.join(folder.dir, rel), true);
    }
  } catch (err) {
    if (ops.length > 0) {
      try {
        for (let i = ops.length - 1; i >= 0; i--) {
          const op = ops[i]!;
          if (op.kind === "mkdir") {
            await fs.rmdir(op.dir).catch((rmErr: NodeJS.ErrnoException) => {
              if (rmErr.code !== "ENOENT") throw rmErr;
            });
          } else {
            await fs.mkdir(path.dirname(op.from), { recursive: true });
            await fs.rename(op.to, op.from);
          }
        }
      } catch (undo) {
        throw new AggregateError(
          [err, undo],
          `The restore failed and the previous files could not all be put back; they are kept in ${aside}.`,
        );
      }
    }
    await fs.rm(staging, { recursive: true, force: true });
    throw err;
  }
  // Mark swap complete, remove old/incoming payloads first so `.complete` stays present until
  // `old/` is gone, then remove the staging directory itself.
  await fs.writeFile(path.join(staging, RESTORE_COMPLETE), "").catch(() => undefined);
  await fs.rm(aside, { recursive: true, force: true });
  await fs.rm(incoming, { recursive: true, force: true });
  await fs.rm(staging, { recursive: true, force: true });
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
