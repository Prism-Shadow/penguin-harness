/** Discover, validate, and lay a carried harness store into a data root without re-encoding its artifacts. */
import { createHash, randomBytes, type Hash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import zlib from "node:zlib";
import * as tar from "tar";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";
import { parseResidentStamp, type ResidentStamp } from "./manifest.js";

export interface CarriedSource {
  repo: string;
  revision: string;
  channel: "shipped-image";
  image: string;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

export type ActiveCarriedSelection =
  { kind: "none" } | { kind: "existing"; manifest: Manifest } | { kind: "broken"; reason: string };

export interface AppPluginFileEntry {
  rel: string;
  bytes: Buffer;
  exec: boolean;
}

/** Thrown when a carried store or target storage path fails structural or symlink validation. */
export class CarriedStoreInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CarriedStoreInvalidError";
  }
}

const APP_PLUGINS_ARCHIVE = "app-plugins.tgz";
const APP_PLUGINS_PREFIX = "plugins/app-plugins";
const SYNTH_ASSETS_DIR = "store/assets/app-plugins";
const SERVER_DIST = path.join("@prismshadow", "penguin-server", "dist");
const SELECTION_ID_RE = /^[0-9a-f]{32}$/;
const IMAGE_ID_RE = /^[0-9a-f]{16}$/;

export interface ResidentInstall {
  readonly installDir: string;
  readonly stamp: ResidentStamp;
}

/** Frozen once, before the server loads its first platform. */
export interface ResidentHostSnapshot {
  readonly stamp: ResidentStamp;
  readonly pointers: readonly string[];
  readonly digest: string;
}

