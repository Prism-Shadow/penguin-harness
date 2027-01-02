/**
 * Bounded async ZIP reading and validation backed by `yauzl` (full ZIP64, lazy central-directory
 * iteration, local-header signature and bounds validation, streaming byte-count verification, and
 * Unix `st_mode` symlink/special-file inspection). Shared by every archive upload route.
 */
import type { Readable } from "node:stream";
import zlib from "node:zlib";
import yauzl from "yauzl";
import { HttpError, badRequest } from "./errors.js";

/** Default upper bound on central-directory entries scanned before rejecting an archive. */
export const MAX_ZIP_METADATA_ENTRIES = 10_000;
const ZIP_METHOD_STORED = 0;

/**
 * A control character, NUL above all: no disk takes NUL in a name, and a name holding any other
 * one never lists as it is (a newline splits it, an escape sequence redraws the terminal).
 */
export const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** Entry metadata inspected lazily before any bytes are inflated. */
export interface ZipEntryMeta {
  name: string;
  uncompressedSize: number;
  compressedSize: number;
  isDirectory: boolean;
}

/** Options for `specialEntries`. */
export interface SpecialEntriesOptions {
  /** Maximum central-directory entries allowed (defaults to `MAX_ZIP_METADATA_ENTRIES`). */
  maxEntries?: number;
  /** Error thrown when `maxEntries` is exceeded (defaults to 400 `badRequest`). */
  tooLarge?: (message: string) => HttpError;
}

/** Options for single-pass bounded ZIP extraction (`readZipEntries`). */
export interface ReadZipOptions {
  /** Maximum central-directory entries allowed before walking (defaults to `max(MAX_ZIP_METADATA_ENTRIES, maxFiles * 4)`). */
  maxEntries?: number;
  /** Maximum kept non-directory files (unlimited when omitted). */
  maxFiles?: number;
  /** Maximum uncompressed bytes for one kept file (unlimited when omitted). */
  maxFileBytes?: number;
  /** Maximum aggregate uncompressed bytes across all kept files (unlimited when omitted). */
  maxTotalBytes?: number;
  /** Error factory when a count or byte cap is exceeded (defaults to 400 `badRequest`). */
  tooLarge?: (message: string) => HttpError;
  /**
   * Error factory for Unix special files such as symlinks, FIFOs, or devices. When provided,
   * checked on EVERY central-directory entry (including skipped/directory entries) before inflating.
   */
  rejectSpecial?: (entryName: string) => HttpError;
  /**
   * Error factory for duplicate kept entry names (after `filter` / directory skipping). Defaults
   * to rejecting duplicate kept entries with 400 `badRequest`.
   */
  rejectDuplicate?: (entryName: string) => HttpError;
  /**
   * Optional per-entry filter invoked lazily before inflation. Return `false` to skip extracting
   * the entry (e.g. directory entries or files outside an import allowlist). When omitted,
   * trailing-`/` directory entries are skipped and all regular files are kept.
   */
  filter?: (entry: ZipEntryMeta) => boolean;
  /** Reject entries containing `\` before `filter` / directory skipping (default `true`). */
  rejectBackslash?: boolean;
}

const formatBytesCap = (bytes: number): string =>
  bytes % (1024 * 1024) === 0 ? `${bytes / (1024 * 1024)}MB` : `${bytes}-byte`;

function isSpecialZipEntry(entry: yauzl.Entry): boolean {
  const host = entry.versionMadeBy >>> 8;
  const type = (entry.externalFileAttributes >>> 16) & 0o170000;
  return host === 3 && type !== 0 && type !== 0o100000 && type !== 0o040000;
}

function decodeEntryName(entry: yauzl.Entry): string {
  const raw = entry.fileName as unknown as Buffer;
  if ((entry.generalPurposeBitFlag & 0x800) !== 0) return raw.toString("utf8");
  // Preserve raw ASCII control bytes (0x00..0x1f, 0x7f) instead of letting CP437 map them to
  // printable glyphs (e.g. 0x07 -> '•'); otherwise let yauzl handle Info-ZIP 0x7075 and CP437.
  if (raw.some((b) => b < 0x20 || b === 0x7f)) return raw.toString("latin1");
  return yauzl.getFileNameLowLevel(entry.generalPurposeBitFlag, raw, entry.extraFields, true);
}

