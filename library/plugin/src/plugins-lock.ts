/**
 * `<root>/plugins.lock` (TOML) and `<root>/plugins/` built-in installation helpers.
 *
 * Every active plugin — required platform library plugins, shipped built-ins, and
 * operator-installed plugins — lives in `<root>/plugins/node_modules/` as a standard prefix
 * dependency recorded in `<root>/plugins/package.json`, and is listed in `<root>/plugins.lock`:
 *
 * ```toml
 * version = 1
 *
 * [[plugins]]
 * name = "@prismshadow/penguin-library-setting"
 * version = "0.2.23"
 * integrity = "sha512-..."
 * ```
 *
 * Built-in/app plugins are installed through the prefix's existing `placePackage` path with a
 * local `file:archives/builtin-<slug>-<hash>.tgz` dependency so subsequent `npm install` runs
 * never prune them, operator overrides are preserved, and boot loads exclusively from
 * `<root>/plugins/node_modules/` without querying `web.db`.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import * as tar from "tar";
import { atomicWriteFile } from "@prismshadow/penguin-core/atomic-write";
import { packageEntry } from "@prismshadow/penguin-core/plugin-host";
import {
  ARCHIVES_DIR,
  BUILTIN_ARCHIVE_PREFIX,
  installedPackageDir,
  isBuiltinArchiveSpec,
  isBuiltinStagedInPrefix,
  pluginsPrefix,
  prefixDependencies,
  withPrefixLock,
} from "./install.js";
import { resolvePluginPackage, type PluginBase } from "./loader.js";
import { placePackage } from "./prefix-place.js";

export { BUILTIN_ARCHIVE_PREFIX, isBuiltinArchiveSpec, isBuiltinStagedInPrefix };

export const PLUGINS_LOCK_FILE = "plugins.lock";
export const PLUGINS_LOCK_VERSION = 1;

/** Fixed tarball timestamp so identical staged trees pack to identical bytes. */
const PACK_MTIME = new Date("1985-10-26T08:15:00.000Z");

export interface PluginsLockEntry {
  readonly name: string;
  readonly version: string;
  /** Informational SHA-512 digest of the package directory contents. */
  readonly integrity: string;
}

export interface PluginsLock {
  readonly version: typeof PLUGINS_LOCK_VERSION;
  readonly plugins: readonly PluginsLockEntry[];
}

export function pluginsLockPath(root: string): string {
  return path.join(root, PLUGINS_LOCK_FILE);
}

/** The single runtime plugin base for a data root (`<root>/plugins/package.json`). */
export function rootPluginBase(root: string): PluginBase {
  return { file: path.join(pluginsPrefix(root), "package.json"), builtin: false };
}

export function parsePluginsLock(raw: string): PluginsLock | null {
  let parsed: unknown;
  try {
    parsed = parseToml(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const doc = parsed as Record<string, unknown>;
  if (doc.version !== PLUGINS_LOCK_VERSION) return null;
  const rawPlugins = doc.plugins ?? [];
  if (!Array.isArray(rawPlugins)) return null;
  const plugins: PluginsLockEntry[] = [];
  const seen = new Set<string>();
  for (const item of rawPlugins) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.name !== "string" ||
      row.name.length === 0 ||
      typeof row.version !== "string" ||
      typeof row.integrity !== "string"
    ) {
      return null;
    }
    if (seen.has(row.name)) return null;
    seen.add(row.name);
    plugins.push({ name: row.name, version: row.version, integrity: row.integrity });
  }
  return { version: PLUGINS_LOCK_VERSION, plugins };
}

export function formatPluginsLock(lock: PluginsLock): string {
  const rendered = stringifyToml({
    version: lock.version,
    plugins: lock.plugins.map((p) => ({
      name: p.name,
      version: p.version,
      integrity: p.integrity,
    })),
  });
  return `${rendered.trimEnd()}\n`;
}

