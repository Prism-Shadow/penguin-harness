/**
 * Local-first plugin revision snapshots and atomic directory staging (zero Git required).
 *
 * Every installed or locally staged plugin can be archived before an in-process hot-reload
 * into `<root>/plugin-revisions/<safeSpec>/<timestamp>-<sha8>.tgz` alongside a rolling
 * `revisions.json` index (retaining the last 10 snapshots). Restoring any revision unpacks
 * the verified tarball into a sibling staging directory and atomically swaps it into place,
 * preserving an existing `node_modules` directory if present.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";
import { IFACES_FILE, PACKAGE_NAME } from "./loader.js";
import { extractTarballToDirectory } from "./tarball.js";

/** Directory under `<root>` where per-plugin revision archives and indices live. */
export const PLUGIN_REVISIONS_DIR = "plugin-revisions";

/** Rolling retention cap per plugin specifier. */
export const MAX_PLUGIN_REVISIONS = 10;

const INDEX_FILE = "revisions.json";

/** Metadata stored per local snapshot in `revisions.json`. */
export interface PluginRevision {
  id: string;
  specifier: string;
  version: string | null;
  sha8: string;
  archivePath: string;
  createdAt: string;
  note?: string;
  sizeBytes: number;
}

/** Directories and files excluded from snapshot archives and local directory copies. */
const EXCLUDED_NAMES = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  ".DS_Store",
  ".turbo",
  ".next",
  ".cache",
  ".env",
]);

function isExcludedName(name: string): boolean {
  if (EXCLUDED_NAMES.has(name)) return true;
  if (name.startsWith(".env.")) return true;
  if (name.endsWith(".tgz") || name.endsWith(".tar.gz")) return true;
  return false;
}

function isExcludedRelPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  for (const segment of normalized.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (isExcludedName(segment)) return true;
  }
  return false;
}

/**
 * Maps an npm package specifier (scoped or unscoped) to a single safe directory name
 * under `<root>/plugin-revisions/`. Rejects invalid specifiers and path traversal.
 */
export function safePluginRevisionSpec(specifier: string): string {
  const trimmed = specifier.trim();
  if (!PACKAGE_NAME.test(trimmed)) {
    throw new Error(`Invalid plugin specifier for revisions: ${JSON.stringify(specifier)}`);
  }
  return trimmed.replace(/\//g, "__");
}

/** Directory storing `<specifier>`'s `.tgz` snapshots and `revisions.json`. */
export function pluginRevisionsDir(root: string, specifier: string): string {
  return path.join(root, PLUGIN_REVISIONS_DIR, safePluginRevisionSpec(specifier));
}

function formatCompactTimestamp(date: Date): string {
  // e.g. 20261221T024512345Z — filesystem-safe on Windows/macOS/Linux and lexicographically sortable.
  return date.toISOString().replace(/[-:]/g, "").replace(".", "");
}

async function readManifestSummary(
  packageDir: string,
): Promise<{ name: string | null; version: string | null; files?: string[] }> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(packageDir, "package.json"), "utf8")) as {
      name?: unknown;
      version?: unknown;
      files?: unknown;
    };
    const files = Array.isArray(raw.files)
      ? raw.files.filter(
          (entry): entry is string => typeof entry === "string" && entry.trim() !== "",
        )
      : undefined;
    return {
      name: typeof raw.name === "string" ? raw.name : null,
      version: typeof raw.version === "string" && raw.version !== "" ? raw.version : null,
      ...(files !== undefined ? { files } : {}),
    };
  } catch {
    return { name: null, version: null };
  }
}

async function readRawIndex(indexPath: string): Promise<PluginRevision[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(indexPath, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PluginRevision =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as PluginRevision).id === "string" &&
        typeof (item as PluginRevision).specifier === "string" &&
        typeof (item as PluginRevision).sha8 === "string" &&
        typeof (item as PluginRevision).archivePath === "string" &&
        typeof (item as PluginRevision).createdAt === "string" &&
        typeof (item as PluginRevision).sizeBytes === "number",
    );
  } catch {
    return [];
  }
}