/**
 * Verifies single-disk EOCD / ZIP64 counts, classic/ZIP64 sentinel consistency, and exact
 * central-directory-to-trailer continuity (yauzl stops at `totalEntries` without checking
 * `cdSize`, per-disk counts, or trailing gaps). Uses yauzl's validated raw `comment` length to
 * index directly to the EOCD without re-scanning the archive. Single-disk archives without
 * PKWARE central-directory digital signatures are accepted.
 */
function assertCompleteCentralDirectory(zip: Uint8Array, zipfile: yauzl.ZipFile): void {
  const invalid = () =>
    badRequest("The zip archive has an invalid or ambiguous central directory.");
  const commentLen = (zipfile.comment as unknown as Buffer).byteLength;
  const eocdOffset = zip.byteLength - 22 - commentLen;
  if (eocdOffset < 0) throw invalid();
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  if (view.getUint32(eocdOffset, true) !== 0x06054b50) throw invalid();
  const cdEnd = (zipfile as unknown as { readEntryCursor: number }).readEntryCursor;

  const classicDisk = view.getUint16(eocdOffset + 4, true);
  const classicCdStartDisk = view.getUint16(eocdOffset + 6, true);
  const classicEntriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const classicTotalEntries = view.getUint16(eocdOffset + 10, true);
  const classicCdSize = view.getUint32(eocdOffset + 12, true);
  const classicCdOffset = view.getUint32(eocdOffset + 16, true);

  if (eocdOffset >= 20 && view.getUint32(eocdOffset - 20, true) === 0x07064b50) {
    const zip64Disk = view.getUint32(eocdOffset - 16, true);
    const zip64EocdrOffset = view.getBigUint64(eocdOffset - 12, true);
    const totalDisks = view.getUint32(eocdOffset - 4, true);
    if (zip64Disk !== 0 || totalDisks > 1) throw invalid();
    if (zip64EocdrOffset > BigInt(eocdOffset - 20 - 56)) throw invalid();
    const pos = Number(zip64EocdrOffset);
    if (view.getUint32(pos, true) !== 0x06064b50) throw invalid();
    const recordSize = view.getBigUint64(pos + 4, true);
    if (recordSize < 44n || BigInt(pos) + 12n + recordSize !== BigInt(eocdOffset - 20)) {
      throw invalid();
    }
    const cdStartDisk = view.getUint32(pos + 20, true);
    const entriesOnDisk = view.getBigUint64(pos + 24, true);
    const totalEntries = view.getBigUint64(pos + 32, true);
    const cdSize = view.getBigUint64(pos + 40, true);
    const cdOffset = view.getBigUint64(pos + 48, true);
    if (
      cdStartDisk !== 0 ||
      entriesOnDisk !== totalEntries ||
      cdOffset + cdSize !== BigInt(cdEnd) ||
      cdEnd !== pos
    ) {
      throw invalid();
    }
    if (
      (classicDisk !== 0xffff && classicDisk !== 0) ||
      (classicCdStartDisk !== 0xffff && classicCdStartDisk !== 0) ||
      (classicEntriesOnDisk !== 0xffff && BigInt(classicEntriesOnDisk) !== entriesOnDisk) ||
      (classicTotalEntries !== 0xffff && BigInt(classicTotalEntries) !== totalEntries) ||
      (classicCdSize !== 0xffffffff && BigInt(classicCdSize) !== cdSize) ||
      (classicCdOffset !== 0xffffffff && BigInt(classicCdOffset) !== cdOffset)
    ) {
      throw invalid();
    }
    return;
  }

  if (
    classicDisk !== 0 ||
    classicCdStartDisk !== 0 ||
    classicEntriesOnDisk !== classicTotalEntries ||
    classicCdOffset + classicCdSize !== cdEnd ||
    cdEnd !== eocdOffset
  ) {
    throw invalid();
  }
}

