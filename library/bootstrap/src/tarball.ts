/**
 * Package tarball inspection, streaming extraction, and package admission backed by npm's
 * authoritative `tar` (`node-tar` v8) reader.
 *
 * - `extractTarballToDirectory`: streams a tarball from disk in O(1) memory with path safety and
 *   incremental O(N) case/Unicode collision checks. Default `symlinks: "ignore"` skips non-regular
 *   entries; `symlinks: "preserve"` keeps directories and realpath-verified relative symlinks and
 *   refuses unsupported entry types and duplicate paths.
 * - `installPackageTarballToDirectory`: the single owner of package tarball admission (extract,
 *   verify `package.json` name/version, enforce `os`/`cpu`/`libc` and npm-requirement rules, and
 *   chmod `bin` targets) without mutable-prefix side effects (`node_modules/`, `archives/`, or
 *   prefix `package.json` writes). Shared by `library/plugin/src/direct-install.ts` and
 *   `library/bootstrap/src/stage.ts`.
 */
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import fs from "node:fs/promises";
import { isBuiltin } from "node:module";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { init as initEsmLexer, parse as parseEsm } from "es-module-lexer";
import * as tar from "tar";
import { npmNeededBecause, platformRefusal, type PackageManifest } from "./npm-requirement.js";

const { posix } = path;

/** One regular file of the package, by its path inside the package. */
export interface TarballFile {
  data: Uint8Array;
  /** Any execute bit was set in the archive; written as 0o755, else 0o644. */
  executable: boolean;
}

/** Optional safety bounds enforced only when explicitly passed by a caller. */
export interface TarballLimits {
  maxUnpackedBytes?: number | undefined;
  maxFiles?: number | undefined;
}

/** Incremental O(N) case/Unicode and file-vs-directory collision tracker. */
export interface PathCollisionTracker {
  addDir(raw: string, owner?: string): [string, string] | null;
  addLeaf(raw: string, kind?: "file" | "symlink", owner?: string): [string, string] | null;
  get(raw: string): { relPath: string; kind: "file" | "symlink"; owner: string } | undefined;
}

/** Streaming extraction options extending {@link TarballLimits}. */
export interface ExtractTarballOptions extends TarballLimits {
  /** Require every entry's top path segment to match this exact name (e.g. `"package"`). */
  expectedTop?: string | undefined;
  /** `"ignore"` (default) skips non-regular entries; `"preserve"` keeps verified relative symlinks. */
  symlinks?: "ignore" | "preserve" | undefined;
  /** Confine all extracted entries and symlink targets within these relative subtrees. */
  allowedRoots?: readonly string[] | undefined;
  /** Optional shared collision tracker across multiple tarballs extracted into one root. */
  collisions?: PathCollisionTracker | undefined;
  /** Owner label recorded in `collisions`. */
  owner?: string | undefined;
  /** Require gzip magic bytes (`0x1f 0x8b`) before reading. */
  requireGzip?: boolean | undefined;
  /** Folded relative paths that must be regular files (no symlink or directory shadowing). */
  regularOnly?: ReadonlySet<string> | undefined;
  /** Optional hook under `symlinks: "preserve"`; returning `true` consumes and skips writing. */
  skipEntry?:
    | ((
        relPath: string,
        kind: "dir" | "file" | "symlink",
        entry: { size?: number | undefined; body: AsyncIterable<Uint8Array> },
      ) => Promise<boolean>)
    | undefined;
}

/** Summary returned by streaming tarball extraction into a staging directory. */
export interface ExtractedTarball {
  manifestText: string | null;
  hasBindingGyp: boolean;
  files: string[];
  symlinks?: string[];
}

/** Options for admitting and extracting a single package tarball directly into `destDir`. */
export interface InstallPackageTarballOptions extends TarballLimits {
  label?: string | undefined;
  expectedVersion?: string | null | undefined;
  platform?: string | undefined;
  arch?: string | undefined;
  expectedTop?: string | undefined;
  symlinks?: "ignore" | "preserve" | undefined;
  requireGzip?: boolean | undefined;
  /**
   * `"package"` (default) enforces whole-package `npmNeededBecause` rules.
   * `"entry-closure"` admits a package whose standard root ESM entry (`exports["."]`, `main`,
   * or `./index.js`) has a static ESM import graph resolving solely to Node built-ins or contained
   * local files inside `destDir`, without requiring npm to install top-level `dependencies` used
   * only by other subpaths or dev tooling. Runtime dynamic lookups (`require`, `createRequire`,
   * dynamic `import()`) are left to host/runtime contracts (e.g., native assets in `hmr.assetsDir`).
   */
  admissionMode?: "package" | "entry-closure" | undefined;
}

/** Result returned by {@link installPackageTarballToDirectory}. */
export interface InstalledPackageDirectory {
  manifest: PackageManifest;
  version: string;
  files: string[];
  symlinks: string[];
  entry?: string | undefined;
}

/** The archive is refused; the message says why, naming the entry when one is to blame. */
export class TarballError extends Error {}

/** Refusal raised by {@link installPackageTarballToDirectory} when extraction or admission fails. */
export class PackageAdmissionError extends Error {
  readonly label: string;
  readonly reasons?: readonly string[];
  constructor(message: string, label: string, reasons?: readonly string[]) {
    super(message);
    this.name = "PackageAdmissionError";
    this.label = label;
    this.reasons = reasons;
  }
}

