/**
 * Shared pinned-release staging for supported POSIX targets (`linux-{x64,arm64}`, `darwin-{x64,arm64}`).
 * Node-only with no Harness DI; consumed by `library/bootstrap/src/cli.ts`.
 *
 * Package roles (`runtime`, `library`, `plugin`) are stock npm `package/` tarballs admitted through
 * `installPackageTarballToDirectory` (`library` uses `"entry-closure"`, `runtime`/`plugin` use `"package"`).
 * Non-package release layouts (`host`, `web`, `asset`) extract through `extractTarballToDirectory`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { atomicWriteStream } from "@prismshadow/penguin-core/atomic-write";
import {
  SERVER_APP_PLUGINS,
  appPluginFilesDigest,
  assertNoSymlinkChain,
  inspectCarriedSelection,
  prepareCarriedStore,
  readResidentStamp,
} from "./carried-store.js";
import {
  isSupportedTarget,
  parseManifest,
  manifestHotGuardReason,
  residentStampForManifest,
  type Manifest,
  type ManifestEntry,
  type ManifestTarget,
} from "./manifest.js";
import type { PackageManifest } from "./npm-requirement.js";
import {
  createCollisionTracker,
  extractTarballToDirectory,
  foldPath,
  installPackageTarballToDirectory,
  isSameOrInside,
  TarballError,
  verifyStandalonePlatformBundle,
  type PathCollisionTracker,
  type ExtractTarballOptions,
} from "./tarball.js";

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

const APP_PLUGIN_DIR = `lib/${SERVER_APP_PLUGINS}`;
const PLUGINS_DIR = "lib/plugins";
const PLUGINS_NM_DIR = `${PLUGINS_DIR}/node_modules`;
const CARRIED_HMR_DIR = "lib/dist/hmr";
const PACKAGE_MANIFEST = "package-manifest.json";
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
  asset: [`${PLUGINS_DIR}/offline`, CARRIED_HMR_DIR],
};
const MAX_REDIRECTS = 5;
const MAX_SYMLINK_HOPS = 40;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isLoopback = (h: string): boolean =>
  h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function currentStageTarget(): ManifestTarget {
  const localTarget = `${process.platform}-${process.arch}`;
  if (!isSupportedTarget(localTarget) || !STAGEABLE_TARGETS.has(localTarget)) {
    throw new Error(
      `unsupported local staging platform: ${localTarget} (supported: ${[...STAGEABLE_TARGETS].join(", ")})`,
    );
  }
  return localTarget;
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

function isAllowedUrl(url: URL, allowLoopbackHttp: boolean): boolean {
  return (
    !url.username &&
    !url.password &&
    (url.protocol === "https:" ||
      (allowLoopbackHttp && url.protocol === "http:" && isLoopback(url.hostname)))
  );
}

function validateRegistryBase(raw: string): string {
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
  return url.toString().replace(/\/+$/, "");
}

async function sha512OfFile(filePath: string): Promise<string> {
  const hash = createHash("sha512");
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return `sha512-${hash.digest("base64")}`;
}

async function fetchRelease(url: URL, signal?: AbortSignal): Promise<Response> {
  const loopback = url.protocol === "http:" && isLoopback(url.hostname);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUrl(url, loopback)) throw new Error(`refused release URL: ${url}`);
    const res = await fetch(url, { redirect: "manual", signal });
    if (res.ok && res.body) return res;
    await res.body?.cancel().catch(() => {});
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) {
      throw new Error(`failed to fetch ${url} (HTTP ${res.status})`);
    }
    if (loopback) throw new Error(`refused HTTP redirect (${res.status}) for loopback URL: ${url}`);
    url = new URL(location, url);
  }
  throw new Error("too many redirects fetching release");
}

async function readManifestBytes(spec: string): Promise<Uint8Array> {
  if (!spec.includes("://")) return fsp.readFile(spec);
  const url = new URL(spec);
  if (url.protocol === "file:") return fsp.readFile(url);
  const response = await fetchRelease(url, AbortSignal.timeout(30_000));
  return new Uint8Array(await response.arrayBuffer());
}

async function ensureVerifiedBlob(
  entry: ManifestEntry,
  registry: string,
  cacheDir: string,
): Promise<string> {
  const file = path.join(cacheDir, `sha512-${entry.blobKey}.tgz`);
  const cached = await lstatOrNull(file);
  if (cached?.isFile() && (await sha512OfFile(file)) === entry.integrity) return file;
  await atomicWriteStream(
    file,
    async (writer) => {
      const url = new URL(`${registry}/blob/v1/sha512:${entry.blobKey}`);
      const res = await fetchRelease(url);
      const hash = createHash("sha512");
      for await (const chunk of res.body!) {
        hash.update(chunk);
        await writer.write(chunk);
      }
      if (`sha512-${hash.digest("base64")}` !== entry.integrity) {
        throw new Error(`SHA-512 mismatch for ${entry.name}@${entry.version}`);
      }
      // rename replaces stale files and symlinks, but not a directory left at the cache key.
      if (cached?.isDirectory()) await fsp.rm(file, { recursive: true, force: true });
    },
    { mode: 0o644 & ~process.umask() },
  );
  return file;
}

// Layout archives supply the app dependency list. They must never supply library files:
// each library has its own verified npm package, regardless of archive order.
function layoutMetadata(
  expectedTarget: string,
  owner: string,
): NonNullable<ExtractTarballOptions["skipEntry"]> {
  let seen = false;
  return async (relPath, kind, entry) => {
    if (
      relPath.startsWith(APP_PLUGIN_DIR + "/") &&
      relPath !== APP_PLUGIN_DIR + "/package.json" &&
      !(kind === "dir" && relPath === APP_PLUGIN_DIR + "/@prismshadow")
    ) {
      throw new TarballError(
        `tarball collision: ${owner} must not ship library files at ${relPath}`,
      );
    }
    if (relPath !== PACKAGE_MANIFEST) return false;
    if (seen)
      throw new TarballError(
        `tarball collision: duplicate penguin/${PACKAGE_MANIFEST} in ${owner}`,
      );
    seen = true;
    if (kind !== "file") {
      throw new TarballError(
        `${owner}: penguin/${PACKAGE_MANIFEST} must be a top-level regular file`,
      );
    }
    if ((entry.size ?? Infinity) > 65536)
      throw new TarballError(`${owner}: penguin/${PACKAGE_MANIFEST} too large`);
    let meta: unknown;
    try {
      meta = JSON.parse((await buffer(entry.body)).toString("utf8"));
    } catch (err) {
      throw new TarballError(`${owner}: invalid ${PACKAGE_MANIFEST}: ${errMsg(err)}`);
    }
    if (!isObj(meta) || meta.schemaVersion !== 1 || meta.target !== expectedTarget) {
      throw new TarballError(`${owner}: ${PACKAGE_MANIFEST} metadata mismatch`);
    }
    return true;
  };
}

// The extractor lists exact-case regular files from this archive, not the merged tree.
function requireFiles(owner: string, root: string, files: string[], required: readonly string[]) {
  for (const file of required) {
    if (!files.includes(file)) {
      throw new Error(`${owner} did not provide required regular file ${root}/${file}`);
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

interface StagedPackage {
  dir: string;
  manifest: PackageManifest;
}

async function installStagedPackageTarball(opts: {
  filePath: string;
  penguinRoot: string;
  entry: ManifestEntry;
  expectedOs: string;
  expectedArch: string;
  tracker: PathCollisionTracker;
}): Promise<StagedPackage> {
  const { filePath, penguinRoot, entry, expectedOs, expectedArch, tracker } = opts;
  const relDest =
    entry.role === "runtime"
      ? "node"
      : entry.role === "library"
        ? `${APP_PLUGIN_DIR}/${entry.name}`
        : `${PLUGINS_NM_DIR}/${entry.name}`;
  const destDir = path.join(penguinRoot, ...relDest.split("/"));
  const owner = `${entry.name}@${entry.version}`;
  if ((await lstatOrNull(destDir, true)) !== null || tracker.addDir(relDest) !== null) {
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
  if (entry.role === "runtime") {
    requireFiles(owner, "penguin/node", installed.files, RUNTIME_REQUIRED_FILES);
  } else {
    for (const rel of installed.files.concat(installed.symlinks)) {
      if (tracker.addLeaf(`${relDest}/${rel}`) !== null) {
        throw new Error(`tarball collision: penguin/${relDest}/${rel} in ${owner}`);
      }
    }
  }
  return { dir: destDir, manifest: installed.manifest };
}

/** Ensures `penguin/lib/plugins/package.json` accurately declares every staged `role: "plugin"` package. */
async function finalizeDeployedPlugins(
  penguinRoot: string,
  manifest: Manifest,
  tracker: PathCollisionTracker,
): Promise<void> {
  const pluginEntries = manifest.nonRuntime.filter((e) => e.role === "plugin");
  if (pluginEntries.length === 0) return;
  const manifestRel = `${PLUGINS_DIR}/package.json`;
  const manifestAbs = path.join(penguinRoot, ...manifestRel.split("/"));
  if (!tracker.hasLeaf(manifestRel)) {
    pluginEntries.sort((a, b) => cmp(a.name, b.name));
    const dependencies = Object.fromEntries(pluginEntries.map((e) => [e.name, e.version]));
    if (tracker.addLeaf(manifestRel) !== null) {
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
  if (!isObj(pkg.dependencies))
    throw new Error(`penguin/${manifestRel} must declare a dependencies object`);
  for (const { name, version } of pluginEntries) {
    if (pkg.dependencies[name] !== version) {
      throw new Error(
        `penguin/${manifestRel} version mismatch for ${name}: expected ${version}, got ${JSON.stringify(pkg.dependencies[name])}`,
      );
    }
  }
}

async function pinDeployedLibraries(penguinRoot: string, manifest: Manifest): Promise<void> {
  const dir = path.join(penguinRoot, APP_PLUGIN_DIR);
  const file = path.join(dir, "package.json");
  const pkg = await readStagedJsonObject(file, file);
  const declared = pkg.dependencies;
  if (!isObj(declared) || Object.keys(declared).length !== manifest.libraries.size) {
    throw new Error("app-plugins dependencies do not match the release libraries");
  }
  // The archive tracker owns collisions and the package installer has checked each identity.
  // Keep both proofs so an update with an empty cache can reuse unchanged local files.
  const dependencies: Record<string, string> = {};
  const penguinLibraryIntegrity: Record<string, { integrity: string; filesSha256: string }> = {};
  const libraries = manifest.nonRuntime.filter((e) => e.role === "library");
  for (const { name, version, integrity } of libraries.sort((a, b) => cmp(a.name, b.name))) {
    if (typeof declared[name] !== "string" || !declared[name]) {
      throw new Error("missing app-plugins dependency: " + name);
    }
    dependencies[name] = version;
    penguinLibraryIntegrity[name] = {
      integrity,
      filesSha256: appPluginFilesDigest(path.join(dir, name)),
    };
  }
  const container = { ...pkg, dependencies, penguinLibraryIntegrity };
  await fsp.writeFile(file, JSON.stringify(container, null, 2) + "\n");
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

/**
 * Statically verifies a non-host `manifest.main` (`role: "library"` or `role: "plugin"`) as a
 * standalone single-file ESM platform bundle exporting `hotPlatform` and materializes its bytes
 * into staged `penguin/lib/dist/hmr/`.
 */
async function materializeManifestMain(
  penguinRoot: string,
  manifest: Manifest,
  mainPackage: StagedPackage | undefined,
): Promise<void> {
  if (manifest.main === manifest.host.name) return;
  if (!mainPackage) {
    throw new Error(`manifest main ${manifest.main} is not an eligible host, library, or plugin`);
  }
  const bytes = await verifyStandalonePlatformBundle(
    mainPackage.dir,
    mainPackage.manifest,
    `manifest main ${manifest.main}`,
  );

  const hmrSegs = CARRIED_HMR_DIR.split("/");
  const harnessCheck = await assertNoSymlinkChain(
    penguinRoot,
    [...hmrSegs, "harness.json"],
    "file",
    { requireExist: true },
  );
  if (!harnessCheck.ok) {
    throw new Error(
      `cannot select non-host main ${manifest.main}: staged host does not carry valid ${CARRIED_HMR_DIR}/harness.json (${harnessCheck.reason})`,
    );
  }
  const hmrDir = path.join(penguinRoot, ...hmrSegs);
  const storeCheck = await assertNoSymlinkChain(hmrDir, ["store"], "dir", { requireExist: true });
  if (!storeCheck.ok) throw new Error(`staged carried store invalid: ${storeCheck.reason}`);
  const harnessPath = path.join(hmrDir, "harness.json");
  const harness = await readStagedJsonObject(
    harnessPath,
    `penguin/${CARRIED_HMR_DIR}/harness.json`,
  );
  const sha = createHash("sha1").update(bytes).digest("hex").slice(0, 16);
  const platformDirCheck = await assertNoSymlinkChain(hmrDir, ["store", "platform"], "dir");
  if (!platformDirCheck.ok)
    throw new Error(`staged carried store invalid: ${platformDirCheck.reason}`);
  const platformDir = path.join(hmrDir, "store", "platform");
  await fsp.rm(platformDir, { recursive: true, force: true });
  await fsp.mkdir(platformDir, { recursive: true, mode: 0o755 });
  await fsp.writeFile(path.join(platformDir, `${sha}.mjs`), bytes, { mode: 0o644 });
  const nextHarness = {
    ...harness,
    platform: {
      ...(isObj(harness.platform) ? harness.platform : {}),
      bundle: `store/platform/${sha}.mjs`,
    },
  };
  await fsp.writeFile(harnessPath, `${JSON.stringify(nextHarness, null, 2)}\n`, { mode: 0o644 });
}

async function verifyStagedIdentities(penguinRoot: string, manifest: Manifest): Promise<void> {
  const libPkg = await readStagedJsonObject(
    path.join(penguinRoot, "lib", "package.json"),
    "penguin/lib/package.json",
  );
  if (libPkg.version !== manifest.host.version) {
    throw new Error(
      `staged host version mismatch: manifest host row pins ${manifest.host.version}, penguin/lib/package.json has ${JSON.stringify(libPkg.version)}`,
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
  await pinDeployedLibraries(penguinRoot, manifest);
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

  const manifest = parseManifest(await readManifestBytes(manifestFile), {
    expectedTarget: localTarget,
  });
  if (options?.expectedRuntime) {
    const { version, integrity } = options.expectedRuntime;
    if (manifest.runtime.version !== version || manifest.runtime.integrity !== integrity) {
      throw new Error(
        `manifest runtime pin (${manifest.runtime.version} ${manifest.runtime.integrity}) does not match bootstrap runtime pin (${version} ${integrity})`,
      );
    }
  }
  await fsp.mkdir(absCache, { recursive: true });
  await assertPhysicallyDisjoint(absStage, absCache);
  const archives: Array<{ entry: ManifestEntry; filePath: string }> = [];
  for (const entry of [manifest.runtime, ...manifest.nonRuntime]) {
    archives.push({ entry, filePath: await ensureVerifiedBlob(entry, registry, absCache) });
  }

  let createdStageDir = false;
  let createdPenguinRoot = false;
  const penguinRoot = path.join(absStage, "penguin");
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

    const tracker = createCollisionTracker(true);
    const regularOnly = new Set<string>(HOST_REQUIRED_FILES.map(foldPath));
    let mainPackage: StagedPackage | undefined;
    for (const { entry, filePath } of archives) {
      const owner = `${entry.name}@${entry.version}`;
      if (entry.role === "runtime" || entry.role === "library" || entry.role === "plugin") {
        const installed = await installStagedPackageTarball({
          filePath,
          penguinRoot,
          entry,
          expectedOs,
          expectedArch,
          tracker,
        });
        if (entry.role === "runtime") validateRuntimeMetadata(installed.manifest, manifest);
        else if (entry.name === manifest.main) mainPackage = installed;
        continue;
      }
      const layout = await extractTarballToDirectory(filePath, penguinRoot, {
        expectedTop: "penguin",
        symlinks: "preserve",
        allowedRoots: LAYOUT_ROOTS[entry.role],
        collisions: tracker,
        requireGzip: true,
        regularOnly,
        skipEntry: layoutMetadata(manifest.target, owner),
      });
      if (entry.role === "host") {
        requireFiles(owner, "penguin", layout.files, HOST_REQUIRED_FILES);
      }
    }

    await finalizeDeployedPlugins(penguinRoot, manifest, tracker);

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
    await materializeManifestMain(penguinRoot, manifest, mainPackage);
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
    if (createdPenguinRoot)
      await fsp.rm(penguinRoot, { recursive: true, force: true }).catch(() => {});
    if (createdStageDir) await fsp.rmdir(absStage).catch(() => {});
    throw err;
  }
}

/** Stage a library-only update from the selected Home, not the launcher's fallback. */
export async function prepareLocalSelection(opts: {
  manifest: Manifest;
  registryBase: string;
  installDir: string;
  dataRoot: string;
  cacheDir: string;
}) {
  const { manifest, installDir, dataRoot, cacheDir } = opts;
  const registry = validateRegistryBase(opts.registryBase);
  const resident = readResidentStamp(installDir);
  const refusal = manifestHotGuardReason(manifest, resident);
  if (!resident || refusal) throw new Error("cannot hot-activate manifest: " + refusal);
  const active = await inspectCarriedSelection(dataRoot, { checkCarriedDir: true });
  if (active.kind !== "existing" || !active.manifest.assets) {
    throw new Error("no installed Home libraries to update");
  }
  const hmrDir = path.join(dataRoot, "hmr");
  const current = path.join(hmrDir, active.manifest.assets.dir, "plugins/app-plugins");
  const file = path.join(current, "package.json");
  const pkg = await readStagedJsonObject(file, file);
  const pins = isObj(pkg.penguinLibraryIntegrity) ? pkg.penguinLibraryIntegrity : {};
  const declared = pkg.dependencies;
  const entries = manifest.nonRuntime.filter((e) => e.role === "library");
  if (
    !isObj(declared) ||
    Object.keys(declared).length !== entries.length ||
    entries.some(({ name }) => !Object.hasOwn(declared, name))
  ) {
    throw new Error("cold install required: app-plugins dependencies changed");
  }

  const changed = new Set<ManifestEntry>();
  for (const entry of entries) {
    const { name, version, integrity } = entry;
    const pin = pins[name];
    const present = await assertNoSymlinkChain(current, name.split("/"), "dir", {
      requireExist: true,
    });
    if (!present.ok && !present.missing) throw new Error(present.reason);
    if (
      !present.ok ||
      declared[name] !== version ||
      !isObj(pin) ||
      pin.integrity !== integrity ||
      pin.filesSha256 !== appPluginFilesDigest(path.join(current, name))
    )
      changed.add(entry);
  }
  if (changed.size === 0) return prepareCarriedStore(hmrDir, resident, active.manifest);

  const [expectedOs, expectedArch] = manifest.target.split("-") as [string, string];
  const stage = await fsp.mkdtemp(path.join(hmrDir, ".libraries-"));
  try {
    const libraries = path.join(stage, APP_PLUGIN_DIR);
    await fsp.mkdir(libraries, { recursive: true });
    await fsp.copyFile(file, path.join(libraries, "package.json"));
    await assertPhysicallyDisjoint(stage, cacheDir);
    await fsp.mkdir(cacheDir, { recursive: true });
    const tracker = createCollisionTracker(true);
    for (const entry of entries) {
      if (changed.has(entry)) {
        const filePath = await ensureVerifiedBlob(entry, registry, cacheDir);
        await installStagedPackageTarball({
          filePath,
          penguinRoot: stage,
          entry,
          expectedOs,
          expectedArch,
          tracker,
        });
      } else {
        await fsp.cp(path.join(current, entry.name), path.join(libraries, entry.name), {
          recursive: true,
          mode: fs.constants.COPYFILE_FICLONE,
          verbatimSymlinks: true,
        });
      }
    }
    await pinDeployedLibraries(stage, manifest);
    return await prepareCarriedStore(hmrDir, resident, active.manifest, libraries);
  } finally {
    await fsp.rm(stage, { recursive: true, force: true });
  }
}