async function writeIndexAtomically(
  indexPath: string,
  revisions: readonly PluginRevision[],
): Promise<void> {
  const tmpPath = `${indexPath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(revisions, null, 2)}\n`, "utf8");
  await renameWithRetry(tmpPath, indexPath);
}

const TRANSIENT_RENAME_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Retries `fs.rename` briefly on transient Windows antivirus/indexer locks. */
async function renameWithRetry(from: string, to: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (!TRANSIENT_RENAME_ERRORS.has(code) || attempt === 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/**
 * Lists valid local revision snapshots for `specifier`, newest first.
 * Entries whose `.tgz` archive was deleted from disk are filtered out.
 */
export async function listPluginRevisions(
  root: string,
  specifier: string,
): Promise<PluginRevision[]> {
  const revDir = pluginRevisionsDir(root, specifier);
  const raw = await readRawIndex(path.join(revDir, INDEX_FILE));
  const present: PluginRevision[] = [];
  for (const rev of raw) {
    if (existsSync(rev.archivePath)) present.push(rev);
  }
  return present;
}

/**
 * Archives the current healthy plugin directory (`packageDir`) into
 * `<root>/plugin-revisions/<safeSpec>/<timestamp>-<sha8>.tgz` (excluding `node_modules`,
 * VCS metadata, and stray tarballs), updates `revisions.json`, and prunes snapshots beyond
 * `MAX_PLUGIN_REVISIONS` (10).
 */
export async function snapshotPluginPackage(
  root: string,
  specifier: string,
  packageDir: string,
  note?: string,
): Promise<PluginRevision> {
  const revDir = pluginRevisionsDir(root, specifier);
  const realPackageDir = await fs.realpath(packageDir);
  const topEntries = (await fs.readdir(realPackageDir, { withFileTypes: true }))
    .filter((entry) => !isExcludedName(entry.name) && !entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort();
  if (topEntries.length === 0) {
    throw new Error(`Plugin directory ${packageDir} has no archivable files.`);
  }

  const manifest = await readManifestSummary(realPackageDir);
  await fs.mkdir(revDir, { recursive: true });
  const tmpArchive = path.join(revDir, `.snapshot-${randomUUID()}.tgz`);

  try {
    await tar.create(
      {
        gzip: true,
        file: tmpArchive,
        cwd: realPackageDir,
        prefix: "package",
        portable: true,
        filter: (entryPath, stat) => {
          if (isExcludedRelPath(entryPath)) return false;
          // Skip symlinks inside the package so archives stay portable and strict-extractable.
          const st = stat as { isSymbolicLink?: () => boolean } | undefined;
          if (typeof st?.isSymbolicLink === "function" && st.isSymbolicLink()) return false;
          return true;
        },
      },
      topEntries,
    );

    const bytes = await fs.readFile(tmpArchive);
    const sha8 = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
    const now = new Date();
    const baseId = `${formatCompactTimestamp(now)}-${sha8}`;

    const indexPath = path.join(revDir, INDEX_FILE);
    const existing = await readRawIndex(indexPath);
    const takenIds = new Set(existing.map((r) => r.id));

    let id = baseId;
    let seq = 2;
    while (takenIds.has(id) || existsSync(path.join(revDir, `${id}.tgz`))) {
      id = `${baseId}-${seq}`;
      seq += 1;
    }

    const archivePath = path.join(revDir, `${id}.tgz`);
    await renameWithRetry(tmpArchive, archivePath);

    const trimmedNote = typeof note === "string" ? note.trim() : "";
    const revision: PluginRevision = {
      id,
      specifier,
      version: manifest.version,
      sha8,
      archivePath,
      createdAt: now.toISOString(),
      ...(trimmedNote !== "" ? { note: trimmedNote } : {}),
      sizeBytes: bytes.byteLength,
    };

    const next = [revision, ...existing];
    const kept = next.slice(0, MAX_PLUGIN_REVISIONS);
    const pruned = next.slice(MAX_PLUGIN_REVISIONS);
    await writeIndexAtomically(indexPath, kept);

    for (const old of pruned) {
      // Only remove pruned archive if it lives inside this specifier's revisions directory.
      const resolvedOld = path.resolve(old.archivePath);
      const resolvedDir = path.resolve(revDir) + path.sep;
      if (resolvedOld.startsWith(resolvedDir)) {
        await fs.rm(resolvedOld, { force: true }).catch(() => undefined);
      }
    }

    return revision;
  } catch (err) {
    await fs.rm(tmpArchive, { force: true }).catch(() => undefined);
    throw err;
  }
}

/**
 * Atomically swaps `stagingDir` into `targetDir` (both should reside on the same filesystem),
 * preserving `targetDir/node_modules` if `targetDir` is a real directory that has one and
 * `stagingDir` does not. Handles `targetDir` being absent, a real directory, or a symlink.
 */
async function swapDirectoryAtomically(stagingDir: string, targetDir: string): Promise<void> {
  await fs.mkdir(path.dirname(targetDir), { recursive: true });
  const existingStat = await fs.lstat(targetDir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });

  if (existingStat === null) {
    await renameWithRetry(stagingDir, targetDir);
    return;
  }

  if (existingStat.isSymbolicLink()) {
    const previousLink = await fs.readlink(targetDir);
    await fs.unlink(targetDir);
    try {
      await renameWithRetry(stagingDir, targetDir);
    } catch (err) {
      await fs
        .symlink(previousLink, targetDir, process.platform === "win32" ? "junction" : undefined)
        .catch(() => undefined);
      throw err;
    }
    return;
  }

  // Preserve runtime dependencies inside targetDir/node_modules if staging doesn't carry its own.
  const existingNm = path.join(targetDir, "node_modules");
  const stagedNm = path.join(stagingDir, "node_modules");
  let movedNodeModules = false;
  if (existsSync(existingNm) && !existsSync(stagedNm)) {
    await renameWithRetry(existingNm, stagedNm);
    movedNodeModules = true;
  }

  const backupDir = path.join(
    path.dirname(targetDir),
    `.swap-backup-${path.basename(targetDir)}-${randomUUID()}`,
  );

  try {
    await renameWithRetry(targetDir, backupDir);
  } catch (err) {
    if (movedNodeModules) {
      await renameWithRetry(stagedNm, existingNm).catch(() => undefined);
    }
    throw err;
  }

  try {
    await renameWithRetry(stagingDir, targetDir);
  } catch (err) {
    // Restore previous directory and its node_modules if the final rename failed.
    await renameWithRetry(backupDir, targetDir).catch(() => undefined);
    if (movedNodeModules && existsSync(stagedNm) && !existsSync(existingNm)) {
      await renameWithRetry(stagedNm, existingNm).catch(() => undefined);
    }
    throw err;
  }

  await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * Extracts snapshot `revisionId` for `specifier` into a sibling staging directory and
 * atomically swaps it into `targetDir`. Returns the restored revision metadata.
 */
export async function restorePluginRevision(
  root: string,
  specifier: string,
  revisionId: string,
  targetDir: string,
): Promise<PluginRevision> {
  const revisions = await listPluginRevisions(root, specifier);
  const revision = revisions.find((r) => r.id === revisionId);
  if (revision === undefined) {
    throw new Error(`Revision '${revisionId}' was not found for plugin '${specifier}'.`);
  }

  await fs.mkdir(path.dirname(targetDir), { recursive: true });
  const stagingDir = path.join(
    path.dirname(targetDir),
    `.restore-${path.basename(targetDir)}-${randomUUID()}`,
  );

  try {
    await extractTarballToDirectory(revision.archivePath, stagingDir);
    await swapDirectoryAtomically(stagingDir, targetDir);
    return revision;
  } catch (err) {
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

/** Standard metadata files always carried along when staging a local plugin directory. */
const ALWAYS_INCLUDE_FILES = [
  "package.json",
  IFACES_FILE,
  "cli-ifaces.json",
  "icon.svg",
  "icon.png",
  "LICENSE",
  "THIRD-PARTY-NOTICES.md",
  "README.md",
];

/**
 * Safely stages a local plugin directory's built artifacts into `targetDir` via a sibling
 * staging directory and atomic swap (zero Git required). Respects `package.json#files` when
 * declared (plus standard manifests/assets/docs), otherwise copies all non-excluded entries.
 */
export async function stageLocalPluginDirectory(
  sourceDir: string,
  targetDir: string,
): Promise<void> {
  const realSource = await fs.realpath(sourceDir);
  const realTarget = await fs.realpath(targetDir).catch(() => null);
  if (realTarget !== null && path.resolve(realSource) === path.resolve(realTarget)) {
    // Source and target are the same directory on disk (e.g. a linked dev checkout): nothing to copy.
    return;
  }

  const manifest = await readManifestSummary(realSource);
  await fs.mkdir(path.dirname(targetDir), { recursive: true });
  const stagingDir = path.join(
    path.dirname(targetDir),
    `.stage-${path.basename(targetDir)}-${randomUUID()}`,
  );

  try {
    await fs.mkdir(stagingDir, { recursive: true });
    if (manifest.files !== undefined && manifest.files.length > 0) {
      const candidates = new Set<string>([...ALWAYS_INCLUDE_FILES, ...manifest.files]);
      for (const rawEntry of candidates) {
        const cleaned = rawEntry.replace(/^\.\//, "").replace(/\/+$/, "");
        if (cleaned === "" || cleaned.includes("..") || path.isAbsolute(cleaned)) continue;
        if (isExcludedRelPath(cleaned)) continue;
        const from = path.join(realSource, cleaned);
        if (!existsSync(from)) continue;
        const to = path.join(stagingDir, cleaned);
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.cp(from, to, {
          recursive: true,
          filter: (src) => {
            const rel = path.relative(realSource, src);
            return rel === "" || !isExcludedRelPath(rel);
          },
        });
      }
    } else {
      const entries = await fs.readdir(realSource, { withFileTypes: true });
      for (const entry of entries) {
        if (isExcludedName(entry.name) || entry.isSymbolicLink()) continue;
        const from = path.join(realSource, entry.name);
        const to = path.join(stagingDir, entry.name);
        await fs.cp(from, to, {
          recursive: true,
          filter: (src) => {
            const rel = path.relative(realSource, src);
            return rel === "" || !isExcludedRelPath(rel);
          },
        });
      }
    }

    await swapDirectoryAtomically(stagingDir, targetDir);
  } catch (err) {
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

/**
 * Looks up a matching local plugin directory in the optional `PENGUIN_DEV_PLUGINS`
 * environment variable (separated by `path.delimiter`) whose `package.json` declares
 * `name === specifier`. Returns its resolved path, or null if none matches.
 */
export function findDevPluginSourceDir(
  specifier: string,
  envValue = process.env.PENGUIN_DEV_PLUGINS,
): string | null {
  if (typeof envValue !== "string" || envValue.trim() === "") return null;
  for (const raw of envValue.split(path.delimiter)) {
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    const dir = path.resolve(trimmed);
    const manifestFile = path.join(dir, "package.json");
    if (!existsSync(manifestFile)) continue;
    try {
      const pkg = JSON.parse(readFileSync(manifestFile, "utf8")) as { name?: unknown };
      if (pkg.name === specifier) return dir;
    } catch {
      continue;
    }
  }
  return null;
}