const READ_OPTIONS = { strict: true, maxDecompressionRatio: Infinity } as const;
const UNSAFE_PATH_RE = /[\0\\]|^\/|^[A-Za-z]:/;
const foldPath = (p: string): string => p.normalize("NFC").toLowerCase();
const isWithinRoot = (rel: string, root: string): boolean =>
  rel === root || rel.startsWith(`${root}/`);
const isRegularTarEntry = (entry: tar.EntryData): boolean =>
  (entry.type === "File" || entry.type === "ContiguousFile") && !entry.path.endsWith("/");

function isAllowedInRoots(
  rel: string,
  kind: "dir" | "file" | "symlink",
  roots: readonly string[],
): boolean {
  if (roots.some((r) => rel.startsWith(`${r}/`))) return true;
  return kind === "dir" && roots.some((r) => r === rel || r.startsWith(`${rel}/`));
}

/** `path.join('.', path.join('/', p))` over `\` and `:` unified (npm's secureAndUnixifyPath). */
function securePath(ref: string): string {
  const unix = ref.replace(/\\|:/g, "/");
  const secured = posix.join(".", posix.join("/", unix)).replace(/\\|:/g, "/");
  return secured.startsWith("./") ? "" : secured;
}

/** The manifest's `bin` as npm normalizes it (@npmcli/package-json's `bin` and `binDir` steps). */
export function normalizedBins(
  manifest: Record<string, unknown>,
  tree?: { files: Iterable<string> },
): Record<string, string> {
  let bin = manifest.bin as unknown;
  const directories = manifest.directories as { bin?: unknown } | undefined;
  if (
    (bin === undefined || bin === null || bin === "") &&
    typeof directories?.bin === "string" &&
    tree !== undefined
  ) {
    const binPath = securePath(directories.bin);
    const out: Record<string, string> = {};
    for (const file of tree.files) {
      if (binPath === "" || !file.startsWith(`${binPath}/`)) continue;
      const inside = file.slice(binPath.length + 1);
      if (inside === "" || inside.split("/").some((part) => part.startsWith("."))) continue;
      out[posix.basename(inside)] = `${binPath}/${securePath(inside)}`;
    }
    return out;
  }
  if (typeof bin === "string") {
    if (typeof manifest.name !== "string") return {};
    bin = { [manifest.name]: bin };
  } else if (Array.isArray(bin)) {
    bin = Object.fromEntries(
      bin.filter((k): k is string => typeof k === "string").map((k) => [posix.basename(k), k]),
    );
  }
  if (typeof bin !== "object" || bin === null) return {};
  const out: Record<string, string> = {};
  for (const [key, target] of Object.entries(bin as Record<string, unknown>)) {
    if (typeof target !== "string") continue;
    const base = posix.basename(securePath(key));
    const binTarget = securePath(target);
    if (base === "" || binTarget === "") continue;
    out[base] = binTarget;
  }
  return out;
}

/** Strips the archive's top segment and refuses unsafe paths; strict mode enforces exact syntax. */
function parseArchivePath(
  raw: string,
  expectedTop: string | undefined,
  strictKind?: "dir" | "file" | "symlink",
): string | null {
  const unsafe = (why: string) =>
    new TarballError(`the tarball's entry ${JSON.stringify(raw)} ${why}; nothing is installed`);
  if (!raw || raw.includes("\0")) throw unsafe("carries a NUL byte");
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) throw unsafe("is an absolute path");
  if (raw.includes("\\")) throw unsafe("carries a backslash");
  let segments: string[];
  if (strictKind !== undefined) {
    let norm = raw.startsWith("./") ? raw.slice(2) : raw;
    if (strictKind === "dir") norm = norm.endsWith("/") ? norm.slice(0, -1) : norm;
    else if (norm.endsWith("/")) throw unsafe("ends with /");
    segments = norm.split("/");
    if (segments.some((s) => !s || s === "." || s === "..")) {
      throw unsafe("climbs out of the package with ..");
    }
  } else {
    segments = raw.split("/").filter((s) => s !== "" && s !== ".");
    if (segments.includes("..")) throw unsafe("climbs out of the package with ..");
  }
  if (segments.some((s) => s.includes(":"))) throw unsafe("carries a colon");
  if (expectedTop !== undefined && segments[0] !== expectedTop) {
    throw new TarballError(`path ${JSON.stringify(raw)} outside ${expectedTop}/`);
  }
  const inside = segments.slice(1);
  if (inside.length === 0) {
    if (strictKind !== undefined && strictKind !== "dir") {
      throw new TarballError(`root ${segments[0] ?? ""} must be a directory`);
    }
    return null;
  }
  return inside.join("/");
}

function validateSymlinkTarget(
  target: string,
  insidePath: string,
  rootName: string,
  allowedRoots?: readonly string[],
): void {
  if (!target || UNSAFE_PATH_RE.test(target)) {
    throw new TarballError(`unsafe symlink target ${JSON.stringify(target)}`);
  }
  const stack = insidePath.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) throw new TarballError(`symlink escapes ${rootName}/`);
      stack.pop();
    } else {
      if (seg.includes(":")) throw new TarballError("symlink target contains colon");
      stack.push(seg);
    }
  }
  const resolvedRel = stack.join("/");
  if (
    !resolvedRel ||
    (allowedRoots !== undefined && !allowedRoots.some((r) => isWithinRoot(resolvedRel, r)))
  ) {
    throw new TarballError(`symlink enters disallowed target ${JSON.stringify(target)}`);
  }
}

function isSameOrInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