export function readResidentStamp(installDir: string): ResidentStamp | null {
  try {
    const lib = path.join(installDir, "lib");
    const file = path.join(lib, ".install-identity.json");
    if (
      !lstatSync(installDir).isDirectory() ||
      !lstatSync(lib).isDirectory() ||
      !lstatSync(file).isFile()
    ) {
      return null;
    }
    return parseResidentStamp(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

/** Follow the original launcher, not a hot bundle or the system Node executable. */
export function resolveResidentInstall(
  entryPath: string | undefined = process.argv[1],
): ResidentInstall | null {
  if (!entryPath) return null;
  try {
    const dist = path.dirname(realpathSync(entryPath));
    if (path.basename(dist) !== "dist") return null;
    const server = path.sep + path.join("node_modules", SERVER_DIST);
    const lib = dist.endsWith(server) ? dist.slice(0, -server.length) : path.dirname(dist);
    if (path.basename(lib) !== "lib") return null;
    const installDir = path.dirname(lib);
    const stamp = readResidentStamp(installDir);
    return stamp && { installDir, stamp };
  } catch {
    return null;
  }
}

export async function snapshotResidentHost(): Promise<ResidentHostSnapshot | null> {
  try {
    const host = resolveResidentInstall();
    if (!host) return null;
    const dist = path.join(host.installDir, "lib", "dist");
    const carried = await inspectCarriedSelection(dist, { checkWebArchive: true });
    if (carried.kind !== "existing") return null;
    const dir = path.join(dist, "hmr");
    const pointers = carriedStorePointers(carried.manifest).map((p) => p.slice("store/".length));
    const digest = await storeDigest(
      path.join(dir, "store"),
      pointers[3],
      pointers,
      shadowedCarriedPluginAssets(dir),
    );
    return Object.freeze({ stamp: host.stamp, pointers: Object.freeze(pointers), digest });
  } catch {
    return null;
  }
}

/** Only the image prefix and an optional synthetic app-only assets directory can vary. */
export function residentCarriedImageOf(
  manifest: Manifest | null,
  resident: ResidentHostSnapshot,
): string | null {
  if (!manifest?.platform?.bundle || !manifest.cli?.bundle || !manifest.web?.manifest) return null;
  const src = manifest.source as Partial<CarriedSource> | undefined;
  const image = src?.image;
  if (src?.channel !== "shipped-image" || typeof image !== "string" || !IMAGE_ID_RE.test(image)) {
    return null;
  }
  const prefix = `store/carried/${image}/`;
  const pointers = carriedStorePointers(manifest);
  if (
    manifest.assets !== undefined &&
    resident.pointers.length === 3 &&
    manifest.assets.dir !== prefix + SYNTH_ASSETS_DIR.slice("store/".length)
  ) {
    return null;
  }
  return resident.pointers.every((rel, i) => pointers[i] === prefix + rel) ? image : null;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The store carried by npm, release tarballs and container program layouts. */
export function carriedStore(argv1: string | undefined = process.argv[1]): string | null {
  if (!argv1 || path.basename(path.dirname(argv1)) !== "dist") return null;
  const beside = path.join(path.dirname(argv1), "hmr");
  if (existsSync(path.join(beside, "harness.json"))) return beside;
  // The server publishes import-only exports. Resolve the dependency's search roots
  // rather than asking CommonJS resolution to select an entry it cannot import.
  const search =
    createRequire(path.resolve(argv1)).resolve.paths("@prismshadow/penguin-server") ?? [];
  for (const modules of search) {
    const dir = path.join(modules, SERVER_DIST, "hmr");
    if (existsSync(path.join(dir, "harness.json"))) return dir;
  }
  return null;
}

function isSafeStorePointer(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !value.startsWith("store/") ||
    value.includes("\\") ||
    value.includes("\0")
  ) {
    return false;
  }
  const parts = value.slice("store/".length).split("/");
  return parts.length > 0 && parts.every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function isSafeWebRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\") || rel.includes("\0")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/**
 * Checks `baseDir` and each path segment for symlinks and expected file/dir kinds.
 * Missing segments are accepted unless `requireExist` is set.
 */
export async function assertNoSymlinkChain(
  baseDir: string,
  segments: readonly string[],
  leafKind?: "file" | "dir",
  options?: { requireExist?: boolean },
): Promise<ValidationResult> {
  const root = path.resolve(baseDir);
  let cur = root;
  const walked: string[] = [];
  for (let i = -1; i < segments.length; i += 1) {
    if (i >= 0) {
      const seg = segments[i]!;
      cur = path.join(cur, seg);
      walked.push(seg);
    }
    const label = walked.length > 0 ? walked.join("/") : root;
    let st: Stats;
    try {
      st = await fs.lstat(cur);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return options?.requireExist ? { ok: false, reason: `${label} is missing` } : { ok: true };
      }
      return { ok: false, reason: `${label} could not be inspected: ${errMsg(err)}` };
    }
    if (st.isSymbolicLink()) {
      return { ok: false, reason: `linked Home storage path is not allowed: ${label}` };
    }
    const isLast = i === segments.length - 1;
    if (isLast && segments.length > 0 && leafKind === "file") {
      if (!st.isFile()) return { ok: false, reason: `${label} is not a regular file` };
    } else if (!isLast || leafKind !== "file") {
      if (!st.isDirectory()) return { ok: false, reason: `${label} is not a directory` };
    }
  }
  return { ok: true };
}

export async function assertNoSymlinkTree(
  dir: string,
  label: string,
  options?: { assetsDir?: string | null; files?: string[] },
): Promise<ValidationResult> {
  const stack: Array<{ abs: string; rel: string }> = [{ abs: path.resolve(dir), rel: label }];
  while (stack.length > 0) {
    const { abs, rel } = stack.pop()!;
    let st: Stats;
    try {
      st = await fs.lstat(abs);
    } catch (err) {
      return { ok: false, reason: `${rel} could not be inspected: ${errMsg(err)}` };
    }
    if (st.isSymbolicLink()) {
      return { ok: false, reason: `linked path is not allowed: ${rel}` };
    }
    if (st.isDirectory()) {
      // Only the unpacker's output and PID scratch directly under archived assets are derived.
      // Check each directory itself before skipping its contents (which can include .bin links).
      if (
        options?.assetsDir === path.dirname(abs) &&
        /^\.unpacked(?:\.[1-9]\d*\.tmp)?$/.test(path.basename(abs)) &&
        listArchiveFiles(options.assetsDir).length > 0
      ) {
        continue;
      }
      let entries: string[];
      try {
        entries = await fs.readdir(abs);
      } catch (err) {
        return { ok: false, reason: `${rel} could not be listed: ${errMsg(err)}` };
      }
      for (const name of entries) {
        stack.push({ abs: path.join(abs, name), rel: `${rel}/${name}` });
      }
    } else if (!st.isFile()) {
      return { ok: false, reason: `unsupported file type in carried store: ${rel}` };
    } else if (options?.files) {
      options.files.push(path.relative(dir, abs).split(path.sep).join("/"));
    }
  }
  return { ok: true };
}

async function validateWebArchive(file: string, pointer: string): Promise<ValidationResult> {
  try {
    const raw = zlib.gunzipSync(await fs.readFile(file)).toString("utf8");
    const parsed = JSON.parse(raw) as { files?: unknown };
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed) ||
      typeof parsed.files !== "object" ||
      parsed.files === null ||
      Array.isArray(parsed.files)
    ) {
      return { ok: false, reason: `web.manifest has invalid structure: ${pointer}` };
    }
    const files = parsed.files as Record<string, unknown>;
    if (typeof files["index.html"] !== "string") {
      return { ok: false, reason: `web.manifest has no index.html: ${pointer}` };
    }
    for (const [rel, content] of Object.entries(files)) {
      if (!isSafeWebRelPath(rel) || typeof content !== "string") {
        return { ok: false, reason: `web.manifest has invalid entry (${rel}): ${pointer}` };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `web.manifest is invalid (${pointer}): ${errMsg(err)}` };
  }
}

/**
 * Canonical selection validator for active Homes (`<root>/hmr`) and staged carried-store
 * directories before committing `harness.json`.
 */
export async function validateCarriedSelection(
  hmrDir: string,
  manifest: unknown,
  options?: { checkWebArchive?: boolean },
): Promise<ValidationResult> {
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    return { ok: false, reason: "harness.json must be a JSON object" };
  }
  const m = manifest as Manifest;
  const checks: Array<[string, unknown, "file" | "dir"]> = [
    ["platform.bundle", m.platform?.bundle, "file"],
    ["cli.bundle", m.cli?.bundle, "file"],
    ["web.manifest", m.web?.manifest, "file"],
  ];
  if (m.assets !== undefined) {
    const dir = typeof m.assets === "object" && m.assets !== null ? m.assets.dir : undefined;
    checks.push(["assets.dir", dir, "dir"]);
  }
  for (const [field, value, kind] of checks) {
    if (!isSafeStorePointer(value)) {
      return { ok: false, reason: `invalid or missing ${field} pointer in harness.json` };
    }
    const parts = value.split("/");
    const check = await assertNoSymlinkChain(hmrDir, parts, kind, { requireExist: true });
    if (!check.ok) return check;
    if (options?.checkWebArchive && field === "web.manifest") {
      const webCheck = await validateWebArchive(path.join(hmrDir, ...parts), value);
      if (!webCheck.ok) return webCheck;
    }
  }
  return { ok: true };
}

/**
 * Inspects `<dataRoot>/hmr/harness.json`, distinguishing an absent/empty Home selection (`none`)
 * from a valid selection (`existing`) or corrupt/linked state (`broken`).
 */
export async function inspectCarriedSelection(
  dataRoot: string,
  options?: { checkCarriedDir?: boolean; checkWebArchive?: boolean },
): Promise<ActiveCarriedSelection> {
  const normalizedRoot = path.resolve(dataRoot);
  const harnessSafe = await assertNoSymlinkChain(normalizedRoot, ["hmr", "harness.json"], "file");
  if (!harnessSafe.ok) return { kind: "broken", reason: harnessSafe.reason };
  if (options?.checkCarriedDir) {
    const carriedSafe = await assertNoSymlinkChain(
      normalizedRoot,
      ["hmr", "store", "carried"],
      "dir",
    );
    if (!carriedSafe.ok) return { kind: "broken", reason: carriedSafe.reason };
  }
  const hmrDir = path.join(normalizedRoot, "hmr");
  const file = path.join(hmrDir, "harness.json");
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    return { kind: "broken", reason: `${file} could not be read: ${errMsg(err)}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { kind: "broken", reason: `${file} is not readable JSON: ${errMsg(err)}` };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { kind: "broken", reason: `${file} must be a JSON object` };
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.platform === undefined &&
    obj.cli === undefined &&
    obj.web === undefined &&
    obj.assets === undefined
  ) {
    return { kind: "none" };
  }
  const valid = await validateCarriedSelection(
    hmrDir,
    parsed,
    options?.checkWebArchive ? { checkWebArchive: true } : undefined,
  );
  return valid.ok
    ? { kind: "existing", manifest: parsed as Manifest }
    : { kind: "broken", reason: valid.reason };
}

interface PairedAppPlugins {
  dir: string;
  rels: string[];
  mode: "archive" | "loose";
}

function checkAppPluginsDir(dir: string): string | null {
  const st = lstatSync(dir, { throwIfNoEntry: false });
  if (st === undefined) return null;
  if (st.isSymbolicLink()) {
    throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${dir}`);
  }
  if (!st.isDirectory()) return null;
  const pkgPath = path.join(dir, "package.json");
  const pkgStat = lstatSync(pkgPath, { throwIfNoEntry: false });
  if (pkgStat === undefined) return null;
  if (pkgStat.isSymbolicLink()) {
    throw new CarriedStoreInvalidError("linked path is not allowed in app-plugins: package.json");
  }
  return pkgStat.isFile() ? dir : null;
}

