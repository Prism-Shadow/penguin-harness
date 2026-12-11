/**
 * Package tarball inspection and streaming extraction backed by npm's authoritative `tar`
 * (`node-tar` v8) reader:
 *
 * - `extractTarballToDirectory(filePath, destDir)`: streams a verified tarball from disk
 *   directly into a staging directory in constant O(1) memory (no hardcoded file-size,
 *   unpacked-size, or file-count caps unless explicitly supplied by a caller), while enforcing
 *   path safety (no absolute paths, `..`, backslashes, colons, or case/Unicode collisions) and
 *   ignoring links/devices/FIFOs.
 * - `readTarballPackageJson(filePath)`: streams a staged tarball from disk in constant O(1)
 *   memory to read only the package-root `package.json` text, skipping the bodies of all other
 *   entries of any size unread.
 * - `readPackageTarball(archive)`: synchronous in-memory parser for callers/tests that already
 *   hold a tarball buffer.
 *
 * Every reader runs tar's `strict` mode, so an archive that other tar programs would read
 * differently (tar's `TAR_BAD_ARCHIVE`) is refused rather than half-read, and sets no
 * decompression ratio limit: a package compresses as well as it compresses, and the caps a caller
 * passes are what bound it.
 */
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import * as tar from "tar";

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

/** Summary returned by streaming tarball extraction into a staging directory. */
export interface ExtractedTarball {
  /** Raw UTF-8 text of package-root `package.json`, or null if absent. */
  manifestText: string | null;
  /** Whether the archive carried a root `binding.gyp`. */
  hasBindingGyp: boolean;
  /** Relative POSIX paths of every regular file extracted into `destDir`. */
  files: string[];
}

/** The archive is refused; the message says why, naming the entry when one is to blame. */
export class TarballError extends Error {}

/**
 * The path of an entry inside the package, its first segment stripped; null when nothing is
 * left (the top directory itself). Throws for a path that could land outside the package.
 */
function packagePath(raw: string): string | null {
  const unsafe = (why: string) =>
    new TarballError(`the tarball's entry ${JSON.stringify(raw)} ${why}; nothing is installed`);
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) throw unsafe("is an absolute path");
  if (raw.includes("\\")) throw unsafe("carries a backslash");
  const segments = raw.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.includes("..")) throw unsafe("climbs out of the package with ..");
  if (segments.some((s) => s.includes(":"))) throw unsafe("carries a colon");
  const inside = segments.slice(1);
  return inside.length === 0 ? null : inside.join("/");
}

/** Maps an error of the tar reader, zlib or the file system into a clear `TarballError`. */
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

/** The options every reader here passes to tar. */
const READ_OPTIONS = { strict: true, maxDecompressionRatio: Infinity } as const;

function isRegularTarEntry(entry: tar.EntryData): boolean {
  return (entry.type === "File" || entry.type === "ContiguousFile") && !entry.path.endsWith("/");
}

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

/**
 * How far an in-memory gzip may inflate under `maxUnpackedBytes`. The cap counts each entry's
 * header and body; the tar stream around them adds each body's padding to 512 bytes, PAX and long
 * name records, and the end blocks, which can take a package of tiny files with long names to
 * three or four times its counted size. The bound is there so a small gzip of zeros cannot
 * inflate past memory before the counting below sees a single entry; one past it is refused as
 * over the cap.
 */
const inflateBound = (maxUnpackedBytes: number): number => 4 * maxUnpackedBytes + 1024 * 1024;

/**
 * The regular files of a package tarball (gzipped or plain), by their path inside the package,
 * parsed by npm's authoritative tar reader. Enforces `maxUnpackedBytes` and `maxFiles` only
 * when explicitly passed by the caller.
 */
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
      const inside = packagePath(entry.path);
      if (inside === null || !isRegularTarEntry(entry)) continue;
      const chunks: Uint8Array[] = [];
      for (const chunk of entry.body) {
        unpackedBytes += chunk.byteLength;
        if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
          throw unpackedCapError(maxUnpackedBytes);
        }
        // A chunk is a view into the input; the file keeps a copy of its own.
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
      // tar refuses an archive with no entries under `strict`. One of nothing but zero blocks is
      // an empty package, which the callers report in their own words; any other has no header
      // that checks out.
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

/** tar's refusal of an archive in which it found no header at all (under `strict`). */
function isNoEntries(err: unknown): boolean {
  const e = err as { tarCode?: unknown; message?: unknown } | null;
  return (
    e?.tarCode === "TAR_BAD_ARCHIVE" &&
    typeof e.message === "string" &&
    /unrecognized archive format/i.test(e.message)
  );
}

const checksumError = () =>
  new TarballError("the tarball header checksum does not match; it is not installed");

/**
 * Two of `paths` that a file system would take for one: a file that is also another file's
 * directory, or two names equal once case and Unicode normalisation are folded (macOS and
 * Windows fold one or both). Null when there are none; a path listed twice is not a pair.
 */
export function collidingPaths(paths: Iterable<string>): [string, string] | null {
  const fold = (p: string) => p.normalize("NFC").toLowerCase();
  const files = new Map<string, string>();
  const dirs = new Map<string, string>();
  for (const raw of paths) {
    const folded = fold(raw);
    const seen = files.get(folded);
    if (seen !== undefined && seen !== raw) return [seen, raw];
    files.set(folded, raw);
    const parts = folded.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const dir = parts.slice(0, i).join("/");
      if (!dirs.has(dir)) dirs.set(dir, raw);
    }
  }
  for (const [folded, raw] of files) {
    const under = dirs.get(folded);
    if (under !== undefined) return [raw, under];
  }
  return null;
}

