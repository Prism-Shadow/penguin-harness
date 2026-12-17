/**
 * PenguinHarness pinned-release runtime bootstrapper (linux-x64).
 *
 * CLI: node bootstrap.mjs MANIFEST_FILE REGISTRY_BASE STAGE_DIR CACHE_DIR
 *
 * Validates manifest.tsv, fetches and SHA-512-verifies content-addressed blobs (reusing verified
 * cached blobs), streams tar extraction through bundled `tar` with path/link/collision protection,
 * verifies runtime/host/library identities, and stages STAGE_DIR/penguin/{bin,lib,web,node}.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import * as tar from "tar";

type Role = "runtime" | "host" | "web" | "library" | "plugin" | "asset";
type EntryKind = "dir" | "file" | "symlink";
type Entry = { role: Role; name: string; version: string; integrity: string; blobKey: string };
type Manifest = {
  version: string;
  target: string;
  runtime: Entry;
  host: Entry;
  nonRuntime: Entry[];
  libraries: Map<string, string>;
};
type Registry = { baseUrl: string; allowLoopbackHttp: boolean };
type PathTracker = { register(relPath: string, kind: EntryKind, owner: string): void };
export interface BootstrapResult {
  version: string;
  target: string;
  penguinDir: string;
}

const TARGET = "linux-x64";
const RUNTIME_PKG = "@prismshadow/penguin-runtime-node-linux-x64";
const APP_PLUGIN_DIRS = [
  "lib/plugins/app-plugins",
  "lib/node_modules/@prismshadow/penguin-server/dist/app-plugins",
] as const;
const OPTIONAL_APP_PLUGIN_DIRS = ["lib/dist/app-plugins"] as const;
const ROLES = new Set<string>(["runtime", "host", "web", "library", "plugin", "asset"]);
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
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const UNSAFE_PATH_RE = /[\0\\]|^\/|^[A-Za-z]:/;
const MAX_REDIRECTS = 5;
let partSeq = 0;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isLoopback = (h: string): boolean =>
  h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function isSameOrInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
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

function integrityToBlobKey(integrity: string): string {
  const b64 = INTEGRITY_RE.exec(integrity)?.[1];
  if (!b64) throw new Error(`invalid sha512 integrity: ${integrity}`);
  const digest = Buffer.from(b64, "base64");
  if (digest.length !== 64 || digest.toString("base64") !== b64) {
    throw new Error(`non-canonical sha512 integrity: ${integrity}`);
  }
  return digest.toString("base64url");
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

function parseManifest(bytes: Uint8Array): Manifest {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("manifest is not valid UTF-8");
  }
  if (!text || text.startsWith("\uFEFF") || text.includes("\r") || text.includes("\0")) {
    throw new Error("manifest must be non-empty UTF-8 LF without BOM, CR, or NUL");
  }
  const [headerLine, ...rowLines] = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
  if (!headerLine || rowLines.length < 3) {
    throw new Error("manifest must contain header plus runtime, host, and web rows");
  }

  const hdr = headerLine.split("\t");
  const [magic, schema, releaseVersion, target] = hdr;
  if (
    hdr.length !== 4 ||
    magic !== "penguin-harness" ||
    schema !== "1" ||
    !releaseVersion ||
    !SEMVER_RE.test(releaseVersion) ||
    target !== TARGET
  ) {
    throw new Error(`invalid manifest header: ${headerLine}`);
  }

  const seen = new Set<string>();
  const nonRuntime: Entry[] = [];
  const libraries = new Map<string, string>();
  let runtime: Entry | null = null;
  let host: Entry | null = null;
  let hasWeb = false;

  for (let i = 0; i < rowLines.length; i += 1) {
    const lineNo = i + 2;
    const line = rowLines[i];
    const cols = line ? line.split("\t") : [];
    if (cols.length !== 4) throw new Error(`manifest line ${lineNo}: expected 4 tab columns`);
    const [role, name, version, integrity] = cols as [string, string, string, string];
    if (!ROLES.has(role)) throw new Error(`manifest line ${lineNo}: unsupported role ${role}`);
    if (i === 0 && (role !== "runtime" || name !== RUNTIME_PKG)) {
      throw new Error(`manifest line 2: first entry must be runtime ${RUNTIME_PKG}`);
    }
    if (i > 0 && role === "runtime") {
      throw new Error(`manifest line ${lineNo}: duplicate runtime row`);
    }
    if (name.length > 214 || name.includes("..") || !PKG_RE.test(name)) {
      throw new Error(`manifest line ${lineNo}: invalid package ${name}`);
    }
    if (seen.has(name)) throw new Error(`manifest line ${lineNo}: duplicate package ${name}`);
    seen.add(name);
    if (!SEMVER_RE.test(version)) {
      throw new Error(`manifest line ${lineNo}: invalid semver ${version}`);
    }
    const entry: Entry = {
      role: role as Role,
      name,
      version,
      integrity,
      blobKey: integrityToBlobKey(integrity),
    };
    if (entry.role === "runtime") {
      runtime = entry;
      continue;
    }
    if (entry.role === "host") {
      if (host) throw new Error(`manifest line ${lineNo}: duplicate host row`);
      host = entry;
    } else if (entry.role === "web") {
      if (hasWeb) throw new Error(`manifest line ${lineNo}: duplicate web row`);
      hasWeb = true;
    } else if (entry.role === "library") {
      libraries.set(entry.name, entry.version);
    }
    nonRuntime.push(entry);
  }
  if (!runtime || !host || !hasWeb) {
    throw new Error("manifest must contain exactly one runtime, host, and web row");
  }
  return { version: releaseVersion, target, runtime, host, nonRuntime, libraries };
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
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!loc) throw new Error(`redirect (${res.status}) without Location for ${current}`);
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error(`too many redirects fetching ${initialUrl}`);
}

async function ensureVerifiedBlob(
  entry: Entry,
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
  const files = new Map<string, string>();
  const dirs = new Map<string, string>();
  const fold = (p: string) => p.normalize("NFC").toLowerCase();
  const trackDir = (dirPath: string, errPrefix: string) => {
    const key = fold(dirPath);
    if (files.has(key)) throw new Error(`tarball collision: ${errPrefix}`);
    const prev = dirs.get(key);
    if (prev && prev !== dirPath) throw new Error(`tarball collision: ${dirPath} vs ${prev}`);
    if (!prev) dirs.set(key, dirPath);
  };
  return {
    register(relPath, kind, owner) {
      const segs = relPath.split("/");
      for (let i = 1; i < segs.length; i += 1) {
        const anc = segs.slice(0, i).join("/");
        trackDir(anc, `${owner} traverses ${anc}`);
      }
      if (kind === "dir") {
        trackDir(relPath, `dir ${relPath} vs file`);
        return;
      }
      const key = fold(relPath);
      if (files.has(key) || dirs.has(key)) {
        throw new Error(`tarball collision: ${relPath} in ${owner}`);
      }
      files.set(key, relPath);
    },
  };
}

function parseEntrySegments(
  rawPath: string,
  kind: EntryKind,
  expectedTop: string,
  forbiddenTop: ReadonlySet<string>,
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
  if (forbiddenTop.has(firstInside)) {
    throw new Error(`${owner}: forbidden subtree ${expectedTop}/${firstInside}/`);
  }
  return inside;
}

function validateSymlinkTarget(
  target: string,
  inside: readonly string[],
  expectedTop: string,
  forbiddenTop: ReadonlySet<string>,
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
  const first = stack[0];
  if (first === undefined || forbiddenTop.has(first)) {
    throw new Error(`${owner}: symlink enters forbidden target ${JSON.stringify(target)}`);
  }
}

async function extractTarball(opts: {
  filePath: string;
  destRoot: string;
  expectedTop: string;
  forbiddenTop: ReadonlySet<string>;
  tracker: PathTracker;
  owner: string;
  regularOnly: ReadonlySet<string>;
}): Promise<void> {
  const { filePath, destRoot, expectedTop, forbiddenTop, tracker, owner, regularOnly } = opts;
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
      const inside = parseEntrySegments(entry.path, kind, expectedTop, forbiddenTop, owner);
      if (inside === null) continue;
      const relPath = inside.join("/");
      if (regularOnly.has(relPath) && kind !== "file") {
        throw new Error(`${owner}: ${expectedTop}/${relPath} must be a regular file`);
      }
      tracker.register(relPath, kind, owner);

      const targetPath = path.join(destRoot, ...inside);
      if (!targetPath.startsWith(destRoot + path.sep)) {
        throw new Error(`${owner}: path escapes staging root`);
      }
      if (kind === "dir") {
        await fsp.mkdir(targetPath, { recursive: true, mode: 0o755 });
      } else if (kind === "symlink") {
        const linkTarget = entry.linkpath ?? "";
        validateSymlinkTarget(linkTarget, inside, expectedTop, forbiddenTop, owner);
        await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o755 });
        await fsp.symlink(linkTarget, targetPath);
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
  for (const [name, version] of depEntries) {
    const expected = expectedLibraries.get(name);
    if (expected === undefined) {
      throw new Error(`${containerLabel} declares unexpected library ${name}`);
    }
    if (version !== expected) {
      throw new Error(
        `${containerLabel} version mismatch for ${name}: expected ${expected}, ` +
          `got ${JSON.stringify(version)}`,
      );
    }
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

async function validateRuntimePackageJson(pkgPath: string, expectedVersion: string): Promise<void> {
  const pkg = await readStagedJsonObject(pkgPath, "penguin/node/package.json");
  const rootExport = isObj(pkg.exports) ? pkg.exports["."] : pkg.exports;
  const exportOk =
    rootExport === "./bootstrap.mjs" ||
    (isObj(rootExport) &&
      (rootExport.import === "./bootstrap.mjs" || rootExport.default === "./bootstrap.mjs"));
  const single = (v: unknown, want: string) => Array.isArray(v) && v.length === 1 && v[0] === want;
  const meta = isObj(pkg.penguin) ? pkg.penguin : null;

  if (
    pkg.name !== RUNTIME_PKG ||
    pkg.version !== expectedVersion ||
    pkg.type !== "module" ||
    !exportOk ||
    !meta ||
    meta.kind !== "runtime" ||
    meta.runtime !== "node" ||
    meta.entry !== "./bootstrap.mjs" ||
    !single(pkg.os, "linux") ||
    (pkg.cpu !== undefined && !single(pkg.cpu, "x64")) ||
    (meta.os !== undefined && !single(meta.os, "linux")) ||
    !single(meta.arch, "x64")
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
  await validateRuntimePackageJson(
    path.join(penguinRoot, "node", "package.json"),
    manifest.runtime.version,
  );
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
    for (const relDir of [...APP_PLUGIN_DIRS, ...OPTIONAL_APP_PLUGIN_DIRS]) {
      if (await lstatOrNull(path.join(penguinRoot, ...relDir.split("/")), true)) {
        throw new Error(
          `staged layout contains penguin/${relDir} without matching role=library manifest rows`,
        );
      }
    }
    return;
  }
  for (const relDir of APP_PLUGIN_DIRS) {
    await validateDeployedAppPlugins(penguinRoot, relDir, manifest.libraries);
  }
  for (const relDir of OPTIONAL_APP_PLUGIN_DIRS) {
    if (await lstatOrNull(path.join(penguinRoot, ...relDir.split("/")), true)) {
      await validateDeployedAppPlugins(penguinRoot, relDir, manifest.libraries);
    }
  }
}

async function clearDirContents(dirPath: string): Promise<void> {
  const items = await fsp.readdir(dirPath).catch(() => [] as string[]);
  await Promise.all(
    items.map((item) => fsp.rm(path.join(dirPath, item), { recursive: true, force: true })),
  );
}

/** Stages a pinned PenguinHarness release into an empty `stageDir/penguin/{bin,lib,web,node}`. */
export async function bootstrap(
  manifestFile: string,
  registryBase: string,
  stageDir: string,
  cacheDir: string,
): Promise<BootstrapResult> {
  if (!manifestFile || !registryBase || !stageDir || !cacheDir) {
    throw new Error("MANIFEST_FILE, REGISTRY_BASE, STAGE_DIR, and CACHE_DIR are required");
  }
  const registry = validateRegistryBase(registryBase);
  const absStage = path.resolve(stageDir);
  const absCache = path.resolve(cacheDir);
  if (isSameOrInside(absStage, absCache) || isSameOrInside(absCache, absStage)) {
    throw new Error("STAGE_DIR and CACHE_DIR must be disjoint");
  }
  const stageStat = await lstatOrNull(absStage);
  if (stageStat && (!stageStat.isDirectory() || (await fsp.readdir(absStage)).length > 0)) {
    throw new Error(`STAGE_DIR must be an empty directory: ${absStage}`);
  }

  const manifest = parseManifest(await fsp.readFile(path.resolve(manifestFile)));
  await fsp.mkdir(absCache, { recursive: true });
  const runtimeFile = await ensureVerifiedBlob(manifest.runtime, registry, absCache);
  const nonRuntimeFiles: Array<{ entry: Entry; filePath: string }> = [];
  for (const entry of manifest.nonRuntime) {
    nonRuntimeFiles.push({ entry, filePath: await ensureVerifiedBlob(entry, registry, absCache) });
  }

  if (!stageStat) await fsp.mkdir(absStage, { recursive: true, mode: 0o755 });
  const penguinRoot = path.join(absStage, "penguin");
  const nodeRoot = path.join(penguinRoot, "node");
  try {
    await fsp.mkdir(penguinRoot, { recursive: true, mode: 0o755 });
    await extractTarball({
      filePath: runtimeFile,
      destRoot: nodeRoot,
      expectedTop: "package",
      forbiddenTop: new Set(),
      tracker: createPathTracker(),
      owner: `${manifest.runtime.name}@${manifest.runtime.version}`,
      regularOnly: new Set(["bin/node", "bootstrap.mjs", "package.json"]),
    });

    const tracker = createPathTracker();
    const forbiddenTop = new Set(["node", "data"]);
    const regularOnly = new Set(["bin/penguin"]);
    for (const item of nonRuntimeFiles) {
      await extractTarball({
        filePath: item.filePath,
        destRoot: penguinRoot,
        expectedTop: "penguin",
        forbiddenTop,
        tracker,
        owner: `${item.entry.name}@${item.entry.version}`,
        regularOnly,
      });
    }

    for (const [sub, kind] of [
      ["bin", "dir"],
      ["lib", "dir"],
      ["web", "dir"],
      ["node", "dir"],
      ["bin/penguin", "exec"],
      ["node/bin/node", "exec"],
      ["node/bootstrap.mjs", "file"],
    ] as const) {
      await assertStagedPath(path.join(penguinRoot, ...sub.split("/")), kind, `penguin/${sub}`);
    }
    if (await lstatOrNull(path.join(penguinRoot, "data"), true)) {
      throw new Error("staged layout must not contain penguin/data");
    }

    await verifyStagedIdentities(penguinRoot, manifest);
    return { version: manifest.version, target: manifest.target, penguinDir: penguinRoot };
  } catch (err) {
    await clearDirContents(absStage).catch(() => {});
    throw err;
  }
}

export default bootstrap;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [manifestFile, registryBase, stageDir, cacheDir, ...extra] = process.argv.slice(2);
  if (!manifestFile || !registryBase || !stageDir || !cacheDir || extra.length > 0) {
    console.error("usage: node bootstrap.mjs MANIFEST_FILE REGISTRY_BASE STAGE_DIR CACHE_DIR");
    process.exit(1);
  }
  bootstrap(manifestFile, registryBase, stageDir, cacheDir).catch((err) => {
    console.error(`error: ${errMsg(err)}`);
    process.exit(1);
  });
}