function appPluginsBesideStore(storeDir: string): string | null {
  if (path.basename(storeDir) !== "hmr" || path.basename(path.dirname(storeDir)) !== "dist") {
    return null;
  }
  // Prefer the manifest-verified server package path over a flat sibling under `lib/dist/`.
  const installed = checkAppPluginsDir(
    path.resolve(storeDir, "..", "..", "node_modules", SERVER_DIST, "app-plugins"),
  );
  if (installed !== null) return installed;
  return checkAppPluginsDir(path.resolve(storeDir, "..", "app-plugins"));
}

/** Deterministic HMR archive filename for a builtin plugin package (`@scope/name` -> `plugins.scope__name.tgz`). */
function pluginArchiveFilename(pkgName: string): string {
  return `plugins.${pkgName.replace(/^@/, "").replace(/\//g, "__")}.tgz`;
}

/**
 * Sorted package names installed in `<installDir>/lib/plugins/` beside `<installDir>/lib/dist/hmr`
 * (verified via non-symlink `plugins/package.json` + `plugins/node_modules/<pkg>/package.json`).
 * These ordinary `role: "plugin"` packages are authoritative over any stale per-plugin copy inside
 * carried HMR archives, avoiding double installation or silently loading a stale HMR slice.
 */
function installedPluginsBesideStore(storeDir: string): string[] {
  if (path.basename(storeDir) !== "hmr" || path.basename(path.dirname(storeDir)) !== "dist") {
    return [];
  }
  const pluginsDir = path.resolve(storeDir, "..", "..", "plugins");
  const dirStat = lstatSync(pluginsDir, { throwIfNoEntry: false });
  if (dirStat === undefined) return [];
  if (dirStat.isSymbolicLink()) {
    throw new CarriedStoreInvalidError(`linked path is not allowed in plugins: ${pluginsDir}`);
  }
  if (!dirStat.isDirectory()) return [];
  const pkgPath = path.join(pluginsDir, "package.json");
  const pkgStat = lstatSync(pkgPath, { throwIfNoEntry: false });
  if (pkgStat === undefined) return [];
  if (pkgStat.isSymbolicLink()) {
    throw new CarriedStoreInvalidError("linked path is not allowed in plugins: package.json");
  }
  if (!pkgStat.isFile()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, "utf8"));
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
  const deps = (parsed as { dependencies?: unknown }).dependencies;
  if (typeof deps !== "object" || deps === null || Array.isArray(deps)) return [];
  const nmDir = path.join(pluginsDir, "node_modules");
  const nmStat = lstatSync(nmDir, { throwIfNoEntry: false });
  if (nmStat === undefined || !nmStat.isDirectory() || nmStat.isSymbolicLink()) return [];
  const installed: string[] = [];
  for (const name of Object.keys(deps).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const segs = name.split("/");
    if (
      segs.length === 0 ||
      segs.length > 2 ||
      segs.some((s) => !s || s === "." || s === ".." || s.includes("\\"))
    ) {
      continue;
    }
    const pkgDir = path.join(nmDir, ...segs);
    const st = lstatSync(path.join(pkgDir, "package.json"), { throwIfNoEntry: false });
    if (st?.isFile() && !st.isSymbolicLink()) installed.push(name);
  }
  return installed;
}

/** Package names and HMR archive filenames owned by `<installDir>/lib/plugins/` beside `storeDir`. */
export function shadowedCarriedPluginAssets(storeDir: string): {
  packages: Set<string>;
  archives: Set<string>;
} {
  const names = installedPluginsBesideStore(path.resolve(storeDir));
  return {
    packages: new Set(names),
    archives: new Set(names.map(pluginArchiveFilename)),
  };
}

