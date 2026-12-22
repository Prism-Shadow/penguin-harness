/**
 * Shared pinned-release staging and manifest validation for supported POSIX targets
 * (`linux-{x64,arm64}`, `darwin-{x64,arm64}`), Node-only with no Harness DI.
 * Owned by `@prismshadow/penguin-library-bootstrap` for both the standalone installer
 * (`scripts/runtime/installer.ts`) and `penguin update`.
 *
 * Package roles (`runtime`, `library`, `plugin`) are always standard npm `package/` tarballs
 * installed through the single package-admission owner (`installPackageTarballToDirectory` in
 * `./tarball.js`), without mutable plugin-prefix side effects:
 * - `runtime` and `plugin` use ordinary whole-package admission (`admissionMode: "package"`).
 * - `library` (trusted first-party application libraries) uses `admissionMode: "entry-closure"`.
 * Non-package release layouts (`host`, `web`, `asset`) extract through `extractTarballToDirectory`
 * confined to their role roots.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  assertNoSymlinkChain,
  carriedImageIdForAppPlugins,
  hashAppPluginFiles,
  inspectCarriedSelection,
  prepareCarriedStore,
  publishPreparedSelection,
  readAppPluginFiles,
  readResidentStamp,
  validateCarriedSelection,
  type AppPluginFileEntry,
} from "./carried-store.js";
import {
  isSupportedTarget,
  manifestHotGuardReason,
  parseManifest,
  residentStampForManifest,
  type Manifest,
  type ManifestEntry,
  type ManifestTarget,
} from "./manifest.js";
import {
  createCollisionTracker,
  extractTarballToDirectory,
  installPackageTarballToDirectory,
  TarballError,
  type PathCollisionTracker,
} from "./tarball.js";

type Registry = { baseUrl: string; allowLoopbackHttp: boolean };

export interface BootstrapOptions {
  expectedRuntime?: { version: string; integrity: string };
}

export interface BootstrapResult {
  version: string;
  target: ManifestTarget;
  main: string;
  hostVersion: string;
  penguinDir: string;
}

const APP_PLUGIN_DIR = "lib/node_modules/@prismshadow/penguin-server/dist/app-plugins";
const PLUGINS_DIR = "lib/plugins";
const PLUGINS_NM_DIR = `${PLUGINS_DIR}/node_modules`;
const OFFLINE_PLUGINS_DIR = `${PLUGINS_DIR}/offline`;
const CARRIED_HMR_DIR = "lib/dist/hmr";
const PACKAGE_MANIFEST = "package-manifest.json";
const LIBRARY_INTEGRITY_FIELD = "penguinLibraryIntegrity";
const INTEGRITY_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const STAGED_TOP_DIRS = new Set(["bin", "lib", "node", "web"]);
const STAGEABLE_TARGETS: ReadonlySet<ManifestTarget> = new Set([
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
]);
const RUNTIME_REQUIRED_FILES = ["bin/node", "package.json"] as const;
const HOST_REQUIRED_FILES = ["bin/penguin", "lib/package.json", "lib/dist/penguin.js"] as const;
const LAYOUT_ROOTS: Record<"host" | "web" | "asset", readonly string[]> = {
  host: ["bin", "lib"],
  web: ["web"],
  asset: [OFFLINE_PLUGINS_DIR, CARRIED_HMR_DIR],
};
const MAX_REDIRECTS = 5;
const MAX_SYMLINK_HOPS = 40;
let partSeq = 0;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isLoopback = (h: string): boolean =>
  h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const foldPath = (p: string): string => p.normalize("NFC").toLowerCase();

function currentStageTarget(): ManifestTarget {
  const localTarget = `${process.platform}-${process.arch}`;
  if (!isSupportedTarget(localTarget) || !STAGEABLE_TARGETS.has(localTarget)) {
    throw new Error(
      `unsupported local staging platform: ${localTarget} (supported: ${[...STAGEABLE_TARGETS].join(", ")})`,
    );
  }
  return localTarget;
}

function isSameOrInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

async function resolvePhysicalPath(targetPath: string, depth = 0): Promise<string> {
  if (depth > MAX_SYMLINK_HOPS) throw new Error(`too many symlink levels: ${targetPath}`);
  const abs = path.resolve(targetPath);
  try {
    return await fsp.realpath(abs);
  } catch (err) {
    if (errCode(err) !== "ENOENT") throw err;
  }
  if ((await lstatOrNull(abs))?.isSymbolicLink()) {
    return resolvePhysicalPath(path.resolve(path.dirname(abs), await fsp.readlink(abs)), depth + 1);
  }
  const parent = path.dirname(abs);
  return parent === abs
    ? abs
    : path.join(await resolvePhysicalPath(parent, depth), path.basename(abs));
}

async function assertPhysicallyDisjoint(stagePath: string, cachePath: string): Promise<void> {
  const [realStage, realCache] = await Promise.all([
    resolvePhysicalPath(stagePath),
    resolvePhysicalPath(cachePath),
  ]);
  const [stageSt, cacheSt] = await Promise.all([lstatOrNull(realStage), lstatOrNull(realCache)]);
  if (
    isSameOrInside(realStage, realCache) ||
    isSameOrInside(realCache, realStage) ||
    (stageSt && cacheSt && stageSt.dev === cacheSt.dev && stageSt.ino === cacheSt.ino)
  ) {
    throw new Error("STAGE_DIR and CACHE_DIR must be physically disjoint");
  }
}

async function lstatOrNull(targetPath: string, allowNotDir = false): Promise<fs.Stats | null> {
  try {
    return await fsp.lstat(targetPath);
  } catch (err) {
    const code = errCode(err);
    if (code === "ENOENT" || (allowNotDir && code === "ENOTDIR")) return null;
    throw err;
  }
}

function isAllowedUrl(url: URL, allowLoopbackHttp: boolean): boolean {
  if (url.username || url.password) return false;
  return (
    url.protocol === "https:" ||
    (allowLoopbackHttp && url.protocol === "http:" && isLoopback(url.hostname))
  );
}

function validateRegistryBase(raw: string): Registry {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`invalid REGISTRY_BASE URL: ${raw}`);
  }
  const allowLoopbackHttp = url.protocol === "http:" && isLoopback(url.hostname);
  if (!isAllowedUrl(url, allowLoopbackHttp) || url.search || url.hash) {
    throw new Error(
      `REGISTRY_BASE must be https:// (or loopback http://) without credentials or query: ${raw}`,
    );
  }
  return { baseUrl: url.toString().replace(/\/+$/, ""), allowLoopbackHttp };
}

async function sha512OfFile(filePath: string): Promise<string> {
  const hash = createHash("sha512");
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return `sha512-${hash.digest("base64")}`;
}

async function fetchBlobResponse(
  initialUrl: string,
  allowLoopbackHttp: boolean,
): Promise<Response> {
  let current = initialUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const u = new URL(current);
    if (!isAllowedUrl(u, allowLoopbackHttp)) {
      throw new Error(`refused non-HTTPS redirect target: ${current}`);
    }
    const res = await fetch(current, { redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      if (u.protocol === "http:") {
        throw new Error(`refused HTTP redirect (${res.status}) for loopback URL: ${current}`);
      }
      const loc = res.headers.get("location");
      if (!loc) throw new Error(`redirect (${res.status}) without Location for ${current}`);
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error(`too many redirects fetching ${initialUrl}`);
}

async function ensureVerifiedBlob(
  entry: ManifestEntry,
  registry: Registry,
  cacheDir: string,
): Promise<string> {
  const cachePath = path.join(cacheDir, `sha512-${entry.blobKey}.tgz`);
  const st = await lstatOrNull(cachePath);
  if (st) {
    if (st.isFile() && (await sha512OfFile(cachePath)) === entry.integrity) return cachePath;
    await fsp.rm(cachePath, { recursive: true, force: true });
  }

  const partPath = path.join(cacheDir, `sha512-${entry.blobKey}.part.${process.pid}.${++partSeq}`);
  try {
    const url = `${registry.baseUrl}/blob/v1/sha512:${entry.blobKey}`;
    const res = await fetchBlobResponse(url, registry.allowLoopbackHttp);
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`failed to fetch ${entry.name}@${entry.version} (HTTP ${res.status})`);
    }
    const hash = createHash("sha512");
    const tap = new Transform({
      transform(chunk, _enc, cb) {
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      tap,
      fs.createWriteStream(partPath, { flags: "wx", mode: 0o644 }),
    );
    if (`sha512-${hash.digest("base64")}` !== entry.integrity) {
      throw new Error(`SHA-512 mismatch for ${entry.name}@${entry.version}`);
    }
    await fsp.rename(partPath, cachePath);
    return cachePath;
  } catch (err) {
    await fsp.rm(partPath, { force: true }).catch(() => {});
    throw err;
  }
}

function makePackageManifestSkipper(expectedTarget: string, owner: string) {
  let seen = false;
  return async (
    relPath: string,
    kind: "dir" | "file" | "symlink",
    entry: { size?: number | undefined; body: AsyncIterable<Uint8Array> },
  ): Promise<boolean> => {
    if (relPath !== PACKAGE_MANIFEST) return false;
    if (seen) {
      throw new TarballError(
        `tarball collision: duplicate penguin/${PACKAGE_MANIFEST} in ${owner}`,
      );
    }
    seen = true;
    if (kind !== "file") {
      throw new TarballError(
        `${owner}: penguin/${PACKAGE_MANIFEST} must be a top-level regular file`,
      );
    }
    if ((entry.size ?? 0) > 65536) {
      throw new TarballError(`${owner}: penguin/${PACKAGE_MANIFEST} too large`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of entry.body) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if ((total += buf.length) > 65536) {
        throw new TarballError(`${owner}: ${PACKAGE_MANIFEST} too large`);
      }
      chunks.push(buf);
    }
    let meta: unknown;
    try {
      meta = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (err) {
      throw new TarballError(`${owner}: invalid ${PACKAGE_MANIFEST}: ${errMsg(err)}`);
    }
    if (!isObj(meta) || meta.schemaVersion !== 1 || meta.target !== expectedTarget) {
      throw new TarballError(`${owner}: ${PACKAGE_MANIFEST} metadata mismatch`);
    }
    return true;
  };
}

function assertOwnedRegularFiles(
  tracker: PathCollisionTracker,
  rootLabel: string,
  expectedOwner: string,
  relPaths: readonly string[],
): void {
  for (const relPath of relPaths) {
    const rec = tracker.get(relPath);
    if (!rec) {
      throw new Error(
        `${expectedOwner} did not provide required regular file ${rootLabel}/${relPath}`,
      );
    }
    if (rec.owner !== expectedOwner) {
      throw new Error(
        `${rootLabel}/${relPath} must be provided by ${expectedOwner}, got ${rec.owner}`,
      );
    }
    if (rec.kind !== "file" || rec.relPath !== relPath) {
      throw new Error(`${rootLabel}/${relPath} must be an exact-case regular file`);
    }
  }
}

async function assertStagedPath(
  targetPath: string,
  kind: "dir" | "file" | "exec",
  label: string,
): Promise<void> {
  const st = await lstatOrNull(targetPath, true);
  if (!st) throw new Error(`staged layout missing ${label}`);
  if (kind === "dir" && !st.isDirectory()) throw new Error(`${label} must be a directory`);
  if (kind !== "dir" && !st.isFile()) throw new Error(`${label} must be a regular file`);
  if (kind === "exec" && (st.mode & 0o111) === 0) throw new Error(`${label} is not executable`);
}

async function readStagedJsonObject(
  filePath: string,
  label: string,
): Promise<Record<string, unknown>> {
  await assertStagedPath(filePath, "file", label);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fsp.readFile(filePath, "utf8"));
  } catch (err) {
    throw new Error(`${label} has invalid JSON: ${errMsg(err)}`);
  }
  if (!isObj(parsed)) throw new Error(`${label} must be a JSON object`);
  return parsed;
}

interface LibraryIntegrityRecord {
  integrity: string;
  filesSha256: string;
}

function manifestLibraryEntries(manifest: Manifest): Map<string, ManifestEntry> {
  const map = new Map<string, ManifestEntry>();
  for (const entry of manifest.nonRuntime) {
    if (entry.role === "library") map.set(entry.name, entry);
  }
  return map;
}

function parseRecordedLibraryIntegrities(
  containerPkg: Record<string, unknown>,
  label: string,
): Map<string, LibraryIntegrityRecord> {
  const raw = containerPkg[LIBRARY_INTEGRITY_FIELD];
  if (raw === undefined) return new Map();
  if (!isObj(raw)) {
    throw new Error(`${label} ${LIBRARY_INTEGRITY_FIELD} must be an object`);
  }
  const map = new Map<string, LibraryIntegrityRecord>();
  for (const [name, rec] of Object.entries(raw)) {
    if (
      !isObj(rec) ||
      typeof rec.integrity !== "string" ||
      !INTEGRITY_RE.test(rec.integrity) ||
      typeof rec.filesSha256 !== "string" ||
      !SHA256_HEX_RE.test(rec.filesSha256)
    ) {
      throw new Error(`${label} has invalid ${LIBRARY_INTEGRITY_FIELD} record for ${name}`);
    }
    map.set(name, { integrity: rec.integrity, filesSha256: rec.filesSha256 });
  }
  return map;
}

async function writeVerifiedLibraryEntries(
  entries: readonly AppPluginFileEntry[],
  destDir: string,
  relBase: string,
  tracker: PathCollisionTracker,
): Promise<void> {
  if (tracker.addDir(relBase, "active-home") !== null) {
    throw new Error(`tarball collision: penguin/${relBase} already exists`);
  }
  await fsp.mkdir(destDir, { recursive: true, mode: 0o755 });
  for (const { rel, bytes, exec } of entries) {
    const trackedRel = `${relBase}/${rel}`;
    if (tracker.addLeaf(trackedRel, "file", "active-home") !== null) {
      throw new Error(`tarball collision: penguin/${trackedRel}`);
    }
    const destAbs = path.join(destDir, ...rel.split("/"));
    await fsp.mkdir(path.dirname(destAbs), { recursive: true, mode: 0o755 });
    await fsp.writeFile(destAbs, bytes, { mode: exec ? 0o755 : 0o644, flag: "wx" });
  }
}

/**
 * Installs one verified stock npm tarball (`role: "library"` or `role: "plugin"`) via the single
 * package-admission owner. Only `role: "library"` uses `"entry-closure"` admission; ordinary
 * `role: "plugin"` packages retain whole-package `"package"` admission.
 */
