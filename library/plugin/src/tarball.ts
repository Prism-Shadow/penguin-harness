/**
 * Package tarball inspection and streaming extraction backed by npm's authoritative `tar`
 * (`node-tar` v7) parser:
 *
 * - `extractTarballToDirectory(filePath, destDir)`: streams a verified tarball from disk
 *   directly into a staging directory in constant O(1) memory (no hardcoded file-size,
 *   unpacked-size, or file-count caps unless explicitly supplied by a caller), while enforcing
 *   path safety (no absolute paths, `..`, backslashes, colons, or case/Unicode collisions) and
 *   ignoring links/devices/FIFOs.
 * - `readTarballPackageJson(filePath)`: streams a staged tarball from disk in constant O(1)
 *   memory to read only the package-root `package.json` text, skipping all other entries of any
 *   size via `entry.resume()`.
 * - `readPackageTarball(archive)`: synchronous in-memory parser for callers/tests that already
 *   hold a tarball buffer.
 */
import { createReadStream, createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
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

/** Maps a `tar.Parser` warning or error into a clear `TarballError`. */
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
  if (/checksum/i.test(msg)) {
    return new TarballError("the tarball header checksum does not match; it is not installed");
  }
  if (/truncated|unexpected eof|premature/i.test(msg)) {
    return new TarballError("the tarball is truncated; it is not installed");
  }
  if (gzipped && /zlib|gzip|incorrect header|unexpected end/i.test(msg)) {
    return new TarballError(
      `the tarball is not a readable gzip archive (${msg}); it is not installed`,
    );
  }
  return new TarballError(`the tarball could not be read (${msg}); it is not installed`);
}

/** The bytes of an in-memory archive handed to the parser at once: what one write may inflate from. */
const FEED_BYTES = 64 * 1024;

function isRegularTarEntry(entry: tar.ReadEntry): boolean {
  return (entry.type === "File" || entry.type === "ContiguousFile") && !entry.path.endsWith("/");
}

function unpackedCapError(maxUnpackedBytes: number): TarballError {
  return new TarballError(
    `the tarball unpacks to more than ${Math.round(maxUnpackedBytes / 1024 / 1024)} MB; it is not installed`,
  );
}