/** Rejects overlapping `[localHeaderStart, fileDataEnd)` entry spans (Fifield-style zip bombs). */
function assertNoOverlappingRanges(ranges: Array<[number, number]>): void {
  if (ranges.length < 2) return;
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i += 1) {
    if (ranges[i]![0] < ranges[i - 1]![1]) {
      throw badRequest("The zip archive contains overlapping entry ranges.");
    }
  }
}

async function openZip(zip: Uint8Array): Promise<yauzl.ZipFile> {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  return yauzl.fromBufferPromise(buf, {
    lazyEntries: true,
    validateEntrySizes: true,
    autoClose: false,
    decodeStrings: false,
  });
}

/** Walks entries lazily one by one; returning `false` from `onEntry` stops iteration early. */
async function walkZipEntries(
  zipfile: yauzl.ZipFile,
  onEntry: (entry: yauzl.Entry) => Promise<boolean> | boolean,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      zipfile.removeListener("entry", handleEntry);
      zipfile.removeListener("end", handleEnd);
      zipfile.removeListener("error", handleError);
      if (err !== undefined) reject(err);
      else resolve();
    };
    const handleEnd = () => finish();
    const handleError = (err: Error) => finish(err);
    const handleEntry = (entry: yauzl.Entry) => {
      void Promise.resolve()
        .then(() => onEntry(entry))
        .then((keepGoing) => {
          if (settled) return;
          if (!keepGoing) finish();
          else zipfile.readEntry();
        }, finish);
    };
    zipfile.on("entry", handleEntry);
    zipfile.on("end", handleEnd);
    zipfile.on("error", handleError);
    zipfile.readEntry();
  });
}

/**
 * Reads a `yauzl` entry stream into memory while enforcing a hard streaming byte ceiling.
 * When `maxBytes` is finite and bounds `expectedSize`, writes directly into a single checked-size
 * buffer to avoid doubling peak memory during `Buffer.concat` on large (e.g. 512 MiB) entries.
 */
