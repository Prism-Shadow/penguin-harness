/**
 * What the composer does to an image before it is sent, as numbers and decisions only — no
 * canvas, no DOM — so the rules can be read and tested apart from the pixels.
 *
 * An image is sent as a **normalized** copy: at most IMAGE_MAX_EDGE on its long edge and, as far
 * as re-encoding can get it, at most IMAGE_TARGET_BYTES. 2000px is the common floor of the vision
 * APIs (Claude allows 8000px per side, but only 2000x2000 once a request carries more than 20
 * images, and every earlier image of a conversation rides each request); 1.5MB keeps each image a
 * small share of a request and of the Trace that records it. An image already inside both bounds,
 * in a format every provider takes, is sent byte for byte — a screenshot is not re-compressed for
 * nothing, and an animated GIF keeps its frames — unless it is a JPEG whose EXIF turns it (a phone
 * photo): the decoder draws it upright, and the re-encoded copy keeps it so for every reader.
 */

/** Long-edge ceiling of a sent image, in pixels. */
export const IMAGE_MAX_EDGE = 2000;

/** Byte size a re-encoded image aims for (and an untouched one must be within). */
export const IMAGE_TARGET_BYTES = 1.5 * 1024 * 1024;

/**
 * Largest picked image the composer will open, in MB. The original never leaves the browser —
 * only its normalized copy is uploaded — so this bounds the decode, not a transfer: past it a
 * picture is tens of megapixels and its decoded bitmap alone runs to hundreds of megabytes.
 */
export const IMAGE_SOURCE_MAX_MB = 50;

/** The composer tile's thumbnail box: twice the tile's 56px height, for a 2x screen, plus slack. */
export const THUMB_HEIGHT = 128;
export const THUMB_MAX_WIDTH = 320;

/** Formats every vision provider accepts as they are. */
const PASSTHROUGH_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** Formats that may carry transparency, which a JPEG cannot keep. */
const ALPHA_TYPES = new Set(["image/png", "image/gif", "image/webp", "image/avif"]);

/** Facts about a decoded source image. */
export interface SourceImage {
  /** Its media type as the browser reported it (may be empty for an unnamed paste). */
  type: string;
  /** Its size in bytes. */
  size: number;
  width: number;
  height: number;
  /** EXIF Orientation (1–8, image-header.ts); absent or 1 means stored as shown. */
  orientation?: number;
}

/** One way to encode the normalized copy. */
export interface EncodeAttempt {
  type: "image/png" | "image/jpeg";
  /** JPEG quality, 0..1; absent for PNG. */
  quality?: number;
}

/**
 * The size `width`x`height` takes inside a `maxWidth`x`maxHeight` box at its own ratio — never
 * enlarged, never below one pixel on a side.
 */
export function fitWithin(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Whether a source has to be re-encoded: an unsupported format, too many pixels, too many bytes,
 * or an EXIF orientation that turns it.
 */
export function needsReencode(source: SourceImage): boolean {
  return (
    !PASSTHROUGH_TYPES.has(source.type.toLowerCase()) ||
    Math.max(source.width, source.height) > IMAGE_MAX_EDGE ||
    source.size > IMAGE_TARGET_BYTES ||
    (source.orientation ?? 1) !== 1
  );
}

/** Whether a source's format can carry transparency (then PNG is tried before a flattened JPEG). */
export function mayHaveAlpha(type: string): boolean {
  return ALPHA_TYPES.has(type.toLowerCase());
}

/**
 * The encodings to try, in order, until one lands within IMAGE_TARGET_BYTES; the last one is used
 * whatever its size. A source that may be transparent tries PNG first, so a logo or a UI capture
 * keeps its alpha and its crisp edges when it fits; a JPEG is flattened onto white.
 */
export function encodeAttempts(type: string): EncodeAttempt[] {
  const jpeg: EncodeAttempt[] = [0.85, 0.72, 0.6, 0.5].map((quality) => ({
    type: "image/jpeg",
    quality,
  }));
  return mayHaveAlpha(type) ? [{ type: "image/png" }, ...jpeg] : jpeg;
}