/** Peeks the first two bytes of a tarball on disk to distinguish gzip vs plain tar and reject empty files. */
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
  if (probeBytes === 0) {
    throw new TarballError("the tarball is empty; it is not installed");
  }
  return { gzipped: probeBytes >= 2 && probe[0] === 0x1f && probe[1] === 0x8b, size };
}

/** Resolves once `stream` has closed its descriptor (at once if it already has). */
function closedOf(stream: NodeJS.EventEmitter & { readonly closed: boolean }): Promise<void> {
  if (stream.closed) return Promise.resolve();
  return new Promise<void>((done) => stream.once("close", () => done()));
}

/** Writes `chunk` to `ws`, waiting for `drain` when its buffer is full: backpressure on the read. */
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

/**
 * Streams a gzipped or plain package tarball from disk directly into `destDir` using npm's
 * authoritative tar reader in constant O(1) memory with backpressure: the reader inflates and
 * reads only as fast as each file is written. Never buffers the archive or extracted files in
 * RAM (only captures the small package-root `package.json` text). Settles only once every file it
 * opened is closed, so a caller removing `destDir` straight after a refusal races nothing.
 */
export async function extractTarballToDirectory(
  filePath: string,
  destDir: string,
  { maxUnpackedBytes, maxFiles }: TarballLimits = {},
): Promise<ExtractedTarball> {
  const { gzipped, size } = await probeTarballFile(filePath);
  if (!gzipped && maxUnpackedBytes !== undefined && size > maxUnpackedBytes) {
    throw unpackedCapError(maxUnpackedBytes);
  }
  await fs.mkdir(destDir, { recursive: true });

  let sawValidEntry = false;
  let unpackedBytes = 0;
  let manifestChunks: Uint8Array[] | null = null;
  let hasBindingGyp = false;
  const extractedFiles = new Set<string>();
  const fileStream = createReadStream(filePath);
  // Every file this extraction opened, and the first error any of them reported. A file is
  // ended as soon as its body is written and the next entry is read meanwhile; all of them are
  // waited for before the result is given.
  const opened: WriteStream[] = [];
  let writeError: Error | null = null;
  const capCheck = () => {
    if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
      throw unpackedCapError(maxUnpackedBytes);
    }
  };

  try {
    for await (const entry of tar.entries(fileStream, READ_OPTIONS)) {
      if (writeError !== null) throw writeError;
      sawValidEntry = true;
      unpackedBytes += 512;
      capCheck();
      const inside = packagePath(entry.path);
      if (inside === null || !isRegularTarEntry(entry)) continue;
      extractedFiles.add(inside);
      if (maxFiles !== undefined && extractedFiles.size > maxFiles) {
        throw new TarballError(
          `the tarball carries more than ${maxFiles} files; it is not installed`,
        );
      }
      const collision = collidingPaths(extractedFiles);
      if (collision !== null) throw collisionError(collision);
      const target = path.join(destDir, ...inside.split("/"));
      if (!target.startsWith(destDir + path.sep)) {
        throw new TarballError(
          `the tarball's entry ${JSON.stringify(inside)} leaves its directory; nothing is installed`,
        );
      }
      if (inside === "binding.gyp") hasBindingGyp = true;
      const isManifest = inside === "package.json";
      if (isManifest) manifestChunks = [];

      await fs.mkdir(path.dirname(target), { recursive: true });
      const mode = ((entry.mode ?? 0) & 0o111) !== 0 ? 0o755 : 0o644;
      const ws = createWriteStream(target, { mode });
      opened.push(ws);
      ws.on("error", (err) => {
        writeError ??= err;
      });
      for await (const chunk of entry.body) {
        unpackedBytes += chunk.byteLength;
        capCheck();
        // A chunk is a view into the input; the manifest keeps a copy of its own.
        if (isManifest) manifestChunks?.push(chunk.slice());
        await writeChunk(ws, chunk, () => writeError);
      }
      ws.end();
    }
    await Promise.all(opened.map(closedOf));
    if (writeError !== null) throw writeError;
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
  const collision = collidingPaths(extractedFiles);
  if (collision !== null) throw collisionError(collision);
  return {
    manifestText: manifestChunks === null ? null : Buffer.concat(manifestChunks).toString("utf8"),
    hasBindingGyp,
    files: [...extractedFiles],
  };
}

/**
 * Streams a gzipped or plain package tarball from disk using npm's authoritative tar reader in
 * constant O(1) memory to extract only the package-root `package.json` text (with the archive's
 * first path segment stripped). The bodies of other entries of any size (including
 * multi-gigabyte model/binary plugins) are skipped unread, and streaming stops as soon as
 * `package.json` is read.
 */
export async function readTarballPackageJson(filePath: string): Promise<string | null> {
  const { gzipped } = await probeTarballFile(filePath);
  const fileStream = createReadStream(filePath);
  try {
    for await (const entry of tar.entries(fileStream, READ_OPTIONS)) {
      const inside = packagePath(entry.path);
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