async function installStagedPackageTarball(opts: {
  filePath: string;
  penguinRoot: string;
  entry: ManifestEntry;
  expectedOs: string;
  expectedArch: string;
  tracker: PathCollisionTracker;
}): Promise<void> {
  const { filePath, penguinRoot, entry, expectedOs, expectedArch, tracker } = opts;
  const relDest =
    entry.role === "library"
      ? `${APP_PLUGIN_DIR}/${entry.name}`
      : `${PLUGINS_NM_DIR}/${entry.name}`;
  const destDir = path.join(penguinRoot, ...relDest.split("/"));
  const owner = `${entry.name}@${entry.version}`;
  if ((await lstatOrNull(destDir, true)) !== null || tracker.addDir(relDest, owner) !== null) {
    throw new Error(`tarball collision: penguin/${relDest} already exists`);
  }
  const installed = await installPackageTarballToDirectory(filePath, destDir, entry.name, {
    expectedVersion: entry.version,
    platform: expectedOs,
    arch: expectedArch,
    expectedTop: "package",
    symlinks: "preserve",
    requireGzip: true,
    ...(entry.role === "library" ? { admissionMode: "entry-closure" as const } : {}),
  });
  for (const rel of installed.files) {
    if (tracker.addLeaf(`${relDest}/${rel}`, "file", owner) !== null) {
      throw new Error(`tarball collision: penguin/${relDest}/${rel} in ${owner}`);
    }
  }
  for (const rel of installed.symlinks) {
    if (tracker.addLeaf(`${relDest}/${rel}`, "symlink", owner) !== null) {
      throw new Error(`tarball collision: penguin/${relDest}/${rel} in ${owner}`);
    }
  }
}

