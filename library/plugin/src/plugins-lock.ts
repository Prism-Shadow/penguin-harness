/**
 * `<root>/plugins.lock` (TOML) and `<root>/plugins/node_modules/` staging.
 *
 * Every active plugin — required platform library plugins, shipped built-in plugins, and
 * operator-installed plugins — is materialized under `<root>/plugins/node_modules/` and
 * recorded in `<root>/plugins.lock`:
 *
 * ```toml
 * version = 1
 *
 * [[plugins]]
 * name = "@prismshadow/penguin-library-setting"
 * version = "0.2.23"
 * integrity = "sha512-..."
 *
 * [[plugins]]
 * name = "@penguinharness/rsi-workbench"
 * version = "0.1.0"
 * integrity = "sha512-..."
 * ```
 *
 * Boot loads exclusively from `<root>/plugins/node_modules/` without querying `web.db` before
 * `DbModule` has initialized schemas. `integrity` is informational only (not enforced at boot);
 * staged built-in copies carry `.penguin-builtin` so updates refresh them atomically while
 * operator-installed overrides under `<root>/plugins/node_modules/` are never clobbered.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { atomicWriteFile } from "@prismshadow/penguin-core";
import { packageEntry } from "@prismshadow/penguin-core/plugin-host";
import { pluginsPrefix } from "./install.js";
import { discoverBuiltinPlugins, resolvePluginPackage, type PluginBase } from "./loader.js";

export const PLUGINS_LOCK_FILE = "plugins.lock";
export const PLUGINS_LOCK_VERSION = 1;
export const BUILTIN_MARKER_FILE = ".penguin-builtin";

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

/** Whether `pkgDir` under `<root>/plugins/node_modules/` was staged from a build's built-ins. */
export function isStagedBuiltinPackage(pkgDir: string): boolean {
  return existsSync(path.join(pkgDir, BUILTIN_MARKER_FILE));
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
    if (seen.has(row.name)) continue;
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

/**
 * Materializes a built-in/app plugin directory into `<root>/plugins/node_modules/<name>/`.
 *
 * Skips copy when the staged copy's `.penguin-builtin` integrity already matches `sourceDir`.
 * Leaves operator-installed packages (directories without `.penguin-builtin`) untouched unless
 * `overwriteUser` is true (used only for required app-root plugins).
 */
export async function stageBuiltinPackage(
  root: string,
  name: string,
  sourceDir: string,
  options: { overwriteUser?: boolean } = {},
): Promise<PluginsLockEntry> {
  await ensureRootPluginsManifest(root);
  const destDir = path.join(pluginsPrefix(root), "node_modules", ...name.split("/"));
  const sourceIntegrity = await computePackageIntegrity(sourceDir);
  const sourceVersion = await readPackageVersion(path.join(sourceDir, "package.json"));

  const existing = await fs.lstat(destDir).catch(() => null);
  if (existing !== null) {
    const stagedMarker = await readBuiltinMarker(destDir);
    if (stagedMarker === null && options.overwriteUser !== true) {
      // Operator-installed override under `<root>/plugins/node_modules/` takes precedence.
      return {
        name,
        version: await readPackageVersion(path.join(destDir, "package.json")),
        integrity: await computePackageIntegrity(destDir),
      };
    }
    if (stagedMarker === sourceIntegrity) {
      return { name, version: sourceVersion, integrity: sourceIntegrity };
    }
  }

  const prevEntry = existing !== null ? packageEntry(destDir) : null;
  const prevStamp = prevEntry !== null ? entryMtimeMs(prevEntry) : null;

  await fs.mkdir(path.dirname(destDir), { recursive: true });
  const suffix = `${process.pid}-${randomBytes(4).toString("hex")}`;
  const tmpDir = `${destDir}.stage-${suffix}`;
  const backupDir = `${destDir}.prev-${suffix}`;
  try {
    await fs.cp(sourceDir, tmpDir, { recursive: true, dereference: true });
    await fs.writeFile(
      path.join(tmpDir, BUILTIN_MARKER_FILE),
      `${JSON.stringify({ integrity: sourceIntegrity })}\n`,
      "utf8",
    );
    if (existing !== null) {
      await fs.rename(destDir, backupDir);
    }
    try {
      await fs.rename(tmpDir, destDir);
    } catch (err) {
      if (existing !== null) {
        await fs.rename(backupDir, destDir).catch(() => {});
      }
      throw err;
    }
    if (existing !== null) {
      await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
    }
  } catch (err) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  // Ensure the entry file's mtime strictly advances when replaced in-place so Node's `?v=` ESM
  // cache-busting query reloads the new generation's code.
  if (prevStamp !== null) {
    const nextEntry = packageEntry(destDir);
    if (nextEntry !== null) {
      const nextStamp = entryMtimeMs(nextEntry);
      if (nextStamp !== null && nextStamp <= prevStamp) {
        const bumped = (prevStamp + 10) / 1000;
        await fs.utimes(nextEntry, bumped, bumped).catch(() => {});
      }
    }
  }

  return { name, version: sourceVersion, integrity: sourceIntegrity };
}

/**
 * Syncs every built-in plugin shipped by `builtinBases` into `<root>/plugins/node_modules/`,
 * preserving any operator-installed overrides (directories without `.penguin-builtin`).
 */
export async function syncBuiltinPlugins(
  root: string,
  builtinBases: readonly PluginBase[],
): Promise<void> {
  const onlyBuiltins = builtinBases.filter((b) => b.builtin);
  if (onlyBuiltins.length === 0) return;
  const names = await discoverBuiltinPlugins(onlyBuiltins);
  for (const name of names) {
    const found = resolvePluginPackage(name, onlyBuiltins);
    if (found === null) continue;
    await stageBuiltinPackage(root, name, found.dir);
  }
}

/** Resolves lockfile entries (`name`, `version`, `integrity`) strictly from `<root>/plugins/node_modules/`. */
export async function resolvePluginsLockEntries(
  root: string,
  specifiers: readonly string[],
): Promise<PluginsLockEntry[]> {
  const base = [rootPluginBase(root)];
  const entries: PluginsLockEntry[] = [];
  for (const name of specifiers) {
    const found = resolvePluginPackage(name, base);
    if (found === null) continue;
    const version = await readPackageVersion(found.manifest);
    const integrity = await computePackageIntegrity(found.dir);
    entries.push({ name, version, integrity });
  }
  return entries;
}

async function ensureRootPluginsManifest(root: string): Promise<void> {
  const prefix = pluginsPrefix(root);
  const manifest = path.join(prefix, "package.json");
  if (existsSync(manifest)) return;
  await fs.mkdir(prefix, { recursive: true });
  await fs
    .writeFile(
      manifest,
      `${JSON.stringify({ name: "penguin-plugins", private: true }, null, 2)}\n`,
      { encoding: "utf8", flag: "wx" },
    )
    .catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    });
}

async function readBuiltinMarker(pkgDir: string): Promise<string | null> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(pkgDir, BUILTIN_MARKER_FILE), "utf8")) as {
      integrity?: unknown;
    };
    return typeof raw.integrity === "string" ? raw.integrity : null;
  } catch {
    return null;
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
    if (entry.name === BUILTIN_MARKER_FILE || entry.name === "node_modules") continue;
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