/**
 * The regular files of a package tarball (gzipped or plain), by their path inside the package,
 * parsed by npm's authoritative `tar.Parser`. Enforces `maxUnpackedBytes` and `maxFiles` only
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
  if (!gzipped) {
    if (maxUnpackedBytes !== undefined && archive.byteLength > maxUnpackedBytes) {
      throw unpackedCapError(maxUnpackedBytes);
    }
    const rem = archive.byteLength % 512;
    if (rem !== 0 && archive.subarray(archive.byteLength - rem).some((b) => b !== 0)) {
      throw new TarballError("the tarball is truncated; it is not installed");
    }
  }
  const files = new Map<string, TarballFile>();
  let unpackedBytes = 0;
  let failure: TarballError | null = null;
  let sawValidEntry = false;

  const fail = (err: TarballError, parser: tar.Parser) => {
    if (failure === null) {
      failure = err;
      parser.abort(err);
    }
  };

  const parser = new tar.Parser({
    strict: true,
    maxDecompressionRatio: Infinity,
    onReadEntry(entry) {
      if (failure !== null) {
        entry.resume();
        return;
      }
      sawValidEntry = true;
      unpackedBytes += 512;
      if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
        fail(unpackedCapError(maxUnpackedBytes), parser);
        entry.resume();
        return;
      }
      let inside: string | null;
      try {
        inside = packagePath(entry.path);
      } catch (err) {
        fail(err instanceof TarballError ? err : mapTarError(err, gzipped), parser);
        entry.resume();
        return;
      }
      if (inside === null || !isRegularTarEntry(entry)) {
        entry.resume();
        return;
      }
      const chunks: Buffer[] = [];
      const executable = ((entry.mode ?? 0) & 0o111) !== 0;
      const target = inside;
      entry.on("data", (chunk: Buffer) => {
        if (failure !== null) return;
        unpackedBytes += chunk.byteLength;
        if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
          fail(unpackedCapError(maxUnpackedBytes), parser);
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      entry.on("end", () => {
        if (failure !== null) return;
        files.set(target, {
          data:
            chunks.length === 1
              ? new Uint8Array(chunks[0]!)
              : new Uint8Array(Buffer.concat(chunks)),
          executable,
        });
        if (maxFiles !== undefined && files.size > maxFiles) {
          fail(
            new TarballError(
              `the tarball carries more than ${maxFiles} files; it is not installed`,
            ),
            parser,
          );
        }
      });
    },
  });

  parser.on("error", (err: unknown) => {
    if (failure === null) failure = mapTarError(err, gzipped);
  });

  // Fed a slice at a time, so a cap ends the parse before the rest inflates: the gzip stream is
  // inflated per write, and a small gzip of zeros would otherwise inflate whole in one write.
  const bytes = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
  for (let at = 0; at < bytes.byteLength; at += FEED_BYTES) {
    if ((failure as TarballError | null) !== null) break;
    parser.write(bytes.subarray(at, at + FEED_BYTES));
  }
  if ((failure as TarballError | null) === null) parser.end();

  if (failure !== null) throw failure;
  if (!sawValidEntry && archive.some((b) => b !== 0)) {
    throw new TarballError("the tarball header checksum does not match; it is not installed");
  }
  const collision = collidingPaths(files.keys());
  if (collision !== null) {
    throw new TarballError(
      `the tarball's entries ${JSON.stringify(collision[0])} and ${JSON.stringify(collision[1])} would land on one path on some file systems; it is not installed`,
    );
  }
  return files;
}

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

/**
 * Streams a gzipped or plain package tarball from disk directly into `destDir` using npm's
 * authoritative `tar.Parser` in constant O(1) memory with backpressure. Never buffers the
 * archive or extracted files in RAM (only captures the small package-root `package.json` text).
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

  return new Promise<ExtractedTarball>((resolve, reject) => {
    let settled = false;
    let parserEnded = false;
    let sawValidEntry = false;
    let pendingWrites = 0;
    let unpackedBytes = 0;
    let manifestChunks: Buffer[] | null = null;
    let hasBindingGyp = false;
    const extractedFiles = new Set<string>();
    const openStreams = new Set<WriteStream>();
    // Every stream this extraction opened, settled once its descriptor is closed. The promise
    // settles only after all of them: a WriteStream destroyed before its open completes still
    // creates its file, so a caller removing `destDir` straight after a refusal would otherwise
    // race files still being opened and fail with ENOTEMPTY instead of the refusal.
    const closed: Promise<void>[] = [];
    const tracked = <S extends NodeJS.EventEmitter>(stream: S): S => {
      closed.push(new Promise<void>((done) => stream.once("close", () => done())));
      return stream;
    };
    const afterClose = (settle: () => void) => {
      void Promise.all(closed).then(settle);
    };
    const fileStream = tracked(createReadStream(filePath));

    // Backpressure has one owner, the feed loop at the bottom: it hands the parser one chunk of
    // the archive at a time and, before the next, waits until the parser and every file being
    // written have room again. A write stream that fills up on its file's last chunk is ended at
    // once and never emits 'drain' (Node emits it only while a stream is not ending), so its
    // 'finish' or 'close' gives the room back too; waiting on that 'drain' alone left the archive
    // unread with nothing pending, and a CLI process exited 0 with the install never sent.
    const fullStreams = new Set<WriteStream>();
    let parserFull = false;
    let wake: (() => void) | null = null;
    const nudge = () => {
      const waiting = wake;
      wake = null;
      waiting?.();
    };
    const room = async () => {
      while (!settled && (parserFull || fullStreams.size > 0)) {
        await new Promise<void>((done) => {
          wake = done;
        });
      }
    };
    const roomFor = (ws: WriteStream) => {
      if (fullStreams.delete(ws)) nudge();
    };

    const fail = (err: TarballError) => {
      if (settled) return;
      settled = true;
      fileStream.destroy();
      for (const ws of openStreams) ws.destroy();
      openStreams.clear();
      nudge();
      afterClose(() => reject(err));
    };

    const maybeFinish = () => {
      if (settled || !parserEnded || pendingWrites > 0) return;
      if (!sawValidEntry && size > 0) {
        fail(new TarballError("the tarball header checksum does not match; it is not installed"));
        return;
      }
      const collision = collidingPaths(extractedFiles);
      if (collision !== null) {
        fail(
          new TarballError(
            `the tarball's entries ${JSON.stringify(collision[0])} and ${JSON.stringify(collision[1])} would land on one path on some file systems; it is not installed`,
          ),
        );
        return;
      }
      settled = true;
      const manifestText =
        manifestChunks === null ? null : Buffer.concat(manifestChunks).toString("utf8");
      afterClose(() => resolve({ manifestText, hasBindingGyp, files: [...extractedFiles] }));
    };

    const parser = new tar.Parser({
      strict: true,
      maxDecompressionRatio: Infinity,
      onReadEntry(entry) {
        if (settled) {
          entry.resume();
          return;
        }
        sawValidEntry = true;
        unpackedBytes += 512;
        if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
          const err = unpackedCapError(maxUnpackedBytes);
          parser.abort(err);
          fail(err);
          entry.resume();
          return;
        }
        let inside: string | null;
        try {
          inside = packagePath(entry.path);
        } catch (err) {
          const mapped = err instanceof TarballError ? err : mapTarError(err, gzipped);
          parser.abort(mapped);
          fail(mapped);
          entry.resume();
          return;
        }
        if (inside === null || !isRegularTarEntry(entry)) {
          entry.resume();
          return;
        }
        extractedFiles.add(inside);
        if (maxFiles !== undefined && extractedFiles.size > maxFiles) {
          const err = new TarballError(
            `the tarball carries more than ${maxFiles} files; it is not installed`,
          );
          parser.abort(err);
          fail(err);
          entry.resume();
          return;
        }
        const collision = collidingPaths(extractedFiles);
        if (collision !== null) {
          const err = new TarballError(
            `the tarball's entries ${JSON.stringify(collision[0])} and ${JSON.stringify(collision[1])} would land on one path on some file systems; it is not installed`,
          );
          parser.abort(err);
          fail(err);
          entry.resume();
          return;
        }
        const target = path.join(destDir, ...inside.split("/"));
        if (!target.startsWith(destDir + path.sep)) {
          const err = new TarballError(
            `the tarball's entry ${JSON.stringify(inside)} leaves its directory; nothing is installed`,
          );
          parser.abort(err);
          fail(err);
          entry.resume();
          return;
        }
        if (inside === "binding.gyp") hasBindingGyp = true;
        const isManifest = inside === "package.json";
        if (isManifest) manifestChunks = [];

        try {
          mkdirSync(path.dirname(target), { recursive: true });
        } catch (err) {
          const mapped = mapTarError(err, gzipped);
          parser.abort(mapped);
          fail(mapped);
          entry.resume();
          return;
        }
        const mode = ((entry.mode ?? 0) & 0o111) !== 0 ? 0o755 : 0o644;
        const ws = tracked(createWriteStream(target, { mode }));
        openStreams.add(ws);
        pendingWrites += 1;

        ws.on("drain", () => roomFor(ws));
        ws.on("close", () => roomFor(ws));
        ws.on("error", (err) => {
          openStreams.delete(ws);
          const mapped = mapTarError(err, gzipped);
          parser.abort(mapped);
          fail(mapped);
        });
        ws.on("finish", () => {
          openStreams.delete(ws);
          roomFor(ws);
          pendingWrites -= 1;
          maybeFinish();
        });

        entry.on("data", (chunk: Buffer) => {
          if (settled) return;
          unpackedBytes += chunk.byteLength;
          if (maxUnpackedBytes !== undefined && unpackedBytes > maxUnpackedBytes) {
            const err = unpackedCapError(maxUnpackedBytes);
            parser.abort(err);
            fail(err);
            return;
          }
          if (isManifest && manifestChunks !== null) {
            manifestChunks.push(Buffer.from(chunk));
          }
          if (!ws.write(chunk)) fullStreams.add(ws);
        });
        entry.on("end", () => {
          if (!settled) ws.end();
        });
      },
    });

    parser.on("error", (err: unknown) => fail(mapTarError(err, gzipped)));
    parser.on("drain", () => {
      parserFull = false;
      nudge();
    });
    parser.on("end", () => {
      parserEnded = true;
      maybeFinish();
    });

    const feed = async () => {
      for await (const chunk of fileStream) {
        if (settled) return;
        parserFull = !parser.write(chunk as Buffer);
        await room();
      }
      if (!settled) parser.end();
    };
    feed().catch((err: unknown) => {
      // A refusal destroyed the file stream mid-read; that refusal is the answer.
      if (settled) return;
      const mapped = mapTarError(err, gzipped);
      parser.abort(mapped);
      fail(mapped);
    });
  });
}

/**
 * Streams a gzipped or plain package tarball from disk using npm's authoritative `tar.Parser` in
 * constant O(1) memory to extract only the package-root `package.json` text (with the archive's
 * first path segment stripped). Non-`package.json` entries of any size (including multi-gigabyte
 * model/binary plugins) are skipped via `entry.resume()` without buffering, and streaming stops as
 * soon as `package.json` is read.
 */
