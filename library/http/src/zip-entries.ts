/**
 * What a zip's entries are: the names no disk keeps as they are, the names a disk that ignores
 * letter case takes for one, and the entries recorded as something other than a regular file or a
 * directory. Shared by the archive imports that write an upload's entries to disk as files.
 */
import AdmZip from "adm-zip";
import { badRequest } from "./errors.js";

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
 * files. Corrupt or ambiguous archives fail closed with a 400 `HttpError`.
 */
export function specialEntries(zip: Uint8Array): string[] {
  let entries: AdmZip.IZipEntry[];
  try {
    entries = new AdmZip(Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength)).getEntries();
  } catch {
    throw badRequest("The zip archive has an invalid or ambiguous central directory.");
  }
  const found: string[] = [];
  for (const entry of entries) {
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