/** Whether a carried HMR asset path (`archives/plugins.<pkg>.tgz` or loose `plugins/node_modules/<pkg>/...`) is shadowed by an installed plugin. */
export function isShadowedCarriedPluginAsset(
  relPath: string,
  shadowed: { packages: ReadonlySet<string>; archives: ReadonlySet<string> },
): boolean {
  if (shadowed.packages.size === 0) return false;
  if (relPath.startsWith("archives/")) {
    const base = relPath.slice("archives/".length);
    return !base.includes("/") && shadowed.archives.has(base);
  }
  if (relPath.startsWith("plugins/node_modules/")) {
    const parts = relPath.slice("plugins/node_modules/".length).split("/");
    const pkg = parts[0]?.startsWith("@") ? (parts[1] ? `${parts[0]}/${parts[1]}` : "") : (parts[0] ?? "");
    return pkg !== "" && shadowed.packages.has(pkg);
  }
  return false;
}

function listArchiveFiles(assetsDir: string): string[] {
  try {
    const dir = path.join(assetsDir, "archives");
    if (!lstatSync(dir).isDirectory()) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith(".tgz") && !name.startsWith("._"))
      .sort();
  } catch {
    return [];
  }
}

function assetsHasAppPlugins(assetsDir: string, archives: readonly string[]): boolean {
  if (archives.length === 0) {
    return (
      lstatSync(path.join(assetsDir, "plugins", "app-plugins", "package.json"), {
        throwIfNoEntry: false,
      })?.isFile() === true
    );
  }
  if (archives.includes(APP_PLUGINS_ARCHIVE)) return true;
  const archivesDir = path.join(assetsDir, "archives");
  for (const name of archives) {
    let found = false;
    try {
      tar.listSync({
        file: path.join(archivesDir, name),
        onReadEntry: (entry) => {
          if (found) return;
          const norm = entry.path.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
          if (norm.startsWith(`${APP_PLUGINS_PREFIX}/`)) found = true;
        },
      });
    } catch {
      // Ignore non-tar/unreadable entries; archive integrity is validated elsewhere.
    }
    if (found) return true;
  }
  return false;
}

function collectAppPluginFiles(rootDir: string): string[] {
  const rels: string[] = [];
  const walk = (absDir: string, relPrefix: string): void => {
    const names = readdirSync(absDir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of names) {
      if (name === "node_modules" || name.endsWith(".tmp")) continue;
      const abs = path.join(absDir, name);
      const rel = relPrefix ? `${relPrefix}/${name}` : name;
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) {
        throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${rel}`);
      }
      if (st.isDirectory()) walk(abs, rel);
      else if (st.isFile()) rels.push(rel);
      else throw new CarriedStoreInvalidError(`unsupported file type in app-plugins: ${rel}`);
    }
  };
  walk(rootDir, "");
  return rels;
}

/**
 * Resolves the installed/sibling `app-plugins/` paired with a carried store under `.../dist/hmr`.
 * When present on disk, paired `app-plugins/` always takes precedence over any embedded or loose
 * `app-plugins` inside the host carried store so verified library updates cannot be shadowed.
 */
function pairedAppPlugins(
  resolvedDir: string,
  manifest: Manifest,
  overrideAppPluginsDir?: string | null,
): PairedAppPlugins | null {
  let appPluginsDir: string | null;
  if (overrideAppPluginsDir === null) {
    appPluginsDir = null;
  } else if (overrideAppPluginsDir !== undefined) {
    const checked = checkAppPluginsDir(path.resolve(overrideAppPluginsDir));
    if (checked === null) {
      throw new CarriedStoreInvalidError(
        `app-plugins directory is missing or invalid: ${overrideAppPluginsDir}`,
      );
    }
    appPluginsDir = checked;
  } else {
    appPluginsDir = appPluginsBesideStore(resolvedDir);
  }
  if (appPluginsDir === null) return null;
  const rels = collectAppPluginFiles(appPluginsDir);
  if (rels.length === 0) return null;
  const rawAssetsDir =
    typeof manifest.assets === "object" &&
    manifest.assets !== null &&
    !Array.isArray(manifest.assets)
      ? manifest.assets.dir
      : undefined;
  const assetsDir = isSafeStorePointer(rawAssetsDir)
    ? path.join(resolvedDir, ...rawAssetsDir.split("/"))
    : null;
  const archives = assetsDir !== null ? listArchiveFiles(assetsDir) : [];
  const mode = assetsDir !== null && archives.length === 0 ? "loose" : "archive";
  return { dir: appPluginsDir, rels, mode };
}

function readAppPluginEntries(rootDir: string, rels: readonly string[]): AppPluginFileEntry[] {
  return rels.map((rel) => {
    const abs = path.join(rootDir, ...rel.split("/"));
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${rel}`);
    }
    if (!st.isFile()) {
      throw new CarriedStoreInvalidError(`unsupported file type in app-plugins: ${rel}`);
    }
    return { rel, bytes: readFileSync(abs), exec: (st.mode & 0o111) !== 0 };
  });
}

function updateAppPluginHash(hash: Hash, entries: readonly AppPluginFileEntry[]): void {
  for (const { rel, bytes, exec } of entries) {
    const fileDigest = createHash("sha256").update(bytes).digest("hex");
    hash
      .update(rel)
      .update("\0")
      .update(exec ? "1" : "0")
      .update("\0")
      .update(fileDigest)
      .update("\0");
  }
}

/**
 * Reads the canonical deployed file list (`collectAppPluginFiles`) for a library or `app-plugins/`
 * directory into memory once, so hashing and staging/packing always operate on identical bytes.
 */
export function readAppPluginFiles(rootDir: string): AppPluginFileEntry[] {
  const resolved = path.resolve(rootDir);
  return readAppPluginEntries(resolved, collectAppPluginFiles(resolved));
}