export async function readPluginsLock(
  root: string,
  log?: (line: string) => void,
): Promise<PluginsLock | null> {
  const file = pluginsLockPath(root);
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    log?.(
      `[plugins] ${PLUGINS_LOCK_FILE} could not be read; falling back to project discovery: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
  const lock = parsePluginsLock(raw);
  if (lock === null) {
    log?.(`[plugins] ${PLUGINS_LOCK_FILE} is invalid or unsupported; regenerating on boot`);
  }
  return lock;
}

export async function writePluginsLock(root: string, lock: PluginsLock): Promise<void> {
  await atomicWriteFile(pluginsLockPath(root), formatPluginsLock(lock));
}

export function samePluginsLock(a: PluginsLock | null, b: PluginsLock): boolean {
  if (a === null || a.version !== b.version || a.plugins.length !== b.plugins.length) return false;
  for (let i = 0; i < a.plugins.length; i++) {
    const left = a.plugins[i]!;
    const right = b.plugins[i]!;
    if (
      left.name !== right.name ||
      left.version !== right.version ||
      left.integrity !== right.integrity
    ) {
      return false;
    }
  }
  return true;
}

function builtinArchiveName(name: string, integrity: string): string {
  const slug = name.replace(/^@/, "").replaceAll("/", "-");
  const digest = createHash("sha256").update(integrity).digest("hex").slice(0, 12);
  return `builtin-${slug}-${digest}.tgz`;
}

async function renameArchive(tmpFile: string, destFile: string): Promise<void> {
  const maxAttempts = process.platform === "win32" ? 6 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(tmpFile, destFile);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt < maxAttempts && (code === "EPERM" || code === "EACCES" || code === "EBUSY")) {
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Packs a deterministic `.tgz` directly to `destArchive` (via a sibling temp file + rename)
 * without retaining `.tgz` buffers in process memory.
 */
async function packBuiltinArchiveToFile(sourceDir: string, destArchive: string): Promise<void> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-builtin-pack-"));
  try {
    const staged = path.join(tmp, "package");
    await fs.cp(sourceDir, staged, { recursive: true, dereference: true });
    await sanitizeBuiltinManifest(path.join(staged, "package.json"));
    await fs.mkdir(path.dirname(destArchive), { recursive: true });
    const tmpArchive = `${destArchive}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await tar.c(
        {
          gzip: { level: 1 },
          cwd: tmp,
          file: tmpArchive,
          portable: true,
          mtime: PACK_MTIME,
        },
        ["package"],
      );
      await renameArchive(tmpArchive, destArchive);
    } catch (err) {
      await fs.rm(tmpArchive, { force: true }).catch(() => {});
      throw err;
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Installs a built-in or required app plugin directory into `<root>/plugins/` via `placePackage`,
 * writing a deterministic local tarball under `<root>/plugins/archives/` and recording it in
 * `<root>/plugins/package.json` so subsequent `npm install` runs reconcile it without pruning.
 *
 * Skips work when the recorded archive spec already matches `sourceDir`'s digest. Preserves
 * operator-installed packages (non-`builtin-` specs) unless `overwriteUser` is true.
 */
export async function installBuiltinPackage(
  root: string,
  name: string,
  sourceDir: string,
  options: { overwriteUser?: boolean; lockHeld?: boolean } = {},
): Promise<PluginsLockEntry> {
  const prefix = pluginsPrefix(root);
  const destDir = installedPackageDir(prefix, name);
  const [sourceIntegrity, sourceVersion] = await Promise.all([
    computePackageIntegrity(sourceDir),
    readPackageVersion(path.join(sourceDir, "package.json")),
  ]);
  const archive = builtinArchiveName(name, sourceIntegrity);
  const spec = `file:${ARCHIVES_DIR}/${archive}`;
  const destArchive = path.join(prefix, ARCHIVES_DIR, archive);

  // Always check and mutate installed state under the prefix lock so concurrent rollback or
  // sibling installs never race past an in-flight replacement. Callers already holding the lock
  // (e.g. a transactional platform boot) pass `lockHeld: true` to avoid re-entering it.
  const run = async (): Promise<PluginsLockEntry> => {
    const existingSpec = (await prefixDependencies(prefix))[name];
    const hasDir = existsSync(destDir);
    if (
      hasDir &&
      existingSpec !== undefined &&
      !isBuiltinArchiveSpec(existingSpec) &&
      options.overwriteUser !== true
    ) {
      return {
        name,
        version: await readPackageVersion(path.join(destDir, "package.json")),
        integrity: await computePackageIntegrity(destDir),
      };
    }
    if (hasDir && existingSpec === spec && existsSync(destArchive)) {
      return { name, version: sourceVersion, integrity: sourceIntegrity };
    }

    const prevEntry = hasDir ? packageEntry(destDir) : null;
    const prevStamp = prevEntry !== null ? entryMtimeMs(prevEntry) : null;

    await placePackage(
      root,
      name,
      async (staged) => {
        await fs.cp(sourceDir, staged, { recursive: true, dereference: true });
        await sanitizeBuiltinManifest(path.join(staged, "package.json"));
      },
      spec,
      {
        beforeSwap: async () => {
          // Always atomically republish from the trusted source on a miss so an interrupted
          // or truncated archive left behind at `destArchive` is never committed to package.json.
          await packBuiltinArchiveToFile(sourceDir, destArchive);
        },
      },
    );

    if (prevStamp !== null) {
      const nextEntry = packageEntry(destDir);
      const nextStamp = nextEntry !== null ? entryMtimeMs(nextEntry) : null;
      if (nextEntry !== null && nextStamp !== null && nextStamp <= prevStamp) {
        const bumped = (prevStamp + 10) / 1000;
        await fs.utimes(nextEntry, bumped, bumped).catch(() => {});
      }
    }

    return { name, version: sourceVersion, integrity: sourceIntegrity };
  };
  return options.lockHeld === true ? run() : withPrefixLock(prefix, run);
}

/**
 * Refreshes built-ins already staged in `<root>/plugins/package.json` from `builtinBases`
 * (leaving never-staged built-ins and operator overrides untouched).
 */
export async function refreshStagedBuiltins(
  root: string,
  builtinBases: readonly PluginBase[],
): Promise<void> {
  const deps = await prefixDependencies(pluginsPrefix(root));
  const staged = Object.entries(deps)
    .filter(([, spec]) => isBuiltinArchiveSpec(spec))
    .map(([name]) => name);
  await installActiveBuiltins(root, staged, builtinBases);
}

/**
 * Ensures every built-in package named in `specifiers` is installed into `<root>/plugins/`
 * (preserving any operator-installed override). Unused built-ins are never copied or hashed.
 */
export async function installActiveBuiltins(
  root: string,
  specifiers: readonly string[],
  builtinBases: readonly PluginBase[],
  options: { lockHeld?: boolean } = {},
): Promise<void> {
  const onlyBuiltins = builtinBases.filter((b) => b.builtin);
  if (onlyBuiltins.length === 0 || specifiers.length === 0) return;
  for (const name of specifiers) {
    const found = resolvePluginPackage(name, onlyBuiltins);
    if (found === null) continue;
    await installBuiltinPackage(root, name, found.dir, { lockHeld: options.lockHeld });
  }
}

/** Resolves lockfile entries (`name`, `version`, `integrity`) strictly from `<root>/plugins/node_modules/`. */
export async function resolvePluginsLockEntries(
  root: string,
  specifiers: readonly string[],
): Promise<PluginsLockEntry[]> {
  const base = [rootPluginBase(root)];
  const resolved = await Promise.all(
    specifiers.map(async (name): Promise<PluginsLockEntry | null> => {
      const found = resolvePluginPackage(name, base);
      if (found === null) return null;
      const [version, integrity] = await Promise.all([
        readPackageVersion(found.manifest),
        computePackageIntegrity(found.dir),
      ]);
      return { name, version, integrity };
    }),
  );
  return resolved.filter((entry): entry is PluginsLockEntry => entry !== null);
}

/**
 * Strips workspace/private dependency fields from a staged built-in package's manifest before
 * packing its prefix archive so later `npm install` / `npm uninstall` runs in `<root>/plugins/`
 * never fail trying to fetch `workspace:*` or private `@prismshadow/*` packages from a registry.
 */
async function sanitizeBuiltinManifest(manifestPath: string): Promise<void> {
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(await fs.readFile(manifestPath, "utf8")) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return;
    raw = parsed as Record<string, unknown>;
  } catch {
    return;
  }
  let changed = false;
  // A published library contains both its npm entry and a host-shared application entry.
  const app = "./dist/app-plugin.js";
  if (
    typeof raw.name === "string" &&
    raw.name.startsWith("@prismshadow/penguin-library-") &&
    existsSync(path.resolve(path.dirname(manifestPath), app))
  ) {
    raw.main = app;
    raw.exports = {
      ".": app,
      "./package.json": "./package.json",
      "./ifaces.json": "./ifaces.json",
    };
    raw.penguinHostShared = true;
    changed = true;
  }
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    if (field in raw) {
      delete raw[field];
      changed = true;
    }
  }
  if (changed) {
    await fs.writeFile(manifestPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  }
}

async function readPackageVersion(manifestPath: string): Promise<string> {
  try {
    const raw = JSON.parse(await fs.readFile(manifestPath, "utf8")) as { version?: unknown };
    return typeof raw.version === "string" && raw.version.length > 0 ? raw.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function entryMtimeMs(file: string): number | null {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

async function computePackageIntegrity(pkgDir: string): Promise<string> {
  const hash = createHash("sha512");
  const files = await collectPackageFiles(pkgDir, "");
  files.sort();
  for (const rel of files) {
    const bytes = await fs.readFile(path.join(pkgDir, rel));
    hash.update(rel);
    hash.update("\0");
    hash.update(String(bytes.length));
    hash.update("\0");
    hash.update(bytes);
  }
  return `sha512-${hash.digest("base64")}`;
}

async function collectPackageFiles(rootDir: string, relDir: string): Promise<string[]> {
  const dir = relDir === "" ? rootDir : path.join(rootDir, relDir);
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectPackageFiles(rootDir, rel)));
    } else if (entry.isFile()) {
      out.push(rel);
    } else if (entry.isSymbolicLink()) {
      const st = await fs.stat(full).catch(() => null);
      if (st?.isDirectory()) out.push(...(await collectPackageFiles(rootDir, rel)));
      else if (st?.isFile()) out.push(rel);
    }
  }
  return out;
}