async function verifyExtractedSymlinks(
  symlinks: readonly { relPath: string; target: string }[],
  destDir: string,
  rootLabel: string,
  allowedRoots?: readonly string[],
): Promise<void> {
  if (symlinks.length === 0) return;
  const realRoot = await fs.realpath(destDir);
  const assertReal = async (targetPath: string, label: string, allowRoot: boolean) => {
    let resolved: string;
    try {
      resolved = await fs.realpath(targetPath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new TarballError(`staged symlink ${label} has invalid target: ${msg}`);
    }
    if ((!allowRoot && resolved === realRoot) || !isSameOrInside(resolved, realRoot)) {
      throw new TarballError(`staged symlink ${label} escapes ${rootLabel}/`);
    }
    if (allowedRoots !== undefined && resolved !== realRoot) {
      const rel = path.relative(realRoot, resolved).split(path.sep).join("/");
      if (!allowedRoots.some((r) => isWithinRoot(rel, r))) {
        throw new TarballError(`staged symlink ${label} enters disallowed subtree ${rel}`);
      }
    }
  };
  const allowHopRoot = allowedRoots === undefined || allowedRoots.some((r) => !r.includes("/"));
  for (const { relPath, target } of symlinks) {
    const label = `${rootLabel}/${relPath}`;
    const linkAbs = path.join(realRoot, ...relPath.split("/"));
    const linkDir = path.dirname(linkAbs);
    const segs = target.split("/");
    for (let i = 0; i < segs.length; i += 1) {
      if (segs[i] === "..") {
        await assertReal(`${linkDir}/${segs.slice(0, i + 1).join("/")}`, label, allowHopRoot);
      }
    }
    await assertReal(linkAbs, label, false);
  }
}

const checksumError = () =>
  new TarballError("the tarball header checksum does not match; it is not installed");

function unpackedCapError(maxUnpackedBytes: number): TarballError {
  return new TarballError(
    `the tarball unpacks to more than ${Math.round(maxUnpackedBytes / 1024 / 1024)} MB; it is not installed`,
  );
}

function collisionError([a, b]: [string, string]): TarballError {
  return new TarballError(
    `the tarball's entries ${JSON.stringify(a)} and ${JSON.stringify(b)} would land on one path on some file systems; it is not installed`,
  );
}

function isNoEntries(err: unknown): boolean {
  const e = err as { tarCode?: unknown; message?: unknown } | null;
  return (
    e?.tarCode === "TAR_BAD_ARCHIVE" &&
    typeof e.message === "string" &&
    /unrecognized archive format/i.test(e.message)
  );
}

function mapTarError(err: unknown, gzipped: boolean): TarballError {
  if (err instanceof TarballError) return err;
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err);
  if (
    typeof code === "string" &&
    (code.startsWith("Z_") || code === "ERR_ZLIB_INITIALIZATION_FAILED")
  ) {
    return new TarballError(
      `the tarball is not a readable gzip archive (${msg}); it is not installed`,
    );
  }
  if (/checksum/i.test(msg)) return checksumError();
  if (/truncated|unexpected eof|premature|cut off/i.test(msg)) {
    return new TarballError("the tarball is truncated; it is not installed");
  }
  if (gzipped && /zlib|gzip|incorrect header|unexpected end/i.test(msg)) {
    return new TarballError(
      `the tarball is not a readable gzip archive (${msg}); it is not installed`,
    );
  }
  return new TarballError(`the tarball could not be read (${msg}); it is not installed`);
}

/** Incremental O(N) case/Unicode and file-vs-directory collision tracker. */
export function createCollisionTracker(strictUnique = false): PathCollisionTracker {
  const files = new Map<string, { relPath: string; kind: "file" | "symlink"; owner: string }>();
  const dirs = new Map<string, string>();
  const trackDir = (raw: string, ownerRaw: string): [string, string] | null => {
    const folded = foldPath(raw);
    const existingFile = files.get(folded);
    if (existingFile !== undefined) return [existingFile.relPath, ownerRaw];
    const existingDir = dirs.get(folded);
    if (strictUnique && existingDir !== undefined && existingDir !== raw) {
      return [existingDir, raw];
    }
    if (existingDir === undefined) dirs.set(folded, strictUnique ? raw : ownerRaw);
    return null;
  };
  return {
    get: (raw) => files.get(foldPath(raw)),
    addDir(raw) {
      const parts = raw.split("/");
      for (let i = 1; i < parts.length; i += 1) {
        const hit = trackDir(parts.slice(0, i).join("/"), raw);
        if (hit !== null) return hit;
      }
      return trackDir(raw, raw);
    },
    addLeaf(raw, kind = "file", owner = "") {
      const folded = foldPath(raw);
      const seen = files.get(folded);
      if (seen !== undefined && (strictUnique || seen.relPath !== raw)) return [seen.relPath, raw];
      const underDir = dirs.get(folded);
      if (underDir !== undefined) return [raw, underDir];
      const parts = raw.split("/");
      for (let i = 1; i < parts.length; i += 1) {
        const hit = trackDir(parts.slice(0, i).join("/"), raw);
        if (hit !== null) return hit;
      }
      files.set(folded, { relPath: raw, kind, owner });
      return null;
    },
  };
}

/** Two of `paths` that a file system would take for one (case/Unicode or file-vs-dir collision). */
export function collidingPaths(paths: Iterable<string>): [string, string] | null {
  const tracker = createCollisionTracker(false);
  for (const raw of paths) {
    const hit = tracker.addLeaf(raw);
    if (hit !== null) return hit;
  }
  return null;
}

const inflateBound = (maxUnpackedBytes: number): number => 4 * maxUnpackedBytes + 1024 * 1024;