async function readEntryStream(
  stream: Readable,
  expectedSize: number,
  maxBytes: number,
  name: string,
  tooLarge: () => Error,
): Promise<Buffer> {
  if (Number.isFinite(maxBytes) && expectedSize <= maxBytes) {
    const out = expectedSize === 0 ? Buffer.alloc(0) : Buffer.allocUnsafe(expectedSize);
    let offset = 0;
    try {
      for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        if (offset + buf.byteLength > maxBytes) {
          stream.destroy();
          throw tooLarge();
        }
        if (offset + buf.byteLength > expectedSize) {
          stream.destroy();
          throw badRequest(`Zip entry length mismatch: ${name}`);
        }
        buf.copy(out, offset);
        offset += buf.byteLength;
      }
    } catch (err) {
      stream.destroy();
      throw err;
    }
    if (offset !== expectedSize) {
      throw badRequest(`Zip entry length mismatch: ${name}`);
    }
    return out;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += buf.byteLength;
      if (total > maxBytes) {
        stream.destroy();
        throw tooLarge();
      }
      chunks.push(buf);
    }
  } catch (err) {
    stream.destroy();
    throw err;
  }
  if (total !== expectedSize) {
    throw badRequest(`Zip entry length mismatch: ${name}`);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Single-pass bounded ZIP extraction backed by `yauzl`:
 * - checks central-directory entry count before walking;
 * - rejects Unix special files (symlinks, devices, FIFOs) before inflating;
 * - validates local file headers, streaming byte counts, exact declared length, and central CRC-32;
 * - skips directory entries (`/` suffix) without inflating or counting them against file caps.
 */
export async function readZipEntries(
  zip: Uint8Array,
  opts: ReadZipOptions = {},
): Promise<Record<string, Uint8Array>> {
  const tooLarge = opts.tooLarge ?? badRequest;
  const maxEntries =
    opts.maxEntries ??
    Math.max(MAX_ZIP_METADATA_ENTRIES, opts.maxFiles !== undefined ? opts.maxFiles * 4 : 0);
  const rejectBackslash = opts.rejectBackslash ?? true;
  const zipfile = await openZip(zip);
  try {
    if (zipfile.entryCount > maxEntries) {
      throw tooLarge(`The zip archive exceeds the ${maxEntries}-entry limit.`);
    }
    const out: Record<string, Uint8Array> = Object.create(null);
    const seen = new Set<string>();
    const kept: Array<{ name: string; entry: yauzl.Entry }> = [];
    const ranges: Array<[number, number]> = [];
    const cdStart = (zipfile as unknown as { readEntryCursor: number }).readEntryCursor;
    let declaredTotal = 0;

    // Phase 1: walk central-directory metadata lazily before inflating a single byte.
    await walkZipEntries(zipfile, async (entry) => {
      const name = decodeEntryName(entry);
      // Drop parsed extra-field objects once name decoding finishes (yauzl already resolved ZIP64
      // fields and stream opening never reads `extraFields`) so kept metadata stays small.
      entry.extraFields = [];
      if (opts.rejectSpecial && isSpecialZipEntry(entry)) {
        throw opts.rejectSpecial(name);
      }
      if (rejectBackslash && name.includes("\\")) {
        throw badRequest(`Invalid zip entry path (backslash): ${name}`);
      }
      const local = await zipfile.readLocalFileHeaderPromise(entry, { minimal: true });
      const dataEnd = local.fileDataStart + entry.compressedSize;
      if (dataEnd > cdStart) {
        throw badRequest("The zip archive has an invalid or ambiguous central directory.");
      }
      ranges.push([entry.relativeOffsetOfLocalHeader, dataEnd]);
      const isDirectory = name.endsWith("/");
      const keep = opts.filter
        ? opts.filter({
            name,
            uncompressedSize: entry.uncompressedSize,
            compressedSize: entry.compressedSize,
            isDirectory,
          })
        : !isDirectory;
      if (!keep) return true;

      if (seen.has(name)) {
        throw opts.rejectDuplicate
          ? opts.rejectDuplicate(name)
          : badRequest(`Duplicate zip entry path: ${name}`);
      }
      seen.add(name);

      if (opts.maxFiles !== undefined && kept.length + 1 > opts.maxFiles) {
        throw tooLarge(`The zip archive exceeds the ${opts.maxFiles}-file limit.`);
      }
      if (
        entry.compressionMethod === ZIP_METHOD_STORED &&
        entry.uncompressedSize !== entry.compressedSize
      ) {
        throw badRequest(`Corrupt stored zip entry length: ${name}`);
      }
      if (opts.maxFileBytes !== undefined && entry.uncompressedSize > opts.maxFileBytes) {
        throw tooLarge(
          `Zip entry exceeds the ${formatBytesCap(opts.maxFileBytes)} uncompressed limit: ${name}`,
        );
      }
      declaredTotal += entry.uncompressedSize;
      if (opts.maxTotalBytes !== undefined && declaredTotal > opts.maxTotalBytes) {
        throw tooLarge(
          `The zip archive exceeds the ${formatBytesCap(opts.maxTotalBytes)} uncompressed limit.`,
        );
      }
      kept.push({ name, entry });
      return true;
    });
    assertCompleteCentralDirectory(zip, zipfile);
    assertNoOverlappingRanges(ranges);

    // Phase 2: inflate only after every central-directory cap and special-file check passed.
    let actualTotal = 0;
    for (const { name, entry } of kept) {
      const stream = await zipfile.openReadStreamPromise(entry);
      const remainingTotal =
        opts.maxTotalBytes !== undefined ? opts.maxTotalBytes - actualTotal : Infinity;
      const streamCap =
        opts.maxFileBytes !== undefined
          ? Math.min(opts.maxFileBytes, remainingTotal)
          : remainingTotal;
      const data = await readEntryStream(stream, entry.uncompressedSize, streamCap, name, () =>
        opts.maxFileBytes !== undefined && streamCap === opts.maxFileBytes
          ? tooLarge(
              `Zip entry exceeds the ${formatBytesCap(opts.maxFileBytes)} uncompressed limit: ${name}`,
            )
          : tooLarge(
              opts.maxTotalBytes !== undefined
                ? `The zip archive exceeds the ${formatBytesCap(opts.maxTotalBytes)} uncompressed limit.`
                : `Zip entry exceeds the uncompressed limit: ${name}`,
            ),
      );
      if (zlib.crc32(data) !== entry.crc32 >>> 0) {
        throw badRequest(`Zip entry CRC mismatch: ${name}`);
      }
      actualTotal += data.byteLength;
      out[name] = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return out;
  } finally {
    zipfile.close();
  }
}

/**
 * The entries a zip records as something other than a regular file or a directory — a symbolic
 * link above all. Backed by `yauzl` (full ZIP64 + lazy entry iteration + local-header signature
 * and payload bounds validation). Corrupt or oversized-directory archives fail closed with `HttpError`.
 */
export async function specialEntries(
  zip: Uint8Array,
  opts: SpecialEntriesOptions = {},
): Promise<string[]> {
  const maxEntries = opts.maxEntries ?? MAX_ZIP_METADATA_ENTRIES;
  const tooLarge = opts.tooLarge ?? badRequest;
  let zipfile: yauzl.ZipFile;
  try {
    zipfile = await openZip(zip);
  } catch {
    throw badRequest("The zip archive has an invalid or ambiguous central directory.");
  }
  try {
    if (zipfile.entryCount > maxEntries) {
      throw tooLarge(`The zip archive exceeds the ${maxEntries}-entry limit.`);
    }
    const found: string[] = [];
    const ranges: Array<[number, number]> = [];
    const cdStart = (zipfile as unknown as { readEntryCursor: number }).readEntryCursor;
    await walkZipEntries(zipfile, async (entry) => {
      const local = await zipfile.readLocalFileHeaderPromise(entry, { minimal: true });
      const dataEnd = local.fileDataStart + entry.compressedSize;
      if (dataEnd > cdStart) {
        throw badRequest("The zip archive has an invalid or ambiguous central directory.");
      }
      ranges.push([entry.relativeOffsetOfLocalHeader, dataEnd]);
      if (isSpecialZipEntry(entry)) found.push(decodeEntryName(entry));
      return true;
    });
    assertCompleteCentralDirectory(zip, zipfile);
    assertNoOverlappingRanges(ranges);
    return found;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw badRequest("The zip archive has an invalid central directory or local file header.");
  } finally {
    zipfile.close();
  }
}

/**
 * Reads only the top-level directory name from the first entry carrying `/`, stopping lazily
 * without inflating any bytes or walking past `maxEntries`.
 */
export async function zipFirstTopDirectory(
  zip: Uint8Array,
  maxEntries = MAX_ZIP_METADATA_ENTRIES,
): Promise<string | undefined> {
  let zipfile: yauzl.ZipFile;
  try {
    zipfile = await openZip(zip);
  } catch {
    return undefined;
  }
  try {
    if (zipfile.entryCount > maxEntries) {
      throw badRequest(`The zip archive exceeds the ${maxEntries}-entry limit.`);
    }
    let top: string | undefined;
    await walkZipEntries(zipfile, (entry) => {
      const name = decodeEntryName(entry);
      const slash = name.indexOf("/");
      if (slash > 0) {
        top = name.slice(0, slash);
        return false;
      }
      return true;
    });
    return top;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    return undefined;
  } finally {
    zipfile.close();
  }
}

/**
 * Every path a copy will hold, as a disk that ignores letter case and Unicode normal form (macOS,
 * Windows) sees it: two entries it takes for one would land one over the other, and a file where
 * another entry needs a directory would fail the write half-way. `invalid` makes the refusal.
 */
export function assertDistinctPaths(paths: Iterable<string>, invalid: (m: string) => Error): void {
  const claimed = new Map<string, { path: string; directory: boolean }>();
  const claim = (p: string, directory: boolean): void => {
    const key = p.normalize("NFC").toLowerCase();
    const prior = claimed.get(key);
    if (prior === undefined) {
      claimed.set(key, { path: p, directory });
    } else if (prior.directory !== directory) {
      throw invalid(
        `Invalid zip entry path (a file where a directory must be): ${directory ? prior.path : p}`,
      );
    } else if (prior.path !== p) {
      throw invalid(
        `Invalid zip entry path (the same name as ${prior.path} where letter case is ignored): ${p}`,
      );
    }
  };
  for (const rel of paths) {
    const segments = rel.split("/");
    for (let i = 1; i < segments.length; i++) claim(segments.slice(0, i).join("/"), true);
    claim(rel, false);
  }
}