/**
 * Ensures `penguin/lib/plugins/package.json` accurately declares every staged `role: "plugin"`
 * package so `library/plugin`s loader discovers them from the installations builtin prefix.
 */
async function finalizeDeployedPlugins(
  penguinRoot: string,
  pluginEntries: ReadonlyMap<string, ManifestEntry>,
  tracker: PathCollisionTracker,
): Promise<void> {
  if (pluginEntries.size === 0) return;
  const manifestRel = `${PLUGINS_DIR}/package.json`;
  const manifestAbs = path.join(penguinRoot, ...manifestRel.split("/"));
  const existing = tracker.get(manifestRel);
  if (existing === undefined) {
    const dependencies = Object.fromEntries(
      [...pluginEntries.values()]
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((e) => [e.name, e.version]),
    );
    if (tracker.addLeaf(manifestRel, "file", "bootstrap-plugins") !== null) {
      throw new Error(`tarball collision: penguin/${manifestRel} already exists`);
    }
    await fsp.mkdir(path.dirname(manifestAbs), { recursive: true, mode: 0o755 });
    await fsp.writeFile(
      manifestAbs,
      `${JSON.stringify(
        { name: "penguin-builtin-plugins", private: true, version: "0.0.0", dependencies },
        null,
        2,
      )}\n`,
      { mode: 0o644, flag: "wx" },
    );
    return;
  }
  const pkg = await readStagedJsonObject(manifestAbs, `penguin/${manifestRel}`);
  if (!isObj(pkg.dependencies)) {
    throw new Error(`penguin/${manifestRel} must declare a dependencies object`);
  }
  for (const [name, entry] of pluginEntries) {
    if (pkg.dependencies[name] !== entry.version) {
      throw new Error(
        `penguin/${manifestRel} version mismatch for ${name}: expected ${entry.version}, ` +
          `got ${JSON.stringify(pkg.dependencies[name])}`,
      );
    }
  }
}

