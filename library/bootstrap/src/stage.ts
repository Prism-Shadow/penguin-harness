/**
 * Shared pinned-release staging and manifest validation for supported POSIX targets
 * (`linux-{x64,arm64}`, `darwin-{x64,arm64}`), Node-only with no Harness DI.
 * Owned by `@prismshadow/penguin-library-bootstrap` for both the standalone installer
 * (`scripts/runtime/installer.ts`) and `penguin update --check`.
 *
 * Validates manifest.json against the actual local Node platform/arch, fetches and SHA-512-verifies
 * content-addressed blobs (reusing verified cached blobs), streams tar extraction through `tar`
 * with path/link/collision/ownership protection, verifies runtime/host/library identities, and
 * stages STAGE_DIR/penguin/{bin,lib,web,node}.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as tar from "tar";
import {
  isSupportedTarget,
  parseManifest,
  type Manifest,
  type ManifestEntry,
  type ManifestTarget,
} from "./manifest.js";

type EntryKind = "dir" | "file" | "symlink";
type Registry = { baseUrl: string; allowLoopbackHttp: boolean };
type TrackedSymlink = { relPath: string; target: string; allowedRoots?: readonly string[] };
type TrackedFile = { relPath: string; kind: "file" | "symlink"; owner: string };
type PathTracker = {
  register(
    relPath: string,
    kind: EntryKind,
    owner: string,
    linkTarget?: string,
    allowedRoots?: readonly string[],
  ): void;
  foldedEntry(relPath: string): TrackedFile | undefined;
  symlinks: TrackedSymlink[];
};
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
const PLUGINS_NM_DIR = "lib/plugins/node_modules";
const OFFLINE_PLUGINS_DIR = "lib/plugins/offline";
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
const LIFECYCLE = new Set([
  "preinstall",
  "install",
  "postinstall",
  "prepare",
  "preprepare",
  "postprepare",
  "prepublish",
  "prepublishOnly",
  "postpublish",
  "prepack",
  "postpack",
  "preuninstall",
  "uninstall",
  "postuninstall",
  "dependencies",
]);
const UNSAFE_PATH_RE = /[\0\\]|^\/|^[A-Za-z]:/;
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

function allowedRootsForEntry(entry: ManifestEntry): readonly string[] {
  switch (entry.role) {
    case "host":
      return ["bin", "lib"];
    case "web":
      return ["web"];
    case "library":
      return [`${APP_PLUGIN_DIR}/${entry.name}`];
    case "plugin":
      return [`${PLUGINS_NM_DIR}/${entry.name}`];
    case "asset":
      return [OFFLINE_PLUGINS_DIR, CARRIED_HMR_DIR];
    case "runtime":
      throw new Error("runtime entry cannot be extracted into penguin/");
  }
}

function isWithinRoot(relPath: string, root: string): boolean {
  return relPath === root || relPath.startsWith(`${root}/`);
}

function isAllowedInRoots(
  relPath: string,
  kind: EntryKind,
  allowedRoots: readonly string[],
): boolean {
  if (allowedRoots.some((root) => relPath.startsWith(`${root}/`))) return true;
  if (kind !== "dir") return false;
  return allowedRoots.some((root) => root === relPath || root.startsWith(`${relPath}/`));
}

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
  if (typeof raw !== "string" || !raw || /\s/.test(raw)) {
    throw new Error("REGISTRY_BASE must be a non-empty URL without whitespace");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`invalid REGISTRY_BASE URL: ${raw}`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("REGISTRY_BASE must not contain credentials, query, or fragment");
  }
  if (!isAllowedUrl(url, true)) {
    throw new Error("REGISTRY_BASE must use HTTPS (plain HTTP is allowed only for loopback)");
  }
  return { baseUrl: raw.replace(/\/+$/, ""), allowLoopbackHttp: url.protocol === "http:" };
}

async function sha512OfFile(filePath: string): Promise<string> {
  const hash = createHash("sha512");
  await pipeline(fs.createReadStream(filePath), hash);
  return `sha512-${hash.digest("base64")}`;
}

async function fetchBlobResponse(
  initialUrl: string,
  allowLoopbackHttp: boolean,
): Promise<Response> {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const u = new URL(current);
    if (!isAllowedUrl(u, allowLoopbackHttp)) {
      throw new Error(`refused disallowed URL: ${current}`);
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

function createPathTracker(): PathTracker {
  const files = new Map<string, TrackedFile>();
  const dirs = new Map<string, string>();
  const symlinks: TrackedSymlink[] = [];
  const trackDir = (dirPath: string, errPrefix: string) => {
    const key = foldPath(dirPath);
    if (files.has(key)) throw new Error(`tarball collision: ${errPrefix}`);
    const prev = dirs.get(key);
    if (prev && prev !== dirPath) throw new Error(`tarball collision: ${dirPath} vs ${prev}`);
    if (!prev) dirs.set(key, dirPath);
  };
  return {
    symlinks,
    foldedEntry(relPath) {
      return files.get(foldPath(relPath));
    },
    register(relPath, kind, owner, linkTarget, allowedRoots) {
      const segs = relPath.split("/");
      for (let i = 1; i < segs.length; i += 1) {
        const anc = segs.slice(0, i).join("/");
        trackDir(anc, `${owner} traverses ${anc}`);
      }
      if (kind === "dir") {
        trackDir(relPath, `dir ${relPath} vs file`);
        return;
      }
      const key = foldPath(relPath);
      if (files.has(key) || dirs.has(key)) {
        throw new Error(`tarball collision: ${relPath} in ${owner}`);
      }
      files.set(key, { relPath, kind, owner });
      if (kind === "symlink" && linkTarget !== undefined) {
        symlinks.push({ relPath, target: linkTarget, allowedRoots });
      }
    },
  };
}

function assertOwnedRegularFiles(
  tracker: PathTracker,
  rootLabel: string,
  expectedOwner: string,
  relPaths: readonly string[],
): void {
  for (const relPath of relPaths) {
    const rec = tracker.foldedEntry(relPath);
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

function parseEntrySegments(
  rawPath: string,
  kind: EntryKind,
  expectedTop: string,
  allowedRoots: readonly string[] | undefined,
  owner: string,
): string[] | null {
  if (!rawPath || UNSAFE_PATH_RE.test(rawPath)) {
    throw new Error(`${owner}: unsafe tar path ${JSON.stringify(rawPath)}`);
  }
  let norm = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
  if (kind === "dir") {
    norm = norm.endsWith("/") ? norm.slice(0, -1) : norm;
  } else if (norm.endsWith("/")) {
    throw new Error(`${owner}: non-directory ends with /: ${JSON.stringify(rawPath)}`);
  }

  const segs = norm.split("/");
  if (segs.some((s) => !s || s === "." || s === ".." || s.includes(":"))) {
    throw new Error(`${owner}: unsafe path segment in ${JSON.stringify(rawPath)}`);
  }
  const [top, ...inside] = segs;
  if (top !== expectedTop) {
    throw new Error(`${owner}: path ${JSON.stringify(rawPath)} outside ${expectedTop}/`);
  }
  const firstInside = inside[0];
  if (firstInside === undefined) {
    if (kind !== "dir") throw new Error(`${owner}: root ${expectedTop} must be a directory`);
    return null;
  }
  if (allowedRoots) {
    if (firstInside === PACKAGE_MANIFEST) {
      if (inside.length !== 1 || kind !== "file") {
        throw new Error(
          `${owner}: ${expectedTop}/${PACKAGE_MANIFEST} must be a top-level regular file`,
        );
      }
      return inside;
    }
    const relPath = inside.join("/");
    if (!isAllowedInRoots(relPath, kind, allowedRoots)) {
      throw new Error(`${owner}: path ${expectedTop}/${relPath} is outside allowed roots`);
    }
  }
  return inside;
}

function validateSymlinkTarget(
  target: string,
  inside: readonly string[],
  expectedTop: string,
  allowedRoots: readonly string[] | undefined,
  owner: string,
): void {
  if (!target || UNSAFE_PATH_RE.test(target)) {
    throw new Error(`${owner}: unsafe symlink target ${JSON.stringify(target)}`);
  }
  const stack = inside.slice(0, -1);
  for (const seg of target.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) throw new Error(`${owner}: symlink escapes ${expectedTop}/`);
      stack.pop();
    } else {
      if (seg.includes(":")) throw new Error(`${owner}: symlink target contains colon`);
      stack.push(seg);
    }
  }
  const resolvedRel = stack.join("/");
  if (
    !resolvedRel ||
    (allowedRoots && !allowedRoots.some((root) => isWithinRoot(resolvedRel, root)))
  ) {
    throw new Error(`${owner}: symlink enters disallowed target ${JSON.stringify(target)}`);
  }
}

async function extractTarball(opts: {
  filePath: string;
  destRoot: string;
  expectedTop: string;
  allowedRoots?: readonly string[];
  expectedTarget?: string;
  tracker: PathTracker;
  owner: string;
  regularOnly: ReadonlySet<string>;
}): Promise<void> {
  const {
    filePath,
    destRoot,
    expectedTop,
    allowedRoots,
    expectedTarget,
    tracker,
    owner,
    regularOnly,
  } = opts;
  const probe = Buffer.alloc(2);
  const fh = await fsp.open(filePath, "r");
  try {
    const { bytesRead } = await fh.read(probe, 0, 2, 0);
    if (bytesRead < 2 || probe[0] !== 0x1f || probe[1] !== 0x8b) {
      throw new Error(`${owner}: not a valid gzip tarball`);
    }
  } finally {
    await fh.close();
  }

  await fsp.mkdir(destRoot, { recursive: true, mode: 0o755 });
  const fileStream = fs.createReadStream(filePath);
  let sawEntry = false;
  try {
    const entries = tar.entries(fileStream, { strict: true, maxDecompressionRatio: Infinity });
    for await (const entry of entries) {
      const size = entry.size ?? 0;
      let kind: EntryKind;
      if (entry.type === "Directory") {
        if (size !== 0) throw new Error(`${owner}: directory with non-zero size`);
        kind = "dir";
      } else if (entry.type === "File" || entry.type === "ContiguousFile") {
        kind = entry.path.endsWith("/") && size === 0 ? "dir" : "file";
      } else if (entry.type === "SymbolicLink") {
        if (size !== 0) throw new Error(`${owner}: symlink with non-zero size`);
        kind = "symlink";
      } else {
        throw new Error(`${owner}: unsupported tar member type ${JSON.stringify(entry.type)}`);
      }

      sawEntry = true;
      const inside = parseEntrySegments(entry.path, kind, expectedTop, allowedRoots, owner);
      if (inside === null) continue;
      const relPath = inside.join("/");
      for (let i = 1; i < inside.length; i += 1) {
        const anc = inside.slice(0, i).join("/");
        if (regularOnly.has(foldPath(anc))) {
          throw new Error(`${owner}: ${expectedTop}/${anc} must be a regular file`);
        }
      }
      if (regularOnly.has(foldPath(relPath)) && kind !== "file") {
        throw new Error(`${owner}: ${expectedTop}/${relPath} must be a regular file`);
      }
      const linkTarget = kind === "symlink" ? (entry.linkpath ?? "") : undefined;
      tracker.register(relPath, kind, owner, linkTarget, allowedRoots);

      if (allowedRoots && relPath === PACKAGE_MANIFEST) {
        if (size > 65536) throw new Error(`${owner}: ${expectedTop}/${PACKAGE_MANIFEST} too large`);
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of entry.body) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
          if ((total += buf.length) > 65536)
            throw new Error(`${owner}: ${PACKAGE_MANIFEST} too large`);
          chunks.push(buf);
        }
        let meta: unknown;
        try {
          meta = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch (err) {
          throw new Error(`${owner}: invalid ${PACKAGE_MANIFEST}: ${errMsg(err)}`);
        }
        if (!isObj(meta) || meta.schemaVersion !== 1 || meta.target !== expectedTarget) {
          throw new Error(`${owner}: ${PACKAGE_MANIFEST} metadata mismatch`);
        }
        continue;
      }

      const targetPath = path.join(destRoot, ...inside);
      if (!targetPath.startsWith(destRoot + path.sep)) {
        throw new Error(`${owner}: path escapes staging root`);
      }
      if (kind === "dir") {
        await fsp.mkdir(targetPath, { recursive: true, mode: 0o755 });
      } else if (kind === "symlink") {
        validateSymlinkTarget(linkTarget!, inside, expectedTop, allowedRoots, owner);
        await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o755 });
        await fsp.symlink(linkTarget!, targetPath);
      } else {
        await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o755 });
        const mode = ((entry.mode ?? 0) & 0o111) !== 0 ? 0o755 : 0o644;
        await pipeline(entry.body, fs.createWriteStream(targetPath, { flags: "wx", mode }));
      }
    }
    if (!sawEntry) throw new Error(`${owner}: empty tar archive`);
  } finally {
    fileStream.destroy();
    if (!fileStream.closed) {
      await new Promise<void>((done) => fileStream.once("close", () => done()));
    }
  }

  if (containerVersionDiffers) {
    const derivedDeps = Object.fromEntries(
      depEntries.map(([name]) => [name, expectedLibraries.get(name)!]),
    );
    await fsp.writeFile(
      path.join(dirAbs, "package.json"),
      `${JSON.stringify({ ...containerPkg, dependencies: derivedDeps }, null, 2)}\n`,
      { mode: 0o644 },
    );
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

async function validateDeployedAppPlugins(
  penguinRoot: string,
  relDir: string,
  expectedLibraries: ReadonlyMap<string, string>,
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
  if (depEntries.length !== expectedLibraries.size) {
    throw new Error(
      `${containerLabel} dependency count (${depEntries.length}) does not match ` +
        `manifest role=library count (${expectedLibraries.size})`,
    );
  }
  let containerVersionDiffers = false;
  for (const [name, version] of depEntries) {
    const expected = expectedLibraries.get(name);
    if (expected === undefined) {
      throw new Error(`${containerLabel} declares unexpected library ${name}`);
    }
    if (typeof version !== "string" || !version) {
      throw new Error(`${containerLabel} invalid version for ${name}: ${JSON.stringify(version)}`);
    }
    if (version !== expected) containerVersionDiffers = true;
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
      if (!expectedLibraries.has(pkgName)) {
        throw new Error(`undeclared staged library ${pkgName} in penguin/${relDir}`);
      }
      onDisk.set(pkgName, pkgAbs);
    }
  }

  for (const [name, expectedVersion] of expectedLibraries) {
    const pkgAbs = onDisk.get(name);
    if (!pkgAbs) throw new Error(`missing staged library ${name} in penguin/${relDir}`);
    const pkgLabel = `penguin/${relDir}/${name}/package.json`;
    const pkg = await readStagedJsonObject(path.join(pkgAbs, "package.json"), pkgLabel);
    if (pkg.name !== name) {
      throw new Error(
        `${pkgLabel} name mismatch: expected ${name}, got ${JSON.stringify(pkg.name)}`,
      );
    }
    if (pkg.version !== expectedVersion) {
      throw new Error(
        `${pkgLabel} version mismatch: expected ${expectedVersion}, ` +
          `got ${JSON.stringify(pkg.version)}`,
      );
    }
  }
}

async function validateRuntimePackageJson(pkgPath: string, manifest: Manifest): Promise<void> {
  const pkg = await readStagedJsonObject(pkgPath, "penguin/node/package.json");
  const single = (v: unknown, want: string) => Array.isArray(v) && v.length === 1 && v[0] === want;
  const meta = isObj(pkg.penguin) ? pkg.penguin : null;
  const [expectedOs, expectedArch] = manifest.target.split("-") as [string, string];

  if (
    pkg.name !== manifest.runtime.name ||
    pkg.version !== manifest.runtime.version ||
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
  if (pkg.scripts !== undefined) {
    if (!isObj(pkg.scripts)) throw new Error("runtime package.json scripts must be an object");
    for (const key of Object.keys(pkg.scripts)) {
      if (LIFECYCLE.has(key)) {
        throw new Error(`runtime package.json must not declare lifecycle script ${key}`);
      }
    }
  }
}

async function verifyStagedIdentities(penguinRoot: string, manifest: Manifest): Promise<void> {
  await validateRuntimePackageJson(path.join(penguinRoot, "node", "package.json"), manifest);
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
  await validateDeployedAppPlugins(penguinRoot, APP_PLUGIN_DIR, manifest.libraries);
}

async function verifyTrackedSymlinks(
  symlinks: readonly TrackedSymlink[],
  destRoot: string,
  rootLabel: string,
): Promise<void> {
  if (symlinks.length === 0) return;
  const realRoot = await fsp.realpath(destRoot);
  const assertReal = async (
    targetPath: string,
    label: string,
    allowRoot: boolean,
    allowedRoots?: readonly string[],
  ) => {
    let resolved: string;
    try {
      resolved = await fsp.realpath(targetPath);
    } catch (err) {
      throw new Error(`staged symlink ${label} has invalid target: ${errMsg(err)}`);
    }
    if ((!allowRoot && resolved === realRoot) || !isSameOrInside(resolved, realRoot)) {
      throw new Error(`staged symlink ${label} escapes ${rootLabel}/`);
    }
    if (allowedRoots && resolved !== realRoot) {
      const rel = path.relative(realRoot, resolved).split(path.sep).join("/");
      if (!allowedRoots.some((root) => isWithinRoot(rel, root))) {
        throw new Error(`staged symlink ${label} enters disallowed subtree ${rel}`);
      }
    }
  };
  for (const { relPath, target, allowedRoots } of symlinks) {
    const label = `${rootLabel}/${relPath}`;
    const linkAbs = path.join(realRoot, ...relPath.split("/"));
    const linkDir = path.dirname(linkAbs);
    const segs = target.split("/");
    const allowHopRoot = !allowedRoots || allowedRoots.some((root) => !root.includes("/"));
    for (let i = 0; i < segs.length; i += 1) {
      if (segs[i] === "..") {
        await assertReal(
          `${linkDir}/${segs.slice(0, i + 1).join("/")}`,
          label,
          allowHopRoot,
          allowedRoots,
        );
      }
    }
    await assertReal(linkAbs, label, false, allowedRoots);
  }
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
    const runtimeTracker = createPathTracker();
    await extractTarball({
      filePath: runtimeFile,
      destRoot: nodeRoot,
      expectedTop: "package",
      tracker: runtimeTracker,
      owner: runtimeOwner,
      regularOnly: new Set<string>(RUNTIME_REQUIRED_FILES.map(foldPath)),
    });

    const hostOwner = `${manifest.host.name}@${manifest.host.version}`;
    const tracker = createPathTracker();
    const regularOnly = new Set<string>(HOST_REQUIRED_FILES.map(foldPath));
    for (const item of nonRuntimeFiles) {
      await extractTarball({
        filePath: item.filePath,
        destRoot: penguinRoot,
        expectedTop: "penguin",
        allowedRoots: allowedRootsForEntry(item.entry),
        expectedTarget: manifest.target,
        tracker,
        owner: `${item.entry.name}@${item.entry.version}`,
        regularOnly,
      });
    }

    assertOwnedRegularFiles(runtimeTracker, "penguin/node", runtimeOwner, RUNTIME_REQUIRED_FILES);
    assertOwnedRegularFiles(tracker, "penguin", hostOwner, HOST_REQUIRED_FILES);

    for (const [sub, kind] of [
      ["bin", "dir"],
      ["lib", "dir"],
      ["web", "dir"],
      ["node", "dir"],
      ["bin/penguin", "exec"],
      ["lib/dist/penguin.js", "file"],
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
    await verifyTrackedSymlinks(runtimeTracker.symlinks, nodeRoot, "penguin/node");
    await verifyTrackedSymlinks(tracker.symlinks, penguinRoot, "penguin");

    await verifyStagedIdentities(penguinRoot, manifest);
    await fsp.writeFile(
      path.join(penguinRoot, "lib", ".install-identity.json"),
      `${JSON.stringify({ runtime: manifest.runtime.integrity, host: manifest.host.integrity, main: manifest.main })}\n`,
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
