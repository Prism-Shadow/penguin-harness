/**
 * `penguin-file:<file name>` — an `image_url` that names a file in the Session's own scratchpad
 * instead of carrying the image's bytes.
 *
 * Core's Session writes every input image to `<agent>/scratchpad/<sessionId>/upload-<8hex>.<ext>`
 * and, for a model that takes images, keeps the image record with this reference as its value, so
 * the Trace holds a few dozen bytes where it used to hold the base64 of a screenshot. It is a third
 * spelling of the existing `image_url` string (beside an http(s) URL and a `data:` URL), not a new
 * field or payload type: a reader that only knows URLs at worst cannot draw it, and the two places
 * that need the bytes resolve it — core's GenerativeModel when it sends the record to a model, and
 * the server's `trace-image` route when a history page draws it.
 *
 * The name is relative to the scratchpad, never an absolute path: a fork copies the scratchpad and
 * the reference still holds, and so it does on another machine or under another data root. That
 * also makes containment structural — a bare file name, no separator, no relative marker — which
 * is what {@link parseImageFileReference} checks; the resolvers then confirm it on disk.
 *
 * Docs: packages/docs/content/amsp-records.{zh,en}.md; design PRFC-0040.
 */

/** The scheme an `image_url` takes when it names a file in the Session scratchpad. */
export const IMAGE_FILE_REFERENCE_SCHEME = "penguin-file:";

/**
 * Whether `name` is a bare file name: non-empty, not `.` / `..`, no `/`, `\` or control
 * character. Anything else could point outside the directory it is resolved in.
 */
function isBareFileName(name: string): boolean {
  if (name === "" || name === "." || name === "..") return false;
  for (const ch of name) {
    const code = ch.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f || ch === "/" || ch === "\\") return false;
  }
  return true;
}

/** The reference to `fileName` in the Session scratchpad. Throws on a name that is not a bare file name. */
export function imageFileReference(fileName: string): string {
  if (!isBareFileName(fileName)) {
    throw new Error(`not a bare file name: ${JSON.stringify(fileName)}`);
  }
  return `${IMAGE_FILE_REFERENCE_SCHEME}${fileName}`;
}

/** Whether `url` is spelled as a scratchpad reference at all (well-formed or not). */
export function isImageFileReference(url: unknown): url is string {
  return typeof url === "string" && url.startsWith(IMAGE_FILE_REFERENCE_SCHEME);
}

/**
 * The file name a scratchpad reference names, or null when `url` is not one or names something
 * other than a bare file name (a reference that could reach outside the scratchpad reads as none).
 */
export function parseImageFileReference(url: unknown): string | null {
  if (!isImageFileReference(url)) return null;
  const name = url.slice(IMAGE_FILE_REFERENCE_SCHEME.length);
  return isBareFileName(name) ? name : null;
}