/** Synchronous in-memory parser of regular files inside a package tarball (gzipped or plain). */
export function readPackageTarball(
  archive: Uint8Array,
  { maxUnpackedBytes, maxFiles }: TarballLimits = {},
): Map<string, TarballFile> {
  if (archive.byteLength === 0) {
    throw new TarballError("the tarball is empty; it is not installed");
  }
  const gzipped = archive.byteLength >= 2 && archive[0] === 0x1f && archive[1] === 0x8b;
  let plain: Uint8Array = archive;
  if (gzipped) {
    try {
      plain = gunzipSync(
        archive,
        maxUnpackedBytes === undefined ? {} : { maxOutputLength: inflateBound(maxUnpackedBytes) },
      );
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === "ERR_BUFFER_TOO_LARGE") {
        throw unpackedCapError(maxUnpackedBytes!);
      }
      throw mapTarError(err, true);
    }
  } else if (maxUnpackedBytes !== undefined && archive.byteLength > maxUnpackedBytes) {
    throw unpackedCapError(maxUnpackedBytes);
  }
  const rem = plain.byteLength % 512;
  if (rem !== 0 && plain.subarray(plain.byteLength - rem).some((b) => b !== 0)) {
    throw new TarballError("the tarball is truncated; it is not installed");
  }

  const files = new Map<string, TarballFile>();
  let unpackedBytes = 0;
  let sawValidEntry = false;
  try {
    for (const entry of tar.entriesSync(plain, READ_OPTIONS)) {
      sawValidEntry = true;
      unpackedBytes += 512;
      if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
        throw unpackedCapError(maxUnpackedBytes);
      }
      const inside = parseArchivePath(entry.path, undefined);
      if (inside === null || !isRegularTarEntry(entry)) continue;
      const chunks: Uint8Array[] = [];
      for (const chunk of entry.body) {
        unpackedBytes += chunk.byteLength;
        if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
          throw unpackedCapError(maxUnpackedBytes);
        }
        chunks.push(chunk.slice());
      }
      files.set(inside, {
        data: chunks.length === 1 ? chunks[0]! : new Uint8Array(Buffer.concat(chunks)),
        executable: ((entry.mode ?? 0) & 0o111) !== 0,
      });
      if (maxFiles !== undefined && files.size > maxFiles) {
        throw new TarballError(
          `the tarball carries more than ${maxFiles} files; it is not installed`,
        );
      }
    }
  } catch (err) {
    if (!sawValidEntry && isNoEntries(err)) {
      if (!plain.some((b) => b !== 0)) return files;
      throw checksumError();
    }
    throw mapTarError(err, gzipped);
  }
  if (!sawValidEntry && plain.some((b) => b !== 0)) throw checksumError();
  const collision = collidingPaths(files.keys());
  if (collision !== null) throw collisionError(collision);
  return files;
}

async function probeTarballFile(filePath: string): Promise<{ gzipped: boolean; size: number }> {
  const probe = Buffer.alloc(2);
  let probeBytes = 0;
  let size = 0;
  const fh = await fs.open(filePath, "r");
  try {
    size = (await fh.stat()).size;
    probeBytes = (await fh.read(probe, 0, 2, 0)).bytesRead;
  } finally {
    await fh.close();
  }
  if (probeBytes === 0) throw new TarballError("the tarball is empty; it is not installed");
  return { gzipped: probeBytes >= 2 && probe[0] === 0x1f && probe[1] === 0x8b, size };
}

function closedOf(stream: NodeJS.EventEmitter & { readonly closed: boolean }): Promise<void> {
  if (stream.closed) return Promise.resolve();
  return new Promise<void>((done) => stream.once("close", () => done()));
}

function writeChunk(ws: WriteStream, chunk: Uint8Array, failed: () => Error | null): Promise<void> {
  if (ws.write(chunk)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onDrain = () => {
      ws.off("close", onClose);
      resolve();
    };
    const onClose = () => {
      ws.off("drain", onDrain);
      reject(failed() ?? new Error("the file closed before it was written"));
    };
    ws.once("drain", onDrain);
    ws.once("close", onClose);
  });
}

function classifyStrictEntry(entry: tar.EntryData): "dir" | "file" | "symlink" {
  const entrySize = entry.size ?? 0;
  if (entry.type === "Directory") {
    if (entrySize !== 0) throw new TarballError("directory with non-zero size");
    return "dir";
  }
  if (entry.type === "File" || entry.type === "ContiguousFile") {
    return entry.path.endsWith("/") && entrySize === 0 ? "dir" : "file";
  }
  if (entry.type === "SymbolicLink") {
    if (entrySize !== 0) throw new TarballError("symlink with non-zero size");
    return "symlink";
  }
  throw new TarballError(`unsupported tar member type ${JSON.stringify(entry.type)}`);
}

/**
 * Streams a gzipped or plain tarball from disk directly into `destDir` in O(1) memory with
 * backpressure. Settles only once every opened write stream is closed.
 */