/** Deterministic SHA-256 over canonical deployed app-plugin entries (`rel`, exec bit, file bytes). */
export function hashAppPluginFiles(entries: readonly AppPluginFileEntry[]): string {
  const hash = createHash("sha256");
  updateAppPluginHash(hash, entries);
  return hash.digest("hex");
}

/** Validates an `app-plugins/` root directory and returns its canonical deployed file entries. */
export function readAppPluginsDir(dir: string): AppPluginFileEntry[] {
  const checked = checkAppPluginsDir(path.resolve(dir));
  if (checked === null) {
    throw new CarriedStoreInvalidError(`app-plugins directory is missing or invalid: ${dir}`);
  }
  const rels = collectAppPluginFiles(checked);
  if (rels.length === 0) {
    throw new CarriedStoreInvalidError(`app-plugins directory is empty: ${dir}`);
  }
  return readAppPluginEntries(checked, rels);
}

function computeCarriedImageId(
  text: string,
  paired: PairedAppPlugins | null,
  installedPlugins: readonly string[] = [],
): string {
  const hash = createHash("sha256").update(text);
  if (paired !== null) {
    hash.update("\0app-plugins\0").update(paired.mode).update("\0");
    updateAppPluginHash(hash, readAppPluginEntries(paired.dir, paired.rels));
  }
  if (installedPlugins.length > 0) {
    hash.update("\0installed-plugins\0");
    for (const name of installedPlugins) hash.update(name).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

function parseCarriedManifest(text: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new CarriedStoreInvalidError(
      `carried store harness.json is not readable JSON: ${errMsg(err)}`,
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new CarriedStoreInvalidError("carried store harness.json must be a JSON object");
  }
  return parsed as Manifest;
}

async function readCarriedStoreWithPaired(
  resolvedDir: string,
  overrideAppPluginsDir?: string | null,
): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
  paired: PairedAppPlugins | null;
  installedPlugins: string[];
}> {
  const text = await fs.readFile(path.join(resolvedDir, "harness.json"), "utf8");
  const manifest = parseCarriedManifest(text);
  const paired = pairedAppPlugins(resolvedDir, manifest, overrideAppPluginsDir);
  const installedPlugins = installedPluginsBesideStore(resolvedDir);
  const image = computeCarriedImageId(text, paired, installedPlugins);
  return {
    text,
    manifest,
    paired,
    installedPlugins,
    source: {
      repo: manifest.source?.repo ?? "",
      revision: manifest.source?.revision ?? "",
      channel: "shipped-image",
      image,
    },
  };
}

/**
 * Whether a `channel: "shipped-image"` store carries archive/plugin assets but omitted required
 * `app-plugins` (e.g. a pre-M5 warm Home laid before `app-plugins` were baked into carried
 * stores). Export/relay paths refuse such a store instead of reporting success or mutating the
 * warm Home; an explicit re-lay or reinstall is required.
 */
export function isStrippedCarriedImage(manifest: unknown, assetsDir: string | null): boolean {
  if (
    assetsDir === null ||
    typeof manifest !== "object" ||
    manifest === null ||
    Array.isArray(manifest)
  ) {
    return false;
  }
  if ((manifest as { source?: { channel?: unknown } }).source?.channel !== "shipped-image") {
    return false;
  }
  const archives = listArchiveFiles(assetsDir);
  if (archives.length === 0 && !existsSync(path.join(assetsDir, "plugins", "package.json"))) {
    return false;
  }
  return !assetsHasAppPlugins(assetsDir, archives);
}

/** Synchronous carried-store image id matching `readCarriedStore`, including paired `app-plugins/`. */
export function carriedStoreImageId(dir: string): string | null {
  try {
    const resolvedDir = path.resolve(dir);
    const text = readFileSync(path.join(resolvedDir, "harness.json"), "utf8");
    const manifest = parseCarriedManifest(text);
    return computeCarriedImageId(
      text,
      pairedAppPlugins(resolvedDir, manifest),
      installedPluginsBesideStore(resolvedDir),
    );
  } catch {
    return null;
  }
}

export async function readCarriedStore(dir: string): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
}> {
  const { text, manifest, source } = await readCarriedStoreWithPaired(path.resolve(dir));
  return { text, manifest, source };
}

/**
 * Copy into staging and materialize the server package's paired `app-plugins/`,
 * validate the actual staged contents (no symlinks, valid pointers and readable web archive),
 * move the immutable content into place (repairing non-symlink damage on `EEXIST`, failing
 * closed on symlinks), then publish the staged harness for cold install or live activation.
 */
