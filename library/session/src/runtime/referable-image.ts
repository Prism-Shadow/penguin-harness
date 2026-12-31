/**
 * Which inline images may be served by reference, from the App's own origin: a base64 `data:`
 * URL of a raster type a browser renders inertly (core's own supported set, the scratchpad
 * route's allowlist). An `image/svg+xml` or `text/html` data URL served there would be a
 * document, not a picture, so any other value stays inline, where it is as harmless as it always
 * was.
 *
 * One rule for both references: a windowed history page's `trace-image` (trace-images.ts in the
 * trace library) and the live stream's `stream-image` (stream-images.ts).
 */

/** Image types a reference may serve. */
const REFERENCED_IMAGE_MIMES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

/** A base64 image data URL a reference can serve: its type, and where its payload starts. */
export function referableImage(url: string): { mime: string; dataStart: number } | null {
  if (!url.startsWith("data:")) return null;
  const comma = url.indexOf(",");
  if (comma < 0 || comma === url.length - 1) return null;
  const header = url.slice("data:".length, comma).toLowerCase();
  if (!header.endsWith(";base64")) return null;
  const mime = header.slice(0, header.indexOf(";")).trim();
  return REFERENCED_IMAGE_MIMES.has(mime) ? { mime, dataStart: comma + 1 } : null;
}