export async function extractTarballToDirectory(
  filePath: string,
  destDir: string,
  {
    maxUnpackedBytes,
    maxFiles,
    expectedTop,
    symlinks = "ignore",
    allowedRoots,
    collisions: sharedCollisions,
    owner = "",
    requireGzip = false,
    regularOnly,
    skipEntry,
  }: ExtractTarballOptions = {},
): Promise<ExtractedTarball> {
  const { gzipped, size } = await probeTarballFile(filePath);
  if (requireGzip && !gzipped) {
    throw new TarballError("the tarball is not a readable gzip archive; it is not installed");
  }
  if (!gzipped && maxUnpackedBytes !== undefined && size > maxUnpackedBytes) {
    throw unpackedCapError(maxUnpackedBytes);
  }
  const preserveLinks = symlinks === "preserve";
  const directoryMode = preserveLinks ? 0o755 : 0o777;
  const resolvedDest = path.resolve(destDir);
  await fs.mkdir(resolvedDest, { recursive: true, mode: directoryMode });

  let sawValidEntry = false;
  let unpackedBytes = 0;
  let manifestChunks: Uint8Array[] | null = null;
  let hasBindingGyp = false;
  const extractedFiles = new Set<string>();
  const trackedSymlinks: Array<{ relPath: string; target: string }> = [];
  const collisions = sharedCollisions ?? createCollisionTracker(preserveLinks);
  const fileStream = createReadStream(filePath);
  const opened: WriteStream[] = [];
  let writeError: Error | null = null;
  const capCheck = () => {
    if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
      throw unpackedCapError(maxUnpackedBytes);
    }
  };
  const rootLabel = expectedTop ?? "package";

  try {
    for await (const entry of tar.entries(fileStream, READ_OPTIONS)) {
      if (writeError !== null) throw writeError;
      sawValidEntry = true;
      unpackedBytes += 512;
      capCheck();

      const kind: "dir" | "file" | "symlink" = preserveLinks ? classifyStrictEntry(entry) : "file";
      const inside = parseArchivePath(entry.path, expectedTop, preserveLinks ? kind : undefined);
      if (inside === null || (!preserveLinks && !isRegularTarEntry(entry))) continue;

      if (preserveLinks && skipEntry !== undefined && (await skipEntry(inside, kind, entry))) {
        continue;
      }
      if (allowedRoots !== undefined && !isAllowedInRoots(inside, kind, allowedRoots)) {
        throw new TarballError(`path ${rootLabel}/${inside} is outside allowed roots`);
      }
      if (regularOnly !== undefined) {
        const segs = inside.split("/");
        for (let i = 1; i < segs.length; i += 1) {
          const anc = segs.slice(0, i).join("/");
          if (regularOnly.has(foldPath(anc))) {
            throw new TarballError(`${rootLabel}/${anc} must be a regular file`);
          }
        }
        if (regularOnly.has(foldPath(inside)) && kind !== "file") {
          throw new TarballError(`${rootLabel}/${inside} must be a regular file`);
        }
      }
      const collision =
        kind === "dir" ? collisions.addDir(inside, owner) : collisions.addLeaf(inside, kind, owner);
      if (collision !== null) throw collisionError(collision);

      const target = path.join(resolvedDest, ...inside.split("/"));
      if (!target.startsWith(resolvedDest + path.sep)) {
        throw new TarballError(
          `the tarball's entry ${JSON.stringify(inside)} leaves its directory; nothing is installed`,
        );
      }
      if (kind === "dir") {
        await fs.mkdir(target, { recursive: true, mode: directoryMode });
        continue;
      }
      if (kind === "symlink") {
        const linkTarget = entry.linkpath ?? "";
        validateSymlinkTarget(linkTarget, inside, rootLabel, allowedRoots);
        await fs.mkdir(path.dirname(target), { recursive: true, mode: directoryMode });
        await fs.symlink(linkTarget, target);
        trackedSymlinks.push({ relPath: inside, target: linkTarget });
        continue;
      }

      extractedFiles.add(inside);
      if (maxFiles !== undefined && extractedFiles.size > maxFiles) {
        throw new TarballError(
          `the tarball carries more than ${maxFiles} files; it is not installed`,
        );
      }
      if (inside === "binding.gyp") hasBindingGyp = true;
      const isManifest = inside === "package.json";
      if (isManifest) manifestChunks = [];

      await fs.mkdir(path.dirname(target), { recursive: true, mode: directoryMode });
      const mode = ((entry.mode ?? 0) & 0o111) !== 0 ? 0o755 : 0o644;
      const ws = createWriteStream(target, preserveLinks ? { flags: "wx", mode } : { mode });
      opened.push(ws);
      ws.on("error", (err) => {
        writeError ??= err;
      });
      for await (const chunk of entry.body) {
        unpackedBytes += chunk.byteLength;
        capCheck();
        if (isManifest) manifestChunks?.push(chunk.slice());
        await writeChunk(ws, chunk, () => writeError);
      }
      ws.end();
    }
    await Promise.all(opened.map(closedOf));
    if (writeError !== null) throw writeError;
    if (preserveLinks) {
      await verifyExtractedSymlinks(trackedSymlinks, resolvedDest, rootLabel, allowedRoots);
    }
  } catch (err) {
    for (const ws of opened) ws.destroy();
    fileStream.destroy();
    await Promise.all([...opened, fileStream].map(closedOf));
    if (!sawValidEntry && isNoEntries(err)) throw checksumError();
    throw mapTarError(err, gzipped);
  }
  fileStream.destroy();
  await closedOf(fileStream);
  if (!sawValidEntry && size > 0) throw checksumError();
  return {
    manifestText: manifestChunks === null ? null : Buffer.concat(manifestChunks).toString("utf8"),
    hasBindingGyp,
    files: [...extractedFiles],
    ...(preserveLinks ? { symlinks: trackedSymlinks.map((s) => s.relPath) } : {}),
  };
}

const PLUGIN_CODE_EXTS = new Set([".js", ".mjs", ".cjs"]);
const ESM_LOCAL_EXTS = new Set([".js", ".mjs", ".json"]);