async function materializeCarriedStore(
  dir: string,
  target: string,
  options?: {
    activation?: string;
    dryRun?: boolean;
    appPluginsDir?: string | null;
  },
  mode: "activate" | "prepare" = "activate",
): Promise<{ source: CarriedSource; manifest: Manifest }> {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(target);
  const prepare = mode === "prepare";

  const harnessSrc = await assertNoSymlinkChain(resolvedDir, ["harness.json"], "file", {
    requireExist: true,
  });
  if (!harnessSrc.ok) throw new CarriedStoreInvalidError(harnessSrc.reason);
  const storeSrc = await assertNoSymlinkChain(resolvedDir, ["store"], "dir", {
    requireExist: true,
  });
  if (!storeSrc.ok) throw new CarriedStoreInvalidError(storeSrc.reason);

  const { manifest, source, paired, installedPlugins } = await readCarriedStoreWithPaired(
    resolvedDir,
    options?.appPluginsDir,
  );
  const content = `store/carried/${source.image}`;
  const pointer = (value: unknown, field: string): string => {
    if (!isSafeStorePointer(value)) {
      throw new CarriedStoreInvalidError(
        `invalid carried store pointer (${field}): ${String(value)}`,
      );
    }
    return `${content}/${value.slice("store/".length)}`;
  };
  if (
    manifest.assets !== undefined &&
    (typeof manifest.assets !== "object" ||
      manifest.assets === null ||
      Array.isArray(manifest.assets))
  ) {
    throw new CarriedStoreInvalidError("invalid assets.dir pointer in harness.json");
  }
  const stagedManifest: Manifest =
    manifest.assets === undefined && paired !== null
      ? { ...manifest, assets: { dir: SYNTH_ASSETS_DIR } }
      : manifest;
  const stamped: Manifest & { source: CarriedSource } = {
    ...manifest,
    platform: {
      ...manifest.platform,
      bundle: pointer(manifest.platform?.bundle, "platform.bundle"),
    },
    cli: { ...manifest.cli, bundle: pointer(manifest.cli?.bundle, "cli.bundle") },
    web: { ...manifest.web, manifest: pointer(manifest.web?.manifest, "web.manifest") },
    ...(stagedManifest.assets !== undefined
      ? {
          assets: {
            ...stagedManifest.assets,
            dir: pointer(stagedManifest.assets.dir, "assets.dir"),
          },
        }
      : {}),
    source: { ...manifest.source, ...source },
  };
  if (options?.activation) {
    stamped.installActivation = { image: source.image, id: options.activation };
  } else {
    delete stamped.installActivation;
  }

  const targetParent = path.dirname(resolvedTarget);
  const targetName = path.basename(resolvedTarget);
  for (const [chain, leafKind] of [
    [[targetName, "harness.json"], "file"],
    [[targetName, "store", "carried", source.image], "dir"],
  ] as const) {
    const check = await assertNoSymlinkChain(targetParent, chain, leafKind);
    if (!check.ok) throw new CarriedStoreInvalidError(check.reason);
  }

  if (options?.dryRun) {
    const srcTree = await assertNoSymlinkTree(resolvedDir, "carried-store");
    if (!srcTree.ok) throw new CarriedStoreInvalidError(srcTree.reason);
    const srcValid = await validateCarriedSelection(resolvedDir, manifest, {
      checkWebArchive: true,
    });
    if (!srcValid.ok) throw new CarriedStoreInvalidError(srcValid.reason);
    return { source, manifest: stamped };
  }

  await fs.mkdir(targetParent, { recursive: true });
  const staging = await fs.mkdtemp(path.join(targetParent, `.carried-${source.image}-`));
  try {
    await fs.cp(path.join(resolvedDir, "store"), path.join(staging, "store"), {
      recursive: true,
      verbatimSymlinks: true,
    });

    // Validate the copied store tree BEFORE writing paired app-plugins into staging so a
    // symlinked assets.dir in the source store can never redirect writes outside staging.
    const copiedTree = await assertNoSymlinkTree(path.join(staging, "store"), "store");
    if (!copiedTree.ok) throw new CarriedStoreInvalidError(copiedTree.reason);

    if (installedPlugins.length > 0 && manifest.assets !== undefined) {
      const assetsRel = manifest.assets.dir;
      const assetsChain = await assertNoSymlinkChain(staging, assetsRel.split("/"), "dir", {
        requireExist: true,
      });
      if (!assetsChain.ok) throw new CarriedStoreInvalidError(assetsChain.reason);
      const stagedAssetsDir = path.join(staging, ...assetsRel.split("/"));
      for (const pkgName of installedPlugins) {
        await fs.rm(path.join(stagedAssetsDir, "archives", pluginArchiveFilename(pkgName)), {
          force: true,
        });
        await fs.rm(path.join(stagedAssetsDir, "plugins", "node_modules", ...pkgName.split("/")), {
          recursive: true,
          force: true,
        });
      }
    }

    if (paired !== null) {
      const assetsRel = stagedManifest.assets!.dir;
      const stagedAssetsDir = path.join(staging, ...assetsRel.split("/"));
      if (manifest.assets !== undefined) {
        const assetsChain = await assertNoSymlinkChain(staging, assetsRel.split("/"), "dir", {
          requireExist: true,
        });
        if (!assetsChain.ok) throw new CarriedStoreInvalidError(assetsChain.reason);
      } else {
        await fs.mkdir(stagedAssetsDir, { recursive: true });
      }
      // Clear any pre-existing loose `plugins/app-plugins/` before materializing paired plugins.
      await fs.rm(path.join(stagedAssetsDir, ...APP_PLUGINS_PREFIX.split("/")), {
        recursive: true,
        force: true,
      });
      if (paired.mode === "archive") {
        const archivesDir = path.join(stagedAssetsDir, "archives");
        await fs.mkdir(archivesDir, { recursive: true });
        packAppPluginsTar(paired.dir, paired.rels, path.join(archivesDir, APP_PLUGINS_ARCHIVE));
        if (manifest.assets === undefined) {
          await fs.writeFile(path.join(stagedAssetsDir, ".materialized"), "app-plugins", {
            flush: true,
          });
        }
      } else {
        for (const rel of paired.rels) {
          const srcFile = path.join(paired.dir, ...rel.split("/"));
          const st = lstatSync(srcFile);
          if (st.isSymbolicLink() || !st.isFile()) {
            throw new CarriedStoreInvalidError(`invalid file in app-plugins: ${rel}`);
          }
          const dstFile = path.join(
            stagedAssetsDir,
            ...APP_PLUGINS_PREFIX.split("/"),
            ...rel.split("/"),
          );
          await fs.mkdir(path.dirname(dstFile), { recursive: true });
          await fs.copyFile(srcFile, dstFile);
          await fs.chmod(dstFile, (st.mode & 0o111) !== 0 ? 0o755 : 0o644);
        }
      }
    }

    // Validate the staged pointers and web archive before touching `<target>`.
    const stagedValid = await validateCarriedSelection(staging, stagedManifest, {
      checkWebArchive: true,
    });
    if (!stagedValid.ok) throw new CarriedStoreInvalidError(stagedValid.reason);

    const stagedFile = path.join(staging, "harness.json");
    if (!prepare) await fs.writeFile(stagedFile, JSON.stringify(stamped, null, 2), { flush: true });
    await fs.mkdir(path.join(resolvedTarget, "store", "carried"), { recursive: true });
    const destination = path.join(resolvedTarget, ...content.split("/"));
    const body = path.join(staging, "store");
    // POSIX rename can silently replace an empty directory. Never repair an image in a live Home.
    let existing = prepare && existsSync(destination);
    if (!existing) {
      try {
        await fs.rename(body, destination);
      } catch (err) {
        if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) {
          throw err;
        }
        existing = true;
      }
    }
    if (existing && prepare) {
      const assets = stagedManifest.assets?.dir.slice("store/".length);
      if ((await storeDigest(body, assets)) !== (await storeDigest(destination, assets))) {
        throw new CarriedStoreInvalidError("existing carried store differs from staged version");
      }
    } else if (existing) {
      const destStat = await fs.lstat(destination);
      if (destStat.isSymbolicLink() || !destStat.isDirectory()) {
        throw new CarriedStoreInvalidError(`target carried store path is invalid: ${destination}`);
      }
      // Symlinks inside an existing target namespace fail closed; non-symlink damage is repaired.
      const destAssetsDir =
        stamped.assets?.dir !== undefined
          ? path.join(resolvedTarget, ...stamped.assets.dir.split("/"))
          : null;
      const destTree = await assertNoSymlinkTree(destination, content, { assetsDir: destAssetsDir });
      if (!destTree.ok) throw new CarriedStoreInvalidError(destTree.reason);
      const destValid = await validateCarriedSelection(resolvedTarget, stamped, {
        checkWebArchive: true,
      });
      const destHasPlugins =
        paired === null ||
        (destAssetsDir !== null &&
          (paired.mode === "archive"
            ? listArchiveFiles(destAssetsDir).includes(APP_PLUGINS_ARCHIVE)
            : assetsHasAppPlugins(destAssetsDir, [])));
      if (!destValid.ok || !destHasPlugins) {
        const replaced = path.join(staging, "replaced");
        await fs.rename(destination, replaced);
        try {
          await fs.rename(path.join(staging, "store"), destination);
        } catch (swapErr) {
          await fs.rename(replaced, destination).catch(() => {});
          throw swapErr;
        }
      }
    }

    if (!prepare) {
      const harnessChain = await assertNoSymlinkChain(resolvedTarget, ["harness.json"], "file");
      if (!harnessChain.ok) throw new CarriedStoreInvalidError(harnessChain.reason);

      // Single atomic selection commit: return immediately with no post-commit revalidator.
      await fs.rename(stagedFile, path.join(resolvedTarget, "harness.json"));
    }
    return { source, manifest: stamped };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

export async function layCarriedStore(
  dir: string,
  target: string,
  options?: { activation?: string; dryRun?: boolean; appPluginsDir?: string | null },
): Promise<CarriedSource> {
  return (await materializeCarriedStore(dir, target, options)).source;
}

/** Computes the carried image id for `dir` paired with an explicit `appPluginsDir` (or null). */
export async function carriedImageIdForAppPlugins(
  dir: string,
  appPluginsDir: string | null,
): Promise<string> {
  return (await readCarriedStoreWithPaired(path.resolve(dir), appPluginsDir)).source.image;
}

/** Publish the staged harness privately, without changing the active selection. */
export async function prepareCarriedStore(
  dir: string,
  target: string,
  options: { appPluginsDir: string | null; resident: ResidentStamp; baseImage: string | null },
) {
  const { manifest } = await materializeCarriedStore(
    dir,
    target,
    { appPluginsDir: options.appPluginsDir },
    "prepare",
  );
  return publishPreparedSelection(target, manifest, options);
}

/** Publish the same private, single-use handoff for a fresh or an unchanged version. */
export async function publishPreparedSelection(
  target: string,
  manifest: Manifest,
  options: { resident: ResidentStamp; baseImage: string | null },
) {
  const resolvedTarget = path.resolve(target);
  const carriedChain = await assertNoSymlinkChain(resolvedTarget, ["store", "carried"], "dir", {
    requireExist: true,
  });
  if (!carriedChain.ok) throw new CarriedStoreInvalidError(carriedChain.reason);
  const selectionId = randomBytes(16).toString("hex");
  const file = preparedSelectionFile(resolvedTarget, selectionId);
  const tmp = `${file}.${process.pid}.tmp`;
  const record = { ...manifest, resident: options.resident, baseImage: options.baseImage };
  try {
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  return { selectionId, cleanup: () => fs.rm(file, { force: true }).catch(() => {}) };
}

function preparedSelectionFile(hmrDir: string, selectionId: string): string {
  return path.join(hmrDir, "store", "carried", `.prepared.${selectionId}.json`);
}

/**
 * Compare whole immutable versions on reuse. For hot admission compare only the host's
 * pointers and complete non-application asset set, in the namespace materialization uses.
 */
async function storeDigest(
  dir: string,
  assets: string | undefined,
  pointers?: readonly string[],
  shadowed?: ReturnType<typeof shadowedCarriedPluginAssets>,
): Promise<string> {
  const files: string[] = [];
  const tree = await assertNoSymlinkTree(dir, "store", {
    assetsDir: assets && path.join(dir, assets),
    files,
  });
  if (!tree.ok) throw new CarriedStoreInvalidError(tree.reason);
  const hash = createHash("sha256");
  for (const rel of files.sort()) {
    if (pointers && !pointers.includes(rel)) {
      if (!assets || !rel.startsWith(assets + "/")) continue;
      const asset = rel.slice(assets.length + 1);
      if (
        asset === `archives/${APP_PLUGINS_ARCHIVE}` ||
        (pointers.length === 3 && asset === ".materialized") ||
        asset.startsWith(APP_PLUGINS_PREFIX + "/") ||
        (shadowed && isShadowedCarriedPluginAsset(asset, shadowed))
      ) {
        continue;
      }
    }
    const bytes = await fs.readFile(path.join(dir, rel));
    hash.update(rel).update("\0").update(createHash("sha256").update(bytes).digest());
  }
  return hash.digest("hex");
}

/** Claim once, then prove the candidate against boot-time evidence, never the current install. */
export async function consumePreparedSelection(
  dataRoot: string,
  selectionId: string,
  resident: ResidentHostSnapshot | null,
): Promise<{ readonly manifest: Manifest; readonly baseImage: string | null }> {
  if (!SELECTION_ID_RE.test(selectionId)) {
    throw new CarriedStoreInvalidError("invalid prepared selection id");
  }
  if (resident === null) {
    throw new CarriedStoreInvalidError(
      "cannot activate local prepared selection: running server resident identity is unverified",
    );
  }

  const normalizedRoot = path.resolve(dataRoot);
  const hmrDir = path.join(normalizedRoot, "hmr");
  const file = preparedSelectionFile(hmrDir, selectionId);
  const ticketChain = await assertNoSymlinkChain(
    normalizedRoot,
    ["hmr", "store", "carried", path.basename(file)],
    "file",
    { requireExist: true },
  );
  if (!ticketChain.ok) {
    throw new CarriedStoreInvalidError(`prepared selection unavailable: ${ticketChain.reason}`);
  }
  // The Home owner serializes upgrades. Claim before validating so even a refusal consumes the id.
  const claim = `${file}.${randomBytes(16).toString("hex")}.tmp`;
  await fs.rename(file, claim);
  const raw = await fs.readFile(claim, "utf8").finally(() => fs.rm(claim, { force: true }));

  const {
    resident: stamped,
    baseImage,
    ...manifest
  } = parseCarriedManifest(raw) as Manifest & {
    resident?: unknown;
    baseImage?: unknown;
  };
  if (!isDeepStrictEqual(stamped, resident.stamp)) {
    throw new CarriedStoreInvalidError(
      "prepared selection resident identity does not match running server",
    );
  }
  if (baseImage !== null && (typeof baseImage !== "string" || !IMAGE_ID_RE.test(baseImage))) {
    throw new CarriedStoreInvalidError("prepared selection base image is missing or invalid");
  }
  const image = residentCarriedImageOf(manifest, resident);
  if (image === null) {
    throw new CarriedStoreInvalidError(
      "prepared selection provenance or host pointers do not match running server",
    );
  }
  const valid = await validateCarriedSelection(hmrDir, manifest, { checkWebArchive: true });
  if (!valid.ok) throw new CarriedStoreInvalidError(valid.reason);
  const imageDir = path.join(hmrDir, "store", "carried", image);
  const assets = manifest.assets?.dir.slice(`store/carried/${image}/`.length);
  if ((await storeDigest(imageDir, assets, resident.pointers)) !== resident.digest) {
    throw new CarriedStoreInvalidError(
      "prepared selection host content does not match running server",
    );
  }
  return { manifest, baseImage };
}

/**
 * Whether a carried store holds everything its record names: every pointer resolves
 * beneath the store, to an existing file or directory. `complete.ok` is the answer; when
 * it is false, `reason` says which pointer failed — the caller repairs by laying the
 * carried body again.
 */
export async function carriedStoreComplete(
  storeDir: string,
  pointers: string[],
): Promise<ValidationResult> {
  for (const rel of pointers) {
    if (rel.includes("\\") || rel.split("/").some((part) => part === "..")) {
      return { ok: false, reason: `invalid carried store pointer: store/${rel}` };
    }
    const at = path.join(storeDir, ...rel.split("/"));
    try {
      await fs.access(at);
    } catch {
      return { ok: false, reason: `the carried store lost ${rel}` };
    }
  }
  return { ok: true };
}

/** The pointers this manifest names, store-relative (the `store/` prefix kept). */
export function carriedStorePointers(manifest: Manifest): string[] {
  return [
    ...(manifest.platform?.bundle ? [manifest.platform.bundle] : []),
    ...(manifest.cli?.bundle ? [manifest.cli.bundle] : []),
    ...(manifest.web?.manifest ? [manifest.web.manifest] : []),
    ...(manifest.assets?.dir ? [manifest.assets.dir] : []),
  ];
}

function packAppPluginsTar(dir: string, rels: readonly string[], outFile: string): void {
  tar.createSync(
    {
      gzip: true,
      file: outFile,
      cwd: dir,
      portable: true,
      mtime: new Date(0),
      prefix: APP_PLUGINS_PREFIX,
      noDirRecurse: true,
    },
    // Prefix `./` for tar only so node-tar treats scoped `@pkg/...` paths literally
    // instead of parsing leading `@` as archive concatenation.
    rels.map((rel) => `./${rel}`),
  );
}

/** Validates and packs an `app-plugins/` directory into a deterministic `app-plugins.tgz`. */
export function packAppPluginsArchive(dir: string, outFile: string): void {
  const checked = checkAppPluginsDir(path.resolve(dir));
  if (checked === null) {
    throw new CarriedStoreInvalidError(`app-plugins directory is missing or invalid: ${dir}`);
  }
  const rels = collectAppPluginFiles(checked);
  if (rels.length === 0) {
    throw new CarriedStoreInvalidError(`app-plugins directory is empty: ${dir}`);
  }
  packAppPluginsTar(checked, rels, outFile);
}
