/** Discover, validate, and lay a carried harness store into a data root without re-encoding its artifacts. */
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  type Stats,
} from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import * as tar from "tar";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";

export interface CarriedSource {
  repo: string;
  revision: string;
  channel: "shipped-image";
  image: string;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

export interface CarriedAssetEntry {
  rel: string;
  bytes: Buffer;
  exec: boolean;
}

export type CarriedExportAppPluginsResult =
  { ok: true; assets: CarriedAssetEntry[] } | { ok: false; reason: string };

/** Thrown when a carried store or target storage path fails structural or symlink validation. */
export class CarriedStoreInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CarriedStoreInvalidError";
  }
}

const APP_PLUGINS_ARCHIVE = "app-plugins.tgz";
const APP_PLUGINS_ARCHIVE_REL = `archives/${APP_PLUGINS_ARCHIVE}`;
const APP_PLUGINS_PREFIX = "plugins/app-plugins";
const SYNTH_ASSETS_DIR = "store/assets/app-plugins";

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
    const dir = path.join(modules, "@prismshadow", "penguin-server", "dist", "hmr");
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
  options?: { skipUnpackedAssets?: boolean },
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
      // Unpacked asset archives (`.unpacked/`) are created at runtime from verified `.tgz`
      // archives and may contain package `.bin` symlinks; `.unpacked` itself was checked above.
      if (options?.skipUnpackedAssets && path.basename(abs) === ".unpacked") continue;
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
    path.resolve(
      storeDir,
      "..",
      "..",
      "node_modules",
      "@prismshadow",
      "penguin-server",
      "dist",
      "app-plugins",
    ),
  );
  if (installed !== null) return installed;
  return checkAppPluginsDir(path.resolve(storeDir, "..", "app-plugins"));
}

