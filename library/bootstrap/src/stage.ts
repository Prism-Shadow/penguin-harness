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
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  assertNoSymlinkChain,
  ensureCarriedStoreInHome,
  hashAppPluginDir,
  hashAppPluginFiles,
  inspectCarriedSelection,
  readAppPluginFiles,
  type AppPluginFileEntry,
} from "./carried-store.js";
import {
  isCanonicalSha512,
  isSupportedTarget,
  manifestHotGuardReason,
  parseManifest,
  residentStampForManifest,
  type Manifest,
  type ManifestEntry,
  type ManifestTarget,
  type ResidentStamp,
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

function parsePinMap(raw: unknown): Record<string, string> | null {
  if (!isObj(raw)) return null;
  const out: Record<string, string> = {};
  for (const [name, integrity] of Object.entries(raw)) {
    if (!name || !isCanonicalSha512(integrity)) return null;
    out[name] = integrity;
  }
  return out;
}

/** Reads a non-symlinked `<installDir>/lib/.install-identity.json` stamp; fails closed (`null`). */
export function readResidentStamp(installDir: string): ResidentStamp | null {
  try {
    const libDir = path.join(installDir, "lib");
    const stamp = path.join(libDir, ".install-identity.json");
    if (!fs.lstatSync(libDir).isDirectory() || !fs.lstatSync(stamp).isFile()) return null;
    const doc: unknown = JSON.parse(fs.readFileSync(stamp, "utf8"));
    if (!isObj(doc)) return null;
    const { runtime, host, main, web, assets, plugins } = doc;
    if (!isCanonicalSha512(runtime) || !isCanonicalSha512(host)) return null;
    if (main !== undefined && (typeof main !== "string" || !main)) return null;
    if (web !== undefined && !isCanonicalSha512(web)) return null;
    const parsedAssets = assets !== undefined ? parsePinMap(assets) : undefined;
    if (parsedAssets === null) return null;
    const parsedPlugins = plugins !== undefined ? parsePinMap(plugins) : undefined;
    if (parsedPlugins === null) return null;
    return {
      runtime,
      host,
      ...(main !== undefined ? { main } : {}),
      ...(web !== undefined ? { web } : {}),
      ...(parsedAssets !== undefined ? { assets: parsedAssets } : {}),
      ...(parsedPlugins !== undefined ? { plugins: parsedPlugins } : {}),
    };
  } catch {
    return null;
  }
}

export interface PreparedLocalGeneration {
  readonly id: string;
  readonly generationDir: string;
  readonly reused: boolean;
  readonly downloadedLibraries: number;
  readonly resident: { readonly runtime: string; readonly host: string };
}

async function linkOrCopyFile(srcFile: string, dstFile: string, exec: boolean): Promise<void> {
  await fsp.mkdir(path.dirname(dstFile), { recursive: true, mode: 0o755 });
  try {
    await fsp.link(srcFile, dstFile);
  } catch (err) {
    if (errCode(err) !== "EXDEV" && errCode(err) !== "EPERM" && errCode(err) !== "EMLINK") {
      throw err;
    }
    await fsp.copyFile(srcFile, dstFile, fs.constants.COPYFILE_EXCL);
    await fsp.chmod(dstFile, exec ? 0o755 : 0o644);
  }
}

async function findResidentCarriedHmrDir(absInstall: string): Promise<string> {
  const candidates: ReadonlyArray<readonly string[]> = [
    ["lib", "dist", "hmr"],
    ["lib", "node_modules", "@prismshadow", "penguin-server", "dist", "hmr"],
  ];
  for (const segs of candidates) {
    const candidate = path.join(absInstall, ...segs);
    if (!fs.existsSync(path.join(candidate, "harness.json"))) continue;
    const safe = await assertNoSymlinkChain(absInstall, [...segs, "harness.json"], "file", {
      requireExist: true,
    });
    if (!safe.ok) throw new Error(`installed carried HMR store is unsafe: ${safe.reason}`);
    return candidate;
  }
  throw new Error(
    "installed release is missing carried HMR store (expected lib/dist/hmr/harness.json); cannot hot-activate",
  );
}

async function resolveActiveAppPluginsSource(
  absRoot: string,
  absInstall: string,
  extractDir: string,
): Promise<string | undefined> {
  const active = await inspectCarriedSelection(absRoot);
  if (active.kind === "broken") {
    throw new Error(`active Home HMR store is invalid: ${active.reason}`);
  }
  if (active.kind === "none") {
    const segs = APP_PLUGIN_DIR.split("/");
    const installedSafe = await assertNoSymlinkChain(absInstall, [...segs, "package.json"], "file");
    if (!installedSafe.ok) {
      throw new Error(`installed app-plugins is unsafe: ${installedSafe.reason}`);
    }
    const installedAppPlugins = path.join(absInstall, ...segs);
    return fs.existsSync(path.join(installedAppPlugins, "package.json"))
      ? installedAppPlugins
      : undefined;
  }
  const hmrDir = path.join(absRoot, "hmr");
  const appPluginsRel = active.manifest.appPlugins?.dir;
  if (typeof appPluginsRel === "string" && appPluginsRel.length > 0) {
    const apSafe = await assertNoSymlinkChain(
      hmrDir,
      [...appPluginsRel.split("/"), "package.json"],
      "file",
    );
    if (!apSafe.ok) throw new Error(`active Home HMR store is unsafe: ${apSafe.reason}`);
    const apDir = path.join(hmrDir, ...appPluginsRel.split("/"));
    if (fs.existsSync(path.join(apDir, "package.json"))) return apDir;
  }
  const assetsRel = active.manifest.assets?.dir;
  if (!assetsRel) return undefined;
  const assetsRoot = path.join(hmrDir, ...assetsRel.split("/"));
  // Prefer already-unpacked `plugins/app-plugins` inside `.unpacked/` to avoid re-extracting
  // the 36 MB `app-plugins.tgz`; every reused library is still verified against its recorded
  // `filesSha256` before hardlinking into the new generation.
  const unpackedSafe = await assertNoSymlinkChain(
    assetsRoot,
    [".unpacked", "plugins", "app-plugins", "package.json"],
    "file",
  );
  if (unpackedSafe.ok) {
    const unpackedDir = path.join(assetsRoot, ".unpacked", "plugins", "app-plugins");
    if (fs.existsSync(path.join(unpackedDir, "package.json"))) return unpackedDir;
  }
  const archiveSafe = await assertNoSymlinkChain(
    assetsRoot,
    ["archives", "app-plugins.tgz"],
    "file",
  );
  if (!archiveSafe.ok) throw new Error(`active Home HMR store is unsafe: ${archiveSafe.reason}`);
  const archivePath = path.join(assetsRoot, "archives", "app-plugins.tgz");
  if (fs.existsSync(archivePath))
    return await extractActiveAppPluginsArchive(archivePath, extractDir);
  const looseSafe = await assertNoSymlinkChain(
    assetsRoot,
    ["plugins", "app-plugins", "package.json"],
    "file",
  );
  if (!looseSafe.ok) throw new Error(`active Home HMR store is unsafe: ${looseSafe.reason}`);
  const looseDir = path.join(assetsRoot, "plugins", "app-plugins");
  return fs.existsSync(path.join(looseDir, "package.json")) ? looseDir : undefined;
}

async function verifyExistingGeneration(opts: {
  hmrDir: string;
  genId: string;
  expectedDescriptor: {
    platform: string;
    cli: string;
    web: string;
    assets: string | null;
    appPlugins: string | null;
    resident: { runtime: string; host: string };
  };
  expectedLibraries: ReadonlyMap<string, ManifestEntry>;
}): Promise<boolean> {
  const { hmrDir, genId, expectedDescriptor, expectedLibraries } = opts;
  const genChain = await assertNoSymlinkChain(
    hmrDir,
    ["store", "generations", genId, "generation.json"],
    "file",
  );
  if (!genChain.ok) throw new Error(`prepared generation path is unsafe: ${genChain.reason}`);
  const genFile = path.join(hmrDir, "store", "generations", genId, "generation.json");
  if (!fs.existsSync(genFile)) return false;

  const doc = await readStagedJsonObject(genFile, `store/generations/${genId}/generation.json`);
  const res = isObj(doc.resident) ? doc.resident : null;
  if (
    doc.schemaVersion !== 1 ||
    doc.id !== genId ||
    !isObj(doc.platform) ||
    doc.platform.bundle !== expectedDescriptor.platform ||
    !isObj(doc.cli) ||
    doc.cli.bundle !== expectedDescriptor.cli ||
    !isObj(doc.web) ||
    doc.web.manifest !== expectedDescriptor.web ||
    ((isObj(doc.assets) ? doc.assets.dir : null) ?? null) !== expectedDescriptor.assets ||
    ((isObj(doc.appPlugins) ? doc.appPlugins.dir : null) ?? null) !==
      expectedDescriptor.appPlugins ||
    res?.runtime !== expectedDescriptor.resident.runtime ||
    res?.host !== expectedDescriptor.resident.host
  ) {
    throw new Error(`corrupt prepared generation ${genId}: descriptor mismatch`);
  }

  if (expectedLibraries.size > 0) {
    const apRel = expectedDescriptor.appPlugins!;
    const pkgChain = await assertNoSymlinkChain(
      hmrDir,
      [...apRel.split("/"), "package.json"],
      "file",
      { requireExist: true },
    );
    if (!pkgChain.ok) throw new Error(`corrupt prepared generation ${genId}: ${pkgChain.reason}`);
    const apDir = path.join(hmrDir, ...apRel.split("/"));
    const pkg = await readStagedJsonObject(
      path.join(apDir, "package.json"),
      `${apRel}/package.json`,
    );
    const recorded = parseRecordedLibraryIntegrities(pkg, `${apRel}/package.json`);
    if (recorded.size !== expectedLibraries.size) {
      throw new Error(`corrupt prepared generation ${genId}: library count mismatch`);
    }
    for (const [name, entry] of expectedLibraries) {
      const rec = recorded.get(name);
      if (rec === undefined || rec.integrity !== entry.integrity) {
        throw new Error(`corrupt prepared generation ${genId}: integrity mismatch for ${name}`);
      }
      const libChain = await assertNoSymlinkChain(apDir, name.split("/"), "dir", {
        requireExist: true,
      });
      if (!libChain.ok) throw new Error(`corrupt prepared generation ${genId}: ${libChain.reason}`);
      const pkgDir = path.join(apDir, ...name.split("/"));
      const hashed = hashAppPluginDir(pkgDir);
      if (hashed.sha256 !== rec.filesSha256) {
        throw new Error(
          `corrupt prepared generation ${genId}: content digest mismatch for ${name}@${entry.version}`,
        );
      }
    }
  }
  return true;
}

/**
 * Prepares a verified immutable local generation under `<dataRoot>/hmr/store/generations/<id>/`
 * reusing the resident host's carried store and unchanged installed libraries (via hardlinks and
 * single-pass SHA-256 verification), downloading and admitting only changed `role: "library"`
 * packages. Never modifies `<dataRoot>/hmr/harness.json`; HMR owns activation and commit.
 */
export async function prepareLocalGeneration(opts: {
  manifest: Manifest;
  registryBase: string;
  installDir: string;
  dataRoot: string;
  cacheDir: string;
}): Promise<PreparedLocalGeneration> {
  const registry = validateRegistryBase(opts.registryBase);
  const absInstall = path.resolve(opts.installDir);
  const absRoot = path.resolve(opts.dataRoot);
  const hmrDir = path.join(absRoot, "hmr");
  const absCache = path.resolve(opts.cacheDir);
  await assertPhysicallyDisjoint(hmrDir, absCache);
  const guardErr = manifestHotGuardReason(opts.manifest, readResidentStamp(absInstall));
  if (guardErr !== null) {
    throw new Error(`cannot prepare local generation: ${guardErr}`);
  }

  const activeCheck = await inspectCarriedSelection(absRoot);
  if (activeCheck.kind === "broken") {
    throw new Error(`active Home HMR store is invalid: ${activeCheck.reason}`);
  }
  const gensCheck = await assertNoSymlinkChain(absRoot, ["hmr", "store", "generations"], "dir");
  if (!gensCheck.ok) throw new Error(`Home HMR store path is unsafe: ${gensCheck.reason}`);

  const carriedSrcDir = await findResidentCarriedHmrDir(absInstall);
  const { manifest: carriedManifest, source: carriedSource } = await ensureCarriedStoreInHome(
    carriedSrcDir,
    hmrDir,
  );
  const platformBundle = carriedManifest.platform?.bundle;
  const cliBundle = carriedManifest.cli?.bundle;
  const webManifest = carriedManifest.web?.manifest;
  const assetsDir = carriedManifest.assets?.dir ?? null;
  if (!platformBundle || !cliBundle || !webManifest) {
    throw new Error("resident carried store is missing required bundle pointers");
  }

  const expectedEntries = manifestLibraryEntries(opts.manifest);
  let containerPkgBase: Record<string, unknown> | null = null;
  if (expectedEntries.size === 0) {
    if (await lstatOrNull(path.join(absInstall, ...APP_PLUGIN_DIR.split("/")), true)) {
      throw new Error(
        `installed layout contains penguin/${APP_PLUGIN_DIR} without matching role=library manifest rows`,
      );
    }
  } else {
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
    containerPkgBase = await readStagedJsonObject(
      installedPkg,
      `installed ${APP_PLUGIN_DIR}/package.json`,
    );
    if (!isObj(containerPkgBase.dependencies)) {
      throw new Error(
        `installed ${APP_PLUGIN_DIR}/package.json must declare a dependencies object`,
      );
    }
    const hostDepNames = Object.keys(containerPkgBase.dependencies).sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    const manifestDepNames = [...expectedEntries.keys()].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    if (
      hostDepNames.length !== manifestDepNames.length ||
      hostDepNames.some((n, i) => n !== manifestDepNames[i])
    ) {
      throw new Error(
        `installed ${APP_PLUGIN_DIR}/package.json library set does not match manifest role=library entries`,
      );
    }
  }

  const resident = {
    runtime: opts.manifest.runtime.integrity,
    host: opts.manifest.host.integrity,
  };
  const sortedLibs = [...expectedEntries.values()].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const genId = createHash("sha256")
    .update(
      JSON.stringify({
        schemaVersion: 1,
        platform: platformBundle,
        cli: cliBundle,
        web: webManifest,
        assets: assetsDir,
        resident,
        libraries: sortedLibs.map((e) => [e.name, e.version, e.integrity]),
      }),
    )
    .digest("hex")
    .slice(0, 32);

  const appPluginsRel = expectedEntries.size > 0 ? `store/generations/${genId}/app-plugins` : null;
  const generationsRoot = path.join(hmrDir, "store", "generations");
  const generationDir = path.join(generationsRoot, genId);

  if (
    await verifyExistingGeneration({
      hmrDir,
      genId,
      expectedDescriptor: {
        platform: platformBundle,
        cli: cliBundle,
        web: webManifest,
        assets: assetsDir,
        appPlugins: appPluginsRel,
        resident,
      },
      expectedLibraries: expectedEntries,
    })
  ) {
    return {
      id: genId,
      generationDir,
      reused: true,
      downloadedLibraries: 0,
      resident,
    };
  }

  await fsp.mkdir(generationsRoot, { recursive: true, mode: 0o755 });
  const staging = path.join(generationsRoot, `.staging-${genId}-${process.pid}-${++partSeq}`);
  const extractTmp = path.join(generationsRoot, `.extract-${genId}-${process.pid}-${partSeq}`);
  await fsp.mkdir(staging, { recursive: true, mode: 0o755 });
  let downloadedLibraries = 0;

  try {
    if (expectedEntries.size > 0) {
      const activeAppPlugins = await resolveActiveAppPluginsSource(absRoot, absInstall, extractTmp);
      let activeIntegrities = new Map<string, LibraryIntegrityRecord>();
      if (activeAppPlugins !== undefined) {
        const pkg = await readStagedJsonObject(
          path.join(activeAppPlugins, "package.json"),
          "active app-plugins/package.json",
        );
        activeIntegrities = parseRecordedLibraryIntegrities(pkg, "active app-plugins/package.json");
      }

      const stagedAppPlugins = path.join(staging, "app-plugins");
      await fsp.mkdir(stagedAppPlugins, { recursive: true, mode: 0o755 });
      const nextDeps: Record<string, string> = {};
      const nextIntegrities: Record<string, LibraryIntegrityRecord> = {};
      const [expectedOs, expectedArch] = opts.manifest.target.split("-") as [string, string];

      const toDownload: ManifestEntry[] = [];
      for (const entry of sortedLibs) {
        const rec = activeIntegrities.get(entry.name);
        if (
          activeAppPlugins !== undefined &&
          rec !== undefined &&
          rec.integrity === entry.integrity
        ) {
          let candidatePkg = activeAppPlugins;
          for (const seg of entry.name.split("/")) {
            candidatePkg = path.join(candidatePkg, seg);
            await assertStagedPath(candidatePkg, "dir", `active app-plugins/${entry.name}`);
          }
          const hashed = hashAppPluginDir(candidatePkg);
          if (hashed.sha256 !== rec.filesSha256) {
            throw new Error(
              `corrupt active library ${entry.name}@${entry.version}: content digest mismatch`,
            );
          }
          const pkgJson = await readStagedJsonObject(
            path.join(candidatePkg, "package.json"),
            `active app-plugins/${entry.name}/package.json`,
          );
          if (pkgJson.name !== entry.name || pkgJson.version !== entry.version) {
            throw new Error(
              `corrupt active library ${entry.name}@${entry.version}: package.json identity mismatch`,
            );
          }
          const dstPkgDir = path.join(stagedAppPlugins, ...entry.name.split("/"));
          await fsp.mkdir(dstPkgDir, { recursive: true, mode: 0o755 });
          for (const { rel, exec } of hashed.files) {
            await linkOrCopyFile(
              path.join(candidatePkg, ...rel.split("/")),
              path.join(dstPkgDir, ...rel.split("/")),
              exec,
            );
          }
          nextDeps[entry.name] = entry.version;
          nextIntegrities[entry.name] = {
            integrity: entry.integrity,
            filesSha256: rec.filesSha256,
          };
        } else {
          toDownload.push(entry);
        }
      }

      if (toDownload.length > 0) {
        await fsp.mkdir(absCache, { recursive: true });
        await assertPhysicallyDisjoint(hmrDir, absCache);
        for (const entry of toDownload) {
          const filePath = await ensureVerifiedBlob(entry, registry, absCache);
          downloadedLibraries += 1;
          const dstPkgDir = path.join(stagedAppPlugins, ...entry.name.split("/"));
          await installPackageTarballToDirectory(filePath, dstPkgDir, entry.name, {
            expectedVersion: entry.version,
            platform: expectedOs,
            arch: expectedArch,
            expectedTop: "package",
            symlinks: "preserve",
            requireGzip: true,
            admissionMode: "entry-closure",
          });
          const pkgJson = await readStagedJsonObject(
            path.join(dstPkgDir, "package.json"),
            `${entry.name}/package.json`,
          );
          if (pkgJson.name !== entry.name || pkgJson.version !== entry.version) {
            throw new Error(
              `staged library ${entry.name}@${entry.version} package.json identity mismatch`,
            );
          }
          const hashed = hashAppPluginDir(dstPkgDir);
          nextDeps[entry.name] = entry.version;
          nextIntegrities[entry.name] = {
            integrity: entry.integrity,
            filesSha256: hashed.sha256,
          };
        }
      }

      await fsp.writeFile(
        path.join(stagedAppPlugins, "package.json"),
        `${JSON.stringify(
          {
            ...containerPkgBase,
            dependencies: nextDeps,
            [LIBRARY_INTEGRITY_FIELD]: nextIntegrities,
          },
          null,
          2,
        )}\n`,
        { mode: 0o644, flag: "wx" },
      );
    }

    const descriptor = {
      schemaVersion: 1,
      id: genId,
      platform: { bundle: platformBundle },
      cli: { bundle: cliBundle },
      web: { manifest: webManifest },
      ...(assetsDir !== null ? { assets: { dir: assetsDir } } : {}),
      ...(appPluginsRel !== null ? { appPlugins: { dir: appPluginsRel } } : {}),
      source: carriedSource,
      resident,
    };
    await fsp.writeFile(
      path.join(staging, "generation.json"),
      `${JSON.stringify(descriptor, null, 2)}\n`,
      { mode: 0o644, flag: "wx", flush: true },
    );

    try {
      await fsp.rename(staging, generationDir);
    } catch (err) {
      if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes(errCode(err) ?? "")) throw err;
      const ok = await verifyExistingGeneration({
        hmrDir,
        genId,
        expectedDescriptor: {
          platform: platformBundle,
          cli: cliBundle,
          web: webManifest,
          assets: assetsDir,
          appPlugins: appPluginsRel,
          resident,
        },
        expectedLibraries: expectedEntries,
      });
      if (!ok) throw err;
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    }

    return {
      id: genId,
      generationDir,
      reused: false,
      downloadedLibraries,
      resident,
    };
  } catch (err) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    await fsp.rm(extractTmp, { recursive: true, force: true }).catch(() => {});
  }
}
