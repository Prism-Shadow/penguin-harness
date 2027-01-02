/**
 * What a zip's entries are: the names no disk keeps as they are, the names a disk that ignores
 * letter case takes for one, and the entries recorded as something other than a regular file or a
 * directory. Shared by the archive imports that write an upload's entries to disk as files.
 */
import AdmZip from "adm-zip";
import { HttpError, badRequest } from "./errors.js";

/** Upper bound on central-directory entries scanned before allocating per-entry wrappers. */
export const MAX_ZIP_METADATA_ENTRIES = 10_000;
const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const LOCAL_FILE_HEADER_BYTES = 30;

export interface SpecialEntriesOptions {
  /** Maximum central-directory entries allowed before enumeration (defaults to MAX_ZIP_METADATA_ENTRIES). */
  maxEntries?: number;
  /** Error factory when `maxEntries` is exceeded (defaults to 400 `badRequest`). */
  tooLarge?: (message: string) => HttpError;
}

/**
 * A control character, NUL above all: no disk takes NUL in a name, and a name holding any other
 * one never lists as it is (a newline splits it, an escape sequence redraws the terminal).
 */
export const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * The entries a zip records as something other than a regular file or a directory — a symbolic
 * link above all. Backed by `adm-zip` (full ZIP64 + central-directory ambiguity and overlap
 * checks): a Unix zipper (host 3) keeps the entry's `st_mode` in the high half of its external
 * attributes. An archive made elsewhere records no Unix type there, and its entries are plain
 * files. Corrupt, oversized-directory, or ambiguous archives fail closed with a 400 `HttpError`.
 */
export function specialEntries(zip: Uint8Array, opts: SpecialEntriesOptions = {}): string[] {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  const maxEntries = opts.maxEntries ?? MAX_ZIP_METADATA_ENTRIES;
  const tooLarge = opts.tooLarge ?? badRequest;
  let entries: AdmZip.IZipEntry[];
  try {
    const archive = new AdmZip(buf);
    if (archive.getEntryCount() > maxEntries) {
      throw tooLarge(`The zip archive exceeds the ${maxEntries}-entry limit.`);
    }
    entries = archive.getEntries();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw badRequest("The zip archive has an invalid or ambiguous central directory.");
  }
  const found: string[] = [];
  for (const entry of entries) {
    const offset = entry.header.offset;
    if (
      offset < 0 ||
      offset + LOCAL_FILE_HEADER_BYTES > buf.length ||
      buf.readUInt32LE(offset) !== LOCAL_FILE_HEADER_SIG
    ) {
      throw badRequest("The zip archive contains an invalid local file header reference.");
    }
    const localNameLen = buf.readUInt16LE(offset + 26);
    const localExtraLen = buf.readUInt16LE(offset + 28);
    if (
      offset +
        LOCAL_FILE_HEADER_BYTES +
        localNameLen +
        localExtraLen +
        entry.header.compressedSize >
      buf.length
    ) {
      throw badRequest("The zip archive contains a truncated local file entry.");
    }
    const host = entry.header.made >>> 8;
    const type = (entry.header.attr >>> 16) & 0o170000;
    if (host === 3 && type !== 0 && type !== 0o100000 && type !== 0o040000) {
      found.push(entry.entryName);
    }
  }
  return found;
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