function listArchiveFiles(assetsDir: string): string[] {
  try {
    return readdirSync(path.join(assetsDir, "archives"))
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
function pairedAppPlugins(resolvedDir: string, manifest: Manifest): PairedAppPlugins | null {
  const appPluginsDir = appPluginsBesideStore(resolvedDir);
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

function computeCarriedImageId(text: string, paired: PairedAppPlugins | null): string {
  const hash = createHash("sha256").update(text);
  if (paired !== null) {
    hash.update("\0app-plugins\0").update(paired.mode).update("\0");
    for (const rel of paired.rels) {
      const abs = path.join(paired.dir, ...rel.split("/"));
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) {
        throw new CarriedStoreInvalidError(`linked path is not allowed in app-plugins: ${rel}`);
      }
      if (!st.isFile()) {
        throw new CarriedStoreInvalidError(`unsupported file type in app-plugins: ${rel}`);
      }
      const fileDigest = createHash("sha256").update(readFileSync(abs)).digest("hex");
      const exec = (st.mode & 0o111) !== 0 ? "1" : "0";
      hash.update(rel).update("\0").update(exec).update("\0").update(fileDigest).update("\0");
    }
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

async function readCarriedStoreWithPaired(resolvedDir: string): Promise<{
  text: string;
  manifest: Manifest;
  source: CarriedSource;
  paired: PairedAppPlugins | null;
}> {
  const text = await fs.readFile(path.join(resolvedDir, "harness.json"), "utf8");
  const manifest = parseCarriedManifest(text);
  const paired = pairedAppPlugins(resolvedDir, manifest);
  const image = computeCarriedImageId(text, paired);
  return {
    text,
    manifest,
    paired,
    source: {
      repo: manifest.source?.repo ?? "",
      revision: manifest.source?.revision ?? "",
      channel: "shipped-image",
      image,
    },
  };
}

function packAppPluginsArchive(appPluginsDir: string, rels: readonly string[]): Buffer {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "penguin-app-plugins-"));
  const out = path.join(tmpDir, APP_PLUGINS_ARCHIVE);
  try {
    tar.createSync(
      {
        gzip: true,
        file: out,
        cwd: appPluginsDir,
        portable: true,
        mtime: new Date(0),
        prefix: APP_PLUGINS_PREFIX,
        noDirRecurse: true,
      },
      // Prefix `./` for tar only so node-tar treats scoped `@pkg/...` paths literally
      // instead of parsing leading `@` as archive concatenation.
      rels.map((rel) => `./${rel}`),
    );
    return readFileSync(out);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

function matchesCarriedPointer(warmPtr: unknown, hostPtr: unknown, rawHash: string): boolean {
  if (hostPtr === undefined) return warmPtr === undefined;
  if (!isSafeStorePointer(warmPtr) || !isSafeStorePointer(hostPtr)) return false;
  const suffix = hostPtr.slice("store/".length);
  return warmPtr === `store/carried/${rawHash}/${suffix}` || warmPtr === hostPtr;
}

function safeRealHostStore(hostStore: string): boolean {
  const dirStat = lstatSync(hostStore, { throwIfNoEntry: false });
  if (dirStat === undefined || dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
  const manifestStat = lstatSync(path.join(hostStore, "harness.json"), { throwIfNoEntry: false });
  return manifestStat !== undefined && !manifestStat.isSymbolicLink() && manifestStat.isFile();
}

function hostAppPluginsForStrippedStore(
  hmrDir: string,
  manifest: Manifest,
  argv1: string | undefined,
): string | null {
  const direct = appPluginsBesideStore(path.resolve(hmrDir));
  if (direct !== null) return direct;

  const source = manifest.source as Partial<CarriedSource> | undefined;
  if (source?.channel !== "shipped-image" || typeof source.image !== "string" || !source.image) {
    return null;
  }

  const hostCandidates: string[] = [];
  const primary = carriedStore(argv1);
  if (primary !== null) hostCandidates.push(primary);
  if (argv1 && path.basename(path.dirname(argv1)) === "dist") {
    const libStore = path.resolve(path.dirname(argv1), "..", "..", "..", "..", "dist", "hmr");
    if (!hostCandidates.includes(libStore)) hostCandidates.push(libStore);
  }

  for (const hostStore of hostCandidates) {
    if (!safeRealHostStore(hostStore)) continue;
    let hostText: string;
    let hostManifest: Manifest;
    try {
      hostText = readFileSync(path.join(hostStore, "harness.json"), "utf8");
      hostManifest = parseCarriedManifest(hostText);
    } catch {
      continue;
    }
    const rawHash = createHash("sha256").update(hostText).digest("hex").slice(0, 16);
    if (rawHash !== source.image) continue;
    if (
      !matchesCarriedPointer(manifest.platform?.bundle, hostManifest.platform?.bundle, rawHash) ||
      !matchesCarriedPointer(manifest.cli?.bundle, hostManifest.cli?.bundle, rawHash) ||
      !matchesCarriedPointer(manifest.web?.manifest, hostManifest.web?.manifest, rawHash) ||
      !matchesCarriedPointer(manifest.assets?.dir, hostManifest.assets?.dir, rawHash)
    ) {
      continue;
    }
    const found = appPluginsBesideStore(hostStore);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Whether a `channel: "shipped-image"` store carries archive/plugin assets but omitted required
 * `app-plugins` (e.g. a pre-M5 warm Home laid before `app-plugins` were baked into carried
 * stores). Export/relay paths either supplement `app-plugins` from a hash- and pointer-matched
 * host store or fail closed when no trusted match exists.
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

/**
 * Resolves extra `app-plugins` entries to include at export boundaries (`packHmrState`,
 * `readPushedBuild`, `writePushedBuildFile`) without mutating the source Home.
 *
 * - Stores that already carry `app-plugins` (M5 Homes, relayed Homes, hot pushes) return
 *   `{ ok: true, assets: [] }`.
 * - Pre-M5 stripped carried Homes (`channel: "shipped-image"` without `app-plugins`) succeed
 *   only when matched cryptographically (`source.image` + store pointers) to this host's own
 *   non-symlinked carried store and validated `app-plugins/` directory; otherwise fail closed.
 */
export function resolveCarriedExportAppPlugins(
  hmrDir: string,
  assetsDir: string | null,
  manifest: unknown,
  argv1: string | undefined = process.argv[1],
): CarriedExportAppPluginsResult {
  if (
    assetsDir === null ||
    typeof manifest !== "object" ||
    manifest === null ||
    Array.isArray(manifest)
  ) {
    return { ok: true, assets: [] };
  }
  const archives = listArchiveFiles(assetsDir);
  if (assetsHasAppPlugins(assetsDir, archives)) return { ok: true, assets: [] };

  const stripped = isStrippedCarriedImage(manifest, assetsDir);
  let appPluginsDir: string | null;
  try {
    appPluginsDir = stripped
      ? hostAppPluginsForStrippedStore(hmrDir, manifest as Manifest, argv1)
      : appPluginsBesideStore(path.resolve(hmrDir));
  } catch (err) {
    return { ok: false, reason: errMsg(err) };
  }
  if (appPluginsDir === null) {
    if (!stripped) return { ok: true, assets: [] };
    return {
      ok: false,
      reason:
        "carried image is missing required app-plugins and does not match this host's installed store; re-lay or reinstall before replicating",
    };
  }

  let rels: string[];
  try {
    rels = collectAppPluginFiles(appPluginsDir);
  } catch (err) {
    return { ok: false, reason: errMsg(err) };
  }
  if (rels.length === 0) {
    return stripped
      ? { ok: false, reason: "paired app-plugins directory is empty" }
      : { ok: true, assets: [] };
  }

  if (archives.length === 0) {
    const existingLoose = lstatSync(path.join(assetsDir, ...APP_PLUGINS_PREFIX.split("/")), {
      throwIfNoEntry: false,
    });
    if (existingLoose !== undefined) {
      return {
        ok: false,
        reason: `carried image has incomplete or invalid ${APP_PLUGINS_PREFIX} directory`,
      };
    }
    try {
      const assets: CarriedAssetEntry[] = rels.map((rel) => {
        const abs = path.join(appPluginsDir, ...rel.split("/"));
        const st = lstatSync(abs);
        if (st.isSymbolicLink() || !st.isFile()) {
          throw new CarriedStoreInvalidError(`invalid file in app-plugins: ${rel}`);
        }
        return {
          rel: `${APP_PLUGINS_PREFIX}/${rel}`,
          bytes: readFileSync(abs),
          exec: (st.mode & 0o111) !== 0,
        };
      });
      return { ok: true, assets };
    } catch (err) {
      return { ok: false, reason: errMsg(err) };
    }
  }

  try {
    return {
      ok: true,
      assets: [
        {
          rel: APP_PLUGINS_ARCHIVE_REL,
          bytes: packAppPluginsArchive(appPluginsDir, rels),
          exec: false,
        },
      ],
    };
  } catch (err) {
    return { ok: false, reason: errMsg(err) };
  }
}

/**
 * Lightweight check (no archive packing) for whether a stripped pre-M5 carried Home matches
 * this host's own non-symlinked carried store with a valid non-empty `app-plugins/` directory.
 */
export function hasMatchedHostAppPlugins(
  hmrDir: string,
  assetsDir: string | null,
  manifest: unknown,
  argv1: string | undefined = process.argv[1],
): boolean {
  if (!isStrippedCarriedImage(manifest, assetsDir)) return false;
  try {
    const appPluginsDir = hostAppPluginsForStrippedStore(hmrDir, manifest as Manifest, argv1);
    if (appPluginsDir === null) return false;
    return collectAppPluginFiles(appPluginsDir).length > 0;
  } catch {
    return false;
  }
}

/**
 * Canonical content-addressed digest of a materialized assets directory — identical to
 * `HmrHost`'s `recordDigest` and `writePushedBuild`'s `digest` (sha1 over sorted
 * `rel + "\0" + sha256(bytes)`, skipping `.materialized`, `.manifest.json`, `.unpacked/`,
 * and `*.tmp` entries).
 */
function assetsContentDigest(assetsDir: string): string {
  const files: Record<string, string> = {};
  const walk = (absDir: string, relPrefix: string): void => {
    for (const name of readdirSync(absDir)) {
      if (name === ".materialized" || name === ".manifest.json" || name.endsWith(".tmp")) continue;
      if (relPrefix === "" && name === ".unpacked") continue;
      const abs = path.join(absDir, name);
      const rel = relPrefix ? `${relPrefix}/${name}` : name;
      const st = lstatSync(abs);
      if (st.isDirectory()) walk(abs, rel);
      else if (st.isFile()) {
        files[rel] = createHash("sha256").update(readFileSync(abs)).digest("hex");
      }
    }
  };
  walk(assetsDir, "");
  const hash = createHash("sha1");
  for (const rel of Object.keys(files).sort()) {
    hash.update(rel).update("\0").update(files[rel]!);
  }
  return hash.digest("hex").slice(0, 16);
}

/** Synchronous carried-store image id matching `readCarriedStore`, including paired `app-plugins/`. */
export function carriedStoreImageId(dir: string): string | null {
  try {
    const resolvedDir = path.resolve(dir);
    const text = readFileSync(path.join(resolvedDir, "harness.json"), "utf8");
    const manifest = parseCarriedManifest(text);
    return computeCarriedImageId(text, pairedAppPlugins(resolvedDir, manifest));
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
 * Copy into staging, materialize any paired `app-plugins/` omitted by `--skip-app-plugins`,
 * validate the actual staged contents (no symlinks, valid pointers and readable web archive),
 * move the immutable content into place (repairing non-symlink damage on `EEXIST`, failing
 * closed on symlinks), then atomically commit `harness.json`.
 */
export async function layCarriedStore(
  dir: string,
  target: string,
  options?: { activation?: string; dryRun?: boolean },
): Promise<CarriedSource> {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(target);

  const harnessSrc = await assertNoSymlinkChain(resolvedDir, ["harness.json"], "file", {
    requireExist: true,
  });
  if (!harnessSrc.ok) throw new CarriedStoreInvalidError(harnessSrc.reason);
  const storeSrc = await assertNoSymlinkChain(resolvedDir, ["store"], "dir", {
    requireExist: true,
  });
  if (!storeSrc.ok) throw new CarriedStoreInvalidError(storeSrc.reason);

  const { manifest, source, paired } = await readCarriedStoreWithPaired(resolvedDir);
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
  let stagedManifest: Manifest =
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
    return source;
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
        tar.createSync(
          {
            gzip: true,
            file: path.join(archivesDir, APP_PLUGINS_ARCHIVE),
            cwd: paired.dir,
            portable: true,
            mtime: new Date(0),
            prefix: APP_PLUGINS_PREFIX,
            noDirRecurse: true,
          },
          // Prefix `./` for tar only so node-tar treats scoped `@pkg/...` paths literally
          // instead of parsing leading `@` as archive concatenation.
          paired.rels.map((rel) => `./${rel}`),
        );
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
      // Content-address the staged assets directory identically to HmrHost / writePushedBuild so
      // Setting-only changes always move `assets.dir` and match across carried and hot-pushed hosts.
      const canonicalSha = assetsContentDigest(stagedAssetsDir);
      await fs.writeFile(path.join(stagedAssetsDir, ".materialized"), canonicalSha, {
        flush: true,
      });
      const canonicalAssetsRel = `store/assets/${canonicalSha}`;
      if (canonicalAssetsRel !== assetsRel) {
        const canonicalAssetsAbs = path.join(staging, ...canonicalAssetsRel.split("/"));
        await fs.mkdir(path.dirname(canonicalAssetsAbs), { recursive: true });
        await fs.rm(canonicalAssetsAbs, { recursive: true, force: true });
        await fs.rename(stagedAssetsDir, canonicalAssetsAbs);
        stagedManifest = {
          ...stagedManifest,
          assets: { ...stagedManifest.assets!, dir: canonicalAssetsRel },
        };
        stamped.assets = {
          ...stamped.assets!,
          dir: `${content}/${canonicalAssetsRel.slice("store/".length)}`,
        };
      }
    }

    // Validate the staged pointers and web archive before touching `<target>`.
    const stagedValid = await validateCarriedSelection(staging, stagedManifest, {
      checkWebArchive: true,
    });
    if (!stagedValid.ok) throw new CarriedStoreInvalidError(stagedValid.reason);

    await fs.writeFile(path.join(staging, "harness.json"), JSON.stringify(stamped, null, 2), {
      flush: true,
    });
    await fs.mkdir(path.join(resolvedTarget, "store", "carried"), { recursive: true });
    const destination = path.join(resolvedTarget, ...content.split("/"));
    try {
      await fs.rename(path.join(staging, "store"), destination);
    } catch (err) {
      // EPERM is what Windows reports for a directory rename onto an existing one;
      // EEXIST/ENOTEMPTY is the POSIX answer. Both mean "already there".
      if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) {
        throw err;
      }
      const destStat = await fs.lstat(destination);
      if (destStat.isSymbolicLink() || !destStat.isDirectory()) {
        throw new CarriedStoreInvalidError(`target carried store path is invalid: ${destination}`);
      }
      // Symlinks inside an existing target namespace fail closed; non-symlink damage is repaired.
      const destTree = await assertNoSymlinkTree(destination, content, {
        skipUnpackedAssets: true,
      });
      if (!destTree.ok) throw new CarriedStoreInvalidError(destTree.reason);
      const destValid = await validateCarriedSelection(resolvedTarget, stamped, {
        checkWebArchive: true,
      });
      const destAssetsDir =
        stamped.assets?.dir !== undefined
          ? path.join(resolvedTarget, ...stamped.assets.dir.split("/"))
          : null;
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

    const harnessChain = await assertNoSymlinkChain(resolvedTarget, ["harness.json"], "file");
    if (!harnessChain.ok) throw new CarriedStoreInvalidError(harnessChain.reason);

    // Single atomic selection commit: return immediately with no post-commit revalidator.
    await fs.rename(path.join(staging, "harness.json"), path.join(resolvedTarget, "harness.json"));
    return source;
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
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
