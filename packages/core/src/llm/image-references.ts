/**
 * Resolving an `image_url` that is a `penguin-file:` reference — a file in the Session's own
 * scratchpad (see `@prismshadow/amsp/records` image-reference.ts) — back into bytes.
 *
 * Two readers need the bytes, and both resolve through here so the containment rule is one:
 *   - GenerativeModel, when it sends the record to a model: the reference becomes a data URL at
 *     request assembly (`imageReferenceDataUrl`), memoized per file;
 *   - the server's `trace-image` route, when a history page draws it (`readImageReference`).
 *
 * Containment: the reference names a bare file name (the parser refuses anything else), and the
 * file's real path — symlinks resolved — must sit directly in the scratchpad's real path. A
 * reference that escapes reads as a missing file, never as an error that says where it pointed.
 *
 * The memo is what keeps a referenced image a single byte string: keyed by the real path, its
 * mtime and its size, so the turn that sends an image, a retry of that turn and a resumed
 * Session's rebuilt history all send the same bytes (a provider caches a prefix only while it
 * repeats byte for byte), and a ten-turn conversation does not re-encode a 2 MB screenshot ten
 * times. It is process-wide and bounded by size, oldest first out.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { parseImageFileReference } from "@prismshadow/amsp/records";
import { sniffImageMime } from "../environment/tools/image-source.js";

/** Extension -> mime, for bytes no magic number recognizes (the fold names files by the sender's mime). */
const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

/** The memo's ceiling, in data-URL characters (~48 MB of images); the oldest entries go first. */
const MEMO_MAX_CHARS = 64 * 1024 * 1024;

/** real path + mtime + size -> the data URL those bytes encode to. Insertion order = age. */
const memo = new Map<string, string>();
let memoChars = 0;

/**
 * The real path of the file `url` names in `scratchpadDir`, or null when `url` is no
 * well-formed reference, the file is missing, or its real path is not directly inside the
 * scratchpad's (a symlink pointing elsewhere included).
 */
export function resolveImageReference(scratchpadDir: string, url: string): string | null {
  const name = parseImageFileReference(url);
  if (name === null) return null;
  try {
    const real = fs.realpathSync(path.join(scratchpadDir, name));
    return path.dirname(real) === fs.realpathSync(scratchpadDir) ? real : null;
  } catch {
    return null;
  }
}

/** The image type of `bytes`: their magic number, else the file's extension, else none. */
function imageMime(bytes: Buffer, file: string): string | null {
  return sniffImageMime(bytes) ?? EXT_TO_MIME[path.extname(file).toLowerCase()] ?? null;
}

/**
 * The data URL a reference sends as, or null when the file is unavailable (see
 * {@link resolveImageReference}; an unreadable file too). Bytes no supported type recognizes
 * go out as `application/octet-stream`: the provider's refusal then takes the engine's
 * rejected-image path, as an unsupported inline image always did.
 */
export function imageReferenceDataUrl(scratchpadDir: string, url: string): string | null {
  const real = resolveImageReference(scratchpadDir, url);
  if (real === null) return null;
  let key: string;
  try {
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    key = `${real}\0${st.mtimeMs}\0${st.size}`;
  } catch {
    return null;
  }
  const hit = memo.get(key);
  if (hit !== undefined) {
    // Refreshed: the newest entries are the last to go.
    memo.delete(key);
    memo.set(key, hit);
    return hit;
  }
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(real);
  } catch {
    return null;
  }
  const dataUrl = `data:${imageMime(bytes, real) ?? "application/octet-stream"};base64,${bytes.toString("base64")}`;
  memo.set(key, dataUrl);
  memoChars += dataUrl.length;
  for (const [oldest, value] of memo) {
    if (memoChars <= MEMO_MAX_CHARS || oldest === key) break;
    memo.delete(oldest);
    memoChars -= value.length;
  }
  return dataUrl;
}

/**
 * What stands in for a referenced image whose file is gone (deleted from the scratchpad, never
 * copied to this machine, or not a file the reference may name): one line the model reads in
 * the picture's place, so the run goes on instead of failing on a missing attachment.
 */
export function unavailableImageNote(url: string): string {
  const name = parseImageFileReference(url) ?? url;
  return `[attached image unavailable: ${name} is no longer in the session scratchpad]`;
}

/**
 * The bytes and image type of the file a reference names, for a reader that serves it (the
 * server's `trace-image` route): null when the file is unavailable or its bytes are no
 * supported raster image (png, jpeg, gif, webp) — the route never serves anything else.
 */
export async function readImageReference(
  scratchpadDir: string,
  url: string,
): Promise<{ mime: string; bytes: Buffer } | null> {
  const real = resolveImageReference(scratchpadDir, url);
  if (real === null) return null;
  let bytes: Buffer;
  try {
    bytes = await fsp.readFile(real);
  } catch {
    return null;
  }
  const mime = sniffImageMime(bytes);
  return mime === null ? null : { mime, bytes };
}