const ROOT_EXPORT_CONDITIONS = new Set(["node", "node-addons", "import", "module-sync", "default"]);

// Matches Node ESM PACKAGE_TARGET_RESOLVE for root imports:
// - unmatched condition branches return undefined and fall through;
// - null or invalid targets return null and block subsequent condition keys;
// - arrays try elements in order (skipping unmatched and null/invalid fallbacks, empty -> null).
function selectExportCondition(value: unknown): string | null | undefined {
  if (typeof value === "string") {
    if (!value.startsWith("./")) return null;
    const segments = value.slice(2).split("/");
    return segments.some((s) => s === "." || s === ".." || s === "node_modules") ? null : value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    let sawNull = false;
    for (const item of value) {
      const hit = selectExportCondition(item);
      if (typeof hit === "string") return hit;
      if (hit === null) sawNull = true;
    }
    return sawNull ? null : undefined;
  }
  if (value === null || typeof value !== "object") return null;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (!ROOT_EXPORT_CONDITIONS.has(key)) continue;
    const hit = selectExportCondition(nested);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function normalizeRootEntryTarget(target: string, allowBareRelative: boolean): string | null {
  if (
    target.length === 0 ||
    target.includes("\\") ||
    target.includes("\0") ||
    target.includes("*") ||
    target.startsWith("/")
  ) {
    return null;
  }
  let stripped: string;
  if (target.startsWith("./")) {
    stripped = target.slice(2);
  } else if (allowBareRelative) {
    stripped = target;
  } else {
    return null;
  }
  const segments = stripped.split("/");
  const leaf = segments[segments.length - 1];
  if (
    leaf === undefined ||
    segments.some((s) => s === "" || s === "." || s === ".." || s === "node_modules")
  ) {
    return null;
  }
  if (!PLUGIN_CODE_EXTS.has(path.extname(leaf).toLowerCase())) return null;
  return segments.join("/");
}

/**
 * Resolves the package's standard Node root entry (`exports["."]` -> `main` -> `./index.js`).
 * Returns `null` when declared but syntactically invalid/uncontained (or when `exports` is a
 * subpath-only map with no `"."` root entry), or the normalized relative POSIX path inside the
 * package (e.g. `"dist/index.js"`).
 */
export function resolveRootEntryPath(manifest: PackageManifest): string | null {
  const exp = manifest.exports;
  if (exp !== undefined && exp !== null) {
    let target: string | null | undefined;
    if (typeof exp === "string" || Array.isArray(exp)) {
      target = selectExportCondition(exp);
    } else if (typeof exp === "object") {
      const table = exp as Record<string, unknown>;
      const keys = Object.keys(table);
      if (keys.length > 0 && keys.every((k) => k.startsWith("."))) {
        target = Object.hasOwn(table, ".") ? selectExportCondition(table["."]) : null;
      } else if (keys.length > 0 && keys.every((k) => !k.startsWith("."))) {
        target = selectExportCondition(table);
      }
    }
    return typeof target === "string" ? normalizeRootEntryTarget(target, false) : null;
  }
  if (typeof manifest.main === "string") {
    return normalizeRootEntryTarget(manifest.main, true);
  }
  return "index.js";
}

async function hasNestedPackageJson(startDir: string, stopDir: string): Promise<boolean> {
  const stop = path.resolve(stopDir);
  let cursor = path.resolve(startDir);
  while (cursor !== stop) {
    try {
      await fs.lstat(path.join(cursor, "package.json"));
      return true;
    } catch {
      // keep walking toward stopDir
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) return true;
    cursor = parent;
  }
  return false;
}

async function resolveContainedLocalFile(
  candidate: string,
  destDir: string,
  realRoot: string,
  allowedExts: ReadonlySet<string>,
): Promise<{ abs: string; rel: string; ext: string } | null> {
  let realFile: string;
  try {
    realFile = await fs.realpath(candidate);
  } catch {
    return null;
  }
  if (realFile === realRoot || !isSameOrInside(realFile, realRoot)) return null;
  const rel = path.relative(realRoot, realFile).split(path.sep).join("/");
  if (rel.split("/").includes("node_modules")) return null;
  const ext = path.extname(realFile).toLowerCase();
  if (!allowedExts.has(ext)) return null;
  try {
    const st = await fs.stat(realFile);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  if (
    (await hasNestedPackageJson(path.dirname(candidate), destDir)) ||
    (await hasNestedPackageJson(path.dirname(realFile), realRoot))
  ) {
    return null;
  }
  return { abs: realFile, rel, ext };
}

function isEsmCodeExtension(ext: string, packageIsEsm: boolean): boolean {
  return ext === ".mjs" || (ext === ".js" && packageIsEsm);
}

/**
 * Statically verifies that `code` is a self-contained single-file ESM platform bundle
 * matching `HmrHost`'s contract (`export { ... as hotPlatform }` / `export const hotPlatform`,
 * static imports strictly limited to Node built-ins) without executing any package code.
 */
export async function verifyStandalonePlatformBundleSource(
  code: string,
  label: string,
): Promise<void> {
  await initEsmLexer;
  let imports: ReturnType<typeof parseEsm>[0];
  let exports: ReturnType<typeof parseEsm>[1];
  try {
    [imports, exports] = parseEsm(code);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${label} is not a valid ES module (${msg})`);
  }
  if (!exports.some((exp) => exp.n === "hotPlatform")) {
    throw new Error(
      `${label} does not export 'hotPlatform' ` +
        `(a carried main application must ship a standalone ESM platform bundle)`,
    );
  }
  for (const imp of imports) {
    // Static ESM module requests only (`d === -1`); dynamic `import()` (`d > -1`) and
    // `import.meta` (`d === -2`) are runtime expressions, not link-time imports.
    if (imp.d !== -1) continue;
    const spec = imp.n;
    if (spec === undefined) {
      throw new Error(`${label} contains an unparseable static import`);
    }
    if (!isBuiltin(spec)) {
      throw new Error(
        `${label} has non-builtin static import ${JSON.stringify(spec)}; ` +
          `a carried main application must be a self-contained single-file ESM bundle`,
      );
    }
  }
}

/**
 * Resolves a package's standard root entry and statically verifies it is a self-contained
 * single-file ESM platform bundle whose raw bytes can be carried directly into `hmr/store`.
 */
export async function verifyStandalonePlatformBundle(
  destDir: string,
  manifest: PackageManifest,
  ownerLabel: string,
): Promise<{ entryRel: string; bytes: Buffer }> {
  const entryRel = resolveRootEntryPath(manifest);
  if (entryRel === null) {
    throw new Error(`${ownerLabel} has no resolvable root entry`);
  }
  const resolvedDest = path.resolve(destDir);
  let realRoot: string;
  try {
    realRoot = await fs.realpath(resolvedDest);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${ownerLabel} directory could not be resolved (${msg})`);
  }
  const entryFile = await resolveContainedLocalFile(
    path.resolve(resolvedDest, ...entryRel.split("/")),
    resolvedDest,
    realRoot,
    PLUGIN_CODE_EXTS,
  );
  if (entryFile === null) {
    throw new Error(
      `${ownerLabel} root entry ${JSON.stringify(`./${entryRel}`)} is missing or outside the package`,
    );
  }
  if (!isEsmCodeExtension(entryFile.ext, manifest.type === "module")) {
    throw new Error(
      `${ownerLabel} root entry ${JSON.stringify(`./${entryFile.rel}`)} must be an ES module (.mjs, or .js with "type": "module")`,
    );
  }
  const bytes = await fs.readFile(entryFile.abs);
  await verifyStandalonePlatformBundleSource(
    bytes.toString("utf8"),
    `${ownerLabel} (${entryFile.rel})`,
  );
  return { entryRel: entryFile.rel, bytes };
}

/**
 * Verifies that a package's root ESM entry and its transitive static ESM imports (`import` /
 * `export ... from`) resolve solely to Node built-ins or contained local ESM/JSON files inside
 * `destDir`, without executing package code or attempting whole-program CJS/dynamic resolution.
 */
async function verifyEntryStaticImports(
  destDir: string,
  entryRel: string,
  manifest: PackageManifest,
): Promise<{ entry: string; unresolved: string[] }> {
  const resolvedDest = path.resolve(destDir);
  let realRoot: string;
  try {
    realRoot = await fs.realpath(resolvedDest);
  } catch {
    return {
      entry: entryRel,
      unresolved: [`package directory ${resolvedDest} could not be resolved`],
    };
  }
  const entryCandidate = path.resolve(resolvedDest, ...entryRel.split("/"));
  const entryFile = await resolveContainedLocalFile(
    entryCandidate,
    resolvedDest,
    realRoot,
    PLUGIN_CODE_EXTS,
  );
  if (entryFile === null) {
    return {
      entry: entryRel,
      unresolved: [
        `root entry ${JSON.stringify(`./${entryRel}`)} is missing or outside the package`,
      ],
    };
  }
  const packageIsEsm = manifest.type === "module";
  if (!isEsmCodeExtension(entryFile.ext, packageIsEsm)) {
    return {
      entry: entryFile.rel,
      unresolved: [
        `root entry ${JSON.stringify(`./${entryFile.rel}`)} must be an ES module (.mjs, or .js with "type": "module")`,
      ],
    };
  }

  await initEsmLexer;
  const visited = new Set<string>([entryFile.rel]);
  const unresolved: string[] = [];
  const queue: Array<{ abs: string; rel: string; ext: string }> = [entryFile];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.ext === ".json") continue;
    let code: string;
    try {
      code = await fs.readFile(current.abs, "utf8");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      unresolved.push(`${current.rel} could not be read (${msg})`);
      continue;
    }
    let imports: ReturnType<typeof parseEsm>[0];
    try {
      [imports] = parseEsm(code);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      unresolved.push(`${current.rel} could not be parsed (${msg})`);
      continue;
    }
    for (const imp of imports) {
      // Static ESM module requests only (`d === -1`); dynamic `import()` (`d > -1`) and
      // `import.meta` (`d === -2`) are runtime expressions, not static link-time imports.
      if (imp.d !== -1) continue;
      const spec = imp.n;
      if (spec === undefined) {
        unresolved.push(`unparseable static import in ${current.rel}`);
        continue;
      }
      if (isBuiltin(spec)) continue;
      if (spec.startsWith("./") || spec.startsWith("../")) {
        if (
          spec.includes("\0") ||
          spec.includes("\\") ||
          spec.includes("?") ||
          spec.includes("#")
        ) {
          unresolved.push(`disallowed local import ${JSON.stringify(spec)} (from ${current.rel})`);
          continue;
        }
        const resolvedLocal = await resolveContainedLocalFile(
          path.resolve(path.dirname(current.abs), spec),
          resolvedDest,
          realRoot,
          ESM_LOCAL_EXTS,
        );
        if (
          resolvedLocal === null ||
          (resolvedLocal.ext !== ".json" && !isEsmCodeExtension(resolvedLocal.ext, packageIsEsm))
        ) {
          unresolved.push(
            `missing or uncontained local import ${JSON.stringify(spec)} (from ${current.rel})`,
          );
          continue;
        }
        if (!visited.has(resolvedLocal.rel)) {
          visited.add(resolvedLocal.rel);
          queue.push(resolvedLocal);
        }
        continue;
      }
      unresolved.push(
        `unresolved external dependency ${JSON.stringify(spec)} (from ${current.rel})`,
      );
    }
  }

  return { entry: entryFile.rel, unresolved };
}