async function validateDeployedAppPlugins(
  penguinRoot: string,
  relDir: string,
  expectedEntries: ReadonlyMap<string, ManifestEntry>,
): Promise<void> {
  let dirAbs = penguinRoot;
  const walked: string[] = [];
  for (const seg of relDir.split("/")) {
    dirAbs = path.join(dirAbs, seg);
    walked.push(seg);
    await assertStagedPath(dirAbs, "dir", `penguin/${walked.join("/")}`);
  }

  const containerLabel = `penguin/${relDir}/package.json`;
  const containerPkg = await readStagedJsonObject(
    path.join(dirAbs, "package.json"),
    containerLabel,
  );
  if (!isObj(containerPkg.dependencies)) {
    throw new Error(`${containerLabel} must declare a dependencies object`);
  }
  const depEntries = Object.entries(containerPkg.dependencies);
  if (depEntries.length !== expectedEntries.size) {
    throw new Error(
      `${containerLabel} dependency count (${depEntries.length}) does not match ` +
        `manifest role=library count (${expectedEntries.size})`,
    );
  }
  let containerVersionDiffers = false;
  for (const [name, version] of depEntries) {
    const expected = expectedEntries.get(name);
    if (expected === undefined) {
      throw new Error(`${containerLabel} declares unexpected library ${name}`);
    }
    if (typeof version !== "string" || !version) {
      throw new Error(`${containerLabel} invalid version for ${name}: ${JSON.stringify(version)}`);
    }
    if (version !== expected.version) containerVersionDiffers = true;
  }

  const onDisk = new Map<string, string>();
  for (const item of await fsp.readdir(dirAbs)) {
    if (item === "package.json") continue;
    if (item === "node_modules") throw new Error(`penguin/${relDir} must not contain node_modules`);
    const childAbs = path.join(dirAbs, item);
    await assertStagedPath(childAbs, "dir", `penguin/${relDir}/${item}`);
    const pkgs: Array<[string, string]> = item.startsWith("@")
      ? (await fsp.readdir(childAbs)).map((s) => [`${item}/${s}`, path.join(childAbs, s)])
      : [[item, childAbs]];
    if (pkgs.length === 0) throw new Error(`penguin/${relDir}/${item} is empty`);
    for (const [pkgName, pkgAbs] of pkgs) {
      if (pkgAbs !== childAbs) {
        await assertStagedPath(pkgAbs, "dir", `penguin/${relDir}/${pkgName}`);
      }
      if (!expectedEntries.has(pkgName)) {
        throw new Error(`undeclared staged library ${pkgName} in penguin/${relDir}`);
      }
      onDisk.set(pkgName, pkgAbs);
    }
  }

  const nextIntegrities: Record<string, LibraryIntegrityRecord> = {};
  for (const name of [...expectedEntries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const entry = expectedEntries.get(name)!;
    const pkgAbs = onDisk.get(name);
    if (!pkgAbs) throw new Error(`missing staged library ${name} in penguin/${relDir}`);
    const pkgLabel = `penguin/${relDir}/${name}/package.json`;
    const pkg = await readStagedJsonObject(path.join(pkgAbs, "package.json"), pkgLabel);
    if (pkg.name !== name) {
      throw new Error(
        `${pkgLabel} name mismatch: expected ${name}, got ${JSON.stringify(pkg.name)}`,
      );
    }
    if (pkg.version !== entry.version) {
      throw new Error(
        `${pkgLabel} version mismatch: expected ${entry.version}, ` +
          `got ${JSON.stringify(pkg.version)}`,
      );
    }
    nextIntegrities[name] = {
      integrity: entry.integrity,
      filesSha256: hashAppPluginFiles(readAppPluginFiles(pkgAbs)),
    };
  }

  const existingIntegrities = containerPkg[LIBRARY_INTEGRITY_FIELD];
  if (
    containerVersionDiffers ||
    JSON.stringify(existingIntegrities) !== JSON.stringify(nextIntegrities)
  ) {
    const derivedDeps = Object.fromEntries(
      depEntries.map(([name]) => [name, expectedEntries.get(name)!.version]),
    );
    await fsp.writeFile(
      path.join(dirAbs, "package.json"),
      `${JSON.stringify(
        { ...containerPkg, dependencies: derivedDeps, [LIBRARY_INTEGRITY_FIELD]: nextIntegrities },
        null,
        2,
      )}\n`,
      { mode: 0o644 },
    );
  }
}

function validateRuntimeMetadata(pkg: Record<string, unknown>, manifest: Manifest): void {
  const single = (v: unknown, want: string) => Array.isArray(v) && v.length === 1 && v[0] === want;
  const meta = isObj(pkg.penguin) ? pkg.penguin : null;
  const [expectedOs, expectedArch] = manifest.target.split("-") as [string, string];

  if (
    pkg.name !== manifest.runtime.name ||
    !meta ||
    meta.kind !== "runtime" ||
    meta.runtime !== "node" ||
    (meta.executable !== undefined &&
      meta.executable !== "bin/node" &&
      meta.executable !== "./bin/node") ||
    !single(pkg.os, expectedOs) ||
    (pkg.cpu !== undefined && !single(pkg.cpu, expectedArch)) ||
    (meta.os !== undefined && !single(meta.os, expectedOs)) ||
    !single(meta.arch, expectedArch)
  ) {
    throw new Error("runtime package.json metadata mismatch");
  }
}

async function verifyStagedIdentities(penguinRoot: string, manifest: Manifest): Promise<void> {
  const libPkg = await readStagedJsonObject(
    path.join(penguinRoot, "lib", "package.json"),
    "penguin/lib/package.json",
  );
  if (libPkg.version !== manifest.host.version) {
    throw new Error(
      `staged host version mismatch: manifest host row pins ${manifest.host.version}, ` +
        `penguin/lib/package.json has ${JSON.stringify(libPkg.version)}`,
    );
  }

  if (manifest.libraries.size === 0) {
    if (await lstatOrNull(path.join(penguinRoot, ...APP_PLUGIN_DIR.split("/")), true)) {
      throw new Error(
        `staged layout contains penguin/${APP_PLUGIN_DIR} without matching role=library manifest rows`,
      );
    }
    return;
  }
  await validateDeployedAppPlugins(penguinRoot, APP_PLUGIN_DIR, manifestLibraryEntries(manifest));
}

/** Stages a pinned PenguinHarness release into an empty `stageDir/penguin/{bin,lib,web,node}`. */
export async function bootstrap(
  manifestFile: string,
  registryBase: string,
  stageDir: string,
  cacheDir: string,
  options?: BootstrapOptions,
): Promise<BootstrapResult> {
  if (!manifestFile || !registryBase || !stageDir || !cacheDir) {
    throw new Error("MANIFEST_FILE, REGISTRY_BASE, STAGE_DIR, and CACHE_DIR are required");
  }
  const localTarget = currentStageTarget();
  const registry = validateRegistryBase(registryBase);
  const absStage = path.resolve(stageDir);
  const absCache = path.resolve(cacheDir);
  await assertPhysicallyDisjoint(absStage, absCache);
  const stageStat = await lstatOrNull(absStage);
  if (stageStat && (!stageStat.isDirectory() || (await fsp.readdir(absStage)).length > 0)) {
    throw new Error(`STAGE_DIR must be an empty directory: ${absStage}`);
  }

  const manifest = parseManifest(await fsp.readFile(path.resolve(manifestFile)), {
    expectedTarget: localTarget,
  });
  if (options?.expectedRuntime) {
    const { version, integrity } = options.expectedRuntime;
    if (manifest.runtime.version !== version || manifest.runtime.integrity !== integrity) {
      throw new Error(
        `manifest runtime pin (${manifest.runtime.version} ${manifest.runtime.integrity}) ` +
          `does not match bootstrap runtime pin (${version} ${integrity})`,
      );
    }
  }
  await fsp.mkdir(absCache, { recursive: true });
  await assertPhysicallyDisjoint(absStage, absCache);
  const runtimeFile = await ensureVerifiedBlob(manifest.runtime, registry, absCache);
  const nonRuntimeFiles: Array<{ entry: ManifestEntry; filePath: string }> = [];
  for (const entry of manifest.nonRuntime) {
    nonRuntimeFiles.push({ entry, filePath: await ensureVerifiedBlob(entry, registry, absCache) });
  }

  let createdStageDir = false;
  let createdPenguinRoot = false;
  const penguinRoot = path.join(absStage, "penguin");
  const nodeRoot = path.join(penguinRoot, "node");
  const [expectedOs, expectedArch] = manifest.target.split("-") as [string, string];
  try {
    if (!stageStat) {
      await fsp.mkdir(path.dirname(absStage), { recursive: true, mode: 0o755 });
      await fsp.mkdir(absStage, { mode: 0o755 });
      createdStageDir = true;
    } else if ((await fsp.readdir(absStage)).length > 0) {
      throw new Error(`STAGE_DIR must be an empty directory: ${absStage}`);
    }
    await assertPhysicallyDisjoint(absStage, absCache);
    await fsp.mkdir(penguinRoot, { mode: 0o755 });
    createdPenguinRoot = true;

    const runtimeOwner = `${manifest.runtime.name}@${manifest.runtime.version}`;
    const runtimeInstalled = await installPackageTarballToDirectory(
      runtimeFile,
      nodeRoot,
      manifest.runtime.name,
      {
        expectedVersion: manifest.runtime.version,
        platform: expectedOs,
        arch: expectedArch,
        expectedTop: "package",
        symlinks: "preserve",
        requireGzip: true,
      },
    );
    const runtimeFiles = new Set(runtimeInstalled.files);
    for (const reqFile of RUNTIME_REQUIRED_FILES) {
      if (!runtimeFiles.has(reqFile)) {
        throw new Error(
          `${runtimeOwner} did not provide required regular file penguin/node/${reqFile}`,
        );
      }
    }
    validateRuntimeMetadata(runtimeInstalled.manifest, manifest);

    const hostOwner = `${manifest.host.name}@${manifest.host.version}`;
    const tracker = createCollisionTracker(true);
    const regularOnly = new Set<string>(HOST_REQUIRED_FILES.map(foldPath));
    const pluginEntries = new Map<string, ManifestEntry>();
    for (const { entry, filePath } of nonRuntimeFiles) {
      const owner = `${entry.name}@${entry.version}`;
      if (entry.role === "library" || entry.role === "plugin") {
        await installStagedPackageTarball({
          filePath,
          penguinRoot,
          entry,
          expectedOs,
          expectedArch,
          tracker,
        });
        if (entry.role === "plugin") pluginEntries.set(entry.name, entry);
        continue;
      }
      if (entry.role === "runtime") {
        throw new Error("runtime entry cannot be extracted into penguin/");
      }
      await extractTarballToDirectory(filePath, penguinRoot, {
        expectedTop: "penguin",
        symlinks: "preserve",
        allowedRoots: LAYOUT_ROOTS[entry.role],
        collisions: tracker,
        owner,
        requireGzip: true,
        regularOnly,
        skipEntry: makePackageManifestSkipper(manifest.target, owner),
      });
    }

    assertOwnedRegularFiles(tracker, "penguin", hostOwner, HOST_REQUIRED_FILES);
    await finalizeDeployedPlugins(penguinRoot, pluginEntries, tracker);

    for (const [sub, kind] of [
      ["bin", "dir"],
      ["lib", "dir"],
      ["web", "dir"],
      ["node", "dir"],
      ["bin/penguin", "exec"],
      ["node/bin/node", "exec"],
    ] as const) {
      await assertStagedPath(path.join(penguinRoot, ...sub.split("/")), kind, `penguin/${sub}`);
    }
    const extraTop = (await fsp.readdir(penguinRoot)).filter((d) => !STAGED_TOP_DIRS.has(d));
    if (extraTop.length > 0) {
      throw new Error(
        `staged layout contains unexpected top-level entries: ${extraTop.join(", ")}`,
      );
    }

    await verifyStagedIdentities(penguinRoot, manifest);
    await fsp.writeFile(
      path.join(penguinRoot, "lib", ".install-identity.json"),
      `${JSON.stringify(residentStampForManifest(manifest))}\n`,
      { mode: 0o644, flag: "wx" },
    );
    return {
      version: manifest.version,
      target: localTarget,
      main: manifest.main,
      hostVersion: manifest.host.version,
      penguinDir: penguinRoot,
    };
  } catch (err) {
    if (createdPenguinRoot) {
      await fsp.rm(penguinRoot, { recursive: true, force: true }).catch(() => {});
    }
    if (createdStageDir) {
      await fsp.rmdir(absStage).catch(() => {});
    }
    throw err;
  }
}

/** Safely extracts a committed `archives/app-plugins.tgz` into `destRoot/app-plugins`. */
export async function extractActiveAppPluginsArchive(
  archivePath: string,
  destRoot: string,
): Promise<string> {
  const absDest = path.resolve(destRoot);
  await fsp.mkdir(absDest, { recursive: true, mode: 0o755 });
  await extractTarballToDirectory(path.resolve(archivePath), absDest, {
    expectedTop: "plugins",
    symlinks: "preserve",
    allowedRoots: ["app-plugins"],
    owner: "active-app-plugins",
    requireGzip: true,
  });
  return path.join(absDest, "app-plugins");
}

/**
 * Stages `role: "library"` packages against an installed host's `app-plugins/package.json`.
 * Libraries already activated in `options.activeAppPluginsDir` whose recorded manifest SHA-512
 * integrity AND content tree SHA-256 match are reused without downloading; only changed or
 * unverified libraries are fetched from the registry.
 */
export async function stageManifestLibraries(
  manifest: Manifest,
  registryBase: string,
  installDir: string,
  stageDir: string,
  cacheDir: string,
  options?: { activeAppPluginsDir?: string },
): Promise<string | null> {
  const registry = validateRegistryBase(registryBase);
  const absInstall = path.resolve(installDir);
  const absStage = path.resolve(stageDir);
  const absCache = path.resolve(cacheDir);
  await assertPhysicallyDisjoint(absStage, absCache);

  const expectedEntries = manifestLibraryEntries(manifest);
  if (expectedEntries.size === 0) {
    if (await lstatOrNull(path.join(absInstall, ...APP_PLUGIN_DIR.split("/")), true)) {
      throw new Error(
        `installed layout contains penguin/${APP_PLUGIN_DIR} without matching role=library manifest rows`,
      );
    }
    return null;
  }

  let installedDir = absInstall;
  for (const seg of APP_PLUGIN_DIR.split("/")) {
    installedDir = path.join(installedDir, seg);
    await assertStagedPath(
      installedDir,
      "dir",
      `installed ${path.relative(absInstall, installedDir)}`,
    );
  }
  const installedPkg = path.join(installedDir, "package.json");
  await assertStagedPath(installedPkg, "file", `installed ${APP_PLUGIN_DIR}/package.json`);
  const installedPkgBytes = await fsp.readFile(installedPkg);

  let activeDir: string | null = null;
  let activeIntegrities = new Map<string, LibraryIntegrityRecord>();
  if (options?.activeAppPluginsDir) {
    const candidate = path.resolve(options.activeAppPluginsDir);
    const pkg = await readStagedJsonObject(
      path.join(candidate, "package.json"),
      "active app-plugins/package.json",
    );
    activeDir = candidate;
    activeIntegrities = parseRecordedLibraryIntegrities(pkg, "active app-plugins/package.json");
  }

  const reused: Array<{ entry: ManifestEntry; entries: AppPluginFileEntry[] }> = [];
  const toDownload: ManifestEntry[] = [];
  for (const entry of expectedEntries.values()) {
    const rec = activeIntegrities.get(entry.name);
    if (activeDir !== null && rec !== undefined && rec.integrity === entry.integrity) {
      let candidatePkg = activeDir;
      for (const seg of entry.name.split("/")) {
        candidatePkg = path.join(candidatePkg, seg);
        await assertStagedPath(candidatePkg, "dir", `active app-plugins/${entry.name}`);
      }
      const entries = readAppPluginFiles(candidatePkg);
      if (hashAppPluginFiles(entries) !== rec.filesSha256) {
        throw new Error(
          `corrupt active library ${entry.name}@${entry.version}: content digest mismatch`,
        );
      }
      reused.push({ entry, entries });
    } else {
      toDownload.push(entry);
    }
  }

  const libraryFiles: Array<{ entry: ManifestEntry; filePath: string }> = [];
  if (toDownload.length > 0) {
    await fsp.mkdir(absCache, { recursive: true });
    await assertPhysicallyDisjoint(absStage, absCache);
    for (const entry of toDownload) {
      libraryFiles.push({ entry, filePath: await ensureVerifiedBlob(entry, registry, absCache) });
    }
  }

  const penguinRoot = path.join(absStage, "penguin");
  const stagedAppPlugins = path.join(penguinRoot, ...APP_PLUGIN_DIR.split("/"));
  await fsp.mkdir(stagedAppPlugins, { recursive: true, mode: 0o755 });
  try {
    const tracker = createCollisionTracker(true);
    tracker.addLeaf(`${APP_PLUGIN_DIR}/package.json`, "file", "installed-host");
    await fsp.writeFile(path.join(stagedAppPlugins, "package.json"), installedPkgBytes, {
      mode: 0o644,
      flag: "wx",
    });
    for (const { entry, entries } of reused) {
      await writeVerifiedLibraryEntries(
        entries,
        path.join(stagedAppPlugins, ...entry.name.split("/")),
        `${APP_PLUGIN_DIR}/${entry.name}`,
        tracker,
      );
    }
    const [expectedOs, expectedArch] = manifest.target.split("-") as [string, string];
    for (const { entry, filePath } of libraryFiles) {
      await installStagedPackageTarball({
        filePath,
        penguinRoot,
        entry,
        expectedOs,
        expectedArch,
        tracker,
      });
    }
    await validateDeployedAppPlugins(penguinRoot, APP_PLUGIN_DIR, expectedEntries);
    return stagedAppPlugins;
  } catch (err) {
    await fsp.rm(penguinRoot, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export interface PrepareLocalSelectionOptions {
  manifest: Manifest;
  registryBase: string;
  installDir: string;
  dataRoot: string;
  cacheDir: string;
}

export interface PreparedLocalSelection {
  readonly selectionId: string;
  cleanup(): Promise<void>;
}

/**
 * Prepares a complete immutable local version under `<dataRoot>/hmr/store/carried/<image>/`
 * outside the live HMR swap:
 * - verifies the resident installation stamp against `manifest` (`manifestHotGuardReason`),
 * - reuses verified unchanged libraries from the active Home selection (or installed host)
 *   and downloads only changed library tarballs through `stageManifestLibraries`,
 * - lays the complete carried store via `prepareCarriedStore` without touching `harness.json`,
 * - hands the staged harness to the live server by a single-use selection id.
 */
export async function prepareLocalSelection(
  opts: PrepareLocalSelectionOptions,
): Promise<PreparedLocalSelection> {
  const absInstall = path.resolve(opts.installDir);
  const absDataRoot = path.resolve(opts.dataRoot);
  const absCache = path.resolve(opts.cacheDir);

  const resident = readResidentStamp(absInstall);
  const guardErr = manifestHotGuardReason(opts.manifest, resident);
  if (resident === null || guardErr !== null) {
    throw new Error(`cannot hot-activate manifest: ${guardErr}`);
  }

  const carriedChain = await assertNoSymlinkChain(absInstall, ["lib", "dist", "hmr"], "dir", {
    requireExist: true,
  });
  if (!carriedChain.ok) {
    throw new Error(`installed host carried store unavailable: ${carriedChain.reason}`);
  }
  const sourceStore = path.join(absInstall, "lib", "dist", "hmr");

  const active = await inspectCarriedSelection(absDataRoot, { checkCarriedDir: true });
  if (active.kind === "broken") {
    throw new Error(`active Home HMR selection is broken: ${active.reason}`);
  }

  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-local-select-"));
  try {
    const hmrDir = path.join(absDataRoot, "hmr");
    let activeAppPluginsDir: string | undefined;
    if (active.kind === "existing" && active.manifest.assets?.dir !== undefined) {
      const assetsParts = active.manifest.assets.dir.split("/");
      const archiveChain = await assertNoSymlinkChain(
        hmrDir,
        [...assetsParts, "archives", "app-plugins.tgz"],
        "file",
        { requireExist: true },
      );
      if (archiveChain.ok) {
        activeAppPluginsDir = await extractActiveAppPluginsArchive(
          path.join(hmrDir, ...assetsParts, "archives", "app-plugins.tgz"),
          path.join(workDir, "active"),
        );
      } else {
        const looseChain = await assertNoSymlinkChain(
          hmrDir,
          [...assetsParts, "plugins", "app-plugins", "package.json"],
          "file",
          { requireExist: true },
        );
        if (looseChain.ok) {
          activeAppPluginsDir = path.join(hmrDir, ...assetsParts, "plugins", "app-plugins");
        }
      }
    }

    const activeSrc =
      active.kind === "existing"
        ? (active.manifest.source as { channel?: unknown; image?: unknown } | undefined)
        : undefined;
    const baseImage =
      activeSrc?.channel === "shipped-image" && typeof activeSrc.image === "string"
        ? activeSrc.image
        : null;

    const stagedAppPlugins = await stageManifestLibraries(
      opts.manifest,
      opts.registryBase,
      absInstall,
      path.join(workDir, "stage"),
      absCache,
      { activeAppPluginsDir: activeAppPluginsDir ?? path.join(absInstall, APP_PLUGIN_DIR) },
    );

    // A verified target can reuse the committed image, but the installed fallback isn't
    // evidence of what's in Home. The server still has to confirm what's live.
    if (
      active.kind === "existing" &&
      baseImage !== null &&
      (await carriedImageIdForAppPlugins(sourceStore, stagedAppPlugins)) === baseImage &&
      (await validateCarriedSelection(hmrDir, active.manifest, { checkWebArchive: true })).ok
    ) {
      const current = await carriedImageIdForAppPlugins(sourceStore, activeAppPluginsDir ?? null);
      if (current !== baseImage) {
        throw new Error("active Home libraries do not match the committed image");
      }
      return await publishPreparedSelection(hmrDir, active.manifest, {
        resident,
        baseImage,
      });
    }

    return await prepareCarriedStore(sourceStore, hmrDir, {
      appPluginsDir: stagedAppPlugins,
      resident,
      baseImage,
    });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