export async function readTarballPackageJson(filePath: string): Promise<string | null> {
  const { gzipped } = await probeTarballFile(filePath);

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const fileStream = createReadStream(filePath);
    const done = (err: TarballError | null, result: string | null = null) => {
      if (settled) return;
      settled = true;
      fileStream.destroy();
      if (err !== null) reject(err);
      else resolve(result);
    };

    const parser = new tar.Parser({
      strict: true,
      maxDecompressionRatio: Infinity,
      onReadEntry(entry) {
        if (settled) {
          entry.resume();
          return;
        }
        let inside: string | null;
        try {
          inside = packagePath(entry.path);
        } catch (err) {
          const mapped = err instanceof TarballError ? err : mapTarError(err, gzipped);
          parser.abort(mapped);
          done(mapped);
          entry.resume();
          return;
        }
        if (inside === "package.json" && isRegularTarEntry(entry)) {
          const chunks: Buffer[] = [];
          entry.on("data", (chunk: Buffer) => {
            chunks.push(Buffer.from(chunk));
          });
          entry.on("end", () => {
            done(null, Buffer.concat(chunks).toString("utf8"));
          });
          return;
        }
        entry.resume();
      },
    });

    parser.on("error", (err: unknown) => done(mapTarError(err, gzipped)));
    parser.on("end", () => done(null, null));
    fileStream.on("error", (err: unknown) => {
      const mapped = mapTarError(err, gzipped);
      parser.abort(mapped);
      done(mapped);
    });
    fileStream.pipe(parser as unknown as NodeJS.WritableStream);
  });
}