/**
 * Single owner of package tarball extraction and admission without npm: extracts `tarballPath`
 * into `destDir`, verifies `package.json` `name`/`version`, checks `os`/`cpu`/`libc` and
 * npm-requirement rules (`dependencies`, install scripts, `binding.gyp`), and marks `bin`
 * targets executable. Performs no mutable-prefix side effects (`node_modules/`, `archives/`,
 * or prefix `package.json` writes).
 */
export async function installPackageTarballToDirectory(
  tarballPath: string,
  destDir: string,
  expectedName: string,
  options: InstallPackageTarballOptions = {},
): Promise<InstalledPackageDirectory> {
  const {
    expectedVersion = null,
    platform,
    arch,
    expectedTop,
    symlinks,
    requireGzip,
    maxUnpackedBytes,
    maxFiles,
    admissionMode = "package",
  } = options;
  const label =
    options.label ??
    (expectedVersion !== null ? `${expectedName}@${expectedVersion}` : expectedName);
  let extracted: ExtractedTarball;
  try {
    extracted = await extractTarballToDirectory(tarballPath, destDir, {
      expectedTop,
      symlinks,
      requireGzip,
      maxUnpackedBytes,
      maxFiles,
    });
  } catch (err) {
    if (err instanceof TarballError) {
      throw new PackageAdmissionError(`${label}: ${err.message}`, label);
    }
    throw err;
  }
  let manifest: PackageManifest | null = null;
  try {
    manifest =
      extracted.manifestText === null
        ? null
        : (JSON.parse(extracted.manifestText) as PackageManifest);
  } catch {
    manifest = null;
  }
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new PackageAdmissionError(
      `${label}: the tarball carries no readable package.json; it is not installed`,
      label,
    );
  }
  const version = typeof manifest.version === "string" ? manifest.version : "";
  const effectiveLabel = expectedVersion === null ? `${expectedName}@${version}` : label;
  const targetVersion = expectedVersion ?? version;
  if (manifest.name !== expectedName || manifest.version !== targetVersion) {
    throw new PackageAdmissionError(
      `${effectiveLabel}: the tarball's package.json says ${JSON.stringify(manifest.name)}@${JSON.stringify(manifest.version)}, not the ${effectiveLabel} that was asked for; it is not installed`,
      effectiveLabel,
    );
  }
  const platformProblem = platformRefusal(manifest, platform, arch);
  if (platformProblem !== null) {
    throw new PackageAdmissionError(
      `${effectiveLabel} does not install on this machine: ${platformProblem}.`,
      effectiveLabel,
    );
  }
  let verifiedEntry: string | undefined;
  const rootEntry = admissionMode === "entry-closure" ? resolveRootEntryPath(manifest) : undefined;
  if (rootEntry === null) {
    throw new PackageAdmissionError(
      `${effectiveLabel}: declares an invalid root entry; it is not installed`,
      effectiveLabel,
    );
  }
  const reasons = npmNeededBecause(manifest, {
    bindingGyp: extracted.hasBindingGyp,
    ignoreDependencies: rootEntry !== undefined,
  });
  if (reasons.length > 0) {
    throw new PackageAdmissionError(
      `${effectiveLabel} needs npm to install: ${reasons.join("; ")}`,
      effectiveLabel,
      reasons,
    );
  }
  if (rootEntry !== undefined) {
    const closure = await verifyEntryStaticImports(destDir, rootEntry, manifest);
    if (closure.unresolved.length > 0) {
      throw new PackageAdmissionError(
        `${effectiveLabel} root entry has unresolved dependencies: ${closure.unresolved.join("; ")}`,
        effectiveLabel,
        closure.unresolved,
      );
    }
    verifiedEntry = closure.entry;
  }
  for (const target of Object.values(normalizedBins(manifest, { files: extracted.files }))) {
    const file = path.join(destDir, ...target.split("/"));
    await fs.chmod(file, 0o755).catch(() => undefined);
  }
  return {
    manifest,
    version,
    files: extracted.files,
    symlinks: extracted.symlinks ?? [],
    ...(verifiedEntry !== undefined ? { entry: verifiedEntry } : {}),
  };
}

/** Streams a tarball from disk in O(1) memory to extract only package-root `package.json` text. */
export async function readTarballPackageJson(filePath: string): Promise<string | null> {
  const { gzipped } = await probeTarballFile(filePath);
  const fileStream = createReadStream(filePath);
  try {
    for await (const entry of tar.entries(fileStream, READ_OPTIONS)) {
      const inside = parseArchivePath(entry.path, undefined);
      if (inside === "package.json" && isRegularTarEntry(entry)) {
        return Buffer.from(await entry.bytes()).toString("utf8");
      }
    }
    return null;
  } catch (err) {
    throw mapTarError(err, gzipped);
  } finally {
    fileStream.destroy();
    await closedOf(fileStream);
  }
}
